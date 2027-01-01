import {compactChoice,compactSignal,compactDecisionKey} from './compact_bus_dispatch.js';
import {buildTramFlowNetworkData} from './flow_tram_network.js';
import { FlowEvents } from './flow_events.js';
// A trip ledger survives camera changes. Quantities travel with an OD cohort;
// passenger meshes, a timetable visit and a rendered vehicle are not three passengers.
import {createFlowNetwork,buildFlowNetworkDataSteps,hydrateFlowNetwork} from './flow_network.js';
import {createFlowDemand,buildFlowCatchmentsSteps} from './flow_demand.js';
import {pickFlowPath} from './flow_choice.js';
const DAY=86400, instances=new WeakMap();
let workerFactory;
export function installFlowWorker(factory){workerFactory=factory;}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const sum=(m,k,d)=>{const n=(m.get(k)||0)+d;if(n)m.set(k,n);else m.delete(k);};
const lower=(a,v)=>{let l=0,h=a.length;while(l<h){const m=(l+h)>>>1;if(a[m]<v)l=m+1;else h=m;}return l;};
const secDay=t=>Math.floor(t/DAY), hour=t=>Math.floor((t%DAY+DAY)%DAY/3600);
class Heap {
 constructor(){this.a=[];this.next=0;this.dead=0;}
 push(t,tag,d){if(!Number.isFinite(t))return;const e={t,tag,d,n:this.next++,queued:true},a=this.a;let i=a.length;a.push(e);while(i){const j=(i-1)>>1;if(!this.less(e,a[j]))break;a[i]=a[j];i=j;}a[i]=e;return e;}
 // Expiry of a passenger group that has already boarded can never act again.
 // Drop its payload immediately, and compact dead records amortized, preserving
 // the exact (time,serial) event ordering. Taxi/tram clock retiming may sort a.
 cancel(e){if(!e?.queued||e.d===null)return;e.d=null;this.dead++;if(this.dead>=256&&this.dead*2>=this.a.length)this.compact();}
 compact(){const a=this.a;let n=0;for(const e of a){if(e.tag==='expire'&&e.d===null)e.queued=false;else a[n++]=e;}a.length=n;this.dead=0;for(let i=(n>>1)-1;i>=0;i--){const e=a[i];let k=i;while(2*k+1<n){let j=2*k+1;if(j+1<n&&this.less(a[j+1],a[j]))j++;if(!this.less(a[j],e))break;a[k]=a[j];k=j;}a[k]=e;}}
 less(a,b){return a.t<b.t || (a.t===b.t&&a.n<b.n);}
 pop(){const a=this.a,x=a[0],v=a.pop();if(a.length){let i=0;while(2*i+1<a.length){let j=i*2+1;if(j+1<a.length&&this.less(a[j+1],a[j]))j++;if(!this.less(a[j],v))break;a[i]=a[j];i=j;}a[i]=v;}if(x){x.queued=false;if(x.tag==='expire'&&x.d===null)this.dead--;}return x;}
}
const emptyDay=()=>({boardings:0,waitSum:0,denied:0,deniedEvents:0,alighted:0,tripStarts:0,board:new Map(),stops:new Map(),dirs:new Map(),hours:new Array(24).fill(0),transfers:new Map(),completedTransfers:new Map(),ops:new Map()});
const emptyLive=()=>({generated:0,planning:0,walking:0,waiting:0,bus:0,metro:0,tram:0,completed:0,abandoned:0,reroutes:0,visits:0,extraDwellSec:0,physicalStops:0,physicalDwellSec:0});
const normStop=(s,mode='bus')=>s==null?null:typeof s==='string'&&s.includes(':')?s:mode+':'+s;
export class CityFlow {
 constructor(city,opts={}){this.city=city;this.opts=opts;this.net=opts.net||null;this.demand=opts.demand||null;this.ready=false;this.physicalMetro=false;this.physicalTram=false;this.now=null;this.target=null;this.q=new Map();this.queueCounts=new Map();this.byStop=new Map();this.runs=new Map();this.heap=new Heap();this._expiry=new WeakMap();this.live=emptyLive();this.daily=emptyDay();this.day=null;this.pending=new Map();this.receipts=[];this.receiptHead=0;this.fallback=[];this.walkingId=0;this.serial=0;this.batch=[];this.clockHint=null;this.workSeq=0;this.statsCache=null;this.aggregateLine=new Map();this.lastVisits=new Map();this.abandonReasons={access:0,noRoute:0,replanNoRoute:0,patience:0,withdrawal:0};this.planPerf={batches:0,routes:0,workerErrors:0,fallback:0,lateRoutes:0};}
 // Precompile the 100k existing lots after the menu appears; coalesce overlapping
 // requests and yield between batches rather than stall a driving frame.
 prepare(yieldWork){if(this.ready)return Promise.resolve(this);if(this.preparing)return this.preparing;
  const breathe=yieldWork??(()=>new Promise(r=>setTimeout(r,0)));
  const run=async(g)=>{let v;do{const deadline=performance.now()+4;do{v=g.next();}while(!v.done&&performance.now()<deadline);if(!v.done)await breathe();}while(!v.done);return v.value;};
  return this.preparing=(async()=>{await breathe();if(!this.net)this.net=hydrateFlowNetwork(await run(buildFlowNetworkDataSteps(this.city)));
   if(!this.demand){const catchments=this.opts.catchments??await run(buildFlowCatchmentsSteps(this.city,this.net));this.demand=createFlowDemand(this.city,this.net,{...this.opts,catchments});}
   // Start transit immediately. The optional taxi graph is not a prerequisite
   // for the historical ledger, including when its wall-clock cutoff is near.
   this._init();return this;})().finally(()=>{this.preparing=null;});
 }
 _init(){if(this.ready)return;this.net??=createFlowNetwork(this.city);this.demand??=createFlowDemand(this.city,this.net,this.opts);
  // Build land-use access on the unchanged bus/metro network first. Only
  // the journey planner can use the validated, directional island links.
  if(this.opts.tram && this.city.tramPedAccess?.length){
   const scale=clamp(this.opts.timeScale||4,1,4);
   if(!this.net.serviceById.has('tram:T1:1')){
    this.net=hydrateFlowNetwork(buildTramFlowNetworkData(this.city,scale,this.net));
   }else this.net.retimeTrams(scale,null);
   this.tramScale=scale;
   this.enablePhysicalTram();
  }
  this.ready=true;
  this.busLines=new Map();for(const s of this.net.services){const k=this._lineKey(s);if(!this.busLines.has(k))this.busLines.set(k,s.name||String(s.line));}
  if(!this._warmCancelled&&!this.opts.sync&&workerFactory&&typeof Worker!=='undefined'){
   try{
    const w=workerFactory(this.city,this.net);
    if(w){
     this.worker=w;
     w.onmessage=e=>{
      if(this.worker!==w)return;
      if(e.data.error){this._loseWorker();return;}
      if(e.data.hireId!==undefined){
       const preview=w.hirePreview;
       preview?.receive(e.data);
       // One optional slot per returned hint during the first operating minute.
       // No timer chain, no queue behind a real transit request, no extra
       // physics-step work. Reuse pump so off-frame time is fully accounted.
       if(preview?.trips?.length && !preview.request && this._hadReceiptFrame &&
          this.warm && this.now>this.warm.target && this.now<this.warm.target+60 &&
          !this._warmActive && !this._warmCancelled && this.now===this.target &&
          !this.pending.size && !this.batch.length && !this.fallback.length &&
          this.receiptHead===this.receipts.length && this.nextDemand>this.now &&
          !(this.heap.a[0]?.t<=this.now))this.pump(1);
       return;
      }
      const a=e.data.results;if(!a)return;
      // Only real route results enter this FIFO. Speculation never accepts
      // riders, advances the clock or displaces a waiting receipt.
      for(const row of a)this.receipts.push(row);
      // During scene assembly a queue of worker messages can outrun a
      // clamped timer. Use at most the existing one-pump budget per message.
      // No synchronous drain, and no extra slot after controls go live.
      if(this.loadingReceipts && !this._warmActive && !this._warmCancelled)this.pump();
      this._wake();
     };
     w.onerror=()=>{if(this.worker===w)this._loseWorker();};
    }
   }catch{this._loseWorker();}
  }
 }
 // Worker messages are FIFO. Jobs issued before the change retain their
 // request epoch; new jobs see the same service clocks as the main thread.
 setTramScale(scale,network){
  if(!this.physicalTram||this.tramScale===scale)return;
  this.retimeHandoffs(scale);
  const change=network?.passengers?.projection()??null;
  this._flush();
  this.net.retimeTrams(scale,change);
  this.tramScale=this.opts.timeScale=scale;
  if(this.worker)try{this.worker.postMessage({tramScale:scale,change});}catch{this._loseWorker()}
 }
  setEventDay(eventDay = 'auto') {
    if ((this.opts.eventDay ?? 'auto') !== eventDay) {
      this.opts.eventDay = eventDay;
      if (this.demand?.catchments) {
        this.demand = createFlowDemand(this.city, this.net, {
          ...this.opts,
          catchments: this.demand.catchments,
        });
      }
    }
  }
 setDemandScale(value){if(!Number.isFinite(Number(value)))return;const scale=clamp(Number(value),0,3);if((this.opts.scale??1)===scale)return;this.opts.scale=scale;if(this.demand?.catchments)this.demand=createFlowDemand(this.city,this.net,{...this.opts,catchments:this.demand.catchments});}
 // A slow worker must not cause commuters to miss buses in the simulated past.
 // Hold the logical event queue at the request epoch; leave rendering/loading free.
 _wake(){
  const available=this.receiptHead<this.receipts.length||!this.worker&&this.fallback.length;
  // A quote may exhaust the slice exactly as the last deferred route
  // arrives. Age-adjusted walks can be due right now, before the first tick.
  const due=this.warm?.deferredSeconds>0 && this.now===this.warm.target &&
    this.target===this.now && this.heap.a[0]?.t<=this.now;
  if(this._warmActive||this._warmCancelled||this.wakeQueued||this.opts.sync||this.now==null||
     !available&&(this.pending.size||this.target<=this.now&&!due))return;
  this.wakeQueued=true;setTimeout(()=>{this.wakeQueued=false;if(this._warmCancelled)return;this.pump();this._wake();},0);
 }
 _disablePreview(preview,error){
  preview.close();
  if(this.worker?.hirePreview===preview)this.worker.hirePreview=null;
  console.warn('[出租车预计算] 使用即时寻路',error);
 }
 _detachWorker(){
  const w=this.worker;this.worker=null;
  if(w){w.onmessage=w.onerror=null;w.hirePreview?.close();w.terminate();}
 }
 _loseWorker(){this._detachWorker();this.planPerf.workerErrors++;for(const [id] of this.pending)this.fallback.push(id);this._wake();}
 _lineKey(s){return s.mode+':'+s.line;}
 _queueKey(stop,svc){return stop+'!'+svc;}
 _schedule(t,tag,d){return this.heap.push(t,tag,d);}
 _start(t){this._init();this.sampledSince=t;this.now=t;this.target=t;this.day=secDay(t);this.nextDemand=t;this.hire?.start(t);this._seedCompactChoices(t);
   for(const s of this.net.services){if(s.mode==='tram'&&this.physicalTram&&!this._warmActive)continue;if(!s.departures?.length||!s.stops?.length)continue;
    const dur=s.arrivals?.at(-1)||0;for(let day=secDay(t)-1;day<=secDay(t);day++){const base=day*DAY,ds=s.departures;
      for(let i=lower(ds,t-base-dur-1);i<ds.length&&ds[i]+base<t;i++){const dep=base+ds[i];const ix=lower(s.arrivals,t-dep);if(ix<s.stops.length)this._startService(s,dep,ix,dep+s.arrivals[ix]);}}
    this._nextDeparture(s,t);
   }
   if(this.demand.dayKind && this.opts.dailyTrips!==0){this.events=new FlowEvents(this.demand);this.events.sample(this.demand,t);
     // 从白天中途进入时，恢复刚开始步行去站台的一批出行。只在首次启动取样一次。
     // 仅使用当天已生成的真实起讫点，不在首站或车厢中直接填充乘客。
     if(!this._warmActive && this.demand.catchments && t%DAY>=6*3600 && t%DAY<23.5*3600){
       this.demand.step(t-240,t,o=>this.add({...o,initialWalk:t-o.departSec}));
       this._flush();
     }
   }
 }
 _nextDeparture(s,t){let best=Infinity;const d=secDay(t);for(let j=d-1;j<=d+1;j++){const base=DAY*j,i=lower(s.departures,t-base);if(i<s.departures.length)best=Math.min(best,base+s.departures[i]);}if(Number.isFinite(best))this._schedule(best,'departure',s);}
 bindBusOps(ops,physical=true){if(!ops?.byKey||this.busOps===ops&&this._compactPhysical===physical)return;
  this.busOps=ops;this._compactPhysical=physical;
  if(physical)for(const [key,value] of this.compactChoices||[]){const [day,slot]=key.split('@');ops.setCompactChoice?.(slot,+day,value);}
  if(this.now!=null&&!this.compactSeeded)this._seedCompactChoices(this.now);
  for(const r of this.runs.values())if(!r.physical&&r.mode==='bus'&&r.departure!=null){const v=this._fleet(this.net.serviceById.get(r.service),r.departure);if(v){
   // Late binding is never allowed to overbook an existing manifest; the
   // same warm choices should already make both capacities identical.
   if(v.maxPassengers>=r.load){r.cap=v.maxPassengers;r.seats=v.seats;r.fleetId=v.fleetId;r.doors=v.doors;}
  }}
 }
 _seedCompactChoices(t){
  const ops=this.busOps;if(this.compactSeeded||!ops?.compactSlots?.length)return;
  this.compactSeeded=true;this.compactChoices??=new Map();
  const day=secDay(t);
  for(const slot of ops.compactSlots){
   let j=day;
   if(j*DAY+slot.at<t){
    // A new session hasn't materialized any physical vehicles yet. Restore
    // a previously planned off-peak duty from the historical upper bound.
    if(t<j*DAY+slot.endAt)this._selectCompact(slot,j,true);
    j++;
   }
   this._schedule(j*DAY+slot.at,'compact-choice',{slot:slot.id,day:j});
  }
 }
 _selectCompact(slot,day,bootstrap=false){
  const ops=this.busOps,key=compactDecisionKey(slot,day);
  this.compactChoices??=new Map();if(this.compactChoices.has(key))return;
  // A slow route worker must not change a bus that the physical simulation
  // has already dispatched. At the cutoff an undecided slot uses its original
  // larger vehicle; the virtual ledger makes the same decision.
  const tooLate=!bootstrap&&!this._warmActive&&!this.opts.sync&&this.target>=day*DAY+slot.earliest-20;
  const busy=v=>this._compactPhysical&&ops.compactLive?.has(v?.fleetId);
  const use=!tooLate&&compactChoice(this,slot,day,{bootstrap,smallAvailable:!!slot.v&&!busy(slot.v),midAvailable:!!slot.v8&&!busy(slot.v8)});
  this.compactChoices.set(key,use);
  if(this._compactPhysical)ops.setCompactChoice(slot.id,day,use);
  for(const k of this.compactChoices.keys())if(+k.split('@')[0]<day-1){this.compactChoices.delete(k);ops.compactSelections?.delete(k);}
 }
 _compactEvent(e){
  const slot=this.busOps?.compactSlotById?.get(e.slot);if(!slot)return;
  this._selectCompact(slot,e.day);
  this._schedule((e.day+1)*DAY+slot.at,'compact-choice',{slot:e.slot,day:e.day+1});
 }
 _fleet(s,departure){const ops=this.busOps;if(!ops||s?.mode!=='bus')return null;const p=ops.byKey.get(+s.line*2+Number(s.dir<0));if(!p)return null;
  for(let j=secDay(departure);j>=secDay(departure)-1;j--){const t=departure-j*DAY,i=lower(p.table,t);if(p.table[i]!==t)continue;
   const b=p.blocks[i],v=ops.vehicleForTrip?.(p,j,i,this.compactChoices)||ops.overrides?.get(p.key+':'+(j*p.table.length+i))||b?.plan?.assignment?.[b.index];const spec=v&&ops.factory?.BUS_TYPES?.[v.typeKey];if(spec)return{maxPassengers:spec.maxPassengers,seats:spec.seats,fleetId:v.fleetId,doors:spec.exactEnvelope?spec.doors:undefined};}return null;}
 _startService(s,dep,ix,t){if(!this._warmActive&&((s.mode==='metro'&&this.physicalMetro)||(s.mode==='tram'&&this.physicalTram)))return;const id=s.id+'@'+dep;
  if(this.runs.has(id))return;const v=this._fleet(s,dep);const r=this._run(id,s,{capacity:v?.maxPassengers,seats:v?.seats});r.fleetId=v?.fleetId;r.doors=v?.doors;r.departure=dep;r.index=ix-1;this._schedule(t,'remote',{r,ix,gen:r.gen});}
 _run(id,s,o){let r=this.runs.get(id);if(!r){r={id,service:s.id,line:s.line,name:s.name,mode:s.mode,dir:s.dir,cap:o.capacity||s.capacity||(s.mode==='metro'?1000:72),seats:o.seats??s.seats??(s.mode==='metro'?250:25),load:0,loads:new Map(),index:-1,gen:0,seen:new Map(),physical:false};this.runs.set(id,r);}return r;}
 _byNow(t){let a=Number(t);if(!Number.isFinite(a))return this.now??0;if(this.now!=null&&a>=0&&a<DAY){let b=Math.floor(this.now/DAY)*DAY+a;if(b<this.now-DAY/2)b+=DAY;else if(b>this.now+DAY/2)b-=DAY;a=b;}return a;}
 syncClock(t,dt=0){if(!Number.isFinite(t))return this.now??0;const v=this._byNow(t);if(this.clockHint==null||Math.abs(v-this.clockHint)>0.0001){this.clockHint=v;this.advanceTo(Math.max(this.target??v,v));}else if(dt>0)this.advanceTo((this.target??v)+dt);return this.now;}
 advanceTo(raw){if(!Number.isFinite(raw))return this.now;const t=this._byNow(raw);if(this.now==null)this._start(t);this.target=Math.max(this.target,t);if(!this.opts.sync)this.pump();else this._drain(this.target,Infinity);return this.now;}
 // Only async route work shares a presentation budget. Timetable events,
 // physical doors, warm-up and standalone pumps retain their own clocks.
  beginReceiptFrame(){
   // The deferred launch batch may still contain hundreds of groups. It must
   // drain at the original per-tick rate. Also release the shared cap when
   // behind by two full six-tick frames, until the ledger catches up.
   const opening=this.warm?.deferredSeconds>0 && this.now<=this.warm.target;
   const late=this.target-this.now>=.2*(this.opts.timeScale||1);
   this._receiptLeft=opening||late?null:(this.opts.frameBudget??1.7);
   // Keep the first active frame free for first dispatch. Even in catch-up
   // frames only one spare slot may be used across all six substeps.
   this._previewSlot=!!this._hadReceiptFrame && !opening && !late;
  }
 endReceiptFrame(){this._receiptLeft=null;this._previewSlot=null;}
 pump(budget=this.opts.frameBudget??1.7){
  if(this.now==null||this._warmCancelled)return;
  // An initial draw can open and close a frame without any physics ticks.
  // Only a pump inside a frame counts; the slot stays closed until the next.
  if(this._previewSlot!=null)this._hadReceiptFrame=true;
  const receipts=this.receiptHead<this.receipts.length;
  if(!receipts&&this.worker&&this.pending.size){this._flush();return;}
  const shared=this._receiptLeft!=null;
  const start=performance.now(),deadline=start+budget;
  if(receipts){
   if(shared&&this._receiptLeft<=0){this._flush();this._wake();return;}
   this._applyReceipts(shared?Math.min(deadline,start+this._receiptLeft):deadline);
   if(shared)this._receiptLeft-=performance.now()-start;
   if(this.receiptHead<this.receipts.length){this._flush();this._wake();return;}
  }
  // A pending request fences the event heap at its original request epoch.
  // Never start another expensive quote on the next substep after an overrun.
  this._drain(this.target,deadline);
  if(this.worker){
   this._flush();
   // Only spend unused time after real work. A standalone pump has its own
   // deadline; a multi-step frame shares both a single slot and the budget.
   const preview=this.worker?.hirePreview;
   if(preview && this._previewSlot!==false && !receipts && !this._warmActive &&
      !this.pending.size && this.now>=this.target && (!shared || this._receiptLeft>0)){
    const t=performance.now(),until=shared?Math.min(deadline,t+this._receiptLeft):deadline;
    if(t<until){
     if(shared)this._previewSlot=false;
     try{preview.step(this,until);}
     catch(error){this._disablePreview(preview,error);}
     if(shared)this._receiptLeft-=performance.now()-t;
    }
   }
  }else if(this.fallback.length){
   const t=performance.now();
   this._fallback(shared?Math.min(deadline,t+this._receiptLeft):deadline);
   if(shared){this._receiptLeft-=performance.now()-t;if(this.fallback.length)this._wake();}
  }
 }
 _applyReceipts(until){
  while(this.receiptHead<this.receipts.length&&performance.now()<until){
   const [id,path]=this.receipts[this.receiptHead++],g=this.pending.get(id);
   if(g){this.pending.delete(id);this._accept(g,path);}
  }
  if(this.receiptHead===this.receipts.length){this.receipts.length=0;this.receiptHead=0;}
 }
 _drain(to,deadline){
  let iterations=0;while(this.now<=to){
   if(!this.opts.sync&&this.pending.size){this._flush();break;}
   if((iterations++&7)===0&&performance.now()>deadline)break;
   const e=this.heap.a[0], next=Math.min(this.nextDemand,e?.t??Infinity);
   if(next>to){
    this.now=to;
    if(secDay(to)!==this.day){this.day=secDay(to);this.daily=emptyDay();}
    break;
   }this.now=Math.max(this.now,next);
   const day=secDay(this.now);if(day!==this.day){this.day=day;this.daily=emptyDay();}
   if(this.nextDemand<=next){const end=this.nextDemand;this.nextDemand=end+15;
    if(this.lastDemand!=null)this.demand.step(this.lastDemand,end,g=>this.add(g));if(this.lastDemand!=null)this.events?.sample(this.demand,end);this.lastDemand=end;this._flush();continue;}
   this.heap.pop();switch(e.tag){
    case 'compact-choice':this._compactEvent(e.d);break;
    case 'departure':this._startService(e.d,e.t,0,e.t);this._nextDeparture(e.d,e.t+0.01);break;
    case 'remote':this._remote(e.d);break;
    case 'hire':this.hire.process(e.d);break;
    case 'physical-tram':this._physicalTramEvent(e.d);break;
    case 'walk':this._arriveWalk(e.d);break;
    case 'egress':this.live.walking-=e.d.n;this.live.completed+=e.d.n;e.d.state='done';break;
    case 'expire':if(e.d&&e.d.g.state==='wait'&&e.d.g.n>0&&e.d.g.token===e.d.token)this._expire(e.d.g);break;
   }
  }
 }
 _remote({r,ix,gen}){if(r.gen!==gen||r.physical||!this.runs.has(r.id))return;const s=this.net.serviceById.get(r.service);if(!s||!this._warmActive&&s.mode==='tram'&&this.physicalTram)return;
   if(!this.q.has(this._queueKey(s.stops[ix],s.id))&&!r.load){r.index=ix;const b=this._opsBucket(s);b.calls++;b.capSum+=r.cap;this.live.visits++;
  const k=this._queueKey(s.stops[ix],s.id),prev=this.lastVisits.get(k);if(prev!=null&&this.now>prev){b.headSec+=this.now-prev;b.headSamples++;}this.lastVisits.set(k,this.now);}
   else {this._exchange(r,s,{stop:s.stops[ix],stopIndex:ix,now:this.now,terminal:ix===s.stops.length-1,doors:r.doors},false);}
   if(ix+1<s.stops.length){const base=Math.max(6,s.travelSec?.[ix]??(s.arrivals[ix+1]-s.arrivals[ix]));const extra=Math.max(0,(r.lastDwell||0)-(s.mode==='metro'?22:10))*(this.opts.timeScale??4);
    r.lastDwell=0;this._schedule(this.now+base+extra,'remote',{r,ix:ix+1,gen});}
   else{this._retire(r,s.stops[ix]);}
 }
 add(o){const n=Math.floor(o.count);if(n<=0||!Number.isFinite(n))return;
  const g={id:++this.serial,demandId:o.demandId,n,from:o.from,to:o.to,at:o.from,born:o.departSec??this.now,plannedAt:this.now,purpose:o.purpose,profile:o.profile||{},orig:o.originZone??o.from,dest:o.destinationZone??o.to,attempt:0,legs:null,leg:0,token:0,deniedDay:-Infinity};
  this.live.generated+=n;this.daily.tripStarts+=n;
  g.initialWalk=o.initialWalk||0;g.access=o.accessM||0;g.egress=o.egressM||0;g.accessChoices=o.accessChoices;g.egressChoices=o.egressChoices;
  if(o.direct){this.live.planning+=n;this._accept(g,{from:g.from,to:g.to,access:0,egress:15,legs:[o.direct]});}
  else this._request(g);}
 _job(g){return {initialWalk:g.initialWalk||0,from:g.at,to:g.to,profile:g.profile,access:g.access,egress:g.egress,accessChoices:g.accessChoices,egressChoices:g.egressChoices};}
 _request(g,avoid){g.state='plan';this.live.planning+=g.n;g.plannedAt=this.now;this.planPerf.routes++;
  if(this.opts.sync){this._accept(g,pickFlowPath(this.net,this._job(g),this.now,this._crowd(),avoid));return;}
  const id=++this.workSeq;g.avoid=avoid;this.pending.set(id,g);if(this.worker)this.batch.push([id,this._job(g),avoid]);else this.fallback.push(id);}
 _crowd(){if(this.crowdAt!=null&&this.now-this.crowdAt<30)return this.crowd;const c={};for(const [k,a] of this.aggregateLine)c[k]=a;this.crowdAt=this.now;return this.crowd=c;}
 _flush(){if(this.worker&&this.batch.length){const jobs=this.batch.splice(0);try{this.worker.postMessage({jobs,now:this.now,crowding:this._crowd()});this.planPerf.batches++;}catch{this._loseWorker();}}}
 _fallback(until){if(this.worker){this._flush();return;}let n=0;while(n<this.fallback.length&&performance.now()<until){const id=this.fallback[n++],g=this.pending.get(id);if(!g)continue;this.pending.delete(id);this.planPerf.fallback++;this._accept(g,pickFlowPath(this.net,this._job(g),this.now,this._crowd(),g.avoid));}if(n)this.fallback.splice(0,n);}
 _accept(g,result){this.live.planning-=g.n;const legs=result?.legs;
  if(this.hire&&!this.hire.offer(g,result))return;
  g.accessChoices=null;g.egressChoices=null;
  if(result?.walkOnly){g.state='walk';this.live.walking+=g.n;this._schedule(Math.max(this.now,g.born)+Math.max(0,(result.access+result.egress)/1.3-(g.initialWalk||0)),'egress',g);return;}
  if(!legs?.length){this.abandonReasons[result?.why==='access'?'access':g.attempt?'replanNoRoute':'noRoute']+=g.n;g.state='abandon';this.live.abandoned+=g.n;return;}
  g.at=result.from;g.to=result.to;g.access=result.access;g.egress=result.egress;
  if(this.now-g.plannedAt>30)this.planPerf.lateRoutes+=g.n;
  g.legs=legs;g.leg=0;this._walk(g);}
 _walk(g){const leg=g.legs[g.leg];g.state='walk';g.at=leg.from;this.live.walking+=g.n;
  this._schedule(Math.max(this.now,g.born)+Math.max(0,(leg.walkSec||0)+(g.access||0)/1.3-(g.initialWalk||0)),'walk',g);g.initialWalk=0;g.access=0;}
 _arriveWalk(g){this.live.walking-=g.n;const l=g.legs[g.leg];g.state='wait';g.since=this.now;g.token++;g.key=this._queueKey(l.from,l.service);
  let q=this.q.get(g.key);if(!q)this.q.set(g.key,q=new Set());q.add(g);sum(this.queueCounts,g.key,g.n);sum(this.byStop,l.from,g.n);this.live.waiting+=g.n;
  this._expiry.set(g,this._schedule(this.now+(g.profile.maxWaitSec||1800),'expire',{g,token:g.token}));}
 _dequeue(g,n){sum(this.queueCounts,g.key,-n);sum(this.byStop,g.at,-n);this.live.waiting-=n;
  if(n===g.n){const q=this.q.get(g.key);q?.delete(g);if(q&&!q.size)this.q.delete(g.key);this.heap.cancel(this._expiry.get(g));this._expiry.delete(g);g.token++;}}
 _expire(g){this._dequeue(g,g.n);if(g.at===g.to){g.state='done';this.live.completed+=g.n;return;}
  if(g.attempt++<1){this.live.reroutes+=g.n;this._request(g,g.legs[g.leg].service);this._flush();}else{this.abandonReasons.patience+=g.n;g.state='abandon';this.live.abandoned+=g.n;}}
 waiting(stop,svc){const k=normStop(stop);return !svc?(this.byStop.get(k)||0):(this.queueCounts.get(this._queueKey(k,svc))||0);}
 waitingByLine(stop,line){return this.waiting(stop,'bus:'+line+':1')+this.waiting(stop,'bus:'+line+':-1');}
 _service(o){if(!this.net)return;return this.net.serviceById.get(o.service??(o.mode==='metro'?'metro:'+o.line+':'+(o.dir===-1?-1:1)+':'+(o.express?'express':'local'):'bus:'+o.line+':'+(o.dir===-1?-1:1)));}
 _view(r){if(!r)return {vehicle:null,onboard:0,seated:0,standing:0,destinations:[]};return {vehicle:r.id,onboard:r.load,seated:Math.min(r.seats,r.load),standing:Math.max(0,r.load-r.seats),destinations:[...r.loads].map(([stop,a])=>({stop,count:a.reduce((s,g)=>s+g.n,0)}))};}
 claimVehicle(o){if(this.now==null&&Number.isFinite(o.now))this.advanceTo(o.now);else this._init();const s=this._service(o);if(!s||o.vehicle==null)return this._view();const r=this._run(String(o.vehicle),s,o);if(r.service!==s.id){const former=this.net.serviceById.get(r.service);const at=normStop(o.stop,s.mode)||former?.stops[Math.max(0,r.index)]||s.stops[0];for(const a of r.loads.values())for(const g of a){this.live[r.mode]-=g.n;this._rerouteFrom(g,at);}r.load=0;r.loads.clear();Object.assign(r,{service:s.id,line:s.line,name:s.name,mode:s.mode,dir:s.dir,index:-1});}if(!r.physical){r.physical=true;r.gen++;}if(Number.isFinite(o.capacity))r.cap=o.capacity;if(Number.isFinite(o.seats))r.seats=o.seats;if(o.doors===1)r.doors=1;
  if(r.index<0 && Number.isInteger(o.stopIndex)&&o.stopIndex>0)r.index=Math.min(s.stops.length-1,o.stopIndex-1);if(o.departure!=null)r.departure=o.departure;return this._view(r);}
 stopCall(o){if(this.now==null)this.advanceTo(o.now??0);const s=this._service(o);if(!s||o.vehicle==null)return {...this._view(),boarded:0,alighted:0,denied:0,waiting:0,dwell:0};
  this.claimVehicle(o);const r=this.runs.get(String(o.vehicle));const e=o.eventId==null?null:String(o.eventId)+'/'+(o.phase||'both');
  if(e&&r.seen.has(e))return {...this._view(r),boarded:0,alighted:0,denied:0,dwell:0,waiting:this.waiting(o.stop,s.id),duplicate:true};
  if(e){r.seen.set(e,true);if(r.seen.size>96)r.seen.delete(r.seen.keys().next().value);}return this._exchange(r,s,o,true);}
 _exchange(r,s,o,view){const stop=normStop(o.stop,s.mode);const ix=o.stopIndex??s.stops.indexOf(stop);r.index=ix;
  const boardOk=o.boardAllowed!==false&&o.phase!=='alight'&&!o.terminal,alightOk=o.alightAllowed!==false&&o.phase!=='board';let a=0,b=0,d=0;
  if(alightOk){const targets=o.terminal?[...r.loads.keys()]:[...r.loads.keys()].filter(id=>id===stop || (ix>=0 && r.loads.get(id).every(g=>g.legs[g.leg].alightIndex<ix)));let limit=o.alightLimit??Infinity;
   for(const id of targets){const ls=r.loads.get(id);if(!ls)continue;
    while(ls.length&&limit>0){let g=ls[0];const n=Math.min(limit,g.n);if(n===g.n)ls.shift();else{g.n-=n;g={...g,n};}limit-=n;a+=n;r.load-=n;this.live[s.mode]-=n;g.lastMode=s.mode;
     if(id!==stop){this._rerouteFrom(g,stop);}else if(++g.leg<g.legs.length){sum(this.daily.transfers,s.mode+'→'+(this.net.serviceById.get(g.legs[g.leg].service)?.mode??'?'),n);this._walk(g);}
     else {if(this.hire&&g.egress>=380&&!this.hire.offer(g,null,stop))continue;g.state='walk';this.live.walking+=g.n;this._schedule(this.now+(g.egress||0)/1.3+(g.legs.at(-1)?.egressSec||0),'egress',g);}
    }if(!ls.length)r.loads.delete(id);}}
  const key=this._queueKey(stop,s.id),q=this.q.get(key),usable=Math.max(0,r.cap-(o.reserved||0)),alimit=o.boardLimit??Infinity;
  if(boardOk&&q){for(const g of q){const l=g.legs[g.leg];if(l.boardIndex!=null&&ix>=0&&l.boardIndex!==ix)continue;
    const n=Math.min(g.n,usable-r.load,alimit-b);if(n<=0)break;
    this._dequeue(g,n);let rider=g;if(n<g.n){g.n-=n;rider={...g,n};}
    if(rider.lastMode)sum(this.daily.completedTransfers,rider.lastMode+'→'+s.mode,n);rider.lastMode=null;rider.state='on';let ls=r.loads.get(l.to);if(!ls)r.loads.set(l.to,ls=[]);ls.push(rider);r.load+=n;this.live[s.mode]+=n;b+=n;
    this.daily.waitSum+=Math.max(0,this.now-g.since)*n;}
   if(o.countDenied!==false && r.load>=usable){for(const g of q){if(g.legs[g.leg].boardIndex!=null&&ix>=0&&g.legs[g.leg].boardIndex!==ix)continue;
     this.daily.deniedEvents+=g.n;if(g.deniedDay!==this.day){g.deniedDay=this.day;d+=g.n;}}}}
  const base=s.mode==='metro'?20:5,doors=Math.max(1,o.doors|| (s.mode==='metro'?18:2)),dwell=base+(s.mode==='metro'?1.35:1.6)*Math.max(a/doors,b/Math.max(1,doors-(s.mode==='bus'?1:0)))+Math.min(6,Math.max(0,r.load/Math.max(1,r.cap)-.8)*20);
  r.lastDwell=dwell;const newVisit=!o.continuation&&(!view||!o.visitId||r.visitId!==o.visitId);
  const bucket=this._opsBucket(s);
  if(newVisit){this.live.visits++;r.visitId=o.visitId;bucket.calls++;bucket.paxSum+=r.load;bucket.capSum+=r.cap;
   bucket.peakLoad=Math.max(bucket.peakLoad,r.load/Math.max(1,r.cap));const prev=this.lastVisits.get(key);
   if(prev!=null&&this.now>prev){const head=this.now-prev;bucket.headSec+=head;bucket.headSamples++;}this.lastVisits.set(key,this.now);}
  // 同一站的逐人交换只更新初次登记的样本，不增加停站次数。
  // 保留每个比例的计数，让下客也能撤回暂时的峰值。
  if (view && o.visitId && !o.continuation) {
    if (newVisit) r.sample={bucket,load:r.load,day:this.day};
    const sample=r.sample;
    if (sample && sample.day===this.day) {
      const stats=sample.bucket, cap=Math.max(1,r.cap);
      const counts=this._loadCounts??=new WeakMap();
      let hist=counts.get(stats);
      if (!hist) {hist=new Map(); counts.set(stats,hist);}
      if (!newVisit) {
        sum(hist,sample.load/cap,-1);
        stats.paxSum+=r.load-sample.load;
        sample.load=r.load;
      }
      sum(hist,r.load/cap,1);
      stats.peakLoad=Math.max(...hist.keys());
    }
  }
  if(!view){this.live.extraDwellSec+=dwell-base;bucket.remoteDwellSec+=dwell;}bucket.denied+=d;
  if(s.mode==='bus')compactSignal(this,s.id,r.load,d,false,r.load>=r.cap);
  if(a||b){this.daily.boardings+=b;this.daily.alighted+=a;const k=this._lineKey(s);sum(this.daily.board,k,b);sum(this.daily.stops,stop,b);sum(this.daily.dirs,[k,s.dir,hour(this.now)].join('/'),b);this.daily.hours[hour(this.now)]+=b;this.aggregateLine.set(s.id,.9*(this.aggregateLine.get(s.id)||0)+.1*r.load/Math.max(1,r.cap));}
  this.daily.denied+=d;return view?{...this._view(r),boarded:b,alighted:a,denied:d,waiting:this.waiting(stop,s.id),dwell}:null;}
 _opsBucket(s){const k=this._lineKey(s)+'/'+s.dir+'/'+hour(this.now);let b=this.daily.ops.get(k);
  if(!b)this.daily.ops.set(k,b={calls:0,paxSum:0,capSum:0,peakLoad:0,denied:0,headSec:0,headSamples:0,remoteDwellSec:0,physicalDwellSec:0,physicalStops:0});return b;}
 recordDwell(o){const r=this.runs.get(String(o.vehicle)),s=this.net?.serviceById.get(o.service??r?.service);
  if(!r||!s||!o.visitId||!Number.isFinite(o.seconds)||o.seconds<0||r.lastDwellVisit===o.visitId)return false;
  r.lastDwellVisit=o.visitId;const b=this._opsBucket(s);b.physicalDwellSec+=o.seconds;b.physicalStops++;this.live.physicalStops++;this.live.physicalDwellSec+=o.seconds;
  this.live.extraDwellSec+=Math.max(0,o.seconds-(o.base??(s.mode==='metro'?20:5)));return true;}
 _rerouteFrom(g,stop){g.at=stop;g.attempt++;if(g.at===g.to){this.live.completed+=g.n;g.state='done';}else if(g.attempt<=2){this.live.reroutes+=g.n;this._request(g);}else{this.abandonReasons.withdrawal+=g.n;g.state='abandon';this.live.abandoned+=g.n;}}
 _retire(r,stop){if(r.mode==='bus'&&r.departure!=null){const svc=this.net.serviceById.get(r.service);if(r.index===svc?.stops.length-1&&stop===svc.stops.at(-1))compactSignal(this,r.service,r.load,false,true);}for(const a of r.loads.values())for(const g of a){this.live[r.mode]-=g.n;this._rerouteFrom(g,stop);}r.loads.clear();r.load=0;r.gen++;this.runs.delete(r.id);}
 withdraw(vehicle,stop,now){const r=this.runs.get(String(vehicle));if(r)this._retire(r,normStop(stop,r.mode)??this.net.serviceById.get(r.service)?.stops[Math.max(0,r.index)]);this._flush();}
 // Only the first remote arrival following an observed bus is in physical
 // seconds. Keep published departures, existing manifests and all other
 // events unchanged, including events invalidated by an intervening claim.
 retimeHandoffs(scale){
  if(!Number.isFinite(scale)||scale<1||scale>4||this.now==null)return;
  this.hire?.retime(scale);
  let changed=false;
  for(const e of this.heap.a){
   if(e.tag!=='remote'||!e.d.handoffScale||e.d.handoffScale===scale)continue;
   const {r,gen,handoffScale}=e.d;
   if(r.gen!==gen||r.physical||this.runs.get(r.id)!==r)continue;
   const start=Math.max(this.now,e.d.releasedAt);
   e.t=start+Math.max(0,e.t-start)*scale/handoffScale;
   e.d.handoffScale=scale;changed=true;
  }
  if(changed)this.heap.a.sort((a,b)=>a.t-b.t||a.n-b.n);
 }
 releaseVehicle(o){const r=this.runs.get(String(o.vehicle));if(!r)return;const s=this.net.serviceById.get(r.service),ix=clamp(o.resumeHere&&Number.isInteger(o.nextStopIndex)?o.nextStopIndex:Math.max(r.index+1,Number.isInteger(o.nextStopIndex)?o.nextStopIndex:0),0,s.stops.length);
  if(o.terminated||ix>=s.stops.length){this.withdraw(r.id,o.stop??s.stops[Math.max(0,r.index)],o.now);return;}
  r.physical=false;r.gen++;
  const releasedAt=Math.max(this.now,this._byNow(o.now??this.now));
  if(s.mode==='bus'&&!o.resumeHere&&ix>0&&ix===o.nextStopIndex&&
     Number.isFinite(o.remainingSeconds)&&o.remainingSeconds>0){
   const handoffScale=clamp(o.timeScale||this.opts.timeScale||4,1,4);
   this._schedule(releasedAt+o.remainingSeconds*handoffScale,'remote',{r,ix,gen:r.gen,releasedAt,handoffScale});
   return;
  }
  this._schedule(Math.max(ix===0?r.departure??0:0,releasedAt+(o.resumeHere?1:Math.max(1,s.travelSec[Math.max(0,ix-1)]||1))),'remote',{r,ix,gen:r.gen});}
 // Ownership must be installed before the demand clock starts.
 enablePhysicalTram(owner){
  if(owner&&this.tramOwner&&owner!==this.tramOwner)throw Error('duplicate T1 operating owner');
  if(owner)this.tramOwner=owner;
  if(this.physicalTram)return;
  if(this.now!=null||[...this.runs.values()].some(r=>r.mode==='tram'))throw Error('tram ledger must be bound before first operating tick');
  this.physicalTram=true;
 }
 queuePhysicalTram(t,kind,call,done){
  if(!this.physicalTram||!Number.isFinite(t)||(this.now!=null&&t<this.now-.00001))throw Error('tram event requires a bound monotonic operating ledger');
  const s=this.net?.serviceById.get(call.service);
  if(!s||s.mode!=='tram'||!Number.isFinite(call.departure)||call.vehicle!==s.id+'@'+call.departure)throw Error('invalid scheduled tram identity');
  if(!['claim','open','finish'].includes(kind))throw Error('invalid physical tram event');
  this._schedule(Math.max(t,this.now??t),'physical-tram',{kind,call:{...call,now:t},done});
 }
 _physicalTramEvent({kind,call,done}){
  let result;
  if(kind==='claim')result=this.claimVehicle(call);
  else if(kind==='open')result=this.stopCall(call);
  else {this.withdraw(call.vehicle,call.stop,this.now);result=this._view();}
  done?.(result);
 }
 setPhysicalMetro(on){if(this.physicalMetro===!!on)return;this.physicalMetro=!!on;if(on&&!this._metroWarmOpen){for(const r of [...this.runs.values()])if(r.mode==='metro'&&!r.physical)this.withdraw(r.id,null,this.now);}}
 // Before scene simulation, replay the same historical OD/door/timetable/taxi
 // ledger, not a separate set of queue counts. All history tasks yield to UI.
 async warmHistory(target,seconds,onProgress=()=>{},yieldWork=()=>new Promise(resolve=>setTimeout(resolve,0))) {
  if(this.now!=null)throw Error('history only for a fresh operating session');
  this._warmActive=true;
  const start=target-seconds,stamp=performance.now();
  try{
   this._start(start);this.target=target;
   let deferred=null;
   while(!this._warmCancelled){
    // A cold launch has a bounded extra wait. Complete the currently issued
    // batch, then advance only already-known riders and actual schedules.
    // The not-yet-issued OD interval stays whole and is planned age-aware at
    // the opening clock (the same existing fallback as a cold start).
    if(this._warmCutoff&&!deferred&&!this.pending.size){
      const from=this.lastDemand??start;
      if(from<target){deferred={from,to:target};this.nextDemand=target+15;this.lastDemand=target;}
    }
    this.pump(4);
    if(this.now>=target&&!this.pending.size&&this.nextDemand>target&&!(this.heap.a[0]?.t<=target))break;
    onProgress({start,now:this.now,target});
    const wait=yieldWork();
    // Reuse only an existing wait for a dispatched transit batch. No extra
    // yields or work before the first request, after cutoff or with replies
    // ready. A history worker never receives the optional road graph.
    const preview=this.worker?.hirePreview;
    if(preview?.prepare && !preview.graph && this.hire && !this._warmCancelled && !this._warmCutoff &&
       this.pending.size && !this.batch.length && this.receiptHead===this.receipts.length){
     try{preview.prepare(this.city,performance.now()+1);}
     catch(error){this._disablePreview(preview,error);}
    }
    await wait;
   }
   if(this._warmCancelled)return false;
   this._warmDeferred=deferred;
   this.warm={start,target,seconds,replayedDemandSeconds:deferred?deferred.from-start:seconds,
     deferredSeconds:deferred?target-deferred.from:0,routes:this.planPerf.routes,cpuWallMs:performance.now()-stamp};
   const preview=this.worker?.hirePreview;
   if(preview?.stats)this.warm.hireIndex={slices:preview.stats.graphSlices,ready:!!preview.graph,sent:preview.stats.graphSent};
   this._metroWarmOpen=true;this._tramWarmOpen=true;
   return true;
  }finally{this._warmActive=false;}
 }
 // Issue the untouched historical demand interval exactly once, after
 // cloning the completed checkpoint. Never graft a second passenger ledger.
 activateDeferredWarm(){const range=this._warmDeferred;this._warmDeferred=null;
   if(!range)return;this.demand.step(range.from,range.to,o=>this.add({...o,initialWalk:range.to-o.departSec}));this._flush();}
  // The menu can still inspect the last ledger. Stop its outstanding work
  // without clearing the saved counters or touching the separate warm ticket.
  stopSession(){
   this._warmCancelled=true;
   this._detachWorker();
  }
  cancelWarmHistory(){this.stopSession();this.pending.clear();this.receipts.length=this.receiptHead=0;this.fallback.length=this.batch.length=0;this.target=this.now;}
 // Match a physical, newly seeded train to the same line/direction and
 // compatible last-served platform. Consume the old run once; unmatched
 // historical trains reroute from their real last platform, never copy load.
 adoptWarmMetro(o,lastIndex,currentStationIndex=-100){
  if(!this._metroWarmOpen)return null;
  let chosen=null,score=Infinity;
  for(const r of this.runs.values()){
   if(r.mode!=='metro'||r.physical||r.service!==o.service||!r.load||r.load>o.capacity)continue;
   const distance=Math.abs(r.index-lastIndex);
   if(distance!==0&&r.index!==currentStationIndex)continue;
   if(distance<score){chosen=r;score=distance;}
  }
  if(!chosen)return null;
  this.runs.delete(chosen.id);chosen.gen++;chosen.id=String(o.vehicle);
  chosen.physical=true;chosen.departure=null;chosen.cap=o.capacity;chosen.seats=o.seats;
  this.runs.set(chosen.id,chosen);
  return this._view(chosen);
 }
 closeWarmMetro(){if(!this._metroWarmOpen)return;this._metroWarmOpen=false;for(const r of [...this.runs.values()])if(r.mode==='metro'&&!r.physical)this.withdraw(r.id,null,this.now);}
 closeWarmTram(runs){if(!this._tramWarmOpen)return;this._tramWarmOpen=false;for(const r of [...this.runs.values()])if(r.mode==='tram'&&!r.physical&&!['active','pending'].includes(runs.get(r.id)?.state))this.withdraw(r.id,null,this.now);}

