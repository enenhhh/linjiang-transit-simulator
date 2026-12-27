import assert from 'node:assert/strict';
import {
  advance,
  createTrain,
  stops,
  profile,
  command,
  setNotch,
  SPEC,
  displaySpeed,
  OVERSPEED,
} from '../src/tram/ops.js';
import { metroCarPax, metroStandingPose } from '../src/metro/train.js';
import { NOTCH_MIN, NOTCH_MAX } from '../src/metro/notches.js';
import { GAME_VERSION } from '../tools/release.mjs';

assert.equal(GAME_VERSION, '2026122104');
assert.equal(stops.length, 19);
assert.equal(NOTCH_MAX - NOTCH_MIN + 1, 13);
assert.deepEqual(OVERSPEED, { grace: 0.8, trip: 5, instant: 10 });
for (const dir of [1, -1]) {
  for (const dt of [0.02, 0.05, 0.1]) {
    const t = createTrain(dir === 1 ? 0 : 18, dir);
    let vmax = 0;
    while (t.clock < 4000 && t.visits.length < 19) {
      advance(t, dt);
      assert(!t.door || !t.v);
      assert(t.a <= SPEC.accel + 1e-6 && t.a >= -SPEC.brake - 1e-6);
      vmax = Math.max(vmax, t.v * 3.6);
      assert(t.v * 3.6 <= profile(t.s, dir).limit + 0.05);
    }
    assert.deepEqual(
      t.visits,
      stops.map((s, i) => (dir > 0 ? i : 18 - i))
    );
    assert(vmax > 49.9 && vmax <= 50.001);
    console.log('T1 全程通过', { dir, dt, stops: t.visits.length, vmax });
  }
}
const manual = createTrain(0, 1, false);
assert.equal(setNotch(manual, 4), false);
assert.equal(setNotch(manual, NaN), false);
assert(setNotch(manual, -3));
assert.equal(manual.lever, -3 / 7);
Object.assign(manual, { door: 0, phase: 'ready' });
for (let i = -8; i <= 4; i++) {
  assert(setNotch(manual, i));
  assert.equal(manual.notch, i);
}
advance(manual, 0.05);
assert.equal(manual.phase, 'run');
assert(!command(manual, 'door'));

// 单独测试超速阈值。每帧先设置初速度，避免惰行减速影响计时边界。
for (const [excess, steps, trigger] of [
  [0.2, 24, false],
  [4.9, 24, false],
  [5.1, 16, true],
  [10, 1, true],
]) {
  const t = createTrain(0, 1, false);
  Object.assign(t, { door: 0, phase: 'run', i: 1 });
  let trips = 0;
  const ctx = {
    event: (name) => {
      if (name === 'trip') trips++;
    },
  };
  for (let i = 1; i <= steps; i++) {
    t.v = (profile(t.s, t.dir).limit + excess) / 3.6;
    advance(t, 0.05, ctx);
    if (i < steps) assert(!t.trip);
  }
  assert.equal(t.trip, trigger);
  assert.equal(trips, Number(trigger));
  if (!trigger) {
    assert(t.over && displaySpeed(t) > t.limit);
    continue;
  }
  assert(t.panic);
  assert(!command(t, 'auto') && !command(t, 'panic') && !setNotch(t, 1));
  for (let i = 0; i < 500 && t.v > 0; i++) advance(t, 0.05, ctx);
  assert.equal(t.v, 0);
  assert.equal(trips, 1);
  assert(command(t, 'panic') && !t.panic && !t.trip);
}
console.log('T1 手柄、车门联锁、超速告警、紧急制动及停车复位通过');
for (const load of [0, 1, 137, 275, 276, 277, 443, 1240, 1440]) {
  const cars = Array.from({ length: 6 }, (_, i) => metroCarPax({ load }, i));
  assert.equal(
    cars.reduce((n, c) => n + c.seated, 0),
    Math.min(276, load)
  );
  assert.equal(
    cars.reduce((n, c) => n + c.standing, 0),
    Math.max(0, load - 276)
  );
  cars.forEach((c, i) => {
    assert.equal(c.visibleStanding, Math.min(c.standing, 64));
    for (let j = 0; j < c.visibleStanding; j++)
      assert(Object.values(metroStandingPose(i, j)).every(Number.isFinite));
  });
}
console.log('地铁六节车厢座席、站席及站姿坐标通过');
