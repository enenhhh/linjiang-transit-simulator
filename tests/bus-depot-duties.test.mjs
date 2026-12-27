// Whole-city crew, roster and dashboard invariants. Live gate/road motion is
// exercised separately in bus-depot-operations and bus-terminal-rider.
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { BUS_DAY, BusDepotOperations } from '../src/bus_depot_ops.js';

const city=buildCity();
const traffic=new Traffic(null,city,null,{maxBuses:12,maxCars:0,maxBikes:0,maxPeds:0,timeScale:4});
const ops=traffic._ops;
const count=ops.plans.reduce((n,p)=>n+p.table.length,0);
const expectedDay=new Set(ops.plans.flatMap(p=>p.table.map((_,i)=>p.key+':'+i)));
const ids=new Set(), staff=new Set(), styles=new Set(), positions=new Set();
let longest=0, repeated=0, handovers=0, direct=0, viaYard=0, shortest=Infinity;
let pair=null, rest=null, overnight=null;
for (const v of ops.roster) {
  const a=ops.dutyFor(v), b=ops.dutyFor(v.fleetId,1);
  assert.equal(v,a.vehicle);
  assert.equal(a.fleetId,v.fleetId);
  assert(a.bayIndex>=0 && a.depot.bays[a.bayIndex]);
  const position=a.depot.id+':'+a.bayIndex;
  assert(!positions.has(position),'shared parking bay '+position);
  positions.add(position);
  assert.equal(a.trips.length,b.trips.length);
  assert.notEqual(a.driverId,b.driverId,'driver rotation for a new service day');
  if (v.reserve) {
    assert.equal(a.trips.length,0);
    assert.equal(ops.reliefFor(v).driverId,a.driverId);
    assert(!staff.has(a.driverId));
    staff.add(a.driverId);
    continue;
  }
  assert(a.trips.length && a.shifts.length);
  assert.equal(a.shifts.reduce((n,s)=>n+s.tripCount,0),a.trips.length);
  for (const shift of a.shifts) {
    assert(!staff.has(shift.driverId),'employee used by two shifts/vehicles: '+shift.driverId);
    staff.add(shift.driverId);
    const duration=shift.end-shift.start;
    longest=Math.max(duration,longest);
    assert(duration>0 && duration<=9.5*3600,'invalid duty duration '+duration);
    if (shift.tripCount>1) repeated++;
  }
  for (const [i,t] of a.trips.entries()) {
    const u=b.trips[i];
    assert(!ids.has(t.key),'duplicate public trip '+t.key); ids.add(t.key);
    assert(expectedDay.delete(t.key));
    assert(t.vehicle===v && u.vehicle===v && t.depot===v.depot && u.depot===v.depot);
    assert.equal(t.plan.line.id,v.lineId);
    assert.equal(u.plan.line.id,t.plan.line.id);
    assert.equal(t.departure,t.plan.table[t.index]);
    assert.equal(u.departure,t.departure+BUS_DAY);
    assert.notEqual(u.driverId,t.driverId);
    assert.equal(ops.trip(t.plan,t.day,t.index).driverId,t.driverId);
    assert(t.driverName && t.shiftLabel && t.driverId && t.driverStyle);
    assert(t.walkStart<=t.rollout && t.rollout<t.departure && t.departure<t.serviceEnd && t.serviceEnd<=t.parked);
    for (const k of ['pace','lane','horn']) assert(Number.isInteger(t.driverStyle[k]) && t.driverStyle[k]>=1 && t.driverStyle[k]<=10);
    styles.add(JSON.stringify(t.driverStyle));
    if (t.departure>BUS_DAY && !overnight) overnight=t;
    if (i) {
      const prev=a.trips[i-1];
      assert(prev.parked<=t.walkStart+.0001);
      if (t.hasPrior) {
        direct++;
        assert.equal(prev.next?.key,t.key);
        assert.equal(prev.driverId,t.driverId);
        assert.equal(prev.parked,t.rollout);
        assert.equal(t.walkStart,t.rollout);
        assert(t.departure-t.ready<=18*ops.scale);
        pair ||= prev;
      } else {
        viaYard++;
        const dwell=t.walkStart-prev.parked;
        shortest=Math.min(shortest,dwell);
        assert(dwell>=180-.001,'not enough yard rest: '+v.fleetId+' '+dwell);
        assert(!prev.next && prev.nextViaDepot && prev.nextDuty?.key===t.key);
        if (prev.driverId!==t.driverId) handovers++;
        else if (!rest && t.walkTime>5) rest={v,prev,t};
      }
    }
  }
  assert(a.trips.at(-1).parked<=b.trips[0].walkStart,'night service overlaps next morning');
}
assert.equal(expectedDay.size,0);
assert.equal(ids.size,count);
assert.equal(positions.size,ops.roster.length);
assert(repeated>staff.size*.65 && direct>1000 && viaYard>1000 && handovers>1000);
assert(styles.size>=900,'staff should cover the driver profile space');
assert(pair && rest && overnight);
const {v,prev,t}=rest, a=t.depot;
const forVehicle=(at,model=v,...args)=>ops.dispatchRows(at,...args).find(r=>r.vehicle===model);
const atRest=(prev.parked+t.walkStart)/2;
ops.clock.value=atRest;
const parked=forVehicle(atRest);
assert.equal(parked.status,'break');
assert.equal(parked.next.key,t.key);
assert.equal(parked.driverId,t.driverId);
assert.equal(parked.phaseLabel,'场内待班');
assert(ops.depotOccupancy(a.id,new Map()).buses.some(q=>q.fleetId===v.fleetId && q.bayIndex===parked.bayIndex));
ops.clock.value=t.rollout-4;
const mark=new Map([[v.fleetId,{t:prev.parked,depotId:a.id}]]);
const walkers=ops.depotOccupancy(a.id,new Map(),null,null,mark).drivers;
assert(walkers.some(d=>d.driverId===t.driverId && d.driverName===t.driverName));
const walk=forVehicle(ops.now,v,null,null,null,mark);
assert(walk.actualParked && walk.status==='driver-walk' && walk.active.key===t.key);
const shifted={...t,walkStart:t.departure-12,rollout:t.departure+4,lateBy:60};
mark.get(v.fleetId).trip=shifted;
ops.clock.value=t.departure;
const delayed=ops.depotOccupancy(a.id,new Map(),null,null,mark);
assert(delayed.buses.some(q=>q.fleetId===v.fleetId && q.bayIndex===parked.bayIndex));
assert(delayed.drivers.some(d=>d.driverId===t.driverId));
const observed={opsTrip:prev,opsPhase:'yard-in'};
const live=new Map([[v.fleetId,observed]]);
assert(!ops.depotOccupancy(a.id,live,null,null,mark).buses.some(q=>q.fleetId===v.fleetId));
const row=forVehicle(ops.now,v,live,null,null,mark);
assert(row.current===observed && row.active===prev && row.status==='yard-in' && !row.actualParked);
assert.equal(row.next.key,t.key,'late bus retains its next assignment');
assert(row.overdueSeconds>=60 && row.overdueLabel.includes('归位'));
assert.equal(parked.overdueSeconds,0);
assert(!parked.overdueLabel);
const night=forVehicle(overnight.departure+1,overnight.vehicle);
assert.equal(night.day,0);
assert.equal(night.active.key,overnight.key);
assert.equal(night.driverId,overnight.driverId);
const tomorrow=forVehicle(overnight.departure+BUS_DAY+1,overnight.vehicle);
assert.notEqual(tomorrow.driverId,overnight.driverId);
assert.equal(tomorrow.day,1);
assert.equal(ops.dispatchRows(43200).reduce((n,r)=>n+r.tripCount,0),count);
ops.releaseDispatchCache();
assert.equal(ops._dispatchCache.size,0);

