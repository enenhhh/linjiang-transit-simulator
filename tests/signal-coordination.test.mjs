// node tests/signal-coordination.test.mjs [--small]  (PLAN selects the game map)
import assert from 'node:assert/strict';
import { SignalSystem } from '../src/signals.js';

const near = (x, y) => assert(Math.abs(x - y) < 1e-7, `${x} != ${y}`);
const start = (p, group) => group === 'A' ? 0 : p.gA + p.Y + p.R;
const ordinary = [12, 12, 16.5, 16.5];

// Orthogonal pairs. The second, unrelated node witnesses the random sequence.
function fixture(widths = ordinary, speedLimit = 60) {
  const edges = [], nodes = [widths, ordinary].map((row, id) => {
    const arms = row.map((width, i) => {
      const [x, z] = [[1,0],[0,1],[-1,0],[0,-1]][i], edge = edges.length;
      edges.push({ id:edge, a:id, b:edge+2, dir:{x,z}, cls:'secondary', speedLimit, width });
      return edge;
    });
    return { id, signal:true, edges:arms };
  });
  return new SignalSystem({ nodes, edges, edgeHalfWidth:e => e.width / 2 }, 7331);
}

for (const i of [0, 1]) {
  const widths = ordinary.slice();
  widths[i] = 34; // 34 - 3 2/3 - 2 + 6 rounds DOWN to 34.
  const signals = fixture(widths, 70), control = fixture(ordinary, 70);
  const p = signals.nodes.get(0), group = i ? 'A' : 'B';
  near(p['g' + group], 34 - p.Y - p.R + 6);
  assert.equal(p[i ? 'gB' : 'gA'], control.nodes.get(0)[i ? 'gB' : 'gA']);
  assert.deepEqual(signals.nodes.get(1), control.nodes.get(1));
  signals.time = p.cycle - p.offset + start(p, group) + .01;
  near(signals.pedState(0, i).displayRemain, 5.99);
  signals.update(6);
  assert(!signals.pedState(0, i).walk);
  near(signals.rawState(0, i).remain, 33.99);
}

// On each side the short crossing is still open; the long one has closed
// at 11 signal seconds remaining. An extension must be legal for BOTH.
for (const edge of [0, 1]) for (const scale of [.5, 1, 2, 3]) {
  const signals = fixture(), p = signals.nodes.get(0), across = 1 - edge;
  const group = p.groups.get(edge), long = across + 2;
  p.offset = 0;
  signals.setTimeScale(scale);
  signals.time = start(p, group) + p['g' + group] - 11;
  assert(!signals.pedState(0, long).walk);
  assert.equal(signals.extendGreen(0, edge, 1), 0);
  signals.update(3 / scale);
  assert(signals.pedState(0, across).walk);
  assert(!signals.pedState(0, long).walk);
  for (const demand of [false, true]) assert.equal(signals.extendGreen(0, edge, 4, 5, demand), 0);
  assert.equal(p.offset, 0);
  assert.equal(p.tspAt, undefined);
  assert.deepEqual(signals.tsp, { grants:0, extSum:0 });
  // The request crosses the cutoff, but the granted amount lands exactly on it.
  assert.equal(signals.extendGreen(0, edge, 3.25, 3), 3);
  // This grant extends an open WALK by 3 s while the other stays closed.
  assert(signals.pedState(0, across).walk);
  near(signals.pedState(0, across).displayRemain, 4.5);
  assert(!signals.pedState(0, long).walk);
  near(signals.rawState(0, edge).remain, 11);
  assert.equal(signals.extendGreen(0, edge, 1), 0);
  signals.update(11 / scale);
  assert.equal(signals.rawState(0, edge).color, 'yellow');
  signals.update(p.Y / scale);
  for (const e of [edge, across]) assert.equal(signals.rawState(0, e).color, 'red');
  signals.update(p.R / scale);
  assert.equal(signals.rawState(0, across).color, 'green');
  signals.update((p.cycle - 11 - p.Y - p.R + .25) / scale);
  assert(signals.pedState(0, long).walk === false);
  assert.equal(signals.extendGreen(0, edge, .125), .125);
  assert.deepEqual(signals.tsp, { grants:2, extSum:3.125 });
}

