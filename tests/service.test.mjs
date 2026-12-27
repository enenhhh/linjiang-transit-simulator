import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {PassengerSystem} from '../src/passengers.js';
import {SignalSystem} from '../src/signals.js';
import {Traffic} from '../src/traffic.js';
import {speedSignIndex} from '../src/city_tex2.js';
import {BusPassengerState} from '../src/explore/state_bus.js';
const city = buildCity();
const speeds = new Set(city.edges.map(e => e.speedLimit));
const indices = [...speeds].map(speedSignIndex);
assert(!indices.includes(null), 'missing sign ' + [...speeds]);
assert.equal(new Set(indices).size, speeds.size);
console.log('Road signs:', ...speeds);
const sig = new SignalSystem(city);
const T = new Traffic(null, city, sig);
const P = new PassengerSystem(null, city);
const b = T.addRideBus(city.lines.find(l => !l.loop && l.stops.length > 5).id);
const i = 3, at = b.geo.stopAt, slot = at[i];
const reset = (dist, v) => {
  Object.assign(b,{stopIdx:i, s:slot.s-dist, v, acc:0, state:'drive', curStop:null, passengers:[], _skipChecked:slot.stopId, _skip:true, doorT:0});
  T._placeBus(b);
  P.buses.clear(); P.clearPlayerWait(); P.player.bus = null; P.player.bellFor = null;
};
const tick = () => T._updateBus(b, .05, {passengers:P, weather:'clear', grip:1});
function checkOpen() {
  for(let t=0;t<250 && b.doorT<1;t++) {
    tick();
    if (b.doorT > 0) assert.equal(b.v,0);
  }
  assert.equal(b.doorT,1);
  assert.equal(b.curStop,slot.stopId);
}
reset(14,5);
P.player.bus = b;
P._bs(b).lastStop = at[i-2].stopId;
assert.equal(P.playerBell(b), slot.stopId);
assert.equal(b._skip,false);
b._skip = true;
checkOpen();
assert(!P.busDwellDone(b));
console.log('Bell after skipped stop, remaining metres', slot.s-b.s);
for (const dist of [7, 1, -1]) {
  reset(dist,0);
  P.setPlayerWait(slot.stopId, [b.lineId]);
  checkOpen();
  assert.equal(slot.s-b.s,dist);
}
b.state = 'closing'; b.doorT = .01;
T._busRearClear = () => true;
tick();
assert.equal(b.stopIdx,i+1);
b.s += 1; b.v = 1.4;
assert(T.recallBus(b));
checkOpen();
b.state = 'closing'; b.doorT = .01; tick();
assert(!T.recallBus(b));
console.log('Waiting, berth tolerance and one-time recall OK');
reset(68,7);
const events=[];
const G={city, ann:new Proxy({}, {get:(_,k)=>()=>events.push(k)}),audio:{update(){}}, weather:'clear'};
const rider=new BusPassengerState(G);
Object.assign(rider,{bus:b,phase:'ride',_prevState:'drive',_rideDoorT:0});
rider.updateAudio(.05); rider.updateAudio(.05);
assert.equal(events.filter(x=>x==='announceNext').length,1);
Object.assign(b,{state:'dwell',curStop:slot.stopId});
rider.updateAudio(.05); rider.updateAudio(.05);
assert.equal(events.filter(x=>x==='announceArriveInterior').length,1);
console.log('Announcement transitions OK');
