// Surface rail uses the road world's seconds. Chainage always increases towards 奥体中心.
import {T1} from './line.js';
import {installTramPedAccess} from './ped_access.js';
import { NOTCH_MIN, NOTCH_MAX, notchLever } from '../metro/notches.js';
export {T1};
export const stops=T1.stops, clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
export const SPEC=Object.freeze({length:30,accel:1.30,brake:1.50,fast:1.80,emergency:2.55,capacity:168});
const pts=T1.path, dist=[0];
for(let i=1;i<pts.length;i++)dist.push(dist[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
const trackLength=dist[dist.length-1],identity=x=>x;
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)};
const lower=(a,s,get=identity)=>{let l=0,h=a.length;while(l<h){const i=(l+h)>>1;if(get(a[i])<s)l=i+1;else h=i}return l};
const chain=o=>o.s;
export function centre(s){
 const t=s*trackLength/T1.len,i=clamp(lower(dist,t),1,dist.length-1),u=(t-dist[i-1])/(dist[i]-dist[i-1]);
 const a=pts[i-1],b=pts[i];
 return {x:a[0]+(b[0]-a[0])*u,z:a[1]+(b[1]-a[1])*u};
}
export function offset(s) {
 const i=lower(stops,s,chain),d=Math.min(Math.abs(s-(stops[i]?.s??Infinity)),Math.abs(s-(stops[i-1]?.s??-Infinity)));
 const slot=1.86+1.34*smooth((72-d)/50);
 return slot+(2.75-slot)*smooth(Math.min(s-T1.mixed[0]+33,T1.mixed[1]-s+33)/33);
}
export function pos(s,side=0){
 const p=centre(s),a=centre(s-1.6),b=centre(s+1.6),h=Math.atan2(b.x-a.x,b.z-a.z),k=offset(s)*side;
 p.h=h;p.x-=Math.cos(h)*k;p.z+=Math.sin(h)*k;return p;
}
export function pose(t,d=0){
 const s=t.s+t.dir*d;
 // A reversing consist keeps its berth until it takes the departure crossover.
 const a=t.dir===1?s:T1.len-s;
 const side=t.dir*(t.cross?2*smooth((a-26)/54)-1:1);
 const p=pos(s,side);
 if(t.dir<0)p.h+=Math.PI;
 return p;
}
// One rigid pose per 10 m carriage. Four rail samples supply the three
// overlapping endpoint pairs. Rendering and local traffic use the same
// result, without allocating per observer or recomputing parked carriages.
const bodyCache=new WeakMap();
export function tramBodyParts(t){
 let c=bodyCache.get(t);
 if(c&&c.s===t.s&&c.dir===t.dir&&c.cross===!!t.cross)return c.parts;
 if(!c){c={parts:[{},{},{}]};bodyCache.set(t,c)}
 let back=pose(t,-15);
 for(let i=0;i<3;i++){
  const front=pose(t,i*10-5),p=c.parts[i];
  p.x=(front.x+back.x)*.5;p.z=(front.z+back.z)*.5;
  p.h=Math.atan2(front.x-back.x,front.z-back.z);back=front
 }
 c.s=t.s;c.dir=t.dir;c.cross=!!t.cross;
 return c.parts
}
export const endIndex=dir=>dir===1?18:0;
export const terminal=t=>stops[endIndex(t.dir)];
export const limits=T1.gates.map(g=>({...g,r:g.turn?53:36,kmh:g.turn?20:40}));
// Static line geometry only. Include both ends of each cell and retain gate
// order, so the exact distance test and ties below still decide the result.
const profileCell=128;
function profileIndex(dir){
 return Array.from({length:Math.ceil(T1.len/profileCell)},(_,i)=>{
  const lo=i*profileCell,hi=lo+profileCell;
  return limits.filter(g=>(g.s-(dir>0?hi:lo))*dir<=240 && (g.s-(dir>0?lo:hi))*dir>=-g.r);
 });
}
const forwardProfile=profileIndex(1),reverseProfile=profileIndex(-1);
export function profile(s,dir) {
 let limit=50,cap=50/3.6,next=null;
 const index=dir===1?forwardProfile:dir===-1?reverseProfile:null;
 const gates=index?.[Math.floor(s/profileCell)]??limits;
 for(const g of gates){
  const d=(g.s-s)*dir;
  if(d < -g.r||d>240)continue;
  if(d<=g.r)limit=Math.min(limit,g.kmh);
  const safe=Math.sqrt((g.kmh/3.6)**2+2*1.18*Math.max(0,d-g.r-5));
  if(safe<cap){cap=safe;next=g}
 }
 return {limit,cap,next};
}
// 限速变化点与手动驾驶保护。dist 使用米，车速 v 使用 m/s，线路限速使用 km/h。
const limitChanges = [];
for (const point of new Set(
  limits.flatMap(left => [left.s - left.r, left.s + left.r]).sort((right, gate) => right - gate)
)) {
  const lo = profile(point - 0.001, 1).limit,
    hi = profile(point + 0.001, 1).limit;
  if (lo !== hi) {
    limitChanges.push({
      s: point,
      left: lo,
      right: hi,
    });
  }
}
export const OVERSPEED = Object.freeze({
  grace: 0.8,
  trip: 5,
  instant: 10,
});
export function displaySpeed(train) {
  const kmh = train.v * 3.6;
  return train.over && !train.trip
    ? Math.max(train.limit + 0.1, Math.floor(kmh * 10 + 1e-6) / 10)
    : Math.round(kmh);
}
export function nextRestriction(train) {
  if (train.auto || train.panic || train.phase !== 'run') return null;
  const dir = train.dir,
    remaining = (stops[train.i].s - train.s) * dir;
  let distance = Math.min(240, remaining + 0.001),
    limit = 0,
    point;
  for (const change of limitChanges) {
    const ahead = (change.s - train.s) * dir,
      newLimit = dir > 0 ? change.right : change.left;
    ahead <= 0 ||
      ahead >= distance ||
      newLimit === train.limit ||
      (train.cross && (dir === 1 ? change.s : T1.len - change.s) <= 110) ||
      ((distance = ahead), (limit = newLimit), (point = change.s));
  }
  if (train.cross) {
    const distanceToExit = 110 - (dir === 1 ? train.s : T1.len - train.s),
      exitPoint = train.s + dir * distanceToExit,
      exitLimit = profile(exitPoint + dir * 0.01, dir).limit;
    if (distanceToExit > 0 && distanceToExit < distance && exitLimit !== 20) {
      distance = distanceToExit;
      limit = exitLimit;
      point = exitPoint;
    }
  }
  if (limit > train.limit) {
    const lookAhead = Math.min(remaining, distance + Math.max(46, train.v * 7));
    let targetDistance = lookAhead;
    for (const change of limitChanges) {
      const ahead = (change.s - train.s) * dir,
        after = dir > 0 ? change.right : change.left;
      if (ahead > distance && ahead < targetDistance && after < train.limit) {
        targetDistance = ahead;
        limit = after;
        point = change.s;
      }
    }
    if (targetDistance < lookAhead) {
      distance = targetDistance;
    }
  }
  if (!limit) return null;
  const speed = train.v,
    drop = limit < train.limit,
    braking = Math.max(0, (speed * speed - (limit / 3.6) ** 2) / 1.8),
    cruise = Math.max(speed, train.limit / 3.6),
    horizon = drop
      ? Math.min(230, Math.max(85, (cruise * cruise - (limit / 3.6) ** 2) / 1.8 + cruise * 6 + 12))
      : Math.max(36, speed * 4);
  if (distance > horizon) return null;
  const decel =
      (braking * 0.9) / Math.max(0.5, distance - speed * (0.48 + Math.max(0, train.a) * 0.36) - 3),
    grade = clamp(Math.ceil((decel * 7) / SPEC.brake), 1, 7);
  return {
    kmh: limit,
    dist: distance,
    point,
    drop,
    horizon,
    brake: drop && braking > 0 && distance < braking + speed * 2 + 5,
    advice: decel > SPEC.brake ? 'FB' : 'B' + grade,
  };
}
function checkOverspeed(train, dt, ctx) {
  const excess = train.v * 3.6 - train.limit;
  train.over = !train.auto && excess > 1e-5;
  train.above = train.over && excess >= OVERSPEED.trip - 1e-5 ? train.above + dt : 0;
  if (
    !train.trip &&
    train.over &&
    (excess >= OVERSPEED.instant - 1e-5 || train.above >= OVERSPEED.grace - 1e-6)
  ) {
    train.trip = true;
    train.panic = true;
    resetLever(train);
    ctx.event?.('trip', train);
  }
}

