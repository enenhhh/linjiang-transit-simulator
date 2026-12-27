// 东湖路 15 路实网、实车积分器。在无自然放车干扰的前提下复演并线请求及车距。
// node tests/road-merge-courtesy.test.mjs [--json=/tmp/merge.json]
// 旧版对照：node tests/road-merge-courtesy.test.mjs --src=../before/src --json=/tmp/before.json
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const arg = k => process.argv.find(p => p.startsWith('--' + k + '='))?.slice(k.length + 3);
const src = arg('src') ? pathToFileURL(resolve(arg('src')) + '/') : new URL('../src/', import.meta.url);
const {buildCity} = await import(new URL('city.js', src));
const {Traffic} = await import(new URL('traffic.js', src));
const {tuneCarDriver} = await import(new URL('road_driver.js', src));
const city = buildCity(20261029), line = city.lines.find(l => l.name === '15路');
const make = () => new Traffic(null, city, null, {driverSeed: 201, maxCars:0, maxBikes:0, maxPeds:0, maxBuses:0, passengerRate:0});
const L = make()._routeGeo(line.id, false).lines.find(l => l.node === 1118), e = city.edges[L.edge], dir = L.dirIn;
assert.equal(e.name, '东湖路');
const U = city.usableLength(e), start = U - 320, round = n => +n.toFixed(4);
const place = (s, lane) => city.laneCenter(e, dir, lane, s);
const active = (T, a) => a._mergeYield?.at === T.time && Number.isFinite(a._mergeYield.cap);
const s = a => a.type === 'bus' ? a.s - L.s + U : a.s;
const style = {pace:5, lane:5, horn:4};
function car(T, pos, lane, v = 9) {
  const a = {id: T._nid++, type:'car', kind:'sedan', e, dir, s:pos, lane, lanePos:lane, v, acc:0,
    len:4.7, wid:1.82, mode:'lane', route:[], vf:1, latExtra:0, waitT:0, blockT:0, honkCd:0,
    panic:0, flash:0, cutT:0, lcCd:1e4, P:{v0:1, T:1.7, s0:2, a:1.6, b:2, jUp:1.9, jDn:2.8}};
  T._drivers.take(a,'auto',style); tuneCarDriver(a); T.cars.push(a); T._place(a);
  return a;
}
function bus(T, pos, v = 9) {
  const b = T._addBus(line, false, L.s - U + pos, 0, 'e12', 'auto', style);
  b.v = v; b.laneCooldown = 1e4; return b;
}
const data = {road:e.name, step:.05, units:{gap:'m', t:'s', v:'m/s', a:'m/s²'}, runs:{}};
function replay(kind, mode, dt = .05) {
  const T = make(), f = (kind === 'bus' ? bus(T, start) : car(T, start, 1)), speed = 9;
  const p0 = start + 12 + (f.len + 12)/2, frames = [];
  for (let i = 0; i < Math.round(6 / dt); i++) {
    const t = i * dt, moving = mode === 'steer' || mode === 'both';
    const u = moving ? Math.min(1, Math.max(0, (t - (mode === 'both' ? 1.5 : 0)) / 3)) : 0;
    const lateral = u*u*(3-2*u), rate = 2 * u * (1-u) * e.laneWidth;
    const p = { ...place(p0 + speed*t, lateral), len:12, wid:2.55, speed:Math.hypot(speed, rate),
      indicator:mode === 'signal' || (mode === 'both' && u < 1) ? 'right' : null };
    p.h -= Math.atan2(rate,speed);
    T.update(dt,{weather:'clear', timeOfDay:12, player:p});
    frames.push({t:round(t+dt), v:round(f.v), a:round(f.acc), gap:round(12 + speed*(t+dt) - (s(f)-start)),
      side:round(lateral*e.laneWidth), yielding:active(T,f)});
  }
  const at3 = frames[Math.round(3 / dt)-1], summary = {gap3:at3.gap, v3:at3.v,
    first:frames.find(r => r.yielding)?.t ?? null, minGap:Math.min(...frames.map(q => q.gap)),
    minAcc:Math.min(...frames.map(q => q.a)), minV:Math.min(...frames.map(q => q.v))};
  if (dt === .05) { data.runs[kind+'-'+mode] = {summary,frames}; console.log(kind, mode, summary); }
  return {summary,frames};
}
for (const kind of ['car','bus']) {
  const control = replay(kind,'none'), signal = replay(kind,'signal'), steer = replay(kind,'steer'), both = replay(kind,'both');
  if (arg('src')) continue;
  const bound = kind === 'bus' ? 1.05 : 1.4;
  assert.equal(control.summary.first, null);
  assert(signal.summary.gap3 > control.summary.gap3 + 2.5 && signal.summary.gap3 > 12);
  assert(signal.summary.minAcc >= -bound && signal.summary.first > .1 && signal.summary.first < .7);
  assert(signal.frames.slice(-20).every(q => !q.yielding));
  for (const scenario of [steer,both]) {
    assert(scenario.summary.first != null && scenario.summary.minGap > 7 && scenario.summary.minV > 5);
    assert(scenario.frames.slice(-20).every(q => !q.yielding));
  }
  for (const step of [.1,1/60]) {
    const alt = replay(kind,'both',step);
    assert(Math.abs(alt.summary.gap3 - both.summary.gap3) < .8);
  }
}
if (arg('json')) writeFileSync(arg('json'), JSON.stringify(data));
if (arg('src')) process.exit(0);

