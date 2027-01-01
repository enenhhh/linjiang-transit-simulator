// New operating day: keep one immutable historical ledger per city/profile.
// Perform the historical work on the menu or during world assembly, not
// inside fixed simulation/render updates. No bespoke demand for player sites.
import {CityFlow,installCityFlowSession} from './flow_system.js';
import {hydrateFlowNetwork} from './flow_network.js';
import {BusDepotOperations} from './bus_depot_ops.js';
import * as Vehicles from './vehicles.js';
import {attachMarket} from './taxi/flow.js';
import {yieldMenuWork} from './menu_idle.js';

const sessions=new WeakMap(),DAYS=86400;
const dateKey=(d=new Date())=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const periods={peak:8,offpeak:11,night:22.8};
export function warmProfile(settings,mode='explore',cfg={}){
 const hour=mode==='metro'?(periods[cfg.period]??8):
   mode==='bus'?Number(cfg.timeOfDay??settings.timeOfDay??8):
   mode==='ride'&&['tram','metro'].includes(cfg.mode)&&Number.isFinite(cfg.hour)?cfg.hour:Number(settings.timeOfDay??8);
 return {target:((hour*3600%DAYS)+DAYS)%DAYS,seed:undefined,startDate:dateKey(),
   timeScale:mode==='metro'?1:clamp(settings.timeScale||4,1,4),
   eventDay:settings.eventDay||'auto',scale:settings.passengerRate??1,
   weather:(cfg.weather||settings.weather)==='auto'?'clear':cfg.weather||settings.weather||'clear'};
}
const keyOf=(city,p)=>JSON.stringify(['flow-history-1',city.seed,p.startDate,p.seed,p.target,p.timeScale,p.eventDay,p.scale,p.weather]);
function networkCopy(net){
 return hydrateFlowNetwork(structuredClone({stops:net.stops,services:net.services,walks:net.walks}));
}
export function historyWindow(demand,target,maxSeconds=1800,maxGroups=1000){
 // Real cohort count is a stable proxy for route-search work. Very busy
 // mornings have a shorter warm window; sparse hours can restore 30 min.
 // Never discard a subset of people or alter the per-minute demand model.
 let from=target,groups=0;
 while(from>target-maxSeconds){
  const start=Math.max(target-maxSeconds,from-60);let n=0;
  demand.step(start,from,()=>n++);
  if(groups+n>maxGroups&&target-from>=180)break;
  from=start;groups+=n;
 }
 return {seconds:target-from,groups};
}
export function cloneWarmLedger(original,{sync=original.opts.sync}={}){
 // Preserve identity relationships across run manifests, queue groups, taxi
 // active orders, driver links and pending event heap. Never JSON-clone these
 // separately: that would duplicate passengers or break reservation owners.
 const city=original.city,net=networkCopy(original.net);
 const target=new CityFlow(city,{...original.opts,net,catchments:original.demand.catchments,sync});
 target._init();
 const seen=new Map([[original,target],[original.city,city],[original.net,net],[original.demand,target.demand],
   [original.opts,target.opts]]);
 // The immutable data referenced by event payloads belongs to the new net.
 for(const s of original.net.services)seen.set(s,net.serviceById.get(s.id));
 for(const s of original.net.stops)seen.set(s,net.stopById.get(s.id));
 for(const z of original.demand.zones||[])seen.set(z,z);
 if(original.busOps)seen.set(original.busOps,original.busOps);
 function copy(v){
  if(v==null||typeof v!=='object')return v;
  if(seen.has(v))return seen.get(v);
  if(v instanceof Map){const m=new Map();seen.set(v,m);for(const [k,x]of v)m.set(copy(k),copy(x));return m;}
  if(v instanceof Set){const a=new Set();seen.set(v,a);for(const x of v)a.add(copy(x));return a;}
  if(v instanceof WeakMap)return new WeakMap();
  if(v instanceof WeakSet)return new WeakSet();
  if(ArrayBuffer.isView(v))return v.slice();
  if(v instanceof ArrayBuffer)return v.slice(0);
  if(v instanceof Date)return new Date(v);
  const o=Array.isArray(v)?[]:Object.create(Object.getPrototypeOf(v));seen.set(v,o);
  for(const k of Object.keys(v))o[k]=copy(v[k]);
  return o;
 }
 // The worker and its callback are live connections; the snapshot stays
 // unmodified even if weather/rate/scale changes in the subsequent session.
 const skip=new Set(['city','net','demand','opts','ready','worker','preparing','wakeQueued','_expiry','_loadCounts','_warmCancelled','_warmActive','tramOwner']);
 for(const k of Object.keys(original))if(!skip.has(k))target[k]=copy(original[k]);
 target._expiry=new WeakMap();
 for(const e of target.heap.a)if(e.tag==='expire'&&e.queued&&e.d?.g)target._expiry.set(e.d.g,e);
 if(target.hire){
  target.hire.flow=target;
  // This is a new live instance, not the callback closure of its snapshot.
  target.hire.events=(event,o,prior)=>target.hire._event(event,o,prior);
  target.hire.localEvent=null;
  target.hire.check();
 }
 target._warmActive=false;target._warmCancelled=false;
 target.wakeQueued=false;target.clockHint=target.now;
 return target;
}
function stateFor(city){
 let state=sessions.get(city);if(!state){state={ticket:null,template:null};sessions.set(city,state);}return state;
}
function templateFor(city,state,profile){
 if(!state.template){
  // The static network/catchments are built once; no routes, events or
  // workers in this template. A fresh network copy is used for each ticket.
  const model=new CityFlow(city,{tram:true,timeScale:profile.timeScale,sync:true});
  state.template=model.prepare(()=>yieldMenuWork(()=>!!state.ticket?.interactive)).catch(e=>{state.template=null;throw e;});
 }
 return state.template;
}
async function buildTicket(city,state,ticket,override,extended=false){
 const model=await templateFor(city,state,ticket.profile);
 if(ticket.cancelled||extended&&ticket.extendedCancelled)return null;
 const profile=ticket.profile;
 const breathe=()=>yieldMenuWork(()=>ticket.interactive||ticket.cancelled||extended&&ticket.extendedCancelled);
 await breathe();
 if(ticket.cancelled||extended&&ticket.extendedCancelled)return null;
 const f=new CityFlow(city,{...profile,tram:true,net:networkCopy(model.net),
   catchments:model.demand.catchments,sync:override.sync??false});
 if(extended)ticket.extendedFlow=f;else ticket.flow=f;
 await f.prepare(breathe);
 if(ticket.cancelled||extended&&ticket.extendedCancelled){f.cancelWarmHistory();return null;}
 f.bindBusOps(new BusDepotOperations(city,city.busDepots||city.depots||[],Vehicles,profile.timeScale),false);
 attachMarket(f,{scale:profile.timeScale,weather:profile.weather});
 await breathe();
 if(ticket.cancelled||extended&&ticket.extendedCancelled){f.cancelWarmHistory();return null;}
 // The cold path replays about the original 4 minutes of work (without its
 // fictitious finish-walking-at-opening shortcut). A longer exact history may
 // complete while the menu is idle, but it is never a loading prerequisite.
 const short=!extended&&override.sync===undefined&&override.maxSeconds===undefined;
 const work=historyWindow(f.demand,profile.target,override.maxSeconds??(short?240:1800),override.maxGroups??(short?600:1200));
 if(ticket.cutoffRequested&&!extended)f._warmCutoff=true;
 const success=await f.warmHistory(profile.target,work.seconds,x=>{
   if(!extended)ticket.progress=(x.now-x.start)/Math.max(1,x.target-x.start);
 },breathe);
 if(!success||ticket.cancelled||extended&&ticket.extendedCancelled)return null;
 f._detachWorker(); // release the history worker and any suspended road-index slice
 f.warm={...f.warm,groups:work.groups,extended};
 ticket.baseline=f;ticket.work=work;ticket.complete=true;ticket.progress=1;
  if(extended){
    // A completed expansion supersedes the short checkpoint. Both the
    // resolved promise and ticket.flow otherwise pin its entire old ledger.
    ticket.extendedComplete=true;ticket.flow=f;ticket.promise=Promise.resolve(f);
  }
 return f;
}
function extendTicket(city,state,ticket){
 if(ticket.interactive||ticket.cancelled||ticket.extendedComplete||ticket.extendedPromise||!ticket.complete)return;
 ticket.extendedCancelled=false;
 ticket.extendedPromise=buildTicket(city,state,ticket,{maxSeconds:1800,maxGroups:1200},true)
   .catch(e=>{console.warn('[历史客流扩展]',e);return null;})
   .finally(()=>{ticket.extendedPromise=null;ticket.extendedFlow=null;});
}
export function prewarmFlow(city,profile,override={}){
 const state=stateFor(city),key=keyOf(city,profile);
 if(state.ticket?.key===key&&!state.ticket.cancelled){
   const same=state.ticket;
   same.interactive=!!override.interactive;
   if(!same.interactive)extendTicket(city,state,same);
   return same;
 }
 if(state.ticket){
   state.ticket.cancelled=true;state.ticket.extendedCancelled=true;
   if(!state.ticket.complete)state.ticket.flow?.cancelWarmHistory();
   state.ticket.extendedFlow?.cancelWarmHistory();
 }
 const ticket={key,profile,cancelled:false,complete:false,progress:0,started:performance.now(),interactive:!!override.interactive};
 state.ticket=ticket;
 ticket.promise=buildTicket(city,state,ticket,override).then(f=>{
   if(f&&!override.sync&&override.maxSeconds===undefined)extendTicket(city,state,ticket);
   return f;
 }).catch(e=>{if(state.ticket===ticket)state.ticket=null;throw e;});
 ticket.promise.catch(()=>{});
 return ticket;
}
export async function takeWarmFlow(city,ticket){
 const begin=performance.now(),ready=!!ticket.baseline;
 ticket.interactive=true;
 // Match old loading behaviour on a slow phone. Do not wait for the
 // entire historical route workload after the scene's normal preparation.
 let timeout;
 if(!ready)timeout=setTimeout(()=>{ticket.cutoffRequested=true;if(ticket.flow)ticket.flow._warmCutoff=true;},3500);
 let first;
 try{first=ticket.baseline??await ticket.promise;}finally{if(timeout)clearTimeout(timeout);}
 if(!first||ticket.cancelled)throw Error('warm ticket replaced');
 // Only completed state is adopted. No transfer from a partially replayed
 // ledger into a world where physical doors or taxi orders could already act.
 if(!ticket.extendedComplete&&ticket.extendedPromise){
   ticket.extendedCancelled=true;ticket.extendedFlow?.cancelWarmHistory();
 }
 const baseline=ticket.baseline??first;
 const flow=cloneWarmLedger(baseline);
 flow.activateDeferredWarm();
 flow.warm={...flow.warm,groups:ticket.work.groups,waitMs:performance.now()-begin,cacheReady:ready};
 return installCityFlowSession(city,flow);
}
