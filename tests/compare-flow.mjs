// 固定需求：每个进口每 gap 游戏秒发出一次请求。没有出生空间时保留于场外队列，不删单。
// 仅在全部路线按序走完并进入指定出口 15m 时计数（短出口取一半长度）；错路单独登记。
// 默认不预分配本夹具不使用的场站班次，可设 FULL_DEPOTS=1 做完全去优化对照。
// 3002 对照；沿用 junction-flow-lab 路径、跟车模型、出口和检验方式，60 Hz 固定步。
// node tests/compare-flow.mjs /path/to/bussim [case1,case2] [seed] > flow.jsonl
// node tests/compare-flow.mjs --compare flow-base.jsonl flow-new.jsonl > flow.csv
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

// Pair by scenario and seed. Reject unpaired results or differences in the test setup.
if (process.argv[2] === '--compare') {
  const read = (file) => {
    const rows = new Map();
    for (const line of readFileSync(file, 'utf8').trim().split(/\r?\n/)) {
      const row = JSON.parse(line);
      const key = row.name + '/' + row.seed;
      assert(!rows.has(key), 'duplicate ' + key);
      rows.set(key, row);
    }
    return rows;
  };
  const base = read(process.argv[3]),
    next = read(process.argv[4]);
  assert.deepEqual(new Set(base.keys()), new Set(next.keys()), 'unpaired scenario or seed');
  const setup = [
    'name',
    'seed',
    'site',
    'mapSeed',
    'mode',
    'cycle',
    'dt',
    'seconds',
    'pulseSec',
    'gap',
    'requested',
    'shortChain',
    'closed',
  ];
  const metrics = [
    'exits',
    'exitsPerMinute',
    'pending',
    'completedQueueWaitMean',
    'completedQueueWaitP95',
    'censoredQueueWaitPerDemand',
    'rollingHeadway',
    'rollingN',
    'meanHeadway',
    'maxPriorityAge',
    'lastDeparture',
    'firstRecovery',
    'enteredWhileClosed',
    'hardEvents',
    'contacts',
    'overlapPairs',
    'deepPairs',
    'illegalRedEntries',
    'wrongRoutes',
    'physicsThreadMs',
    'cpuMs',
    'simMs',
  ];
  const output = [[...setup, ...metrics.flatMap((k) => [k + '_base', k + '_new', k + '_delta'])]];
  for (const [key, a] of base) {
    const b = next.get(key);
    for (const k of setup) assert.equal(a[k], b[k], key + ': ' + k);
    output.push([
      ...setup.map((k) => a[k]),
      ...metrics.flatMap((k) => [a[k], b[k], a[k] == null || b[k] == null ? null : +(b[k] - a[k]).toFixed(3)]),
    ]);
  }
  console.log(output.map((row) => row.join(',')).join('\n'));
  process.exit(0);
}
const [root = '.', choose = '', seedArg = '7331'] = process.argv.slice(2),
  seed = Number(seedArg),
  base = pathToFileURL(resolve(root, 'src') + '/'),
  load = (n) => import(new URL(n + '.js', base));
const [{ buildCity, buildCitySteps }, { SignalSystem }, { getApproachLanes, allowedLaneIndices }, { tuneCarDriver }] =
  await Promise.all(['city', 'signals', 'lane_rules', 'road_driver'].map(load));
function testCity() {
  if(!process.env.PLAN)return buildCity(20261029);
  const steps=buildCitySteps(20261029,false,{plan:JSON.parse(readFileSync(process.env.PLAN,'utf8'))});
  let result;
  do { result=steps.next(); } while(!result.done);
  return result.value;
}
const c = testCity(),
  safenum = (n) => Number(n.toFixed(2));
function sep(a, b) {
  const dx = b.x - a.x,
    dz = b.z - a.z,
    C = Math.abs(Math.cos(a.h - b.h)),
    S = Math.abs(Math.sin(a.h - b.h));
  return Math.max(
    Math.abs(dx * Math.cos(a.h) - dz * Math.sin(a.h)) - (a.wid + b.wid * C + b.len * S) / 2,
    Math.abs(dx * Math.sin(a.h) + dz * Math.cos(a.h)) - (a.len + b.len * C + b.wid * S) / 2,
  );
}