// Determinism across separate instances and wall-clock simulation speeds.
const second=new BusDepotOperations(city,ops.depots,ops.factory,1);
assert.equal(second.roster.length,ops.roster.length);
for (const p of second.plans) {
  const original=ops.byKey.get(p.key);
  for (let i=0;i<p.table.length;i++) {
    const x=second.trip(p,1,i,false), y=ops.trip(original,1,i,false);
    assert(x.vehicle.fleetId===y.vehicle.fleetId && x.driverId===y.driverId &&
      x.vehicle.typeKey===y.vehicle.typeKey && x.vehicle.wrapId===y.vehicle.wrapId);
  }
}
// An unusually early arrival may return to the real bay before a planned
// through-turn only if both legal roads and an actual driver walk fit.
const candidates=new Map();
for (const p of second.plans) for (const i of p.next?.keys()||[]) {
  const tr=second.trip(p,0,i), gate=tr.depot.gate;
  const reach=Math.hypot(gate.x-p.end.x,gate.z-p.end.z)+
    Math.hypot(gate.x-tr.next.plan.start.x,gate.z-tr.next.plan.start.z);
  const allowance=reach/6.2+tr.returnYardTime+tr.yardTime+tr.walkTime+268;
  const slack=(tr.next.departure-tr.departure-allowance)/(tr.serviceEnd-tr.departure);
  const key=p.key+':'+tr.depot.id;
  if (slack>.45 && (!candidates.has(key) || candidates.get(key).slack<slack)) candidates.set(key,{tr,slack});
}
let split=null;
for (const {tr} of [...candidates.values()].sort((a,b)=>b.slack-a.slack)) {
  const scheduled=tr.next;
  assert(!second.deferLinkedTripViaDepot(tr,scheduled.departure-1));
  const observed=tr.departure+.45*(tr.serviceEnd-tr.departure);
  if (!second.deferLinkedTripViaDepot(tr,observed)) continue;
  split=tr;
  assert(!tr.next && tr.nextViaDepot && tr.nextDuty);
  assert.equal(tr.nextDuty.key,scheduled.key);
  assert.equal(tr.nextDuty.vehicle,tr.vehicle);
  assert.equal(tr.nextDuty.driverId,tr.driverId);
  assert.equal(tr.nextDuty.departure,scheduled.departure);
  assert(!tr.nextDuty.hasPrior && tr.nextDuty.walkStart>=tr.parked+180-.001);
  const reloaded=second.trip(scheduled.plan,0,scheduled.index);
  assert(!reloaded.hasPrior && reloaded.walkStart===tr.nextDuty.walkStart);
  second.clock.value=(tr.parked+tr.nextDuty.walkStart)/2;
  const snapshot=second.depotOccupancy(tr.depot.id,new Map());
  assert(snapshot.buses.some(q=>q.fleetId===tr.vehicle.fleetId && q.bayIndex===second.bayFor(tr)));
  assert(second.trip(tr.plan,1,tr.index).next,'a one-off disruption must not change tomorrow');
  break;
}
assert(split,'no legal example of an early return found');
// The explicit backup API must move both legs once, never steal an employee
// from another line, and never duplicate or delete public departures.
const spare=ops.reserveFor(pair,new Map());
assert(spare && spare.lineId===pair.plan.line.id && spare.reserve);
const extra={...pair,key:'extra-test',vehicle:spare,depot:spare.depot,next:null,...ops.reliefFor(spare)};
const extraRow=forVehicle(extra.departure,spare,null,null,new Map([[extra.key,extra]]));
assert(extraRow.active===extra && extraRow.driverId===extra.driverId && extraRow.shifts[0].tripCount===1);
const swapped=ops.swapVehicle(pair,spare);
assert.equal(swapped.vehicle,spare);
assert.equal(swapped.next.vehicle,spare);
assert.equal(swapped.driverId,swapped.next.driverId);
assert.notEqual(swapped.driverId,pair.driverId);
assert(!ops.dutyFor(pair.vehicle).trips.some(t=>t.key===pair.key || t.key===pair.next.key));
assert.deepEqual(ops.dutyFor(spare).trips.map(t=>t.key),[pair.key,pair.next.key]);
assert.equal(ops.dispatchRows(43200).reduce((n,r)=>n+r.tripCount,0),count);
console.log('daily service & dispatch verified',{lines:city.lines.length,departures:count,
  vehicles:ops.roster.length,staff:staff.size,shiftsWithSeveralTrips:repeated,
  longestHours:longest/3600,direct,viaYard,handovers,shortestRest:shortest,styles:styles.size});
