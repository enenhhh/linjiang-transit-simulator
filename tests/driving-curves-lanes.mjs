// 102 路所在双臂弯/反向、同速并排/前后错位，完整进口跟驰及转弯控制。
// node tests/driving-curves-lanes.mjs [--src=/path/to/old/src]
// 另外构造变窄、禁转、匝道等负例，防止用“所有右转都走原道”凑通行。
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const supplied=process.argv.find(a=>a.startsWith('--src='))?.slice(6);
const dirUrl=supplied?pathToFileURL(resolve(supplied)+'/'):new URL('../src/',import.meta.url);
const lib=n=>import(new URL(n+'.js',dirUrl));
const [{buildCity},{Traffic},{tuneCarDriver},{getApproachLanes,canLaneTurn,preferredLane}]=
 await Promise.all(['city','traffic','road_driver','lane_rules'].map(lib));
const c = buildCity(20261029), n = c.nodes[7108];

// 分离轴定理：两辆有向矩形在四个候选轴上最大的间隔。正值即车身分离。
function spacing(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const cs = Math.abs(Math.cos(a.h - b.h)), sn = Math.abs(Math.sin(a.h - b.h));
  const axis = (p, q) => Math.max(
    Math.abs(dx * Math.sin(p.h) + dz * Math.cos(p.h)) - (p.len + q.len * cs + q.wid * sn) / 2,
    Math.abs(dx * Math.cos(p.h) - dz * Math.sin(p.h)) - (p.wid + q.wid * cs + q.len * sn) / 2);
  return Math.max(axis(a, b), axis(b, a));
}

for (const [e, out] of [[c.edges[14809], c.edges[11274]], [c.edges[11274], c.edges[14809]]]) {
  const dir = e.b === n.id ? 1 : -1, od = out.a === n.id ? 1 : -1;
  const t = new Traffic(null, c, null, { driverSeed: 7331, maxBuses: 0, maxCars: 0, maxPeds: 0, maxBikes: 0 });
  t.busLanePeak = true;
  const turn = c.turnType(n.id, e, dir, 0, out, od), approach = getApproachLanes(c, e, dir);
  for (const k of [0,1]) {
    const car = { e, dir, lane: k };
    assert(canLaneTurn(approach, k, turn, {busLanePeak: true}), '入口有合法通行标线');
    assert.equal(preferredLane(approach, turn, {currentLane:k, busLanePeak:true}), k, '无需为折弯横向并线');
    assert.equal(t._outLane(car, {edge:out, node:n.id, dir:od, tt:turn}), k, '实际出弯道相符');
  }
  assert.equal(t._outLane({e,dir,lane:1}, {tt:'uturn',node:n.id,edge:e,dir:-dir}), 0, '不改变掉头');

  const U = c.usableLength(e), dt = .05;
  function add(lane, s) {
    const a = {
      id: 100 + lane, type: 'car', kind: lane ? 'pickup' : 'sedan', e, dir, lane, lanePos: lane,
      mode:'lane', s, v:4, vf:1, acc:0, len:lane ? 5.35 : 4.7, wid:lane ? 1.9 : 1.82,
      latExtra:0, waitT:0, blockT:0, honkCd:0, panic:0, flash:0, cutT:0, lcCd:10,
      route:[{edge:out.id, dirSign:od}], P:{v0:1, T:1.6, s0:2, a:1.6, b:2, jUp:1.9,
        jDn:2.8, p:.3, th:.3, cool:10, honk:3.5, yellow:'smart'},
    };
    t._drivers.take(a,'auto',{pace:5,lane:5,horn:5});
    tuneCarDriver(a); t._place(a); t._decide(a); t.cars.push(a);
    return a;
  }
  for (const diff of [0, 1.8, -1.8]) {
    t.cars.length = 0; t.junctionOcc.clear();
    const A = add(0, U - 12 + diff), B = add(1, U - 12);
    let minimumSeparationM = Infinity, overlapFrames = 0, time = 0;
    const clear = new Map(), ctx = {weather:'clear',timeOfDay:8};
    for (let i = 0; i < 60 / dt; i++) {
      t.time += dt; t._dt = dt; t._rebuildHash(null);
      for (const a of t.cars) {
        if (a.e === out) {
          // 已出弯的车继续前进，不因测试只观测这一个弯而停在出口。
          if (!clear.has(a.id)) clear.set(a.id,[time,a.lane]);
          a.s += a.v * dt;
        } else if (a.mode === 'turn') t._updateTurnAgent(a, dt, ctx);
        else t._updateLaneAgent(a, dt, ctx);
        t._place(a);
      }
      const gap = spacing(A,B);
      minimumSeparationM = Math.min(minimumSeparationM, gap);
      if (gap < 0) overlapFrames++;
      if (clear.size === 2) break;
      time += dt;
    }
    console.log('pair',JSON.stringify({edge:e.id,diff,clear:[...clear],minimumSeparationM,overlapFrames,time}));
    assert(clear.size === 2 && clear.get(100)[1] === 0 && clear.get(101)[1] === 1, '各走各道，均应通过');
    assert(minimumSeparationM > .1 && overlapFrames === 0, '全过程车身必须留正间隙');
  }
}
// 入口北向，接西侧出口：两臂同宽时为随弯；任何真实冲突或路权差异都不能继续套此规则。
const nominal={lanes:2,laneWidth:3.5,oneway:0};
function setup(near={},far={},options={}) {
 const a={...nominal,id:0,a:1,b:0,dir:{x:0,z:1},...near};
 const b={...nominal,id:1,a:0,b:2,dir:{x:-1,z:0},...far};
 const edgeIds=options.third?[0,1,2]:[0,1];
 const city={edges:[a,b,{...nominal,id:2,a:0,b:3,dir:{x:0,z:1}}],nodes:[{id:0,edges:edgeIds},{id:1,edges:[0]},{id:2,edges:[1]},{id:3,edges:[2]}],
   canTurn:(_n,from,to)=>!(options.ban && from===a && to===b)};
 return getApproachLanes(city,a,1);
}
assert.equal(setup().continuation,1);
for (const [name,a,b,opts] of [
 ['多岔',{},{},{third:true}],['缩道',{},{lanes:1}],['加宽一道',{},{lanes:3}],
 ['车道宽度不同',{},{laneWidth:4.1}],['进口高架',{gradeSep:true},{}],['出口高架',{},{gradeSep:true}],
 ['进口匝道',{ramp:true},{}],['出口匝道',{},{ramp:true}],['进口环岛',{roundaboutRole:'ring'},{}],
 ['出口环岛',{},{roundaboutRole:'exit'}],['出口公交道',{},{busLane:true}],['进口公交道',{busLane:true},{}],
 ['禁转',{},{},{ban:true}],['逆行出口',{},{oneway:-1}],
 ['错向BRT',{lanes:3,busLane:true,brt:true,brtDir:1},{lanes:3,busLane:true,brt:true,brtDir:2}]
]) assert.equal(setup(a,b,opts).continuation,undefined,name+'不能作为同车道接续');
const bus=setup({busLane:true},{busLane:true});
const forward=bus.exits.find(x=>x.edgeId===1).turn;
assert.equal(bus.continuation,1);
assert(!canLaneTurn(bus,1,forward,{busLanePeak:true}));
assert(canLaneTurn(bus,1,forward,{busLanePeak:true,busOK:true}));
assert(canLaneTurn(bus,1,forward,{busLanePeak:false}));
console.log('15 exclusion cases plus peak, permitted and off-peak checks passed');
