// Regression: real station geometry, shared and independent track occupancy, passenger routing.
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { MetroOps } from '../src/metro/ops.js';
import { AIRPORT_FAST_NAMES, BYPASS_FAN } from '../src/metro/airport10.js';
import { METRO_MAX_TRAINS, headwayAt } from '../src/metro/headway.js';
import { metroLegs, metroNet, metroRouteLite } from '../src/transit_plan.js';
import { PY } from '../src/metro/render_util.js';
import { buildSegment, prepLine, SEG } from '../src/metro/render_track.js';

// 固定本次进程中的上下客抽样和 ATO 分配，便于复现高峰时的合流次序。
const previousRandom = Math.random;
let paxSeed = 17;
Math.random = () => ((paxSeed = (Math.imul(1664525,paxSeed)+1013904223)>>>0)/4294967296);
const c=buildCity(), op=new MetroOps(c,{timeOfDay:8,atoSeed:12345}), ln=op.lines.get(10), LL=ln.LL, la=op.layout;
const name=id=>c.metro.stations[id].name;
assert.equal(c.lines.length,206);
assert.deepEqual(c.metro.lines.map(l=>l.id),[1,2,3,4,5,6,7,8,9,10,11,12,13]);
assert.equal(c.metro.stations.length,134);
assert.equal(LL.stations.length,21);
assert.equal(LL.bypass.length,5);
assert.equal(LL.vmax*3.6,100);
assert(op.trains.length<=METRO_MAX_TRAINS);
for(const old of c.metro.lines.slice(0,9))assert(op.headway(old.id,8)===headwayAt(8,old.id));
assert.ok(la.checks.ok,JSON.stringify(la.checks));
for(const n of ['科教园','西江']) {
 const s=c.metro.stations.find(q=>q.name===n), pair=n==='科教园'?[3,9,10]:[5,6,10];
 assert.deepEqual(s.lines,pair);
 for(const q of pair) for(const r of pair) if(q!==r) {
  const a=la.stations[s.id].waitPoints.find(x=>x.lineId===q),b=la.stations[s.id].waitPoints.find(x=>x.lineId===r);
  const p=la.graph.findPath(a.node,b.node,{stepFree:true});assert.ok(p,n+' 无障碍 '+q+'→'+r);
  assert(!p.edges.some(k=>la.graph.edges[k].type==='gate'),n+' 站内换乘不用重复刷闸机');
 }
}
for(const q of LL.stations){
 assert.ok([...name(q.id)].every(c=>PY[c]),name(q.id));
 assert(la.stations[q.id].entrances.filter(e=>!e.closed).length>=2,name(q.id)+' 车站无开放出入口');
}
const L=metroNet(c).lineById.get(10);
const air=c.metro.airportTransfer;
assert(air&&air.metres<30);
assert.equal(air.from.label,'B口'); assert.equal(air.to.label,'B口');
for(const f of [(a,b)=>op.metroRoute(a,b),(a,b)=>metroRouteLite(c,a,b)]) {
  for(const [a,b] of [[air.from,air.to],[air.to,air.from]]) {
    const route=f(a.sid,b.sid);
    assert.equal(route.segments.length,1);
    assert.deepEqual(metroLegs(route).map(q=>q.type),['metroOut','walk','metroIn']);
  }
}
const routes=[];
for(const dir of [1,-1]) {
 const ids=(dir>0?LL.stations:LL.stations.slice().reverse()).map(q=>q.id);
 const local=ln.ref[dir],fast=ln.fastRef[dir], f=dir>0?AIRPORT_FAST_NAMES:[...AIRPORT_FAST_NAMES].reverse();
 assert.deepEqual(local.path.stops.map(q=>q.stationId),ids);
 for(const dep of ['+','-']) for(const arr of ['+','-']) {
  const p=la.tripPath(10,dir,dep,arr,{express:true});
  assert.deepEqual(p.stops.map(s=>name(s.stationId)),f);
  assert.equal(p.pieces.filter(s=>s.elem.startsWith('10:E')).length,5);
  assert.equal(p.zones.filter(z=>z.id.startsWith('10:BY')).length,10);
 }
 const r=op.metroRoute(ids[0],ids.at(-1));
 assert(r.segments.some(x=>x.lineId===10&&x.express&&x.stations.length===6),JSON.stringify(r));
 assert(metroRouteLite(c,ids[0],ids.at(-1)));
 for (const q of LL.bypass) {
  const x=(q.a+q.b)/2, track=dir>0?'+':'-';
  const a=LL.tracks[track].at(x),b=LL.tracks['E'+track].at(x);
  assert(Math.hypot(a.x-b.x,a.z-b.z)>9);
 }
 assert(local.runTime-fast.runTime>9*60);
 assert(fast.runTime < 1250, "越行道岔不应让快车反复降至 50–60 km/h");
 routes.push({dir,local:local.runTime,fast:fast.runTime});
}
const prep=prepLine(la,LL);
const r=LL.bypass.at(-1); const mesh=buildSegment(la,prep,Math.floor((r.a+BYPASS_FAN+75)/SEG));
assert(mesh.ug && mesh.G.rail.count>0);
const m=op.addPlayerTrain({lineId:10,dir:1,mode:'ATO',express:true});
assert.equal(m.path.stops.length,6);op.removePlayerTrain();
for(const [id,l] of op.lines) if(id!==10){for(const t of l.trains.slice())op._removeTrain(t);op.lines.delete(id);}
const previous=new Map(), overtake={1:0,[-1]:0}, completion={};
const emergency = [], skipped = [];
op.onEvent=(ev,e)=>{
 if(e.line!==10)return;
 if(ev==='atpEB')emergency.push(e);
 if(ev==='skip')skipped.push(e);
 if(ev!=='terminal')return;
 const t=ln.trains.find(x=>x.id===e.train);
 if(t)completion[t.dir+':'+t.express]=(completion[t.dir+':'+t.express]||0)+1;
};
for(let j=0;j<3600*4;j++){
 op.update(.25,{timeOfDay:8});
 if(j%4)continue;
 const seen=new Set();
 for(const a of ln.trains)for(const b of ln.trains){
  if(a===b)continue;
  for(const v of a.occ)for(const w of b.occ) if(v.elem===w.elem)assert(Math.min(v.sMax,w.sMax)-Math.max(v.sMin,w.sMin)<.1,`same rail ${a.id}/${b.id} at ${op.time}`);
  if(a.dir!==b.dir||!a.express||b.express)continue;
  const k=a.id+'-'+b.id, p=(a.s-b.s)*a.dir;seen.add(k);
  if(previous.get(k)<0&&p>=0&&a.trackElem.startsWith('10:E')&&b.trackElem==='10:'+ (a.dir===1?'+':'-'))overtake[a.dir]++;
  previous.set(k,p);
 }
 for(const k of previous.keys())if(!seen.has(k))previous.delete(k);
}
for(const d of [1,-1]){
 assert(overtake[d]>=5,`direction ${d} must actually overtake`);
 for(const f of [true,false])assert(completion[d+':'+f]>=2,`stalled service ${d} ${f}`);
}
Math.random = previousRandom;
assert.deepEqual(emergency,[], '高峰混跑不应触发 ATP 紧急制动');
assert.deepEqual(skipped,[], '高峰混跑不应漏停');
console.log({emergency:emergency.length,skipped:skipped.length,routes,overtake,completion,lines:c.metro.lines.length,stations:c.metro.stations.length,open:la.checks.entranceCount,operatingKm:L.length/1000});
