// 生产版固定城市加速：用相同源数据重新选址，与经过 JSON 内联边界的精简计划逐项比对。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildCitySteps, BUILD_PHASES } from '../src/city.js';
import { lotDecisions, CityPlanMismatch } from '../src/startup_checks.js';

const small = {};
const lot = i => ({ x:i*2.5, z:i/16, w:6, d:10, rot:0.2 });
const write = lotDecisions(null, small);
for (let i=0; i<2051; i++) write.next(lot(i), i%3 === 0);
write.finish();
function replay(data) {
  const read = lotDecisions(data);
  for (let i=0; i<2051; i++) read.next(lot(i));
  read.finish();
}
replay(small.lots);
assert.throws(() => replay({ ...small.lots, data:'A'+small.lots.data.slice(1) }), CityPlanMismatch);
assert.throws(() => replay({ ...small.lots, count:2052 }), CityPlanMismatch);
assert.throws(() => replay({ ...small.lots, data:small.lots.data.slice(0,-1) }), CityPlanMismatch);

function generate(options) {
  const start = performance.now();
  const generator = buildCitySteps(undefined, true, options);
  const phases = [];
  let step;
  while (!(step = generator.next()).done) if (typeof step.value === 'string') phases.push(step.value);
  assert.deepEqual(phases, BUILD_PHASES.map(([key]) => key), '预期一次完成，不能静默回退再算一遍');
  console.log(options.record ? '原流程并记录' : '同版选址重放', Math.round(performance.now()-start), 'ms');
  return step.value;
}
const hash = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
function signature(c) {
  const parts = ['nodes','edges','stops','lines','crosswalks','busDepots','buildingLots','compounds',
    'farms','forests','plazas','energyStations','landmarks','metro','airport','railHubs','roadClearanceAudit',
    'heightLimits','motorwayStubs'];
  const output = Object.fromEntries(parts.map(k => [k, hash(c[k])]));
  output.piers = hash([...c._roadPierLots]);
  output.entrances = hash([c.metro.entranceRefine.added, c.metro.entranceRefine.removed]);
  output.lanes = hash(c.stops.map(s => c.nearestLane(s.x, s.z)));
  return output;
}
const record = {};
const expected = signature(generate({ record }));
const json = JSON.stringify(record);
const plan = JSON.parse(json);
assert.ok(plan.lots.count > 0 && plan.depots.length && Object.keys(plan.routes).length && plan.metro.stations.length);
assert.deepEqual(signature(generate({ plan })), expected);
assert.equal(JSON.stringify(plan), json, '重放不应修改输入');
console.log('同版建城一致：', Object.keys(expected).length, '组，', plan.lots.count, '个候选地块；内联', Buffer.byteLength(json), 'bytes');