// name, node, movements, request interval per leg, injection duration, simulation duration, optional connector
for (const [name, site, mode, gap0, pulse, seconds, chain] of [
  ['platoon', '96', 'straight', 1.7, 30, 90],
  ['parallel', '247', 'straight', 2, 60, 120],
  ['cross', '247', 'mixed', 3, 60, 120],
  ['skew', '96', 'mixed', 2.5, 60, 150],
  ['T', '8', 'mixed', 3, 60, 120],
  ['roundabout', 'nanjiao', 'mixed', 3.5, 60, 150],
  ['turns', '247', 'turns', 4, 60, 150],
  ['short', '0', 'mixed', 3, 60, 150, 3129],
  ['blocked', '247', 'straight', 2.5, 45, 150],
  ['dense', '96', 'mixed', 1.25, 90, 210],
]) {
  if (choose && !choose.split(',').includes(name)) continue;
  const random = Math.random;
  let z = seed;
  Math.random = () => (z = (Math.imul(1664525, z) + 1013904223) >>> 0) / 2 ** 32;
  const { Traffic } = await import(new URL('traffic.js?' + name, base));
  const sg = new SignalSystem(c, seed),
    r = c.roundabouts.find((r) => r.id === site),
    n = r || c.nodes[+site],
    legs = r
      ? r.approaches.map((a) => ({ e: c.edges[a.edgeId], node: a.nodeId, dir: a.dirSign }))
      : n.edges.map((i) => ({ e: c.edges[i], node: n.id, dir: c.edges[i].b === n.id ? 1 : -1 }));
  let rnd = seed >>> 0;
  const rand = () => (rnd = (Math.imul(1664525, rnd) + 1013904223) >>> 0) / 2 ** 32;
  const carsOnly = process.env.FULL_DEPOTS ? c : Object.assign(Object.create(c), { busDepots: [], depots: [] });
  const T = new Traffic(null, carsOnly, sg, {
    driverSeed: seed,
    maxCars: 5000,
    maxPeds: 0,
    maxBuses: 0,
    maxBikes: 0,
    passengerRate: 0,
    trafficRadius: 800,
    trafficDensity: 1,
  });
  // Boundary source is the deterministic demand below, not ambient producers. No motion/priority methods patched.
  T._spawnCar = T._spawnBike = () => false;
  const ctx = {
    timeOfDay: 12,
    weather: 'clear',
    grip: 1,
    player: { x: n.x, z: n.z, y: 0, h: 0, speed: 0, len: 0.4, wid: 0.4, ped: true, noHash: true },
  };
  let demand = [],
    exits = 0,
    admit = 0,
    wrong = 0,
    red = 0,
    legalRight = 0,
    maxQ = 0,
    stops = 0,
    hard = 0;
  let externalWait = 0,
    systemTime = 0;
  const completedWait = [];
  const dt = 1 / 60,
    stop = +seconds,
    flowByLeg = Array(legs.length).fill(0),
    completed = [],
    waits = [],
    hits = new Set(),
    hist = {},
    tails = [],
    wrongIds = new Set(),
    blocked = {};
  let serial = 0;
  function routeAt(k, turn) {
    let l = legs[k],
      path = [],
      m;
    const ap = getApproachLanes(c, l.e, l.dir);
    if (r) {
      const offset = { right: 1, straight: 2, left: 3, uturn: 4 }[turn],
        dest = legs[(k + offset) % legs.length];
      let at = l.node;
      for (let j = 0; j < r.edgeIds.length; j++) {
        const e = c.edges[r.edgeIds.find((i) => c.edges[i].a === at)];
        path.push({ edge: e.id, dirSign: 1 });
        at = e.b;
        if (at === dest.node) break;
      }
      path.push({ edge: dest.e.id, dirSign: -dest.dir });
      m = ap.exits.find((x) => x.edgeId === path[0].edge)?.turn;
    } else {
      const out = ap.exits.find((x) => x.turn === turn);
      if (!out) return null;
      path.push({ edge: out.edgeId, dirSign: out.dirSign });
      m = turn;
    }
    let lanes = allowedLaneIndices(ap, m, { busLanePeak: false });
    if (!lanes.length) return null;
    // Optional real two-node chain. Never inject a car halfway into the short connector,
    // and do not credit an outbound car while it can still block the upstream bend.
    if (chain) {
      const link = c.edges[Number(chain)];
      assert(link && !r && n.edges.includes(link.id), 'invalid connected leg');
      const up = link.a === n.id ? link.b : link.a,
        N = c.nodes[up],
        F = N.edges.filter((e) => e !== link.id);
      assert.equal(F.length, 1, 'chain requires a real two-arm adjacent junction');
      const feed = c.edges[F[0]];
      if (path.at(-1).edge === link.id) {
        const dir = feed.a === up ? 1 : -1;
        assert(
          getApproachLanes(c, link, path.at(-1).dirSign).exits.some(
            (x) => x.edgeId === feed.id && x.dirSign === dir,
          ),
        );
        path.push({ edge: feed.id, dirSign: dir });
      }
      if (l.e === link) {
        const dir = feed.b === up ? 1 : -1,
          pre = getApproachLanes(c, feed, dir),
          join = pre.exits.find((x) => x.edgeId === link.id && x.dirSign === l.dir);
        assert(join);
        const legal = allowedLaneIndices(pre, join.turn, { busLanePeak: false });
        if (!legal.length) return null;
        lanes = legal;
        path.unshift({ edge: link.id, dirSign: l.dir });
        l = { e: feed, node: up, dir };
      }
    }
    return { path, lanes, l };
  }
  for (let k = 0; k < legs.length; k++) {
    if ((name === 'platoon' || name === 'blocked') && k !== 0) continue;
    for (let at = rand() * 0.6; at < Math.min(stop, pulse); at += gap0) {
      let tt =
        mode === 'turns'
          ? ['left', 'right', 'uturn'][Math.floor(rand() * 3)]
          : mode === 'mixed'
            ? ['straight', 'straight', 'straight', 'right', 'left', 'uturn'][Math.floor(rand() * 6)]
            : mode;
      let p = routeAt(k, tt);
      if (!p) continue;
      let lane = name === 'platoon' ? p.lanes[0] : p.lanes[Math.floor(rand() * p.lanes.length)];
      demand.push({
        k,
        at,
        tt,
        lane,
        p,
        id: ++serial,
        style: [1 + Math.floor(rand() * 10), 1 + Math.floor(rand() * 10), 1 + Math.floor(rand() * 10)],
        truck: rand() < 0.1,
      });
    }
  }
  demand.sort((a, b) => a.at - b.at || a.id - b.id);
  const bins = new Map();
  let ai = 0;
  const live = new Map();
  let invalidSkewOwnerFrames = 0,
    remainingSkewClaims = 0,
    invalidOwnerFrames = 0,
    lastDeparture = null,
    remainingReservations = 0,
    maxAge = 0;
  let emptyQueueSec = 0,
    grantPre = 0,
    grantIn = 0,
    emptyNoGrant = 0;
  const patterns = {};

  const headways = [],
    last = new Map(),
    hitLog = [],
    contacts = new Set(),
    deep = new Set();
  let hardEvents = 0,
    firstRecovery = null,
    forbidden = 0,
    cpu = 0,
    simMs = 0;
  const closed = name === 'blocked' ? 60 : 0;
  if (closed) {
    const dest = demand[0].p.path[0],
      e = c.edges[dest.edge];
    for (let i = 0; i < e.lanes; i++)
      T.extraObstacles.push({ ...c.laneCenter(e, dest.dirSign, i, 5), len: 5, wid: 2, id: -1 - i, speed: 0 });
  }
  // SignalSystem follows the standard cycle. cpuMs also covers instrumentation, simMs is wall time for
  // the two synchronous updates only. Neither is a rendered FPS estimate.
  let physicsUs=0;
  const started = process.cpuUsage();
  for (let f = 1; f <= Math.round(stop / dt); f++) {
    let now = f * dt;
    while (demand[ai]?.at <= now) {
      let d = demand[ai++],
        key = d.k + ':' + d.lane;
      if (!bins.has(key)) bins.set(key, []);
      bins.get(key).push(d);
    }
    for (const [k, q] of bins) {
      const d = q[0];
      if (!d) continue;
      const { l, path } = d.p,
        e = l.e,
        dir = l.dir;
      let s = c.usableLength(e) - Math.min(60, c.usableLength(e) - 8),
        len = d.truck ? 7.2 : 4.65,
        wid = d.truck ? 2.3 : 1.88;
      if (
        T.cars.some(
          (a) =>
            a.mode === 'lane' &&
            a.e === e &&
            a.dir === dir &&
            Math.abs(a.lanePos - d.lane) < 0.95 &&
            Math.abs(a.s - s) < (a.len + len) / 2 + 3,
        )
      )
        continue;
      const a = {
        id: d.id,
        e,
        dir,
        lane: d.lane,
        lanePos: d.lane,
        len,
        wid,
        v: 3,
        vf: 1,
        type: 'car',
        kind: d.truck ? 'truck' : 'sedan',
        s,
        mode: 'lane',
        latExtra: 0,
        waitT: 0,
        blockT: 0,
        honkCd: 0,
        panic: 0,
        flash: 0,
        cutT: 0,
        lcCd: 3,
        roll: 0,
        route: path.map((x) => ({ ...x })),
        P: {
          v0: 1,
          T: 1.5,
          s0: 2,
          a: 1.6,
          b: 2,
          p: 0.3,
          th: 0.3,
          cool: 10,
          honk: 3.5,
          yellow: 'smart',
          jUp: 2,
          jDn: 2.5,
        },
        _test: d,
      };
      T._drivers.take(a, 'auto', { pace: d.style[0], lane: d.style[1], horn: d.style[2] });
      tuneCarDriver(a);
      T._decide(a);
      T._place(a);
      T.cars.push(a);
      live.set(a, {
        edge: a.e.id,
        dir: a.dir,
        phase: a.mode,
        rep: 0,
        stopped: 0,
        everEntered: false,
        birth: now,
        prevDist: 9999,
      });
      q.shift();
      admit++;
    }
    if (closed && f === closed / dt) T.extraObstacles.length = 0;
    const usageBefore=process.threadCpuUsage();
    const tick = performance.now();
    sg.update(dt);
    T.update(dt, ctx);
    simMs += performance.now() - tick;
    const spent=process.threadCpuUsage(usageBefore);
    physicsUs+=spent.user+spent.system;
    const done = [];
    for (const a of T.cars) {
      const v = live.get(a);
      if (!v) throw Error('unexpected producer');
      const d = a._test,
        route = d.p.path;
      if (v.rep === 0 && a.mode === 'lane' && a.e === d.p.l.e) {
        const dist = c.usableLength(a.e) - a.s - a.len * 0.5 - 0.3;
        if (!r && dist < 0 && v.prevDist >= 0) {
          const color = sg.rawState(n.id, a.e.id)?.color;
          if (color === 'red') {
            if (a.decision?.tt === 'right' && a._rightRed) legalRight++;
            else red++;
          }
        }
        v.prevDist = dist;
        if (dist < 16 && a.v < 0.35) {
          const reason = a._yieldPed
            ? 'ped'
            : a._rcBlocked?.length
              ? 'reservation'
              : a._redTime > 0
                ? 'red'
                : a._pyObj
                  ? 'path'
                  : a._slowJ
                    ? 'slow'
                    : 'other';
          blocked[reason] = (blocked[reason] || 0) + 1;
        }
      }
      if (v.phase === 'turn' && a.mode === 'lane') {
        const step = route[v.rep];
        if (process.env.TRACE && a.id < 3) console.error('edge', now, a.id, step, a.e.id, a.dir);
        if (!step || a.e.id !== step.edge || a.dir !== step.dirSign) {
          if (v.rep < route.length && !wrongIds.has(a.id)) {
            wrong++;
            wrongIds.add(a.id);
            if (process.env.WRONG_TRACE)
              console.error(
                JSON.stringify({
                  id: a.id,
                  leg: d.k,
                  turn: d.tt,
                  startEdge: d.p.l.e.id,
                  spawnLane: d.lane,
                  route: d.p.path,
                  stepsCompleted: v.rep,
                  actualEdge: a.e.id,
                  actualDir: a.dir,
                  actualLane: a.lane,
                  time: now,
                }),
              );
          }
        } else v.rep++;
      }
      if (v.phase === 'lane' && a.mode === 'turn' && v.rep === 0) {
        const stream = [a.e.id, a.dir, a.lane, d.tt].join(':');
        if (last.has(stream)) headways.push(now - last.get(stream));
        last.set(stream, now);
        if (now < closed) forbidden++;
      }
      // One event per deceleration episode. Necessity cannot be inferred from acceleration alone.
      if (a.acc < -5 && !v.hard) {
        hardEvents++;
        v.hard = true;
      }
      if (a.acc > -2) v.hard = false;
      if (a.v < 0.35) {
        v.stopped += dt;
        stops++;
      }
      if (a.acc < -5) hard++;
      v.phase = a.mode;
      if (
        !wrongIds.has(a.id) &&
        v.rep === route.length &&
        a.mode === 'lane' &&
        a.s >= Math.min(15, c.usableLength(a.e) / 2)
      ) {
        done.push(a);
        exits++;
        if (closed && !firstRecovery && now >= closed) firstRecovery = now - closed;
        lastDeparture = now;
        flowByLeg[d.k]++;
        completed.push(now - d.at);
        waits.push(v.stopped);
        completedWait.push(v.birth - d.at + v.stopped);
        hist[d.tt] = (hist[d.tt] || 0) + 1;
      }
    }

    // SAT on both rendered poses, including the stopped vehicles. Distinct pairs, not frame counts.
    const objs = T.extraObstacles.length ? T.cars.concat(T.extraObstacles) : T.cars;
    for (let i = 0; i < objs.length; i++)
      for (let j = 0; j < i; j++) {
        const a = objs[i],
          b = objs[j];
        if (
          Math.abs(a.x - b.x) > 12 ||
          Math.abs(a.z - b.z) > 12 ||
          Math.abs((a.y || 0) - (b.y || 0)) > 2 ||
          (a.id < 0 && b.id < 0)
        )
          continue;
        const overlap = -Math.max(sep(a, b), sep(b, a));
        if (overlap <= 0) continue;
        const pair = [Math.min(a.id, b.id), Math.max(a.id, b.id)].join(':');
        contacts.add(pair);
        if (overlap > 0.3) deep.add(pair);
        if (overlap > 0.03 && !hits.has(pair)) {
          hits.add(pair);
          hitLog.push({
            pair,
            time: safenum(now),
            state: [a, b].map((x) => [x.e?.id, x.lane, x.mode, x.decision?.tt, safenum(x.v || 0)]),
          });
        }
      }
    for (const a of T.cars) {
      if (wrongIds.has(a.id) && !done.includes(a) && a.mode === 'lane' && a.s >= 15) {
        done.push(a);
      }
    }
    for (const a of done) {
      live.delete(a);
      T._despawn(T.cars, T.cars.indexOf(a));
    }
    if (T.cars.length !== live.size) {
      for (const [x, v] of live)
        if (!T.cars.includes(x)) {
          console.error('unexpected loss', x.id, x._test.tt, x._test.p.path, x.e.id, x.dir, x.s, v);
          throw Error('lost before credited exit');
        }
    }
    maxQ = Math.max(maxQ, ai - exits);
    externalWait += (ai - admit) * dt;
    systemTime += (ai - exits - wrongIds.size) * dt;
    if (!r && T._skewHolders)
      for (const q of T._skewHolders.get(n.id)?.values() || []) {
        const a = q.a;
        if (
          !live.has(a) ||
          !(
            (a.mode === 'turn' && a.jn === n.id) ||
            (a.mode === 'lane' &&
              ((a.e === q.e && a.dir === q.dir && a.decision?.node === n.id) ||
                (a.e === q.out && a.dir === q.od && a.s < a.len * 0.5 + 2)))
          )
        )
          invalidSkewOwnerFrames++;
      }
    if (!r && T.cars.length) {
      const heads = T.cars.filter(
          (x) =>
            x.e &&
            x.mode === 'lane' &&
            T.endNode(x.e, x.dir) === n.id &&
            c.usableLength(x.e) - x.s - x.len / 2 < 16,
        ),
        doing = T.cars.filter((x) => x.mode === 'turn' && x.jn === n.id),
        snapshot = T.roadControl.snapshot(n.id);
      const owners = [...snapshot.granted, ...snapshot.waiting];
      for (const q of owners) {
        const a = T.cars.find((x) => x.id === q.id);
        if (!a || (a._rcNode !== n.id && !a._rcPendingExit?.some((p) => p.node === n.id))) invalidOwnerFrames++;
        maxAge = Math.max(maxAge, q.waitAge);
      }
      if (heads.length >= 2 && !doing.length) {
        emptyQueueSec += dt;
        if (!snapshot.granted.length) emptyNoGrant += dt;
      }
      for (const x of snapshot.granted) {
        const a = T.cars.find((v) => v.id === x.id);
        if (a?.mode === 'turn') grantIn += dt;
        else if (a?.mode === 'lane' && T.endNode(a.e, a.dir) === n.id) grantPre += dt;
      }
      const count = doing.length;
      patterns[count] = (patterns[count] || 0) + 1;
    }
    if (f % 1800 === 0) tails.push([now, ai, admit, exits, T.cars.filter((a) => a.v < 0.35).length]);
  }
  if (!r) {
    const z = T.roadControl.snapshot(n.id);
    remainingReservations = z.granted.length + z.waiting.length;
    remainingSkewClaims = T._skewHolders?.get(n.id)?.size || 0;
  }
  const quant = (v, q) =>
    v.length ? safenum(v.slice().sort((a, b) => a - b)[Math.max(0, Math.ceil(v.length * q) - 1)]) : null;

  Math.random = random;
  const usage = process.cpuUsage(started);
  cpu = (usage.user + usage.system) / 1000;
  // Separate short gaps in a moving queue from longer gaps, e.g. red phases. Report both samples.
  const rolling = headways.filter((x) => x <= 8);
  const mean = (x) => (x.length ? safenum(x.reduce((a, b) => a + b) / x.length) : null);
  console.log(
    JSON.stringify({
      name,
      dt,
      cycle: sg.nodes.get(n.id)?.cycle ?? null,
      mapSeed: 20261029,
      exitsPerMinute: safenum((exits * 60) / stop),
      pending: ai - exits - wrong,
      secondsSinceExit: safenum(stop - (lastDeparture ?? 0)),
      headways: headways.map(safenum),
      meanHeadway: mean(headways),
      rollingHeadway: mean(rolling),
      rollingN: rolling.length,
      contacts: contacts.size,
      deepPairs: deep.size,
      hitLog,
      hardEvents,
      closed,
      enteredWhileClosed: forbidden,
      firstRecovery: firstRecovery == null ? null : safenum(firstRecovery),
      simMs: safenum(simMs),physicsThreadMs:safenum(physicsUs/1000),
      waitsSec:completedWait.map(safenum),
      cpuMs: safenum(cpu),
      shortChain: chain || undefined,
      invalidSkewOwnerFrames,
      remainingSkewClaims,
      pulseSec: Math.min(stop, pulse),
      lastDeparture: lastDeparture === null ? null : safenum(lastDeparture),
      invalidOwnerFrames,
      remainingReservations,
      maxPriorityAge: safenum(maxAge),
      occupancy: {
        emptyQueueSec: safenum(emptyQueueSec),
        emptyNoGrant: safenum(emptyNoGrant),
        grantPre: safenum(grantPre),
        grantIn: safenum(grantIn),
        patterns,
      },
      sampleLive: [...live].slice(0, 4).map(([a, v]) => ({
        id: a.id,
        rep: v.rep,
        from: a._test.p.l.e.id,
        to: a._test.p.path.at(-1).edge,
        e: a.e.id,
        dir: a.dir,
        s: a.s,
        v: a.v,
        mode: a.mode,
      })),
      roadNames: legs.map((x) => x.e.name),
      site,
      mode,
      gap: gap0,
      seed,
      seconds: stop,
      requested: demand.length,
      admit,
      exits,
      counts: hist,
      flowByLeg,
      maxBacklog: maxQ,
      wrongRoutes: wrong,
      overlapPairs: hits.size,
      illegalRedEntries: red,
      legalRight,
      extraAmbient: T.buses.length + T.bikes.length + T.peds.length,
      completedQueueWaitMean: completedWait.length
        ? safenum(completedWait.reduce((a, b) => a + b, 0) / completedWait.length)
        : null,
      completedQueueWaitP95: quant(completedWait, 0.95),
      censoredQueueWaitPerDemand: ai ? safenum((externalWait + stops * dt) / ai) : null,
      externalWait: safenum(externalWait),
      meanTravel: completed.length ? safenum(completed.reduce((a, b) => a + b) / completed.length) : null,
      p95Travel: quant(completed, 0.95),
      meanStopped: waits.length ? safenum(waits.reduce((a, b) => a + b) / waits.length) : null,
      p95Stopped: quant(waits, 0.95),
      stoppedTime: safenum(stops * dt),
      headStopped: blocked,
      hardBraking: safenum(hard * dt),
      checkpoints: tails,
    }),
  );
}
