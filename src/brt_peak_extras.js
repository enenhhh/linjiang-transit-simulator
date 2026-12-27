// Optional directional peak relief using only B3's existing, registered,
// parked spare buses and their existing driver pool. Baseline city-wide
// assignments (including every original B3 departure) are not reallocated.
import { busTimetable } from './bus_service.js';
import { busDeadheadGeometry } from './bus_deadhead.js';
import { retainedDutyOrigin } from './stop_zones.js';

const DAY=86400;
// Actual B3 full-route physical replay 1383.3 / 1483.3 seconds, 15 stops.
// First leg 10% reserve and independently conservative turn budget; final
// leg/return to yard 25% reserve. No later duty may overlap.
const FIRST_RUN=[1522,1632],LAST_RUN=[1740,1860];
const mod=t=>((t%DAY)+DAY)%DAY;
function checkedDeadhead(city,a,b){
  const g=busDeadheadGeometry(city,a,b);
  if(!g||g.points.some(p=>{const e=city.edges[p.edge];return e&&(e.ramp||e.gradeSep||['highway','expressway'].includes(e.cls)||(e.heightLimit??Infinity)<4);}))return null;
  return {length:g.length,seconds:Math.max(25,Math.ceil(g.length/6.0+45))};
}
function remapSlots(plans){
  const byPlan=new Map();
  for(const p of plans){
    const base=p.table,all=busTimetable(p.line,p.rev);
    if(all===base)continue;
    byPlan.set(p,{base,all,indices:new Map(base.map((time,i)=>[i,all.indexOf(time)])),blocks:p.blocks.slice(),assignment:p.assignment.slice(),earliest:p.earliest.slice(),next:new Map(p.next),prior:new Map(p.prior)});
  }
  const idx=(p,i)=>byPlan.get(p)?.indices.get(i)??i;
  const visited=new Set();
  for(const [p,x] of byPlan){
    p.table=x.all;
    p.blocks=Array(x.all.length); p.assignment=Array(x.all.length);p.earliest=Array(x.all.length);
    for(let i=0;i<x.base.length;i++){
      const j=idx(p,i);if(j<0)throw Error('B3旧班次意外删除');
      if(i in x.blocks){const b=x.blocks[i];p.blocks[j]=b;if(!visited.has(b)){visited.add(b);b.index=idx(b.plan,b.index);}}
      if(i in x.assignment)p.assignment[j]=x.assignment[i];if(i in x.earliest)p.earliest[j]=x.earliest[i];
    }
    const links=m=>new Map([...m].map(([i,v])=>[idx(p,i),{plan:v.plan,index:idx(v.plan,v.index)}]));
    p.next=links(x.next);p.prior=links(x.prior);
  }
  return byPlan;
}
export function installBrtPeakExtras(ops, circulation, rest){
  const {city}=ops, line=city.lines.find(l=>l.name==='B3'&&l.brtPeakExtra?.some(a=>a.length));if(!line)return;
  const plans=ops.plans.filter(p=>p.line===line);if(plans.length!==2)throw Error('B3加班缺失两向计划');
  const spares=ops.roster.filter(v=>v.lineId===line.id&&v.reserve&&v.typeKey==='b18'&&!v.blocks.length&&v.relief);
  const pairs=line.brtPeakPairs||[],needed=pairs.length;
  if(line.brtPeakExtra.reduce((a,b)=>a+b.length,0)!==2*needed)throw Error('B3高峰班次必须全部真实双向衔接');
  if(spares.length<needed+5)throw Error('B3加班缺少本线真实备用车，不可挪用其他线路');
  // Preflight actual legal out/in roads and original yard registrations.
  const roads=new Map();for(const v of spares)for(const p of plans){
    const d=v.depot,key=d.id+':'+Number(p.rev);if(roads.has(key))continue;
    const last=plans.find(q=>q!==p),out=checkedDeadhead(city,d.gate,retainedDutyOrigin(city,p.start,line.id)),back=checkedDeadhead(city,last.end,d.gate);
    roads.set(key,out&&back?{out:out.seconds,back:back.seconds,outLength:out.length,backLength:back.length}:null);
  }
  // Avoid introducing clustered extra movements at a single gate. Existing
  // historic jobs remain untouched; score by lawful empty-road distance and
  // congestion in the original gate calendar, not by moving other buses.
  // The selected vehicle and driver must not depend on the user's clock
  // multiplier. Score the immutable service-day gate calendar in the same
  // canonical 4x budget used for these paired duties, not the live clock.
  // This read-only view never adjusts the actual operations object's scale.
  const calendar=Object.assign(Object.create(ops),{scale:4});
  const gateEvents=new Map();for(const v of ops.roster){const d=v.depot.id,arr=gateEvents.get(d)||[];gateEvents.set(d,arr);
    for(const b of v.blocks){const tr=calendar.trip(b.plan,0,b.index),last=tr.next??tr;arr.push(mod(tr.rollout),mod(last.parked));}}
  remapSlots(plans);
  const newTrips=pairs.map(([rev,time,secondTime])=>{
    const p=plans.find(q=>Number(q.rev)===rev),last=plans.find(q=>q!==p),i=p.table.indexOf(time),j=last.table.indexOf(secondTime);
    if(i<0||j<0||p.blocks[i]||last.blocks[j])throw Error('B3高峰班次与已有计划重叠');
    const turn=Math.ceil(p.turnLength/2.5+35)+18;
    if(!Number.isFinite(turn)||(secondTime-time)<(FIRST_RUN[rev]+turn)*4)throw Error('B3实际运行折返预算不足');
    return {p,last,i,j,time,secondTime,turn};
  }).sort((a,b)=>a.time-b.time||a.p.key-b.p.key);
  const available=spares.slice();
  for(const {p,last,i,j,time,secondTime,turn} of newTrips){
    const run=LAST_RUN[Number(last.rev)];let best=null;
    for(const v of available){
      const d=v.depot,r=roads.get(d.id+':'+Number(p.rev));if(!r)continue;
      const bayIndex=ops.outdoor.get(d.id)?.get(v.fleetId)?.bayIndex,bay=d.bays[bayIndex];
      if(!bay||bay.index===d.guestBayIndex||bay.col+(d.extraCols||0)<3)continue;
      // Full 4x duty reservation uses conservative actual route and both
      // legal deadheads. Each spare performs ONE two-leg supplemental duty.
      const start=time-(r.out+v.yardTime+v.walkTime+60)*4;
      const end=secondTime+(run+r.back+v.returnYardTime)*4;
      if(end-start>9.5*3600||start<0||end>DAY)continue;
      const outAt=time-(r.out+v.yardTime+18)*4,backAt=end;
      const ev=gateEvents.get(d.id);
      const count=t=>ev.filter(x=>Math.min(Math.abs(x-mod(t)),DAY-Math.abs(x-mod(t)))<240).length;
      const score=r.out+r.back+35*(count(outAt)+count(backAt))+0.08*(v.yardTime+v.walkTime);
      if(!best||score<best.score||score===best.score&&v.fleetId<best.v.fleetId)best={v,r,start,end,outAt,backAt,score};
    }
    if(!best)throw Error('B3高峰加班缺少合法回场或原备用车位 '+time);
    const {v,r,start,end,outAt,backAt}=best,d=v.depot;
    available.splice(available.indexOf(v),1);gateEvents.get(d.id).push(mod(outAt),mod(backAt));
    // Re-use the existing identified reserve driver and rotation pool. No
    // other route's driver or vehicle is changed, and no extra staff invented.
    const shift={...v.relief,start,end,shiftLabel:'高峰加班',tripCount:2};
    const block={plan:p,index:i,start,end,shift,peakExtra:{out:r.out,back:r.back,run,turn,firstRun:FIRST_RUN[Number(p.rev)],outLength:r.outLength,backLength:r.backLength}};
    v.reserve=false;delete v.relief;v.shifts=[shift];v.blocks=[block];v.busy=[[start,end+rest]];
    const parked=ops.fleetByDepot.get(d.id).spare;const sp=parked.indexOf(v);if(sp<0)throw Error('B3原备用车索引不一致');parked.splice(sp,1);
    p.assignment[i]=v;p.earliest[i]=start;p.blocks[i]=block;(p.brtPeakBlocks||=[]).push(block);
    last.blocks[j]=block;(last.brtPeakBlocks||=[]).push(block);p.next.set(i,{plan:last,index:j});last.prior.set(j,{plan:p,index:i});
    if(!p.outBySite.has(d.id))p.outBySite.set(d.id,r.out);
    if(!last.backBySite.has(d.id))last.backBySite.set(d.id,r.back);
  }
  if(newTrips.length!==needed||available.length<5||plans.some(p=>p.table.some((_,i)=>!p.blocks[i])))throw Error('B3高峰加班不完整');
}
