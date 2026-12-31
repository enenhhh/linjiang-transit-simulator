// One registered compact bus carries an entire paired duty; the default
// larger vehicle and its booking stay intact. Fleet selection is made before
// the driver walks to the depot bay, never by changing an active bus.
import {compactRoadEligible} from './bus_fit.js';
import {depotDriverBoardingPath} from './bus_depot_layout.js';
import {fleetBusWrap,fleetServiceFamily} from './bus_liveries.js';
import {COMPACT_BUS_DEMAND} from './baked/compact_bus_demand.js';

export const COMPACT_BUS_KEY='city_electric_6m';
const DAY=86400;
const HEADROOM=14;
const serviceId=(p)=>'bus:'+p.line.id+':'+(p.rev?-1:1);

export {compactRoadEligible} from './bus_fit.js';
const profiles=new WeakMap();
function profile(p){
 if(profiles.has(p))return profiles.get(p);
 const data=COMPACT_BUS_DEMAND[p.line.name]?.[p.rev?-1:1];
 const seq=p.rev?p.line.stopsBack:p.line.stops;
 if(!data||!seq?.length)return null;
 const raw=new Set(data.stops);
 const value=seq.filter(s=>raw.has(s)).length>=Math.ceil(seq.length*.72)?data.peak:null;profiles.set(p,value);return value;
}
function priorFor(p,start,end){
 const a=profile(p);
 if(!a)return null;
 let peak=0;
 for(let h=Math.floor(start/3600);h<Math.ceil(end/3600);h++){
  const v=a[h%24]; if(v==null)return null;peak=Math.max(peak,v);
 }
 return peak;
}
function pilotHours(a,b){return a>=9*3600&&b<=16*3600||a>=19*3600&&b<=21*3600;}
function blockInfo(p,i,circulation){
 const b=p.blocks[i],link=p.next?.get(i),last=link?.plan??p;
 const start=p.table[i],end=(link?last.table[link.index]:start)+last.run*circulation;
 if(!b||p.prior?.has(i)||!pilotHours(start,end)||Math.max(p.length,last.length)>8000||Math.max(p.run,last.run)*circulation>1800)return null;
 const priorA=priorFor(p,start,start+p.run*circulation),priorB=link?priorFor(last,last.table[link.index],end):priorA;
 const ceiling=Math.max(p.length,last.length)>5000||Math.max(p.run,last.run)*circulation>1200?12:HEADROOM;
 return {b,p,i,link,last,start,end,ceiling,prior:priorA==null||priorB==null?null:Math.max(priorA,priorB),
  services:link?[serviceId(p),serviceId(last)]:[serviceId(p)]};
}
const freeBays=(ops,d)=>{
 const used=new Set([...ops.outdoor.get(d.id).values()].map(v=>v.bayIndex));
 return d.bays.filter(b=>b.index!==d.guestBayIndex&&b.row+1<5+(d.extraRows||0)&&!used.has(b.index));
};
export const COMPACT_BUS_POLICY=Object.freeze({sixOnOrdinary:false,maxNew6:3,maxLoan8:3});
export function installCompactDuties(ops,pathLength,circulation,rest,policy=COMPACT_BUS_POLICY){
 const spec=ops.factory.BUS_TYPES?.[COMPACT_BUS_KEY],b8=ops.factory.BUS_TYPES?.b8;if(!spec||!b8)return;
 ops.compactSlots=[];ops.compactSlotById=new Map();ops.compactBlock=new Map();
 ops.compactSelections=new Map();ops.compactServices=new Set();
 const byLine=new Map(), open=new Map(ops.depots.map(d=>[d,freeBays(ops,d)]));
 const reserveCounts=new Map();
 for(const v of ops.roster)if(v.reserve)reserveCounts.set(v.lineId,(reserveCounts.get(v.lineId)||0)+1);
 // Drawing existing 8m stock from another line is permitted only for genuine
 // spare assets. Keep at least one uncommitted spare at its home line.
 const find8=d=>ops.fleetByDepot.get(d.id).spare.find(q=>q.typeKey==='b8'&&q.reserve&&!q.compactSecondary&&
  !q.blocks.length&&(reserveCounts.get(q.lineId)||0)>1);
 for(const p of ops.plans){
  // New stop sequences and longer runs invalidate the old hourly peak prior.
  // Keep their regular fleet until post-extension demand has been measured.
  if(p.line.shortExtension)continue;
  const six=p.line.type==='community'||policy.sixOnOrdinary;
  const model=six?spec:b8;
  if(!compactRoadEligible(p.line,model))continue;
  for(let i=0;i<p.table.length;i++){
   const item=blockInfo(p,i,circulation),normal=p.assignment[i];
   if(!item||!normal||normal.reserve)continue;
   if(six?!open.get(normal.depot)?.length:(!find8(normal.depot)||ops.factory.BUS_TYPES[normal.typeKey]?.maxPassengers<=b8.maxPassengers))continue;
   let row=byLine.get(p.line.id);
   if(!row)byLine.set(p.line.id,row={line:p.line,six,blocks:[],score:0});
   item.normal=normal;row.blocks.push(item);
   const ceil=six?item.ceiling:36;
   if(item.prior!=null&&item.prior<=ceil)row.score+=1+(ceil-item.prior)/ceil;
  }
 }
 // Rank observed conditions, not route names. Default policy gives the new
 // compact fleet to community lines; ordinary/express lines try 8m stock.
 const ranked=[...byLine.values()].filter(r=>r.score>0).sort((a,b)=>b.score-a.score||a.line.id-b.line.id);
 let n6=0,n8=0;
 for(const row of ranked){
  if(row.six?n6>=policy.maxNew6:n8>=policy.maxLoan8)continue;
  const areas=new Map();
  for(const item of row.blocks){let a=areas.get(item.normal.depot);if(!a)areas.set(item.normal.depot,a=[]);a.push(item);}
  const eligible=item=>item.prior!=null&&item.prior<=(row.six?item.ceiling:36);
  const options=[...areas].filter(([d,a])=>(row.six?open.get(d).length:find8(d))&&a.some(eligible))
   .sort((a,b)=>b[1].filter(eligible).length-a[1].filter(eligible).length||String(a[0].id).localeCompare(String(b[0].id)));
  if(!options.length)continue;
  const [depot,items]=options[0];
  let v,bay;
  if(row.six){
   const bays=open.get(depot).map(bay=>({bay,path:[depot.room,...bay.walkVia,...depotDriverBoardingPath(bay,spec)]}))
    .sort((a,b)=>pathLength(a.path)+pathLength(a.bay.ingress)-pathLength(b.path)-pathLength(b.bay.ingress)||a.bay.index-b.bay.index);
   const q=bays[0],id=String(800000+row.line.id);if(!q||ops.fleetIndex.has(id))continue;
   bay=q.bay;const path=q.path;
   v={fleetId:id,typeKey:COMPACT_BUS_KEY,family:fleetServiceFamily(row.line),
    wrapId:fleetBusWrap(row.line,id,spec),lineId:row.line.id,color:row.line.color,depot,reserve:true,
    compactPilot:true,busy:[],blocks:[],compactBlocks:[],boardPath:path,boardDistance:pathLength(path),
    walkTime:Math.ceil(pathLength(path)/1.55)+2,returnYardTime:Math.ceil(pathLength(bay.ingress)/3.2)+7,
    yardTime:Math.ceil(pathLength([bay,...bay.exit])/3.2)+7};
  }else v=find8(depot);
  if(!v)continue;
  const candidates=items.map(item=>{
   const out=item.p.outBySite.get(depot.id),back=item.last.backBySite.get(depot.id);
   if(!Number.isFinite(out)||!Number.isFinite(back))return null;
   const earliest=Math.min(item.b.start,item.start-(out+v.walkTime+v.yardTime+60)*4);
   const end=Math.max(item.b.end,item.end+(back+v.returnYardTime)*circulation)+rest+240;
   return {...item,earliest,at:earliest-90,endAt:end};
  }).filter(Boolean).sort((a,b)=>(a.prior??1000)-(b.prior??1000)||a.start-b.start);
  const busy=[];
  for(const item of candidates){
   if(!busy.some(q=>item.earliest<q.endAt&&item.endAt>q.earliest))busy.push(item);
  }
  if(!busy.some(eligible))continue;
  if(row.six){
   open.set(depot,open.get(depot).filter(b=>b!==bay));
   const id=v.fleetId,parked=Object.freeze({fleetId:id,typeKey:v.typeKey,wrapId:v.wrapId,color:v.color,
    x:bay.x,y:bay.y,z:bay.z,h:bay.h,bayIndex:bay.index,phase:'parked',door:0});
   ops.outdoor.get(depot.id).set(id,{vehicle:v,bayIndex:bay.index,row:parked});
   ops.fleetIndex.set(id,v);ops.roster.push(v);
   const pool=ops.fleetByDepot.get(depot.id);pool.pool.push(v);pool.spare.push(v);n6++;
  }else{
   v.compactSecondary=true;v.compactBlocks=[];reserveCounts.set(v.lineId,reserveCounts.get(v.lineId)-1);n8++;
  }
  // Menu previews distinguish an actual registered mixed fleet from the
  // baseline type without changing salted dispatch or the route's public data.
  if(!row.line._compactFleet)Object.defineProperty(row.line,'_compactFleet',{value:new Set(),configurable:true});
  row.line._compactFleet.add(v.typeKey);
  for(const item of busy.sort((a,b)=>a.at-b.at)){
   const slot={...item,id:item.p.key+':'+item.i,...(row.six?{v}:{v8:v})};
   v.compactBlocks.push(item.b);
   ops.compactSlots.push(slot);ops.compactSlotById.set(slot.id,slot);ops.compactBlock.set(item.b,slot);
   for(const p of new Set([item.p,item.last]))if(!p.vehicles.includes(v))p.vehicles.push(v);
   for(const s of slot.services)ops.compactServices.add(s);
  }
 }
 ops.compactSlots.sort((a,b)=>a.at-b.at);
}
export const compactDecisionKey=(slot,day)=>day+'@'+slot.id;
export function compactVehicleFor(ops,block,day,choices=ops.compactSelections){
 const slot=ops.compactBlock?.get(block);
 const choice=slot&&choices?.get(compactDecisionKey(slot,day));
 return choice===true?slot.v:choice==='b8'?slot.v8:null;
}
export function compactChoice(flow,slot,day,{bootstrap=false,smallAvailable=!!slot.v,midAvailable=!!slot.v8}={}){
 const now=flow.now,scale=Math.max(0,flow.opts.scale??1);
 let observed=0,waiting=0,wellObserved=true,high=false;
 for(const id of slot.services){
  let completed=0;
  const events=flow.compactSignals?.get(id)||[];
  for(const q of events){
   if(q.epoch<Math.floor((now-3600)/1800))continue;
   observed=Math.max(observed,q.peak);
   completed+=q.completed;
   if(q.denied||q.full)high=true;
  }
  if(completed<2)wellObserved=false;
  const svc=flow.net.serviceById.get(id);
  if(!svc)return false;
  let q=0;for(const stop of svc.stops)q+=flow.waiting(stop,id);
  waiting=Math.max(waiting,q);
 }
 if(high)return false;
 // The prior predicts onboard peak, not total boardings; simultaneous present
 // waiting and recent observed peaks can only make us retain the larger bus.
 // With adequate recent observations, a historically busy hour may be lighter
 // today, but two completed services are required before shrinking.
 const estimate=slot.prior==null?Infinity:Math.ceil(slot.prior*Math.max(1,scale));
 const guess=wellObserved&&!bootstrap&&observed<=10?Math.max(observed+3,waiting+2):
   Math.max(estimate,observed+2,waiting+2);
 if(smallAvailable&&guess<=(slot.ceiling??HEADROOM)&&observed<15&&waiting<13)return true;
 const middle=wellObserved&&!bootstrap&&observed<=32?Math.max(observed+4,waiting+3):Math.max(estimate,observed+3,waiting+3);
 if(midAvailable&&middle<=36&&observed<43&&waiting<34)return 'b8';
 return false;
}
export function compactSignal(flow,service,peak,denied,complete=false,full=false){
 if(!flow.busOps?.compactServices?.has(service))return;
 const records=flow.compactSignals??=new Map();
 let list=records.get(service);if(!list)records.set(service,list=[]);
 const epoch=Math.floor(flow.now/1800);
 while(list.length&&list[0].epoch<epoch-2)list.shift();
 let q=list.at(-1);if(q?.epoch!==epoch){q={epoch,peak:0,denied:false,full:false,completed:0};list.push(q);}
 q.peak=Math.max(q.peak,peak||0);q.denied||=!!denied;q.full||=!!full;if(complete)q.completed++;
}