export function createTrain(index=0,dir=1,auto=true,id=1){
 if(index===endIndex(dir))dir=-dir;
 const origin=index===endIndex(-dir);
 return {id,dir,auto,s:stops[index].s,i:index,v:0,a:0,door:1,phase:'open',hold:origin?9:12,stopped:index,
  lever:0,notch:0,panic:false,trip:false,over:false,above:0,load:origin?0:32,board:0,alight:0,visits:[],cross:false,clock:0,limit:profile(stops[index].s,dir).limit,
  permit:'站台作业',visited:false,distance:0,points:0,early:false};
}
function resetLever(train) {
  train.notch = train.lever = 0;
}
export function setNotch(train, notch) {
  if (!Number.isFinite(notch) || train.panic) return false;
  notch = clamp(Math.round(notch), NOTCH_MIN, NOTCH_MAX);
  if (notch > 0 && (train.door > 0 || !(train.phase === 'run' ||
    (train.phase === 'ready' && train.i !== endIndex(train.dir))))) return false;
  if (notch !== 0) train.auto = false;
  train.notch = notch;
  train.lever = notchLever(notch);
  return true;
}

export function command(t,key){
 if(t.trip&&(key!=='panic'||t.v>.001))return false;
 if(key==='auto'){t.auto=!t.auto;t.above=0;t.over=false;resetLever(t);return true}
 if(key==='panic'){t.trip=false;t.panic=!t.panic;resetLever(t);return true}
 if(t.v>.025||t.phase==='run')return false;
 if(key==='door'){
  if(t.phase==='parked'||t.phase==='ready'||t.phase==='closing'){resetLever(t);t.phase='opening';t.hold=5;return true}
  if(t.phase==='open'&&t.visited&&!t.ledgerPending&&t.hold<=Math.max(0,t.initial-3)){t.phase='closing';return true}
 }
 if(key==='reverse'&&t.i===endIndex(t.dir)&&t.phase==='ready'){
  t.dir*=-1;t.cross=!t.cross;t.phase='opening';t.hold=9;t.visited=false;resetLever(t);t.turns=(t.turns||0)+1;return true
 }
 return false;
}
const reach=(distance,speed=0,b=1.17)=>Math.sqrt(speed*speed+2*b*Math.max(0,distance));
function service(t,ctx){
 const dest=t.i===endIndex(t.dir);
 if(t.phase==='parked'&&t.auto)t.phase='opening';
 if(t.phase==='opening'){
  t.door=Math.min(1,t.door+ctx.dt/1.35);if(t.door===1)t.phase='open';
 }else if(t.phase==='open'){
  if(!t.visited){
   t.visited=true;t.initial=t.hold;
   if(ctx.ledgerOpen){
    // Only actual scheduled train door events exchange real passengers.
    t.board=t.alight=0;ctx.ledgerOpen(t);
   }else{
    t.alight=dest?t.load:Math.min(t.load,Math.ceil(t.load*(.10+(t.i%5)*.052)));
    t.load-=t.alight;
    t.board=dest?0:Math.min(SPEC.capacity-t.load,ctx.take?.(t.i,t.dir,SPEC.capacity-t.load)??12);
    t.load+=t.board;
   }
   t.visits.push(t.i);if(t.visits.length>76)t.visits.shift();
   ctx.event?.('open',t)
  }
  if(!t.panic&&!t.waitForPlayer&&!t.ledgerPending)t.hold=Math.max(0,t.hold-ctx.dt);
  if(t.auto&&t.hold<=0&&!t.panic&&!t.ledgerPending)t.phase='closing';
 }else if(t.phase==='closing'){
  t.door=Math.max(0,t.door-ctx.dt/1.65);if(t.door===0){t.phase='ready';ctx.event?.('closed',t)}
 }else if(t.phase==='ready'&&!t.panic){
  if(dest){if(t.auto&&!t.finished){if(ctx.finish?.(t))return;command(t,'reverse');ctx.event?.('reverse',t)}}
  else if(t.auto||t.lever>.02){
   t.phase='run';t.i+=t.dir;t.stopped=-1;t.visited=false;ctx.event?.('depart',t)
  }
 }
}
export function advance(t,dt,ctx={}){
 if(t.finished)return;
 t.clock+=dt;
 const pr=profile(t.s,t.dir);t.limit=pr.limit;
 if(t.phase!=='run'){
  t.v=0;t.a=0;t.over=false;t.above=0;t.permit=t.phase==='ready'?'就绪':'站台作业';
  ctx.dt=dt;service(t,ctx);return;
 }
 if(t.cross&&(t.dir===1?t.s:T1.len-t.s)>110)t.cross=false;
 const rem=Math.max(0,(stops[t.i].s-t.s)*t.dir);
 if(t.cross)t.limit=20;
 checkOverspeed(t,dt,ctx);
 let cap=t.auto?pr.cap:Infinity,why=t.auto&&pr.next?(pr.next.turn?'弯道限速':'路口限速'):'线路放行';
 function restrict(k,w){if(k<=cap){cap=k;if(t.auto||k<=t.v+.12)why=w}}
 if(t.cross&&t.auto)restrict(20/3.6,'渡线');
 restrict(reach(rem,0,1.16),'对标停车');
 if(rem<1.1)restrict(Math.min(1.3,Math.max(0,(rem-.01)*2.4)),'对标停车');
 const blocked=ctx.block??Infinity;
 if(Number.isFinite(blocked))restrict(reach(blocked-.65,0,1.17),ctx.reason||'前方占用');
 // A hard stop line has no negative-distance tolerance. Account for
 // this integration interval before relaxing emergency to service brake;
 // otherwise an already recoverable approach can still hit the position
 // guard at low speed. Soft prediction and unrestricted running are unchanged.
 const hardStop=Number.isFinite(ctx.hardBlock) && t.v>0 &&
   ctx.hardBlock<t.v*t.v/(2*SPEC.brake)+t.v*dt*.5;
 const eb=t.panic||hardStop||blocked<Math.max(0,t.v*t.v/(2*SPEC.brake)-.15);
 const free=t.auto?(cap-t.v)*2.8:t.lever>0?t.lever*SPEC.accel:t.lever<0?t.lever*SPEC.brake:-.055;
 const fast=!t.auto&&t.notch===NOTCH_MIN;
 let a=clamp(free,-SPEC.brake,SPEC.accel);
 if(t.v>cap+.04)a=-SPEC.brake;
 if(!t.auto&&t.v+Math.max(0,a)*dt>=cap)a=Math.min(a,(cap-t.v)/dt);
 if(fast)a=-SPEC.fast;
 if(eb)a=-SPEC.emergency;
 const step=dt*(eb?14:a<t.a?2.3:1.6);
 t.a+=clamp(a-t.a,-step,step);
 // 停站和前方占用始终受保护。手驾线路超速由 checkOverspeed 单独处理。
 const v0=t.v,br=eb?SPEC.emergency:fast?SPEC.fast:SPEC.brake;
 t.v=Math.max(0,v0+dt*t.a);
 if(t.v>cap)t.v=Math.max(0,v0-dt*br,cap);
 t.a=(t.v-v0)/dt;
 t.permit=t.trip?'超速制停':t.panic?'紧急制动':why;t.cap=cap;
 let ds=(t.v+v0)*.5*dt;
 const hard=ctx.hardBlock??blocked;
 if(ds>hard&&hard>=0){t.lastGuard={speed:v0,cause:ctx.reason,s:t.s};ds=hard;t.a=0;t.v=0;t.guards=(t.guards||0)+1}
 if(Number.isFinite(ctx.hardBlock))ctx.hardBlock=Math.max(0,ctx.hardBlock-ds);
 if(rem<125&&!t.early){ctx.event?.('near',t);t.early=true}
 t.s+=Math.min(ds,rem)*t.dir;t.distance+=Math.min(ds,rem);
 if(!t.auto){
  const limit=t.cross?20:profile(t.s,t.dir).limit;
  t.limit=limit;checkOverspeed(t,0,ctx);
  if(t.trip)t.permit='超速制停';
 }
 // Snapping to the platform is also a displacement; never cross a nearer hard limit.
 if(rem-ds<=.058&&t.v<=Math.min(SPEC.brake*dt,Math.max(0,SPEC.brake*dt+dt*t.a))&&blocked>=rem-.06&&hard>=rem){
  t.s=stops[t.i].s;t.v=t.a=0;resetLever(t);t.stopped=t.i;t.early=false;t.phase=t.auto?'opening':'ready';
  t.hold=stops[t.i].wait?stops[t.i].wait-3:11;t.points++;t.permit='对标停稳';
  if(!t.auto)t.phase='parked';
  ctx.event?.('stop',t)
 }
}
export function installCorridor(city){
 if(city.tram||!T1.edges.every(id=>city.edges[id]&&!city.edges[id].removed))return;
 city.tram=T1;
 const local=new Set(T1.edges);
 for (const id of local){
  const e=city.edges[id];e.tram=true;
  if(id===13345){e.tramMixed=true;continue}
  // Retain all lanes and both outer footway limits. Keep original node IDs, stopping distances & direction.
  const old=city.edgeHalfWidth(e),curb=old+e.sw;
  e.median=9.6;e.laneWidth=3.25;
  const hw=city.edgeHalfWidth(e);e.sw=curb-hw;
  for(const st of city.stops)if(st.edge===id){
   const r=(hw-old)*st.dirSign;
   st.x-=e.dir.z*r;st.z+=e.dir.x*r;
  }
  for(const cw of city.crosswalks)if(cw.edge===id){cw.median=e.median;cw.len=hw*2}
 }
 installTramPedAccess(city);
}