// Optional --baseline=PATH points to an unmodified source root (not a second map).
// Compare before any TSP moves the offsets. Green share is not vehicle throughput.
async function compareClocks(city, marked, gates) {
  const baseline = process.argv.find(a => a.startsWith('--baseline='))?.slice(11);
  if (!baseline) return;
  const { resolve } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const { SignalSystem: Original } = await import(pathToFileURL(resolve(baseline, 'src', 'signals.js')));
  const before = new Original(city, 7331), after = new SignalSystem(city, 7331);
  assert.deepEqual(after.stats, before.stats);
  assert.equal(after.nodes.size, before.nodes.size);
  const diff = { unchanged:0, corrected:0, shortWalks:0, minWalkBefore:Infinity,
    A:{ phases:0, added:0 }, B:{ phases:0, added:0 } };
  for (const [node, old] of before.nodes) {
    const p = after.nodes.get(node);
    assert.deepEqual(p.groups, old.groups, `regrouped ${node}`);
    for (const k of ['Y','R','switched','rePaired','pedOnlyB']) assert.equal(p[k], old[k], `${node} ${k}`);
    let extra = 0;
    for (const group of ['A','B']) {
      const key = 'g' + group;
      before.time = old.cycle - old.offset + start(old, group) + .001;
      let deficit = 0;
      for (const edge of marked.get(node) ?? []) {
        if (old.groups.get(edge) === group) continue;
        const walk = before.pedState(node, edge);
        assert(walk.walk);
        const span = walk.displayRemain + .001;
        diff.minWalkBefore = Math.min(diff.minWalkBefore, span);
        if (span < 6 - 1e-7) {
          diff.shortWalks++;
          deficit = Math.max(deficit, 6 - span);
        }
      }
      if (deficit) {
        near(p[key] - old[key], deficit);
        diff[group].phases++; diff[group].added += deficit; extra += deficit;
      } else assert.equal(p[key], old[key], `unrelated green changed: ${node} ${group}`);
    }
    if (!extra) {
      assert.equal(p.cycle, old.cycle);
      assert.equal(p.offset, old.offset, `offset drift ${node}`);
      diff.unchanged++;
    } else {
      assert(!gates.has(node) && !old.pedOnlyB && !city.nodes[node].bridgeHeadSignal);
      near(p.cycle, old.cycle + extra);
      near(p.offset / p.cycle, old.offset / old.cycle);
      diff.corrected++;
    }
  }
  assert(diff.A.phases && diff.B.phases && diff.unchanged);
  console.log('Original vs candidate, same city and seed:', diff);
}

