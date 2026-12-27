// 同一市区种子、同一默认负载，静止观察员；不调整生成数量、路线或信号。
// node tests/road-network-replay.mjs [--src=/path/to/baseline/src] [--sites=1201,14507,14602] [--seconds=300]
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const arg = (k, d) => process.argv.find(x => x.startsWith('--' + k + '='))?.split('=').slice(1).join('=') ?? d;
const src = arg('src') ? pathToFileURL(resolve(arg('src')) + '/') : new URL('../src/', import.meta.url);
const ids = arg('sites', '1201,14507,14602').split(',').map(Number);
const seconds = Number(arg('seconds', 300));
assert(Number.isInteger(seconds) && seconds > 0);
const { buildCity } = await import(new URL('city.js', src));
const { SignalSystem } = await import(new URL('signals.js', src));
const { defaults } = await import(new URL('settings.js', src));
const city = buildCity(20261029);
const dt = 0.1;
for (const id of ids) {
  // 两个模块的车流、客流分别有独立的模块级随机种子，每个点重新加载。
  const { Traffic } = await import(new URL('traffic.js?network=' + id, src));
  const { PassengerSystem } = await import(new URL('passengers.js?network=' + id, src));
  const settings = { ...defaults }, signals = new SignalSystem(city, 7331);
  const t = new Traffic(null, city, signals, settings), passengers = new PassengerSystem(null, city, settings);
  const { x, z, y } = city.nodes[id];
  const player = { x, z, y, h: 0, speed: 0, ped: true, noHash: true, len: 0.6, wid: 0.6 };
  const ctx = { timeOfDay: 8, weather: 'clear', grip: 1, passengers, player };
  const dead = new Set(), stuckEdges = new Map(), checkpoints = [];
  const carExits = {}, prevTurns = new Map();
  let crossed = 0, maxWait = 0, starts = 0, maxDead = 0, exits = 0;
  for (let frame = 1; frame <= seconds / dt; frame++) {
    prevTurns.clear();
    for (const a of t.cars) if (a.mode === 'turn' && a.jn === id) prevTurns.set(a, a.e.id);
    const crossing = t.peds.filter(p => p.mode === 'cross' && p.node === id);
    const waiting = t.peds.filter(p => p.mode === 'waitCross' && p.node === id);
    signals.update(dt);
    t.update(dt, ctx);
    passengers.update(dt, { timeOfDay: 8, weather: 'clear', player, buses: t.buses });
    // 车心实际完成轨迹；不把镜头边界的车辆回收、消失或入口数当成通行。
    for (const [a, edge] of prevTurns) if (a.mode === 'lane') {
      exits++;
      carExits[edge] = (carExits[edge] ?? 0) + 1;
    }
    for (const p of crossing) if (p.mode === 'walk') crossed++;
    for (const p of waiting) {
      if (p.mode === 'cross') starts++;
      maxWait = Math.max(maxWait, p.wait);
    }
    let atOnce = 0;
    for (const a of t.cars) if (a.deadEnd && t.endNode(a.e, a.dir) === id) {
      if (!dead.has(a.id)) stuckEdges.set(a.e.id, (stuckEdges.get(a.e.id) ?? 0) + 1);
      dead.add(a.id); atOnce++;
    }
    maxDead = Math.max(maxDead, atOnce);
    if (frame % 600 === 0 || frame === seconds / dt) {
      checkpoints.push([frame * dt, t.cars.length, t.bikes.length, t.peds.length, t.buses.length, exits, crossed, atOnce]);
    }
  }
  console.log(JSON.stringify({ id, seconds, dt, cycle: signals.nodes.get(id)?.cycle ?? null,
    carExits, exits, startedWalking: starts, crossed, maxWait: +maxWait.toFixed(1),
    deadCars: dead.size, maxDead, stuckEdges: Object.fromEntries(stuckEdges), checkpoints }));
}
