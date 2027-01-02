// node tests/traffic-perf-ab.mjs <0104 source root> [--warm=120] [--steps=300] [--reverse]
// PLAN: offline 0104 HTML or extracted plan JSON. A = original, B = this checkout.
// One sample = one 60 Hz signals + traffic update, not a rendered frame or game FPS.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  warm: { type: 'string', default: '120' }, steps: { type: 'string', default: '300' }, reverse: { type: 'boolean' },
} });
const warm = Number(values.warm), steps = Number(values.steps), order = values.reverse ? 'BAAB' : 'ABBA';
assert(positionals.length === 1 && [warm, steps].every(n => Number.isSafeInteger(n) && n > 0),
  'Usage: node tests/traffic-perf-ab.mjs <0104 source root> [--warm=120] [--steps=300] [--reverse]');
const roots = { A: resolve(positionals[0]), B: fileURLToPath(new URL('../', import.meta.url)) };
const citySeed = 20261029, driverSeed = 7331, hz = 60, dt = 1 / hz;
const planFile = process.env.PLAN || fileURLToPath(new URL('../dist_single/index.html', import.meta.url));
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const round = n => +n.toFixed(4);

function readPlan() {
  const text = readFileSync(planFile, 'utf8').trimStart();
  if (text.startsWith('{')) return JSON.parse(text);
  const at = text.indexOf('{"seed":20261029,"routes":'), end = text.indexOf("')", at);
  assert(at >= 0 && end > at, `Missing 0104 city plan: ${planFile}`);
  return JSON.parse(text.slice(at, end));
}
const plan = readPlan();
assert(plan.seed === citySeed && plan.routes && !process.env.BUSSIM_NO_BAKE, 'Requires the 0104 baked city plan');

// Imports (notably Three) can consume random numbers only on the first load.
function resetRandom() {
  let state = driverSeed;
  Math.random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}
async function build(root) {
  const src = pathToFileURL(resolve(root, 'src') + '/');
  const load = file => import(new URL(file, src));
  resetRandom();
  const [{ buildCity }, { installCorridor }, { SignalSystem }, { TramNetwork }, { defaults }] =
    await Promise.all(['city.js', 'tram/ops.js', 'signals.js', 'tram/network.js', 'settings.js'].map(load));
  resetRandom();
  const record = {}, city = buildCity(citySeed, { plan: structuredClone(plan), record });
  assert(!record.routes, 'City builder rejected the plan and fell back to generating routes');
  installCorridor(city);
  assert(city.tram?.gates.some(g => g.node === 1299) && city.busDepots.length && city.lines[41]?.name === '社区7');
  return { city, load, SignalSystem, TramNetwork, defaults };
}

function population(t) {
  return { cars: t.cars.length, bikes: t.bikes.length, peds: t.peds.length, buses: t.buses.length,
    trams: t.trams.live.length, nearbyTrams: t.trams.nearbyCars.length };
}

async function trial({ city, load, SignalSystem, TramNetwork, defaults }, node, run, reference) {
  // Traffic's road RNG is module-local, independent of both driverSeed and Math.random.
  resetRandom();
  const { Traffic } = await load(`traffic.js?perf=${node}-${run}`);
  resetRandom();
  const signals = new SignalSystem(city, driverSeed);
  const t = new Traffic(null, city, signals, { ...defaults, driverSeed });
  const { x, y, z } = city.nodes[node], { timeOfDay, timeScale } = defaults;
  const player = { x, y, z, h: 0, speed: 0, ped: true, noHash: true };
  const ctx = { player, weather: 'clear', grip: 1, depotBoarding: true, timeOfDay };
  t.trams = new TramNetwork(t);
  t.trams.view.update = () => {};
  t.trams.seed(timeOfDay, timeScale);
  function tick(i) {
    ctx.timeOfDay = (timeOfDay + i * dt * timeScale / 3600) % 24;
    signals.update(dt);
    t.update(dt, ctx); // owns tram tick and timetable sync
  }
  try {
    // The first warm tick populates the roads. Compare identities, not post-fix trajectories.
    tick(0);
    const roster = [t.cars, t.bikes, t.peds, t.buses, t.trams.live].map(list =>
      list.map(a => [a.id, a.kind, a.e?.id, a.fleetId, a.opsTrip?.key, a.tripId]));
    const initial = { x, z, timeOfDay, timeScale, spawnSeed: t.spawnSeed, ...population(t), roster: digest(roster) };
    assert(initial.cars && initial.bikes && initial.peds && t.buses.some(b => b.opsTrip) && initial.trams &&
      (node !== 1299 || initial.nearbyTrams), `Missing mixed scheduled traffic at ${node}: ${JSON.stringify(initial)}`);
    if (reference) assert.deepEqual(initial, reference, `Unequal initial load at ${node}, pass ${run}`);
    for (let i = 1; i < warm; i++) tick(i);
    const start = population(t), meanLoad = {}, keys = Object.keys(start), ms = new Array(steps);
    for (const key of keys) meanLoad[key] = 0;
    const cpu = process.cpuUsage();
    for (let i = 0; i < steps; i++) {
      const before = performance.now();
      tick(warm + i);
      ms[i] = performance.now() - before;
      const counts = population(t);
      for (const key of keys) meanLoad[key] += counts[key];
    }
    const { user, system } = process.cpuUsage(cpu);
    for (const key of keys) meanLoad[key] = round(meanLoad[key] / steps);
    return { ms, cpuMs: (user + system) / 1000, initial, start, meanLoad, end: population(t) };
  } finally {
    t.dispose();
  }
}

function stats(runs) {
  const ms = runs.flatMap(r => r.ms).sort((a, b) => a - b), n = ms.length;
  const p = q => round(ms[Math.ceil(n * q) - 1]);
  const over = limit => ms.filter(v => v > limit).length;
  return { n, mean: round(ms.reduce((a, b) => a + b, 0) / n), p50: p(.50), p95: p(.95), p99: p(.99), peak: p(1),
    gt16_67: over(16.67), gt33_33: over(33.33), gt50: over(50),
    cpuMean: round(runs.reduce((sum, r) => sum + r.cpuMs, 0) / n) };
}

const originalRandom = Math.random;
try {
  console.log(JSON.stringify({ scope: 'Signals + Traffic incl. scheduled buses and T1; no build, render, CityFlow or metro',
    units: 'wall ms/step; gt = step counts; cpuMean = measured loop process CPU ms/step',
    nodeVersion: process.version, cpu: cpus()[0]?.model, roots, planFile, planHash: digest(plan), citySeed, driverSeed, hz, warm, steps, order }));
  const builds = { A: await build(roots.A), B: await build(roots.B) };
  for (const node of [1299, 1213]) {
    const runs = { A: [], B: [] };
    let reference;
    for (const [i, label] of [...order].entries()) {
      const result = await trial(builds[label], node, i + 1, reference);
      reference ??= result.initial;
      runs[label].push(result);
      const { initial, start, meanLoad, end } = result;
      console.log(JSON.stringify({ node, pass: i + 1, label, initial, start, meanLoad, end, ...stats([result]) }));
    }
    // Pool the actual samples, not the two percentiles. Positive change = slower.
    const A = stats(runs.A), B = stats(runs.B), changePct = {};
    for (const k of ['mean', 'p50', 'p95', 'p99', 'peak', 'cpuMean']) changePct[k] = A[k] ? round(100 * (B[k] / A[k] - 1)) : null;
    console.log(JSON.stringify({ node, order, A, B, changePct }));
  }
} finally {
  Math.random = originalRandom;
}