async function mapChecks() {
  const { trafficCity, freshTraffic, trafficOptions } = await import('./traffic-fixture.mjs');
  const city = trafficCity(), Traffic = await freshTraffic();
  const gates = new Set(city.tram.gates.map(g => g.node)), marked = new Map();
  for (const cw of city.crosswalks) {
    if (!marked.has(cw.node)) marked.set(cw.node, []);
    marked.get(cw.node).push(cw.edge);
  }
  await compareClocks(city, marked, gates);
  const report = {};
  for (const group of ['A', 'B']) {
    // Independent clocks and priority cooldowns; the city is built only once.
    const signals = new SignalSystem(city, 7331);
    const traffic = new Traffic(null, city, signals, { ...trafficOptions(), busPriority:true });
    assert.equal(signals.stats.coordNodes, 0);
    const r = report[group] = { nodes:0, green:0, minGreen:Infinity, walks:0, minWalk:Infinity,
      protected:0, granted:0, greenPerHour:0 };
    for (const [node, p] of signals.nodes) {
      if (gates.has(node) || p.pedOnlyB) continue;
      const arms = [...p.groups.keys()].filter(id => p.groups.get(id) === group);
      const cross = marked.get(node).filter(id => p.groups.get(id) !== group);
      const length = p['g' + group], begin = p.cycle - p.offset + start(p, group);
      near(p.cycle, p.gA + p.gB + 2 * (p.Y + p.R));
      signals.time = begin + .001;
      assert(arms.length && length >= 18);
      for (const id of arms) {
        const state = signals.rawState(node, id);
        assert.equal(state.color, 'green');
        near(state.remain, length - .001);
      }
      r.nodes++; r.green += length; r.minGreen = Math.min(r.minGreen, length);
      r.greenPerHour += 3600 * length / p.cycle;
      for (const id of cross) {
        const w = signals.pedState(node, id), width = 2 * city.edgeHalfWidth(city.edges[id]);
        const span = w.displayRemain + .001;
        assert(w.walk && span >= 6 - 1e-7, `short WALK ${node}:${id} ${span}`);
        near(span + Math.max(4, width - p.Y - p.R), length);
        assert.equal(signals.rawState(node, id).color, 'red');
        r.walks++; r.minWalk = Math.min(r.minWalk, span);
      }
      // Controlled player request: 57 m at 6 m/s, 12 m body, 8 s of green.
      // Query the unmodified clock at the proposed rollback as an independent oracle.
      const arm = arms.map(id => city.edges[id]).find(e => city.usableLength(e) >= 65 &&
        e.speedLimit >= 22 && city.canTraverse(e.id, e.b === node ? 1 : -1));
      if (!arm || !cross.length) continue;
      const other = [...p.groups.keys()].filter(id => p.groups.get(id) !== group);
      const walk = () => other.map(id => signals.pedState(node, id).walk);
      signals.time = begin + length - 12;
      const proposed = walk();
      signals.time = begin + length - 8;
      const before = walk(), unsafe = proposed.some((open, i) => open && !before[i]);
      const offset = p.offset, amount = traffic.playerBusPriority({ speed:6, len:12, h:0 }, node, arm.id, 57);
      near(amount, unsafe ? 0 : 4);
      assert.deepEqual(walk(), before, `WALK changed ${node}:${arm.id}`);
      if (unsafe) { assert.equal(p.offset, offset); r.protected++; }
      else { near(signals.rawState(node, arm.id).remain, 12); r.granted++; }
    }
    assert(r.nodes && r.walks && r.protected && r.granted);
    r.greenPerHour /= r.nodes;
    traffic.dispose();
  }
  // Real Route 1 geometry; exercise the AI branch separately from player priority.
  const signals = new SignalSystem(city, 7331);
  const t = new Traffic(null, city, signals, { ...trafficOptions(), busPriority:true });
  const line = city.lines.find(l => l.name === '1路'), route = t._routeGeo(line.id, false);
  for (const [node, edge, zebra] of [[913, 13229, 9823], [933, 447, 12057]]) {
    const L = route.lines.find(l => l.node === node && l.edge === edge);
    const p = signals.nodes.get(node), group = p.groups.get(edge);
    const b = t._addBus(line, false, L.s - 63.3, 0, 'b12', 'auto');
    assert.equal(b.roadEdge, edge); b.v = 6;
    signals.time = p.cycle - p.offset + start(p, group) + p['g' + group] - 8;
    assert(!signals.pedState(node, zebra).walk);
    assert.equal(t._tspTry(b, L, 57, b.v), 0);
    assert(!signals.pedState(node, zebra).walk);
    // A rejected grant must not silently consume the bus's 40 s cooldown.
    near(t._tspTry(b, L, 45, b.v), 2);
    assert(!signals.pedState(node, zebra).walk);
  }
  t.dispose();
  console.log('Ordinary signals by green group (seconds, controlled TSP requests):', report);
}

if (!process.argv.includes('--small')) await mapChecks();
console.log('PASS ordinary green, WALK clearance, TSP boundaries and phase continuity');
