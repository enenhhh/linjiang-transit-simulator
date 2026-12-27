// node tests/stop-zones.test.mjs
import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {stopZones, stopDirection, zoneBerth, stopBoards} from '../src/stop_zones.js';
import {PassengerSystem} from '../src/passengers.js';
import {SignalSystem} from '../src/signals.js';
import {Traffic} from '../src/traffic.js';

const c=buildCity(), cfg={passengerRate:0,timeScale:4,maxPeds:0,maxBuses:34,maxCars:0,maxBikes:0};
const t=new Traffic(null,c,new SignalSystem(c),cfg), p=new PassengerSystem(null,c,cfg);
t._paxSys=p;p.setWalkingTraffic(t);
let multi=0,pureDrop=0;
for (const st of c.stops) {
  const layout=stopZones(c,st);
  const flat=layout.zones.flatMap(z=>z.lines);
  assert.equal(flat.length,new Set(flat).size);
  assert.deepEqual(new Set(flat),new Set(st.lines));
  assert.equal(layout.zones.length,Math.max(1,Math.ceil(st.lines.length/5)));
  assert(layout.zones.every(z=>z.lines.length<=5&&(!layout.split||z.lines.length>=3)));
  if (layout.split) multi++;
  if (!layout.boardable) pureDrop++;
  p.setPlayerWait(st.id);
  for(const id of flat) {
    const l=c.lines[id], d=stopDirection(st,l,c.stops), zone=layout.byLine.get(id);
    assert(zone.lines.includes(id));
    const seq=d.rev?l.stopsBack:l.stops;
    assert(seq.includes(st.id));
    assert.equal(d.drop,!l.loop&&seq.at(-1)===st.id);
    assert.equal(p.playerWaitsFor(st.id,id),!d.drop);
    if (d.drop) assert.equal(zoneBerth(c,st,id),0);
    else assert(d.destination);
  }
}
p.clearPlayerWait();
console.log(c.stops.length,'platforms,',stopBoards(c,c.stops).length,'boards,',multi,'splits,',pureDrop,'alight-only');
const st=c.stops[45], layout=stopZones(c,st), along=r=>(r.x-st.x)*Math.sin(st.h)+(r.z-st.z)*Math.cos(st.h);
assert.equal(st.name,'东城公交总站');assert.deepEqual(layout.zones.map(z=>z.lines.length),[5,5]);
const plans=layout.zones.map(z=>t._ops.plans.find(pl=>pl.start===st && z.lines.includes(pl.line.id) && !pl.line.trolley));
const ids=plans.map(pl=>pl.line.id);
const q=ids.map((id,i)=> {
  const passenger=p._newPax(st.id,8,false), plan=plans[i];
  const seq=plan.rev?plan.line.stopsBack:plan.line.stops;
  passenger.lines=new Set([id,ids[1-i]]);passenger.dest=seq.at(-1);
  p._queueAtPlatform(passenger);
  assert.deepEqual([...passenger.lines],[id]);
  assert.equal(passenger.zoneIndex,i);
  return passenger;
});
const tick=()=>p.update(.1,{timeOfDay:8,player:st});
for(let k=0;k<100;k++)tick();
q.forEach((passenger,i)=>assert(Math.abs(along(passenger)-layout.zones[i].along)<.3));
const buses=plans.map((plan,i)=>{
  const trip=t._ops.trip(plan,0,0), b=t._addBus(plan.line,plan.rev,3);
  b.passengers.length=0;
  t._opsReady(b,trip,{passengers:p});
  const door=b.doorWorldPos(0);
  console.log(plan.line.name,layout.zones[i].label,'front door offset from marker:',along(door)-layout.zones[i].along);
  assert(Math.abs(along(door)-layout.zones[i].along)<2.2);
  p.busDoors(b,true);
  return b;
});
assert(Math.abs(along(buses[0])-along(buses[1]))>(buses[0].len+buses[1].len)/2);
for(let k=0;k<160;k++)tick();
for(const [i,b] of buses.entries()) {
  assert.deepEqual(b.passengers,[q[i]]);
  p.busDoors(b,false);
  const end=b.geo.stopAt.at(-1);
  Object.assign(b,{stopIdx:b.geo.stopAt.length-1,curStop:end.stopId,s:end.s});
  t._placeBus(b);p.busArrive(b,end.stopId);p.busDoors(b,true);
  for(let k=0;k<160;k++)p.update(.1,{timeOfDay:8,player:c.stops[end.stopId]});
  assert.equal(b.passengers.length,0);
  assert(!p.canPlayerBoard(b));
}
console.log('Two routes, simultaneous A/B boarding from correct queues and final alighting OK');
