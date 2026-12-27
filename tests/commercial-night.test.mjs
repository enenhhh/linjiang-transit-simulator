import assert from 'node:assert/strict';
import { commercialNightLighting as L } from '../src/city_night.js';

assert.deepEqual(L(14,0,0),{podium:0,curtain:0,glass:0,ads:.10,signs:0});
const early=L(20,1,1), late=L(23.5,1,1), after=L(2,1,1);
for(const k of Object.keys(early)) assert.ok(early[k]>late[k]&&late[k]>after[k],k);
assert.ok(early.ads<.9 && early.podium<1.1 && late.ads>.12 && late.podium>.15);
for(const k of Object.keys(early))assert.ok(Math.abs(L(23.999,1,1)[k]-L(.001,1,1)[k])<.001,k);
assert.deepEqual(L(2,1,1),L(26,1,1));
console.log('Commercial lights: daylight unchanged, evening/closing/overnight fade continuous, no blackout or midnight jump.');
