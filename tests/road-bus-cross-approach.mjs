// 102 路回程：相邻两处右转仅隔约 35 m。复现前一处转弯中排队、下一处持续有横向车流。
// node tests/road-bus-cross-approach.mjs
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { SignalSystem } from '../src/signals.js';
const city = buildCity(20261029);
const line = city.lines.find(l => l.name === '102路');
function trial(dt, mode, speed=0, blocked=false, red=false) {
  const signals = new SignalSystem(city, 365102);
  const T = new Traffic(null, city, signals, {driverSeed:365102, maxBuses:0,maxCars:0,maxPeds:0,maxBikes:0,busPriority:false});
  const b = T.addRideBus(line.id, mode, 'b12', true);
  const gates = b.geo.lines;
  const L = gates.find(l=>l.node===1092), prev = gates[gates.indexOf(L)-1];
  assert.equal(prev.node,7108);
  assert.ok(L.s-prev.s>34 && L.s-prev.s<36);
  assert(!signals.isSignalized(L.node));
  const start = L.s - b.len * .5 - .3 - 19.75;
  Object.assign(b,{s:start,v:speed,acc:0,pi:0,stopIdx:b.geo.stopAt.findIndex(q=>q.s>start),skipChance:0});
  T._placeBus(b);
  const node = city.nodes[L.node];
  // Model a succession of approaching vehicles at the same relative position on the cross street.
  const p = T._busXZ(b,L.s-1,true), h = Math.atan2(Math.sin(p.h)+Math.sin(b.h),Math.cos(p.h)+Math.cos(b.h)) + Math.PI/2, r = city.nodeRadius(node) + 4;
  const cross = {kind:'sedan',speed:8,x:node.x-r*Math.sin(h),z:node.z-r*Math.cos(h),h,len:4.7,wid:1.85,y:b.y};
  T.extraObstacles.push(cross);
  if (red) {
    const raw = signals.rawState.bind(signals);
    signals.rawState = (n,e) => n===L.node ? {color:'red',remain:60} : raw(n,e);
  }
  if (blocked) {
    T.extraObstacles.push({kind:'sedan',speed:0,x:b.x+Math.sin(b.h)*9.1,z:b.z+Math.cos(b.h)*9.1,h:b.h,len:4.7,wid:1.85,y:b.y});
  }
  const tick = () => {
    T._dt=dt; T.time+=dt; signals.update(dt);
    T._rebuildHash(null);
    T._updateBus(b,dt,{weather:'clear',timeOfDay:8});
  };
  const left = ()=>L.s-b.s-b.len*.5-.3;
  let conflicts=0, peak=0, min=left(), peakA=0;
  for(let k=0;k<30/dt;k++) {
    tick();
    if (T._busCrossConflict(b,b.geo,L,left())) conflicts++;
    peak=Math.max(peak,b.v); peakA=Math.max(peakA,b.acc); min=Math.min(min,left());
  }
  const result={dt,mode,speed,blocked,red,peak,peakA,min,held:b.v,conflicts,travel:b.s-start};
  T.extraObstacles.length=0;
  for(let k=0;k<14/dt;k++) tick();
  result.clearance=-left();
  console.log(result);
  return result;
}
for (const dt of [.1, .05]) {
  for (const mode of ['slow','normal','extreme']) {
    const x=trial(dt, mode);
    assert.equal(x.conflicts,Math.round(30/dt));
    assert.ok(x.peak<1.8 && x.peakA<=.56 && x.min>.5 && x.min<2 && x.held<.05);
    assert.ok(x.clearance>5);
  }
  const y=trial(dt,'normal',0,true);
  assert.ok(y.travel<.1 && y.clearance>5);
  const z=trial(dt,'normal',0,false,true);
  assert.ok(z.min>.5 && z.held<.05 && z.clearance<0);
}