// AI 车打灯，但不立刻跨线。后距起初不足；让行真正打开间隙后，才可以进入 move。
for (const kind of ['car', 'bus']) {
  const T=make(), f=kind==='bus' ? bus(T,start) : car(T,start,1);
  const a=car(T,start + (4.7 + f.len)/2 + 11,0);
  a.vf=9 / (e.speedLimit / 3.6 * a.P.v0);
  T._rebuildHash(null);
  assert(!T._lcSafe(a,1) && T._lcSafe(a,1,true));
  a.lc = {target:1,phase:'signal',t:0,from:0,latV:0,mandatory:true};
  let offered = false, gapAtMove, minGap = Infinity;
  for (let i = 0; i < 130; i++) {
    const was = a.lc?.phase;
    T.update(.05,{player:{x:f.x,z:f.z,h:0,noHash:true,ped:true}});
    const gap = s(a) - s(f) - (a.len + f.len) / 2;
    if (was === 'signal' && active(T,f)) offered = true;
    if (was === 'signal' && a.lc?.phase === 'move') gapAtMove = gap;
    minGap = Math.min(minGap,gap);
  }
  console.log('AI 并线 →',kind,{offered,gapAtMove,minGap,lane:a.lanePos});
  assert(offered && gapAtMove > 10 && minGap > 8 && a.lanePos === 1);
}

// 运营公交自主超车：真正触发 signal，再由邻道社会车响应，不能假设所有左灯都是并线。
{
  const T=make(), f=car(T,start,0,10), b=bus(T,start + (12 + f.len)/2 + 16,10);
  b.laneCooldown=0;
  const slow={kind:'sedan',len:4.7,wid:1.82,speed:4};
  T.extraObstacles.push(slow);
  const p0=s(b)+28+(b.len+slow.len)/2;
  let seenSignal=false, react=false, maxOffset=0;
  for (let i=0;i<105;i++) {
    Object.assign(slow,place(p0+i*.05*4,1));
    T.update(.05,{player:{x:f.x,z:f.z,h:0,noHash:true,ped:true}});
    seenSignal ||= b._pass?.phase === 'signal';
    react ||= active(T,f) && f._mergeYield.key === b.id;
    maxOffset=Math.max(maxOffset,-b.laneOffset);
  }
  console.log('公交超车 → 社会车',{seenSignal,react,maxOffset});
  assert(seenSignal && react && maxOffset > 3.4);
}

// 反例：撤灯、两车并排、后车过快、信号路口、不同层高和后方有其他车隔开。
function snapshot({gap=12,v=9,speed=9,indicator='right',d=260,extra={},block=false}={}) {
  const T=make(), f=car(T,U-d-gap-8.35,1,v);
  if (block) car(T,f.s+9,1,v);
  T.player={...place(U-d,0),speed,len:12,wid:2.55,indicator,...extra};
  for(let i=0;i<15;i++) { T.time+=.05; T._trackPlayer(T.player,.05); T._rebuildHash(T.player); }
  return {T,f};
}
for (const options of [{gap:-3},{v:16,speed:2},{d:25},{indicator:'left'},{indicator:'hazard'},
  {block:true},{speed:0},{extra:{ped:true}},{extra:{noHash:true}},{extra:{y:10}},
  {extra:{h:place(start,1).h + Math.PI}}]) {
  const {T,f}=snapshot(options);
  assert(!active(T,f),JSON.stringify(options));
}
{
  const {T,f}=snapshot();
  assert(active(T,f));
  T.player.indicator=null; T.time+=.05; T._trackPlayer(T.player,.05); T._rebuildHash(T.player);
  assert(!active(T,f));
}
{
  // 车身已有右移速度，即使没打灯、还没明显转动车头，也应留出空间。
  const {T,f}=snapshot({indicator:null,extra:{lateralVel:.65}});
  assert(active(T,f));
  const rush=snapshot({indicator:null,v:13.5,speed:4,gap:8,extra:{h:place(start,0).h-.06}});
  assert(!active(rush.T,rush.f) && rush.T._playerSignalYield(rush.f)===2);
}
{
  const T=make(), f=car(T,start,0), b=bus(T,start+22);
  b.blinkL=true; b.departT=2;
  for(let i=0;i<15;i++) { T.time+=.05; T._rebuildHash(null); }
  assert(!active(T,f));
}
console.log('客车 / 社会车并线礼让、保持安全门槛及反例通过');
