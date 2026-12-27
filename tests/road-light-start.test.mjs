// 东湖路同一进口道：真实灯相和 Traffic.update。近场固定观察，关闭背景发车、随机行人、渲染。
// node tests/road-light-start.test.mjs [--json=/tmp/road-light-start.json]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { SignalSystem } from '../src/signals.js';
import { tuneCarDriver } from '../src/road_driver.js';

const city = buildCity(20261029), sg = new SignalSystem(city, 7331);
const line = city.lines.find(l => l.name === '15路');
const traffic = driverSeed => new Traffic(null, city, sg, {
  driverSeed, passengerRate:0, maxBuses:0, maxCars:0, maxBikes:0, maxPeds:0, busPriority:false,
});
const L = traffic(1)._routeGeo(line.id, false).lines.find(l => l.node === 1118);
const e = city.edges[L.edge], U = city.usableLength(e), info = sg.nodes.get(L.node);
const round = v => +v.toFixed(4);
const light = () => sg.rawState(L.node, L.edge);
const result = { location:e.name, node:L.node, edge:L.edge,
  units:{t:'s from first green', v:'m/s', d:'m to stop bar from vehicle front', advance:'m on red'}, runs:[] };

function vehicle(T, kind, d, pace, horn) {
  const style = {pace, lane:1, horn};
  if (kind === 'bus') {
    const b = T._addBus(line, false, L.s - 20, 0, 'e12', 'auto', style);
    b.s = L.s - d - b.len / 2 - .3;
    b.stopIdx = b.geo.stopAt.findIndex(s => s.s > b.s);
    b.laneCooldown = 1e4; b.pi = 0;
    T._placeBus(b);
    return b;
  }
  T._pickEdgeNear = () => ({e, dir:L.dirIn, s:U - 45});
  assert(T._spawnCar(0, 0, 0, 1));
  const a = T.cars.at(-1);
  // 固定测试轿车的车型和动力基线，排除随机抽到卡车、摩托车等带来的差距。
  Object.assign(a, {v:0, acc:0, len:4.7, wid:1.82, kind:'sedan', lane:1, lanePos:1, lcCd:1e4,
    s:U - d - 4.7/2 - .3, route:[{edge:L.edgeOut, dirSign:L.dirOut}],
    P:{v0:1, T:1.7, s0:2, a:1.6, b:2, jUp:1.9, jDn:2.8, yellow:'smart'},
  });
  T._drivers.take(a, 'auto', style);
  tuneCarDriver(a); T._place(a); T._decide(a);
  assert.equal(a.decision.tt, 'straight');
  return a;
}
function run(kind, seed, pace, mode='solo', scale=1, dt=.05) {
  const T = traffic(seed);
  sg.setTimeScale(scale);
  // 初始离实际绿灯 3 秒。不依赖前一轮的时钟或浮点累计误差。
  sg.time = 2*info.cycle - info.offset + (info.groups.get(L.edge)==='A' ? 0 : info.gA+info.Y+info.R) - 3*scale;
  const d = kind === 'car' ? .75 : 1.2;
  const a = vehicle(T, kind, d, pace, 5), x = a.x, z = a.z, h = a.h, fx = Math.sin(h), fz = Math.cos(h);
  const follower = ['urgent','quiet','blocked'].includes(mode) ?
    vehicle(T, kind === 'car' ? 'bus' : 'car', d + a.len + (kind === 'bus' ? 1.8 : 2.7), 8, mode === 'quiet' ? 1 : 10) : null;
  const source = {h, len:12, wid:2.5, speed:0, x:x-fx*(a.len/2 + 9), z:z-fz*(a.len/2 + 9)};
  const observer = {x,z,h,ped:true,noHash:true};
  const events = [], curve = [];
  let green = null, move = null, rearMove = null, advance = 0, redGap = Infinity, requested = false;
  const ctx = {weather:'clear', timeOfDay:12, player:mode==='player' ? source : observer,
    onEvent:event => events.push({at:T.time, reason:event.reason, phase:light().color, id:event.id})};
  for (let frame = 1; frame <= Math.round(8/dt); frame++) {
    sg.update(dt);
    const phase = light().color;
    if (phase === 'green') green ??= T.time + dt;
    if (mode === 'blocked') T.setPlayerCrosswalk(T.time < 6.9 ? L.node + ':' + L.edge : null);
    T.update(dt, ctx);
    const travel = (a.x - x)*fx + (a.z - z)*fz;
    const gap = d + .3 - travel;
    assert(Number.isFinite(a.v + gap));
    if (phase === 'red') {
      advance = Math.max(advance, travel); redGap = Math.min(redGap, gap);
      assert(gap > .29, '车头越过红灯停止线');
      if (mode === 'player') assert(!T.promptGreenStart(source));
    }
    if (mode === 'blocked' && T.time < 6.9) assert(gap > .29, '行人仍在过街');
    if (mode === 'player' && !requested && green != null && T.time - green >= .6) {
      requested = true;
      const before = a._lightWait?.readyAt;
      for (const other of [{...source,y:8}, {...source,h:h+Math.PI},
        {...source,x:source.x-fz*3.5,z:source.z+fx*3.5}]) assert(!T.promptGreenStart(other));
      T.onPlayerHorn({...source, x:source.x-fx*.04, z:source.z-fz*.04});
      assert(a._lightWait?.prompted && a._lightWait.readyAt < before);
      assert.equal(a.v, 0, '喇叭不能直接设置车速');
      assert(!T.promptGreenStart(source), '同一绿灯不得重复催车');
      events.push({at:T.time, reason:'player', phase});
    }
    if (a.v > .005) move ??= T.time;
    if (follower && follower.v > .05) rearMove ??= T.time;
    curve.push({t:T.time, v:round(a.v), d:round(gap), phase, rearV:follower ? round(follower.v) : undefined});
  }
  assert(green && move);
  for (const p of curve) p.t = round(p.t - green);
  for (const event of events) {event.at = round(event.at - green); assert.equal(event.phase, 'green');}
  const row = {kind,seed,pace,mode,scale,dt,green:round(green),move:round(move-green),
    rearMove:rearMove==null?null:round(rearMove-green),advance:round(advance),redGap:round(redGap),events,curve};
  result.runs.push(row); return row;
}
for (const kind of ['bus', 'car']) {
  const sample = Array.from({length:32}, (_,i) => run(kind, 1000+i, 1+i%10));
  const early = sample.filter(r => r.move < -.5 && r.advance > .05);
  const slow = sample.filter(r => r.move > 2).sort((a,b) => b.move-a.move);
  console.log(kind, '32 次独立等灯：提前松刹/正常/迟起步', early.length, sample.length-early.length-slow.length, slow.length,
    '最早/最晚(s)', Math.min(...sample.map(r=>r.move)), Math.max(...sample.map(r=>r.move)),
    '红灯前最大移动(m)', Math.max(...sample.map(r=>r.advance)));
  assert(early.length && slow.length && early.length + slow.length < 24);
  const {seed,pace,move} = slow[0];
  const quiet = run(kind,seed,pace,'quiet'), urgent = run(kind,seed,pace,'urgent');
  const player = run(kind,seed,pace,'player'), blocked = run(kind,seed,pace,'blocked');
  console.log(kind, '同司机无催促/AI 催促/玩家催促/斑马线有人(s)', quiet.move,urgent.move,player.move,blocked.move,urgent.events);
  assert.equal(quiet.move, move);
  assert.equal(quiet.events.length, 0);
  assert.equal(urgent.events.length, 1);
  assert.equal(urgent.events[0].reason, 'greenStart');
  assert(urgent.move > urgent.events[0].at + .15 && urgent.move < move - .4);
  assert(urgent.rearMove > urgent.move && urgent.rearMove < urgent.move + 2, JSON.stringify([kind,urgent.rearMove,urgent.move]));
  assert(player.move > player.events[0].at + .15 && player.move < move - .4);
  assert.equal(blocked.events.length, 0);
  assert(blocked.move >= 3.85);
  for (const scale of [.5,1,3]) for (const dt of [.025,.1]) {
    const row = run(kind,early[0].seed,early[0].pace,'scaled',scale,dt);
    assert(row.advance > .03 && row.move > -1.15 && row.move <= -.5);
  }
}
const out = process.argv.find(s => s.startsWith('--json='))?.slice(7);
if (out) writeFileSync(out, JSON.stringify(result));
console.log('PASS', result.runs.length, '实际信号回放，红灯越线 0，最长队首反应和喇叭均按同一司机对照');
