import assert from 'node:assert/strict';
import { BusAudio } from '../src/audio.js';

const a = new BusAudio(), triggered = [];
a.ctx = { state: 'running', currentTime: 0 };
a._beep = (...args) => triggered.push(['beep', ...args]);
a._burst = (...args) => triggered.push(['relay', ...args]);
function signal(now, cfg) {
  a.ctx.currentTime = now;
  a._updateIndicator(cfg, now, cfg.inside !== false);
}
const modern = { bus: true, drive: 'ev2', indicator: 'left' };
// Exiting a dark phase, then a second frame of the same phase, makes one audible pulse.
signal(0, { ...modern, indicatorBlink: false });
assert.deepEqual(triggered, []);
signal(.38, { ...modern, indicatorBlink: true });
signal(.53, { ...modern, indicatorBlink: true });
signal(.76, { ...modern, indicatorBlink: false });
assert.deepEqual(triggered.map(([name, f]) => [name, f]),
  [['beep', 931], ['beep', 1862], ['beep', 660], ['beep', 1320]]);
assert(triggered.every(([name]) => name !== 'relay'));
signal(.9, { ...modern, indicator: 'off', indicatorBlink: false });
assert.equal(triggered.length, 4);
signal(1.01, { ...modern, indicator: 'hazard', indicatorBlink: true, inside: false });
assert(triggered.at(-2)[4] < triggered[0][4] / 2);

// AI / riding fallback uses a single rounded old-dashboard beep every 380 ms.
triggered.length = 0;
const vintage = { bus: true, drive: 'hybrid', indicator: true };
signal(2.0, vintage);
signal(2.37, vintage);
signal(2.39, vintage);
assert.deepEqual(triggered.map(([name, f, , , , wave]) => [name, f, wave]),
  [['beep', 748, 'triangle'], ['beep', 712, 'triangle']]);

// Passenger cars still use the original noisy relay clicks on their own cadence.
triggered.length = 0;
const car = { bus: false, indicator: true };
signal(3, car);
signal(3.4, car);
signal(3.53, car);
assert.deepEqual(triggered.map(([name]) => name), ['relay', 'beep', 'relay', 'beep']);
assert.deepEqual(triggered.filter(([name]) => name === 'beep').map(([, f]) => f), [1400, 1000]);
signal(3.7, { ...car, indicator: false });
assert.equal(triggered.length, 4);
console.log('Bus indicator SFX: modern and vintage tones, lamp edges, hazards, exterior attenuation and unchanged car clicks.');