 snapshot(){const d=this.daily,l=this.live,stops=this.net?.stops||[],modeNames=this.busLines||new Map();const vehicles=[],lines=new Map();let n=0,cap=0;
  for(const [k,name] of modeNames)lines.set(k,{id:k,name,boardings:d.board.get(k)||0,onboard:0,capacity:0});
  for(const r of this.runs.values()){const k=r.mode+':'+r.line,v={id:r.id,fleetId:r.fleetId||null,mode:r.mode,line:k,onboard:r.load,capacity:r.cap,seats:r.seats};vehicles.push(v);n+=r.load;cap+=r.cap;const ln=lines.get(k);if(ln){ln.onboard+=r.load;ln.capacity+=r.cap;}}
  return {now:this.now,sampledSince:this.sampledSince??null,waiting:l.waiting,onboardBus:l.bus,onboardMetro:l.metro,onboardTram:l.tram,boardings:d.boardings,denied:d.denied,deniedEvents:d.deniedEvents,meanWait:d.boardings?d.waitSum/d.boardings:0,loadFactor:cap?n/cap:0,
   lines:[...lines.values()].sort((a,b)=>b.boardings-a.boardings),stops:stops.map(s=>({id:s.id,name:s.name,x:s.x,z:s.z,waiting:this.byStop.get(s.id)||0,boardings:d.stops.get(s.id)||0})),
   hours:d.hours.map((boardings,hour)=>({hour,boardings})),directions:[...new Set([...d.dirs.keys(),...d.ops.keys()])].map(k=>{const [line,dir,h]=k.split('/'),b=d.ops.get(k)||{};return{line,dir:+dir,hour:+h,boardings:d.dirs.get(k)||0,...b,meanHeadway:b.headSamples?b.headSec/b.headSamples:null};}),
   vehicles,live:{...l},abandonReasons:{...this.abandonReasons},transfers:Object.fromEntries(d.transfers),completedTransfers:Object.fromEntries(d.completedTransfers),planner:{...this.planPerf,backlog:this.pending.size},day:this.day,behind:Math.max(0,(this.target??0)-(this.now??0))};
 }
}
export function installCityFlowSession(city,flow){
 if(flow.city!==city)throw Error('wrong flow city');
 const prior=instances.get(city);if(prior&&prior!==flow)prior.stopSession();
 instances.set(city,flow);return flow;
}
export function getCityFlow(city,t,opts={}){if(!city||typeof city!=='object')throw Error('客流缺少城市');let f=instances.get(city);if(!f){f=new CityFlow(city,opts);instances.set(city,f);}if(Number.isFinite(t))f.advanceTo(t);return f;}
// A deliberate new menu game is a new operating day/scenario (possibly at an
// earlier clock). Camera, station/spawn moves and view distance do NOT call this.
export function beginFlowSession(city,timeScale){
 const f=getCityFlow(city,undefined,{tram:true,timeScale});
 if(!f.ready)f.opts.tram=true;
  if(!f._warmCancelled&&f.now==null&&!f.tramOwner&&(!f.ready||f.physicalTram||!city.tramPedAccess?.length)){if(Number.isFinite(timeScale)){
   f.opts.timeScale=clamp(timeScale,1,4);
   if(f.ready)f.setTramScale(f.opts.timeScale);
  }
  return f;}
  f.stopSession();f.target=f.now;
 const fresh=new CityFlow(city,{...f.opts,tram:true,net:f.net,timeScale:timeScale||f.opts.timeScale,catchments:f.demand?.catchments});
 instances.set(city,fresh);return fresh;
}
