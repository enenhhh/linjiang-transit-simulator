// 102 / 4 / 72 路沿线的实际路段，固定司机、前车放行时间和相邻车流，不放入额外随机乘客。
// 正常回归：node tests/road-paused-merge.test.mjs；加 --sweep 运行 672 组闭合空当压力回放。
// 版本对照：node tests/road-paused-merge.test.mjs --src=../before/src
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const before = process.argv.find(v => v.startsWith('--src='))?.slice(6);
const src = before ? pathToFileURL(resolve(before) + '/') : new URL('../src/', import.meta.url);
const { buildCity } = await import(new URL('city.js', src));
const { Traffic } = await import(new URL('traffic.js', src));
const { obbOverlap } = await import(new URL('physics.js', src));
const { tuneCarDriver } = await import(new URL('road_driver.js', src));
const city = buildCity(20261029);
// 压测只运行道路车辆，保留真实车道和路口几何，不重复初始化不发车的全城公交排班表。
const sweep = process.argv.includes('--sweep');
const network = sweep ? Object.assign(Object.create(city), {lines:[], busDepots:[], depots:[]}) : city;
const make = () => new Traffic(null, network, null, {
  driverSeed:201, maxCars:0, maxBikes:0, maxPeds:0, maxBuses:0, passengerRate:0
});
const roads = [[13295,-1,'南湖路'], [13108,-1,'滨江北路'], [13309,1,'东湖路']];
function car(t,e,dir,s,lane,v=0) {
  const a = {id:t._nid++, type:'car', kind:'sedan', e, dir, s, lane, lanePos:lane, v, acc:0,
    len:4.7, wid:1.82, mode:'lane', route:[], vf:1, latExtra:0, waitT:0, blockT:0, honkCd:0,
    panic:0, flash:0, cutT:0, lcCd:1e4, P:{v0:1, T:1.7, s0:2, a:1.6, b:2, jUp:1.9, jDn:2.8}};
  t._drivers.take(a,'auto',{pace:5,lane:5,horn:4});
  tuneCarDriver(a); t.cars.push(a); t._place(a);
  return a;
}
const round = n => +n.toFixed(4);
function replay(road,dt,from,speed,wait,{crossing=false,deck=false,far=false}={}) {
  const [id,dir,name] = road, e = city.edges[id], t = make();
  assert.equal(e.name, name);
  const start = Math.min(70,city.usableLength(e)*.37), to = 1-from, a = car(t,e,dir,start,from);
  const player = {...city.laneCenter(e,dir,from,start), noHash:true, ped:true};
  player.x -= Math.sin(player.h) * (far ? 255 : 65);
  player.z -= Math.cos(player.h) * (far ? 255 : 65);
  const b = car(t,e,dir,start-(crossing ? 1.9 : 12),to,speed);
  b.vf = speed / (e.speedLimit/3.6*b.P.v0);
  if (deck) {
    // 相同平面投影、不同高程：桥上的车不是桥下并线的障碍。
    b.y += 8; t.cars.pop(); t.extraObstacles.push(b);
  }
  const front = { ...city.laneCenter(e,dir,from,start+a.len+a.P.s0-.15), speed:0, len:a.len, wid:a.wid };
  if (!crossing) {
    t.extraObstacles.push(front);
    t._rebuildHash(null);
    assert(t._lcSafe(a,to), '开始打灯时必须满足真实后车安全距离');
    a.lc = {target:to,phase:'signal',t:2,from,latV:0,mandatory:true};
  } else {
    // 车身已压线且刹停时，后车来到侧面。不能退回，也不应继续切到后车身上。
    const k=.35;
    a.lanePos=from+(to-from)*k*k*k*(k*(6*k-15)+10);
    a.lc = {target:to,phase:'move',t:3*k,dur:3,from,latV:0,mandatory:true};
    t._place(a);
    assert(!obbOverlap(a,b));
  }
  const firstPlan = a.lc;
  let peak=0, stopped=0, hold=0, backtrack=0, maxSlide=0, moved=false, worstStep=0;
  for (let i=0; i<Math.round((sweep ? 12 : wait+8)/dt); ++i) {
    if (i*dt >= wait) {
      front.speed = Math.min(8,front.speed+dt*2.4);
      front.x += Math.sin(front.h)*front.speed*dt; front.z += Math.cos(front.h)*front.speed*dt;
    }
    if (deck) { b.x+=Math.sin(b.h)*speed*dt; b.z+=Math.cos(b.h)*speed*dt; b.speed=speed; }
    const pos = a.lanePos;
    t.update(dt,{timeOfDay:12,player});
    if (sweep && (a.mode!=='lane' || b.mode!=='lane' || a.e!==e || b.e!==e)) break;
    const dx = (a.lanePos-pos)*(to-from)*e.laneWidth;
    worstStep=Math.max(worstStep,Math.abs(dx));
    peak=Math.max(peak,obbOverlap(a,b)?.depth||0, crossing ? 0 : obbOverlap(a,front)?.depth||0);
    if (a.lc?.phase==='move' && !a.lc.returning) moved=true;
    if (a.v<.25) { stopped+=dt; maxSlide=Math.max(maxSlide,Math.abs(dx)); }
    if (crossing && a.v>=.25 && Math.abs(a.s-b.s)<a.len && Math.abs(dx)<1e-6) hold+=dt;
    if (a.lc===firstPlan && dx<0) backtrack-=dx;
  }
  assert(moved && (crossing || stopped>1));
  if (sweep) return {peak,progress:a.s-start,canceled:!!firstPlan.returning};
  assert.equal(a.e,e); assert.equal(a.mode,'lane');
  assert(maxSlide<1e-9); assert(worstStep<.49);
  const report = {name,dt,from,speed,wait,crossing,deck,far,peak:round(peak),
    canceled:!!firstPlan.returning,hold:round(hold),backtrack:round(backtrack),progress:round(a.s-start),lane:round(a.lanePos)};
  console.log(JSON.stringify(report));
  if (!before) {
    assert.equal(peak,0,'真实车身不应发生交叠');
    assert(a.s>start+4,'不能靠锁死纵向速度规避冲突');
    assert(backtrack<1e-9);
    if (crossing) assert(hold>0,'已跨线的车辆要等相邻车驶离');
    if (crossing || deck || wait<2) assert.equal(a.lanePos,to,'空当恢复后应能继续并线');
    else assert(firstPlan.returning,'仍在原车道时，失去空当应放弃旧计划；允许冷却后重新打灯');
  }
  return report;
}
const results=[];
if (sweep) {
  const streets = [[540,1,'新华路'],roads[0],[14738,-1,'云栖南大道'],roads[1],
    [10595,1,'和平路'],[13777,-1,'东环路'],roads[2]];
  for (const road of streets) for (const from of [0,1]) for (const dt of [.1,.05])
    for (const speed of [1.5,2,2.5,3]) for (const wait of [2,3,4,5,6,7])
      results.push(replay(road,dt,from,speed,wait));
  const hits = results.filter(q=>q.peak>0).length;
  console.log('7 条街道，逼近中并线压力测试，非实际事故率',{
    cases:results.length,hits,maxDepth:round(Math.max(...results.map(q=>q.peak))),
    canceled:results.filter(q=>q.canceled).length,
    meanProgress:round(results.reduce((n,q)=>n+q.progress,0)/results.length)});
  if (!before) assert.equal(hits,0);
  process.exit(0);
}
for (const road of roads) {
  results.push(replay(road,.1,0,1.5,6));
  results.push(replay(road,.05,1,2,5));
}
for (const dt of [.1,1/60]) {
  results.push(replay(roads[0],dt,0,1.5,0,{crossing:true}));
  results.push(replay(roads[1],dt,1,1.5,6,{deck:true}));
  results.push(replay(roads[2],dt,0,1.5,1.2));
}
results.push(replay(roads[0],.1,0,1.5,6,{far:true}));
console.log('暂停并线回放', {cases:results.length,overlap:results.filter(q=>q.peak>0).length,
  maxDepth:Math.max(...results.map(q=>q.peak))});
