// 在 4 路实路网、手机车流密度、实际车辆/乘客/信号控制器中重放和平桥。无渲染，禁用非游戏加速。
// node tests/road-bridge-replay.mjs [--full] [--no-bridge-signals] [--src=../baseline/src]
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const arg = k => process.argv.find(x=>x.startsWith('--'+k+'='))?.slice(k.length+3);
const src = arg('src') ? pathToFileURL(resolve(arg('src')) + '/') : new URL('../src/', import.meta.url);
const {buildCity} = await import(new URL('city.js',src));
const {SignalSystem} = await import(new URL('signals.js',src));
const {defaults} = await import(new URL('settings.js',src));
const seedRng = seed => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const c = buildCity(), line = c.lines.find(x=>x.name==='4路');
const round = v => +v.toFixed(2);
const cases = [[515,456789,12+7/60,.08333333,false], [515,56,8,.1,true], [626,802,17.5,.1,true],
  [515,3725,17,.05,true], [626,11021,12+7/60,.08333333,true], [515,2126,12+7/60,.08333333,false]];
const full = process.argv.includes('--full'), without = process.argv.includes('--no-bridge-signals');
if (without) for (const n of c.nodes) if (n.bridgeHeadSignal) n.signal = false;
for (const [index,[node,seed,start,dt,free]] of cases.entries()) {
  if (arg('cases') ? !arg('cases').split(',').includes(index+'') : !full && index) continue;
  // 每个场景重置模块级 PRNG；保留同一张地图、同一批道路和车辆设置。
  Math.random = seedRng(456789);
  const {Traffic} = await import(new URL('traffic.js?run='+index,src));
  const {PassengerSystem} = await import(new URL('passengers.js?run='+index,src));
  const sig = new SignalSystem(c);
  const setup = {...defaults,driverSeed:seed};
  const t = new Traffic(null,c,sig,setup), pax = new PassengerSystem(null,c,setup);
  t.mobileFactor = .8;
  const g = t._routeGeo(line.id,false), j = g.lines.find(v=>v.node===node), e = c.edges[j.edge];
  assert.equal(j.edge,node===515 ? 10280 : 10595);
  const pl = {...c.laneCenter(e,j.dirIn,node===515?2:0,c.usableLength(e)-24),speed:0,len:12,wid:2.55,
    indicator:node===515?'right':'left', noHash:free};
  const dur = +(arg('dur') || 300), entries = new Set(), bins = [], arrivals = [];
  let streak = null, maxGap = 0, maxWait = 0, worst = null, turns = 0, pedYields = 0, conflicts = 0, stalled = 0, routeApproach = 0, pedStarts = 0, badStarts = 0, pedDone = 0;
  const active = new Set();
  for (let i=0; i<dur/dt; ++i) {
    const tod = start + i*dt*4/3600;
    sig.update(dt);
    t.update(dt,{player:pl,timeOfDay:tod,weather:'clear',grip:1,passengers:pax});
    pax.update(dt,{player:pl,timeOfDay:tod,buses:t.buses,weather:'clear'});
    const bin = Math.min(Math.floor(i*dt/30),Math.ceil(dur/30)-1);
    bins[bin] ??= 0;
    let waiting = false;
    for (const a of t.cars) {
      if (a.mode === 'turn' && a.jn === node && !entries.has(a.id)) {
        entries.add(a.id); bins[bin]++; streak = null;
        if (a.e.id === j.edge) {
          routeApproach++;
          if (a.lane === (node===515?2:0)) arrivals.push(round(t.time));
          if (a.decision?.edge.id === j.edgeOut) turns++;
        }
      }
      if (a.mode !== 'lane' || t.endNode(a.e,a.dir)!==node || c.usableLength(a.e)-a.s-a.len/2-.3 > 15) continue;
      if (a._yieldPed) pedYields++;
      if (a.v < .3) waiting = true;
      if (a.waitT > maxWait) {
        maxWait = a.waitT;
        worst = [a.id,a.e.id,a.lane,a.lc?.phase||'-',round(c.usableLength(a.e)-a.s-a.len/2-.3),round(t.time)];
      }
      if (a._rcNode===node && a._rcGrantT!=null && a.v<.3 && t.time-a._rcGrantT > 2.5) stalled++;
    }
    if (waiting) {
      streak ??= t.time;
      maxGap = Math.max(maxGap,t.time-streak);
    } else streak = null;
    for (const p of t.peds) {
      if (p.mode === 'cross' && p.node === node && !active.has(p)) {
        active.add(p); pedStarts++;
        if (sig.isSignalized(node) && !sig.pedState(node,p.e.id).walk) badStarts++;
      } else if (p.mode !== 'cross' && active.delete(p)) pedDone++;
    }
    const keys = new Set();
    for (const record of t.roadControl.snapshot(node).granted) {
      for (const key of record.conflictKeys) {
        if (keys.has(key)) conflicts++;
        keys.add(key);
      }
    }
  }
  console.log(JSON.stringify({node,index,seed,start:round(start),dt,free,dur,signals:sig.isSignalized(node),
    entries:entries.size,routeApproach,turns,bins,maxGap:round(maxGap),maxWait:round(maxWait),worst,
    stalled:round(stalled*dt),pedYields:round(pedYields*dt),pedStarts,pedDone,badStarts,conflicts,arrivals}));
  assert.equal(conflicts,0);
  assert.equal(badStarts,0);
  if (!arg('src') && !without && dur===300) {
    assert(sig.isSignalized(node));
    assert(maxWait < 100 && entries.size > 40, '桥头排队超出一轮信号周期或流量异常');
  }
}

