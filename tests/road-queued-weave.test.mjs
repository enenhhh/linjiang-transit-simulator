// 164 路御景华庭后右转接左转：二环路只有 68 米，三次独立并线。
// 复核侧方队列、打灯竞争、同路公交及交给下一辆车的条件。node tests/road-queued-weave.test.mjs
import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {Traffic} from '../src/traffic.js';
import {mergeLimit} from '../src/merge_courtesy.js';
import {tuneCarDriver} from '../src/road_driver.js';

const city = buildCity(20261029), route = city.lines.find(l => l.name === '164路');
const style = {pace:5, lane:5, horn:4};
function prepare(dt, variant) {
  const t = new Traffic(null,city,null,{driverSeed:365102,maxBuses:0,maxCars:0,maxBikes:0,maxPeds:0,passengerRate:0});
  const g = t._routeGeo(route.id,false), turn = g.lines.find(l => l.node === 143), e = city.edges[turn.edge];
  assert.equal(e.lanes,4);
  const pos = city.usableLength(e) - 29.43;
  function coach(s, lane) {
    const b = t._addBus(route,false,turn.s + s - city.usableLength(e),0,'b8','auto',style);
    Object.assign(b,{v:0,acc:0,laneOffset:-lane*3.5,laneStep:-lane*3.5});
    t._placeBus(b); return b;
  }
  function car(s, lane) {
    const a = {id:t._nid++, type:'car', kind:'sedan', e, dir:turn.dirIn, lane, lanePos:lane, mode:'lane',
      len:4.7,wid:1.82,s,v:0,acc:0,panic:0,latExtra:0,route:[],P:{v0:1,T:1.7,s0:2,a:1.6,b:2,jUp:1.9,jDn:2.8}};
    t._drivers.take(a,'auto',style); tuneCarDriver(a); t.cars.push(a); t._place(a); return a;
  }
  const b=coach(pos,1);
  b._turnGapStep=-7; b._lcWait=18;
  const coachBehind=variant.startsWith('bus');
  const f=coachBehind?coach(pos-16.2,2):car(pos-14.55,1);
  const lead=car(pos + (variant === 'side-hold' ? 4.8 : 8),1);
  if (variant==='bus-new') b._lcWait=1;
  if (variant==='bus-fast') f.v=3;
  if (variant==='bus-panicking') f.panic=1;
  if (variant==='bus-leaving') f.departT=1;
  if (variant==='bus-conflict') f._mergeStep=-10.5;
  if (variant==='bus-crossroad') f.roadNode=143;
  if (variant==='bus-side') f._turnGapStep = -10.5;
  if (variant==='bus-passing') f._pass = {phase:'signal',left:-10.5};
  if (variant==='bus-entering') f.laneStep = -10.5;
  if (variant==='bus-stop') f.state='dwell';
  if (variant==='bus-deadhead') b.inService=false;
  if (variant==='deck') f.y+=8;
  if (variant==='quick') f.v=8;
  if (variant==='move') f.lc={phase:'move',target:0};
  let other;
  if (variant==='signal') {other=car(f.s+9,0);other.v=.45;}
  const limit=()=>mergeLimit(f,t.time);
  const tick=()=>{t.time+=dt;t._dt=dt;t._rebuildHash(null);return limit();};
  for (let i=0;i<Math.round(2/dt);++i) tick();
  if (!['signal','bus','queue','side-hold'].includes(variant)) return assert.equal(limit(),Infinity,variant);
  assert.equal(limit(),0,variant);
  if (other) {
    other.lc={phase:'signal',target:1};
    for (let i=0;i<Math.round(3/dt);++i) assert.equal(tick(),0,'打灯不应抹掉低速队列的既有留位');
    assert.equal(f._mergeYield?.key,other.id);
    other.lc=null;
  }
  if (variant==='side-hold') {
    for (let i=0;i<Math.round(80/dt);++i) tick();
    assert.equal(limit(),0,'同向侧车仍在停顿，不能把 75 秒都当成可并线时间');
    for (let i=0;i<Math.round(30/dt);++i) tick();
    return assert.equal(limit(),Infinity,'即使侧车不动，额外留位也不得超过 35 秒');
  }
  if (variant==='queue') {
    for (let i=0;i<Math.round(95/dt);++i) tick();
    return assert.equal(limit(),Infinity,'没有机会时禁止反复压停同一辆车');
  }
  lead.s+=7; t._place(lead);
  for (let i=0;i<Math.round(7/dt);++i) tick();
  assert.equal(limit(),Infinity,'侧车离开后的让行窗口必须有上限');
}
for (const dt of [.05,.1]) {
  for (const variant of ['signal','queue','side-hold','bus','bus-new','bus-fast','bus-panicking',
      'bus-leaving','bus-conflict','bus-crossroad','bus-side','bus-passing','bus-entering','bus-stop','bus-deadhead','deck','quick','move']) prepare(dt,variant);
  console.log('二环路短连接：礼让和退出条件检查通过，dt =',dt);
}

// 高峰拥堵时先右转，接 68 m 四车道再左转。观察三次真实授权，保持车速与横移绑定。
function connection(dt, type) {
  const t = new Traffic(null,city,null,{driverSeed:365102,maxBuses:0,maxCars:0,maxBikes:0,maxPeds:0,passengerRate:0});
  const g=t._routeGeo(route.id,false), L=g.lines.find(l=>l.node===143), e=city.edges[L.edge];
  const U=city.usableLength(e);
  const b=t._addBus(route,false,L.s-38.1-(type==='b8'?4:6),0,type,'auto',style);
  Object.assign(b,{v:0,acc:0,laneOffset:0,laneStep:0});
  t._placeBus(b);
  const lead={id:t._nid++, type:'car', kind:'sedan', e, dir:L.dirIn, lane:1, lanePos:1, mode:'lane',
    len:4.7,wid:1.82,s:U-19,v:0,acc:0,panic:0,latExtra:0,route:[],P:{v0:1,T:1.7,s0:2,a:1.6,b:2,jUp:1.9,jDn:2.8}};
  t._drivers.take(lead,'auto',style); tuneCarDriver(lead); t.cars.push(lead); t._place(lead);
  const steps=[];
  for(let i=0;i<80/dt;i++){
    // 邻道前车固定到 18 秒；之后移除试验障碍。判定以移除前的有效并线为准。
    if(i===18/dt)t.cars=[];
    const prev=b.laneOffset,v=b.v,step=b.laneStep;
    t.time+=dt;t._dt=dt;t._rebuildHash(null);
    t._updateBus(b,dt,{timeOfDay:8,weather:'clear'});
    if(v<.2)assert.equal(b.laneOffset,prev,'停车时不得原地横移');
    if(Math.abs(b.laneStep-step)>2.7)steps.push([b.laneStep,t.time,L.s-b.s-b.len/2]);
    if (b.s+b.len/2>=L.s)break;
  }
  assert.equal(steps.length,3,'没有逐道并入');
  steps.forEach(([l],i)=>assert(Math.abs(l+e.laneWidth*(i+1))<.15));
  assert(steps[1][1]<18 && steps[1][2]>19+lead.len/2+6, '第一步不应耗尽第二步的安全纵向空间');
  assert(b.s+b.len/2>=L.s && Math.abs(b.laneOffset+3*e.laneWidth)<.15, '应在停止线前完成三次独立并线');
  console.log({type,dt,authorized:steps.map(([l,at,d])=>[+l.toFixed(2),+at.toFixed(2),+d.toFixed(2)])});
}
for (const dt of [.05,.1]) for (const type of ['b8','b12']) connection(dt,type);
