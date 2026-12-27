// node tests/road-diverging-sweeps.test.mjs [--src=../previous/src]
// 在原城路口上验证，不使用简化直角路网。--src 用来对照 1506，只记录旧版的并发能力。
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const before = process.argv.find(x => x.startsWith('--src='))?.slice(6);
const base = before ? pathToFileURL(resolve(before) + '/') : new URL('../src/', import.meta.url);
const mod = name => import(new URL(name + '.js', base));
const [{ buildCity }, { Traffic }, { SignalSystem }, { getApproachLanes, maxUsableLane }] =
  await Promise.all(['city','traffic','signals','lane_rules'].map(mod));
const city = buildCity(20261029), sg = new SignalSystem(city);
const t = new Traffic(null, city, sg, { driverSeed: 365102, maxBuses: 0, maxCars: 0, maxPeds: 0, maxBikes: 0, passengerRate: 0 });
let serial = 0;
function car(node, from, to, lane, truck = false, distance = .05) {
  const e = city.edges[from], edge = city.edges[to];
  const dir = e.b === node ? 1 : -1, out = edge.a === node ? 1 : -1;
  const len = truck ? 7.2 : 5.35, wid = truck ? 2.30 : 2;
  const a = { e, dir, lane, lanePos: lane, len, wid, id: ++serial, v: 0, vf: 1, type: 'car',
    s: city.usableLength(e) - len * .5 - .3 - distance, mode: 'lane', kind: truck ? 'truck' : 'van',
    latExtra: 0, waitT: 0, blockT: 0, honkCd: 0, panic: 0, flash: 0, cutT: 0, lcCd: 1000,
    P: { v0: 1, T: 1.7, s0: 2, a: 1.6, b: 2, p: .3, th: .3, cool: 10, honk: 3.5, yellow: 'smart' },
    route: [{ edge: to, dirSign: out }], decision: { node, edge, dir: out, tt: city.turnType(node, e, dir, lane, edge, out) } };
  t._place(a);
  return a;
}

// 不读取判交代码的缓存结果；用真实车辆姿态逐段插值取样，交叉检查车角投影。
function extent(a) {
  const d = a.decision, out = t._outLane(a, d);
  const pts = city.turnCurve(d.node, a.e, a.dir, a.lane, d.edge, d.dir, out);
  const fx = Math.sin(a.h), fz = Math.cos(a.h);
  const pose = { pts, cum: [0], pi: 0 }, r = {};
  let lo = Infinity, hi = -Infinity;
  function measure(p) {
    const h = p.h - a.h;
    const edge = (a.wid * Math.abs(Math.cos(h)) + a.len * Math.abs(Math.sin(h))) / 2;
    const c = fx * p.z - fz * p.x;
    lo = Math.min(lo, c - edge); hi = Math.max(hi, c + edge);
  }
  measure(a);
  for (let i = 1; i < pts.length; i++)
    pose.cum.push(pose.cum[i-1] + Math.hypot(pts[i].x - pts[i-1].x, pts[i].z - pts[i-1].z));
  for (let i = 1; i < pts.length; i++) for (let j = 0; j <= 8; j++) {
    t._turnPos(pose, pose.cum[i-1] + (pose.cum[i] - pose.cum[i-1]) * j / 8, r);
    measure(r);
  }
  measure(city.laneCenter(d.edge, d.dir, out, 0));
  measure(city.laneCenter(d.edge, d.dir, out, a.len / 2 + 2));
  return { lo, hi };
}

