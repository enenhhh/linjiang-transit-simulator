// Run the same network as the game. PLAN may name an offline HTML or a recorded city plan.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { buildCity } from '../src/city.js';
import { installCorridor } from '../src/tram/ops.js';

let city, roadOnly, serial = 0;
function startupPlan() {
  const file = process.env.PLAN || new URL('../dist_single/index.html', import.meta.url);
  if (!process.env.PLAN && !existsSync(file)) return undefined;
  const data = readFileSync(file, 'utf8');
  if (data.trimStart().startsWith('{')) return JSON.parse(data);
  const at = data.indexOf('{"seed":20261029,"routes":');
  const end = data.indexOf("')", at);
  if (at < 0 || end <= at) {
    assert(!process.env.PLAN, 'PLAN does not contain the city plan for seed 20261029');
    return undefined;
  }
  return JSON.parse(data.slice(at, end));
}

export function trafficCity({ depots = false } = {}) {
  if (!city) {
    city = buildCity(20261029, { plan: startupPlan() });
    installCorridor(city);
    assert(city.tram && city.lines[41]?.name === '社区7');
    // Only boundary-demand probes can skip constructing the scheduled fleet.
    roadOnly = Object.assign(Object.create(city), { busDepots: [], depots: [] });
  }
  return depots ? city : roadOnly;
}

export function trafficOptions(driverSeed = 7331) {
  return { driverSeed, maxCars: 0, maxBikes: 0, maxPeds: 0, maxBuses: 0,
    passengerRate: 0, busPriority: false };
}

// The road RNG is module-scoped, separate from DriverDeck. Recreate it for each trial.
export async function freshTraffic(skip = 0) {
  const { Traffic, rnd } = await import(`../src/traffic.js?replay=${++serial}`);
  for (let i = 0; i < skip; i++) rnd();
  return Traffic;
}
