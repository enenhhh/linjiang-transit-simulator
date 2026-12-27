// 102 路正向、新车流下易触发：前方社区21刚出站，邻道持续排队，需在新华路左转。
// node tests/road-queued-turn.test.mjs
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { tuneCarDriver } from '../src/road_driver.js';
import { mergeLimit } from '../src/merge_courtesy.js';
const city = buildCity(20261029), line = city.lines.find(l => l.name === '社区21');
const style = { pace:5, lane:5, horn:4 };
function trial(dt, speed=0, delay=5) {
  const T = new Traffic(null,city,null,{driverSeed:365102, maxBuses:0, maxCars:0, maxBikes:0, maxPeds:0});
  const find = rev => T._routeGeo(line.id,rev).lines.find(l => l.node===1292 && l.edge===540 && l.tt==='left');
  const rev = !find(false), L = find(rev), e = city.edges[L.edge];
  assert.equal(e.name,'新华路');
  assert.equal(e.lanes,3);
  const b = T._addBus(line,rev,L.s - 32.4,0,'b12','auto',style);
  Object.assign(b,{v:0,acc:0,stopIdx:b.geo.stopAt.findIndex(s=>s.s>b.s),laneCooldown:1e4});
  T._placeBus(b);
  const U=city.usableLength(e), pos=U+b.s-L.s, h=b.h, dir=L.dirIn;
  const car=(s,lane,v=0) => {
    const a = {id:T._nid++, type:'car', kind:'sedan', e, dir, s, lane, lanePos:lane, v, acc:0,
      len:4.7, wid:1.82, mode:'lane', route:[], vf:1, latExtra:0, waitT:0, blockT:0, honkCd:0,
      panic:0, flash:0, cutT:0, lcCd:1e4, P:{v0:1, T:1.7, s0:2, a:1.6, b:2, jUp:1.9, jDn:2.8}};
    T._drivers.take(a,'auto',style); tuneCarDriver(a); T.cars.push(a); T._place(a);
    return a;
  };
  const side=car(pos,1), trail=car(pos-16.35,1,speed), unrelated=car(pos-18,0);
  let first=null, entry=null, min=Infinity, maxSide=0, released=false, minRear=Infinity;
  const ctx={timeOfDay:8,weather:'clear'};
  // 先停稳排队，再让并排车驶离；后车正常跟驰，不能占用公交的目标空位。
  for (let i=0;i<(delay+12)/dt;i++) {
    T.time+=dt; T._dt=dt;
    if (T.time>delay) { side.v=4; side.s+=side.v*dt; T._place(side); }
    T._rebuildHash(null);
    if (Number.isFinite(mergeLimit(trail,T.time))) {
      first??=T.time;
      min=Math.min(min,mergeLimit(trail,T.time));
    } else if(first!==null) released=true;
    if (speed || T.time<=delay) {
      assert.equal(mergeLimit(side,T.time),Infinity);
      assert.equal(mergeLimit(unrelated,T.time),Infinity);
    }
    if (T.time>delay&&!speed) {
      T._updateLaneAgent(trail,dt,ctx);
      T._place(trail);
    }
    const was=b.laneStep, oldV=b.v, oldX=b.laneOffset;
    T._updateBus(b,dt,ctx);
    if (oldV===0 && b.v===0) assert.equal(b.laneOffset,oldX);
    if (T.time<=delay) assert.equal(b.laneOffset,0);
    if (was===0 && b.laneStep<0 && !entry) entry={t:T.time, side:side.s-(U+b.s-L.s)-(b.len+side.len)/2, rear:(U+b.s-L.s)-trail.s-(b.len+trail.len)/2};
    if (b.laneOffset<-.5) minRear=Math.min(minRear,(U+b.s-L.s)-trail.s-(b.len+trail.len)/2);
    maxSide=Math.max(maxSide,-b.laneOffset);
    if (speed && T.time>delay) break;
    if (b.s>L.s) break;
  }
  return {dt,speed,delay,first,entry,min,maxSide,released,minRear};
}
for (const dt of [.05,.1]) {
  const test=trial(dt);
  console.log(test);
  assert.ok(test.first>3 && test.first<5);
  assert.ok(test.min>=-1.4);
  assert.ok(test.entry && test.entry.side>5.7 && test.entry.rear>4.8 && test.entry.t>5);
  assert.ok(test.minRear>2 && test.maxSide>6.8 && test.released);
  assert.equal(trial(dt,12).first,null);
}
