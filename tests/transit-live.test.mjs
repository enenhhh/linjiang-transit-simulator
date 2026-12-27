import assert from 'node:assert/strict';
import { busSnapshot, isPublicBus, serviceClock, stopPredictions, timetableView } from '../src/transit_live.js';

const line = { id: 7 };
const stopAt = [{ stopId: 13, s: 0 }, { stopId: 14, s: 200 }, { stopId: 15, s: 500 }];
const geo = { stopAt, length: 650 };
const bus = { id: 56, fleetId: '1003', lineId: 7, rev: false, s: 100, v: 5, stopIdx: 1, state: 'drive', geo, typeKey: 'b12', wrapId: 'teal' };
const b = busSnapshot(bus);
assert.equal(b.fleetId, '1003');
assert.equal(b.wrapId, 'teal');
assert.equal(b.nextStopId, 14);
assert.equal(stopPredictions([b], line, false, geo, 13).length, 0, 'cannot predict an unassigned return trip after passing first stop');
assert.equal(stopPredictions([b], line, false, geo, 15)[0].dist, 400);
assert.equal(stopPredictions([b], line, false, geo, 15)[0].ahead, 2);
assert.equal(stopPredictions([b], line, true, geo, 15).length, 0, 'never mix opposite directions');
for (const extra of [{ inService: false }, { dead: true }, { state: 'layover' }, { state: 'parked' }, { state: 'deadhead' }]) {
  assert(!isPublicBus({...b,...extra}));
  assert.equal(stopPredictions([{...b,...extra}], line, false, geo, 14).length, 0);
}
const berth = { ...b, s: 205, state: 'dwell', curStop: 14 };
assert.equal(stopPredictions([berth], line, false, geo, 14)[0].sec, 0);
assert.equal(stopPredictions([{...berth, state: 'closing'}], line, false, geo, 14)[0].closing, true);
const loop = { ...line, loop: true };
const ringBus = { ...b, s: 610, stopIdx: 3 };
assert.equal(stopPredictions([ringBus], loop, false, geo, 13)[0].dist, 40);
assert.equal(stopPredictions([ringBus], loop, false, geo, 14)[0].dist, 240);
assert.deepEqual(stopPredictions([b, berth], line, false, geo, 14).map(a => a.sec), [0, 20]);
assert.equal(stopPredictions([b], line, false, geo, 15)[0].sec, 94);
assert.equal(serviceClock(24 * 3600 + 5 * 60), '00:05');
assert.equal(serviceClock(3600 * 6 + 17), '06:00');
const weekday = timetableView([36300, 36000, 36300, 72000], 36050);
assert.deepEqual(weekday.times, [36000, 36300, 72000]);
assert.equal(weekday.next, 36300);
assert.deepEqual(weekday.groups.map(g => g.band), [10, 20]);
assert.equal(timetableView(weekday.times, 73000).next, null);
assert.equal(timetableView([82800, 86800, 87000], 600).next, 87000);
assert.equal(timetableView(undefined, 100).next, null);
console.log('CityPass: stable fleet identity; direction/platform-specific predictions from actual position; no ghost turnback; planned time and night rollover.');