function permit(a, b) {
  const node = a.decision.node;
  assert(t._rcRequest(a, node, .05).granted);
  const ok = t._rcRequest(b, node, .05).granted;
  t._rcRelease(a); t._rcRelease(b);
  return ok;
}
for (const truck of [false, true]) {
  let tested = 0, allowed = 0, minGap = Infinity;
  const nodes = new Set();
  for (const node of city.nodes) {
    if (!node.edges || node.edges.length < 3 || sg.isSignalized(node.id) || node.roundaboutId) continue;
    for (const from of node.edges) {
      const e = city.edges[from];
      if (e.lanes < 2 || e.gradeSep || e.ramp || e.roundaboutRole || e.closed) continue;
      const dir = e.b === node.id ? 1 : -1;
      const app = getApproachLanes(city,e,dir), k = maxUsableLane(e,dir);
      for (let lane = 0; lane < k; ++lane) for (const aa of app.lanes[lane].exits) for (const bb of app.lanes[lane+1].exits) {
        if (aa.turn === 'uturn' || bb.turn === 'uturn' || aa.turn === bb.turn || aa.edgeId === bb.edgeId) continue;
        const a = car(node.id,from,aa.edgeId,lane,truck), b = car(node.id,from,bb.edgeId,lane+1,truck);
        tested++;
        const pass = permit(a,b);
        assert.equal(pass,permit(b,a));
        if (!pass) continue;
        const x = extent(a), y = extent(b);
        const gap = Math.max(y.lo - x.hi,x.lo - y.hi);
        assert(gap >= .50 - 1e-8, [node.id,from,aa.edgeId,bb.edgeId,truck,gap].join('/'));
        minGap = Math.min(minGap,gap);
        allowed++; nodes.add(node.id);
      }
    }
  }
  console.log({ truck, tested, allowed, nodes: nodes.size, minGap });
  if (!before) {
    assert(tested >= 7000);
    assert(allowed >= (truck ? 3300 : 5100) && allowed < tested);
  }
}
// 同进口条件不能掩盖真正交叉、跨线、并道或不支持车身。先小车后货车，防止缓存污染。
const pair = truck => [car(1094,490,10696,0,truck), car(1094,490,4101,1,truck)];
if (!before) assert(permit(...pair(false)));
assert(!permit(...pair(true)));
for (const props of [{lc:{phase:'move'}},{lanePos:.1},{latExtra:.4},{hOff:.1},{wid:2.6},{len:10}]) {
  const [a,b] = pair(false); Object.assign(a,props); assert(!permit(a,b));
}
assert(!permit(car(1292,3881,13366,0),car(1292,3881,14597,1)));
assert(!permit(car(1094,12242,490,0),car(1094,4101,10696,0)));
assert(!permit(car(1094,490,10696,0),car(1094,490,12242,0)));

// 两车按生产控制器真正起步、转弯、出路口。用两车各自纵横轴的分离量检查每一帧。
function margin(a,b) {
  const dx = b.x-a.x, dz = b.z-a.z, c = Math.abs(Math.cos(a.h-b.h)), s = Math.abs(Math.sin(a.h-b.h));
  return Math.max(Math.abs(dx*Math.cos(a.h)-dz*Math.sin(a.h)) - (a.wid + b.wid*c + b.len*s)/2,
    Math.abs(dx*Math.sin(a.h)+dz*Math.cos(a.h)) - (a.len+b.len*c+b.wid*s)/2);
}
for (const [node,from,toA,toB,truck] of [[1094,490,10696,4101,false],[1094,12242,4101,10696,true],[1292,540,3881,14597,true]]) {
  const a = car(node,from,toA,0,truck), b = car(node,from,toB,1,truck);
  t.cars.push(a,b);
  let both = 0, minGap = Infinity, sec = .05, exitedA = false, exitedB = false;
  const dt = .05;
  for (; sec < 40; sec += dt) {
    sg.update(dt);
    t.update(dt,{player:{...city.nodes[node],ped:true,noHash:true},timeOfDay:12});
    minGap = Math.min(minGap,Math.max(margin(a,b),margin(b,a)));
    if (a.mode === 'turn' && b.mode === 'turn' && a.jn === node && b.jn === node) {
      both += dt; assert(t.roadControl.isGranted(node,a.id)); assert(t.roadControl.isGranted(node,b.id));
    }
    exitedA ||= a.e.id === toA; exitedB ||= b.e.id === toB;
    if (exitedA && exitedB) break;
  }
  console.log({node,from,truck,both:+both.toFixed(2),sec:+sec.toFixed(2),minGap});
  if (!before) assert(sec < 40 && minGap > .45);
  if (!before) assert(both > 1);
  while (t.cars.length) t._despawn(t.cars, 0);
}

