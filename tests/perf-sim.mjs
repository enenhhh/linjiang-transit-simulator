import { busDirections } from '../src/bus_directions.js';
// 可重放的 CPU 基准，独立于 WebGL/帧率。可配合基线源码目录交错 A/B 测量：
// node tests/perf-sim.mjs --baseline=../before/src --runs=3 --heavy
// 控制组、实验组应使用同一 Node、硬件、参数和种子。默认 8:00 真实客流；
// --heavy 为 2 倍车流、3 倍客流。两者均保留所有 AI、上客、让行、地铁联锁。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (k, d) => process.argv.find(v => v.startsWith('--' + k + '='))?.split('=').slice(1).join('=') ?? d;
const heavy = process.argv.includes('--heavy'), baseline = arg('baseline');
const warm = +arg('warm', 180), frames = +arg('frames', 900), runs = +arg('runs', baseline ? 3 : 1);
for (const n of [frames, runs]) assert(Number.isInteger(n) && n > 0);
assert(Number.isInteger(warm) && warm >= 0);
const clock = process.threadCpuUsage?.bind(process) ?? process.cpuUsage.bind(process);
const cpu = () => { const c = clock(); return (c.user + c.system) / 1000; };
const median = a => {
  const s = a.slice().sort((x,y) => x - y), i = s.length >> 1;
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
};
const round = n => +n.toFixed(4);
const initialRandom = Math.random;
let seed;
function resetSeed() { seed = 456789; Math.random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; }
const builds = [{ label: 'after', src: new URL('../src/', import.meta.url), samples: [] }];
if (baseline) builds.unshift({ label: 'before', src: pathToFileURL(resolve(baseline) + '/'), samples: [] });
for (const group of builds) {
  resetSeed();
  const { buildCity } = await import(new URL('city.js', group.src));
  const start = cpu();
  const c = group.city = buildCity();
  const cityMs = cpu() - start;
  const sum = createHash('sha256');
  for (const list of [c.lines, c.stops, c.named, c.buildingLots, c.metro.stations, c.edges]) sum.update(JSON.stringify(list));
  for (const l of c.lines) for (const rev of busDirections(l)) sum.update(JSON.stringify(c.routeGeometry(l, rev)));
  group.cityHash = sum.digest('hex');
  console.log(JSON.stringify({label:group.label, cityMs:round(cityMs), cityHash: group.cityHash, stops:c.stops.length, lines:c.lines.length}));
  assert.equal(group.cityHash, builds[0].cityHash, '线路、站点、道路、地块或地铁站几何发生变化');
}
let reference;
async function run(group, runIndex) {
  // 每一轮重新实例化持有模块级随机种子或列车 ID 的模块。
  const get = f => import(new URL(f + '.js?run=' + runIndex, group.src));
  const [{Traffic},{PassengerSystem},{SignalSystem},{MetroOps}] =
    await Promise.all(['traffic','passengers','signals','metro/ops'].map(get));
  resetSeed();
  const city = group.city, settings = heavy ? {trafficDensity:2, passengerRate:3} : {};
  const signals = new SignalSystem(city);
  const ops = new MetroOps(city, {timeOfDay:8, maxTrains:72});
  const traffic = new Traffic(null, city, signals, settings), pax = new PassengerSystem(null, city, settings);
  const { x, z, h, name } = city.stops[+arg('stop',40)];
  const player = { x, z, h, y:0, speed:6, len:12, wid:2.55 };
  const dt = 1/30, hash = createHash('sha256'), mark = o => hash.update(JSON.stringify(o));
  const snapshot = i => {
    mark([i, seed, traffic._nid, pax._nid, traffic._busClock, traffic.stats, pax.stats, ops.events, ops.waiting, [...traffic._tripSeen]]);
    for (const a of [...traffic.cars,...traffic.bikes,...traffic.buses,...traffic.peds]) {
      mark([a.id,a.x,a.y,a.z,a.h,a.s,a.v,a.acc,a.pitch,a.lane,a.mode,a.state,a.stopIdx,a.curStop,a.e?.id,
        a.decision?.edge?.id,a.doorT,a.passengers?.map(p=>p.id)]);
    }
    for (const t of ops.trains) mark([t.id,t.d,t.v,t.a,t.state,t.dir,t.ma,t.stopIdx,t.load,t.acc,t.dmi,t.occ]);
    mark(pax._acc);
    for (const q of pax.waiting) for (const p of q) mark([p.id,p.x,p.y,p.z,p.state,p.wait,p.patience,p.dest,p.phase,p.moving,p.door,p.target?.id]);
  };
  const costs = [], breakdown = {traffic:0, passenger:0, metro:0};
  let coldMs = 0;
  for (let i = 0; i < frames + warm; i++) {
    const timeOfDay = 8 + i * (dt * 4 / 3600);
    player.x = x + i * dt * 6 * Math.sin(h); player.z = z + i * dt * 6 * Math.cos(h);
    const t0 = cpu();
    ops.update(dt, { timeOfDay, focus:player, wet:false });
    signals.update(dt);
    const t1 = cpu();
    traffic.update(dt, { timeOfDay, player, passengers:pax, grip:1, weather:'clear' });
    const t2 = cpu();
    pax.update(dt, { timeOfDay, player, buses:traffic.buses, weather:'clear' });
    const t3 = cpu();
    if (i === 0) coldMs = t3-t0;
    if (i >= warm) {
      costs.push(t3-t0);
      breakdown.metro += t1-t0; breakdown.traffic += t2-t1; breakdown.passenger += t3-t2;
    }
    if (!(i % 180) || i === frames + warm - 1) snapshot(i);
  }
  const check = hash.digest('hex');
  reference ??= check;
  assert.equal(check, reference, '定点回放发生差异，请核查随机数顺序或物理状态');
  const summary = {coldMs: round(coldMs), meanMs: round(costs.reduce((a,b) => a+b)/frames), medianMs: round(median(costs)),
    p95Ms: round(costs.sort((a,b) => a-b)[Math.ceil(frames*.95)-1])};
  for (const [label,n] of Object.entries(breakdown)) summary[label + 'Ms'] = round(n / frames);
  group.samples.push(summary);
  console.log(JSON.stringify({label:group.label, run:runIndex, heavy, name, frames, warm, ...summary, traffic:traffic.stats, trains:ops.trains.length,
    passenger:pax.stats, waiting:pax.totalWaiting(), check}));
}
for (let i = 0; i < runs; i++) {
  for (const group of (i % 2 ? builds.slice().reverse() : builds)) await run(group,i);
}
Math.random = initialRandom;
const summaries = {};
for (const g of builds) summaries[g.label] = Object.fromEntries(Object.keys(g.samples[0]).map(k => [k, round(median(g.samples.map(s => s[k])))]));
if (baseline) summaries.savedPct = Object.fromEntries(Object.keys(summaries.before).map(k => [k, round((1 - summaries.after[k] / summaries.before[k]) * 100)]));
console.log(JSON.stringify({node:process.version, metric:process.threadCpuUsage ? 'main thread CPU' : 'process CPU', aggregate:'median of runs', runs, heavy, ...summaries}));
