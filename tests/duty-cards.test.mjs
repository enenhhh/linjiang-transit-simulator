import assert from 'node:assert/strict';
import { Game } from '../src/game.js';
import { buildCity } from '../src/city.js';
import { DUTIES, resolveDuty, gradeDuty, readDutyRecord, saveDutyRecord } from '../src/duty_cards.js';
const city = buildCity();
for (const d of DUTIES) {
  const r = resolveDuty(city, d.id);
  assert(r && r.meters > 500 && r.meters < 5000);
  assert(r.stops.length === 3 && city.routeGeometry(r.line, false).stopAt.length > 3);
  assert.equal(new Set(r.stops.map(s => s.stopId)).size, 3);
  assert.equal(r.line.name, d.lineName);
  console.log(d.id, r.stops.map(s => city.stops[s.stopId].name).join(' → '), Math.round(r.meters));
}
assert.equal(resolveDuty(city, undefined), null);
assert.equal(resolveDuty({ lines: [] }, DUTIES[0].id), null);
const run = { completed: true, served: 3, required: 3, score: 89, comfort: 92, incidents: 0, stranded: false };
for (const [delta, stars] of [
  [{},3], [{score:84.9},2], [{comfort:89.9},2], [{score:84,comfort:89},1], [{completed:false},0], [{served:2},0], [{incidents:1},0], [{stranded:true},0]
]) assert.equal(gradeDuty({...run, ...delta}).stars, stars);
const store = new Map(), storage = {getItem: k => store.get(k) ?? null, setItem: (k,v) => store.set(k,v)};
const key = DUTIES[0].id;
assert.equal(readDutyRecord(key, storage), null);
assert.equal(saveDutyRecord(key, gradeDuty({...run,incidents:1}), storage), null);
assert.equal(store.size, 0);
assert.equal(saveDutyRecord(key, gradeDuty(run), storage), true);
assert.equal(saveDutyRecord(key, gradeDuty({...run,score:100,comfort:80}), storage), false);
assert.equal(saveDutyRecord(key, gradeDuty({...run,score:95}), storage), true);
assert.deepEqual(readDutyRecord(key, storage), {stars:3,score:95});
assert.equal(saveDutyRecord(key, gradeDuty(run), {getItem(){ throw Error(); },setItem(){ throw Error(); }}), null);
assert.equal(readDutyRecord(key, {getItem: () => '{"score":100,"stars":4}'}), null);
for (const served of [true,false]) {
  const t = Object.assign(Object.create(Game.prototype), { duty: resolveDuty(city,key),stopIdx:1 });
  assert.equal(t.finishDutySection(served), false);
  assert(!t._dutyFinishPending);
  t.stopIdx++;
  assert.equal(t.finishDutySection(served), true);
  assert(t._dutyFinishPending);
  assert.equal(t.dutyCompleted, served);
}
assert.equal(Game.prototype.finishDutySection.call({ duty:null,stopIdx:2 }, true), false);
console.log('Duty coverage, explicit completion, medal boundaries, and failure-safe records OK');