// 信号路口对向转入同一条路：出入口是否共用车道取决于时段。保留专用道约束。
const N = 1212, line = city.lines.find(x => x.name === '31路');
function turnTrial(hour) {
  const signals = new SignalSystem(city);
  const T = new Traffic(null,city,signals,{driverSeed:365102,maxCars:0,maxBuses:0,maxPeds:0,maxBikes:0,passengerRate:0,busPriority:false});
  T.busLanePeak = hour === 8;
  const b = T.addRideBus(line.id,'normal','b12',true), L = b.geo.lines.find(l => l.node === N);
  const start = L.s - b.len * .5 - .3 - 1.2;
  Object.assign(b,{s:start,pi:0,v:0,acc:0,laneStep:L.offIn,laneOffset:L.offIn,stopIdx:b.geo.stopAt.findIndex(q => q.s>start),skipChance:0});
  T._placeBus(b);
  T._busJC(b,L,false);
  const info = signals.nodes.get(N);
  signals.time = info.gA + info.Y + info.R - info.offset + info.cycle - 5.01;
  return {T,signals,b,L};
}
{
  const {T,b,L} = turnTrial(12);
  const right = () => car(N,12823,519,3,false,.9);
  const blocked = (a,green=true) => {
    a.v = 5;
    T.cars.push(a); T._rebuildHash(null);
    const result = T._busCrossConflict(b,b.geo,L,1.2,green);
    T.cars.pop();
    return result;
  };
  assert.equal(blocked(right()),!!before);
  for (let lane=0;lane<4;lane++) assert(blocked(car(N,12823,12825,lane))); // 真实直行冲突
  assert(blocked(right(),false)); // 仅绿灯时才允许此例外
  assert(blocked(car(N,12823,519,2)));
  for (const attrs of [{decision:null},{lc:{phase:'move'}},{lanePos:2.5},{hOff:.05},{len:10},{wid:3},
                       {mode:'turn',outLane:0,jn:N},{mode:'turn',outLane:2,jn:-1}]) {
    assert(blocked(Object.assign(right(),attrs)),JSON.stringify(attrs));
  }
  // 更换进口方向；不能命中之前的对向结果。
  const side = right();
  side.e = {...side.e,dir:{x:1,z:0}};
  side.dir = city.edges[L.edge].dir.x * L.dirIn > 0 ? 1 : -1;
  assert(blocked(side));
  for (const [field,v] of [['artic',true],['len',18],['_latV',.1],['_yawOff',.05],['laneOffset',L.offIn+.2]]) {
    const saved = b[field];
    b[field] = v; assert(blocked(right()),field);
    b[field] = saved;
  }
  T.busLanePeak = true;
  assert.equal(T._outLane(right(),right().decision),1);
  assert(blocked(car(N,12823,519,2)));
  T.busLanePeak = false;
  assert.equal(blocked(right()),!!before);
}
// 生效样本与反例使用同一司机、绿灯和路口；只改变对向来车。逐帧检查车身，直行仍优先。
function queueTrial(hour,straight,dt) {
  const {T,signals,b,L} = turnTrial(hour);
  const count = straight ? 4 : 9;
  const lane = straight ? 1 : T.maxLane(city.edges[12823],{dir:-1});
  for (let i=0;i<count;i++) T.cars.push(car(N,12823,straight ? 12825 : 519,lane,false,.9+i*7.8));
  let entered=null, cleared=null, minGap=Infinity, departed=0;
  for (let i=0;i<57/dt;i++) {
    signals.update(dt);
    T.update(dt,{player:{x:b.x,z:b.z,h:b.h,noHash:true,ped:true},timeOfDay:hour,weather:'clear',grip:1});
    if (entered==null && b.s + b.len*.5 + .3 > L.s) {
      entered=i*dt-5;
      assert.equal(signals.rawState(N,L.edge).color,'green');
    }
    if (cleared==null && b.s - b.len*.5 > L.sExit) cleared=i*dt-5;
    for (let j=T.cars.length-1;j>=0;--j) {
      const q=T.cars[j];
      minGap=Math.min(minGap,Math.max(margin(q,b),margin(b,q)));
      if (q.e.id!==12823 && q.s>13) { T._despawn(T.cars,j); ++departed; }
    }
  }
  console.log({hour,straight,dt,lane,entered,cleared,departed,minGap});
  assert.equal(departed,count);
  assert(minGap>.5);
  if (!before && !straight && hour===12) assert(entered!=null && entered<6 && cleared!=null && cleared<32);
  else assert(entered!=null && entered>(straight ? 10 : 27));
}
for (const dt of [.1,.05]) {
  queueTrial(12,false,dt);
  queueTrial(8,false,dt);
  queueTrial(12,true,dt);
}
