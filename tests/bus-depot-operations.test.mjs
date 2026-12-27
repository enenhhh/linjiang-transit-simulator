import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {busTimetable} from '../src/bus_service.js';
import {BUS_DAY} from '../src/bus_depot_ops.js';
import {Traffic} from '../src/traffic.js';
import {busDeadheadGeometry} from '../src/bus_deadhead.js';
import {upcomingBusSlot,predictStopArrivals} from '../src/arrival_board.js';

const city=buildCity();
const traffic=new Traffic(null,city,null,{maxBuses:34,maxCars:0,maxBikes:0,maxPeds:0,timeScale:4});
const o=traffic._ops;
assert(o?.depots.length>=10);
assert(o.roster.length>1000 && o.roster.length<5500,`implausible roster ${o.roster.length}`);
assert.equal(new Set(o.roster.map(v=>v.fleetId)).size,o.roster.length);
assert(o.roster.every(v=>/^[0-9]+$/.test(v.fleetId)&&v.typeKey&&v.wrapId));
const day=city.lines.find(l=>l.name==='1路'), night=city.lines.find(l=>l.type==='night');
assert(busTimetable(day).includes(36000),'line 1 lists 10:00 start');
assert(busTimetable(night).some(v=>v>BUS_DAY),'night timetable is continuous past midnight');
assert.equal(traffic.getBusTimetable(day.id),busTimetable(day));
const nSpaces=o.depots.reduce((n,d)=>n+d.bays.filter(b=>b.row<4+(d.extraRows||0)).length,0);
const physical=o.roster.filter(v=>o.outdoor.get(v.depot.id)?.has(v.fleetId)).length;
console.log('fleet',o.roster.length,'outdoor spaces',nSpaces,'fixed individual bays',physical);
if(nSpaces>=o.roster.length)assert.equal(physical,o.roster.length,'all registered buses have a real marked stall');
let peak=0, peakH=0, conflicts=0;
for(let tm=0;tm<BUS_DAY;tm+=600) {
  o.clock.value=tm;
  const seen=new Set();
  let inService=0;
  for(const p of o.plans) o.current(p,tr=>{
    assert(tr.vehicle?.fleetId,'every public trip has a registered assignment');
    if (seen.has(tr.vehicle.fleetId)) conflicts++;
    seen.add(tr.vehicle.fleetId);
    if (tm>=tr.departure && tm<tr.serviceEnd) inService++;
  });
  if (inService>peak) {peak=inService;peakH=tm/3600;}
}
assert.equal(conflicts,0,'no repeated fleet identity in simultaneous planned duties');
console.log('max scheduled in service =',peak,'at',peakH,'hours');
// Verify road starts to every public first stop. A paired terminal turn may
// move to the opposite kerb through another block when a hairpin is too tight.
for (const p of o.plans) {
  assert(busDeadheadGeometry(city,p.depot.gate,p.start)?.length>=0,p.line.name+' depot disconnected');
  for(const q of new Set([...(p.next?.values()||[])].map(v=>v.plan))) {
    assert(busDeadheadGeometry(city,p.end,q.start)?.length>=0,'terminal connector disconnected');
  }
}
const plan=o.byKey.get(day.id*2);
for(const d of plan.sites) {
  const actual=traffic._opsRoad(d.gate,plan.start); assert(actual);
  o.noteDeadheadTime(plan,d.id,Math.max(20,actual.length/7.1+Math.min(60,actual.lines.length*3.2)));
}
let chosen=null;
for(let k=0;k<plan.table.length;k++) {
  const tr=o.trip(plan,0,k);
  if(tr.hasPrior||!tr.next||tr.departure<36000||o.bayFor(tr)<0)continue;
  chosen=tr;break;
}
assert(chosen,'outbound 1路 has a planned round trip from a fixed outdoor bay');
const target=chosen.vehicle,d=chosen.depot,bay=d.bays[o.bayFor(chosen)];
assert(bay,bay?.index);
const originalIndex=bay.index;
o.clock.value=chosen.rollout-4;
const priorView=o.depotOccupancy(d.id,new Map());
assert(priorView.buses.find(v=>v.fleetId===target.fleetId)?.bayIndex===originalIndex);
assert(priorView.drivers.some(v=>String(v.seed)===target.fleetId),'driver is walking to exact bus before rollout');
o.clock.value=chosen.rollout+4;
const movingView=o.depotOccupancy(d.id,new Map([[target.fleetId,{}]]));
assert(!movingView.buses.some(v=>v.fleetId===target.fleetId));
assert(movingView.buses.every(v=>priorView.buses.find(w=>w.fleetId===v.fleetId)?.bayIndex===v.bayIndex||
  o.outdoor.get(d.id).get(v.fleetId).bayIndex===v.bayIndex),'no bay is swapped near shift');
// Drive the actual Traffic update. Follow just outside the bus footprint to
// keep the complete visible path simulated; suppress unrelated schedules.
const seen=new Set(), expected=['yard-out','deadhead-out','service','turnaround','deadhead-in','yard-in'];
let firstMoving=null, last=null, off=false, outward=false, returnDepart=false;
traffic._ops.plans=[plan];
o.clock.value=null;o.clock.lastTod=null;
const step=.10,start=chosen.rollout-9;
let maxGateGap=0,maxGateYaw=0;
for(let i=0;i<84000;i++) {
  const now=start+i*step*o.scale;
  const old=traffic._opsLive.get(target.fleetId);
  const depotPlayer={x:d.x+31,z:d.z+26,h:0};
  const player=old?{x:old.x+38,z:old.z+34,h:old.h}:depotPlayer;
  traffic.update(step,{timeOfDay:(now%86400)/3600,player});
  const b=traffic._opsLive.get(target.fleetId);
  if (!b) {
    if (seen.has('yard-in')&&traffic._opsFinished.has(chosen.next.key)) break;
    continue;
  }
  assert.equal(b.wrapId,target.wrapId); assert.equal(b.typeKey,target.typeKey);
  assert.equal(b.fleetId,target.fleetId);
  assert(!traffic.getDepotSnapshot(d.id).buses.some(v=>v.fleetId===b.fleetId),'one visible copy only');
  if (last && b.opsPhase!==last.phase) {
    const gap=Math.hypot(b.x-last.x,b.z-last.z);
    const delta=Math.atan2(Math.sin(b.h-last.h),Math.cos(b.h-last.h));
    maxGateGap=Math.max(maxGateGap,gap);maxGateYaw=Math.max(maxGateYaw,Math.abs(delta));
    assert(gap<13,'phase boundary is not a teleport: '+last.phase+' > '+b.opsPhase+' '+gap);
    assert(Math.abs(delta)<1.32,'phase boundary is not a sideways snap: '+last.phase+' > '+b.opsPhase+' '+delta);
  }
  last={phase:b.opsPhase,x:b.x,z:b.z,h:b.h};
  if(!firstMoving){ firstMoving=b;assert(b.opsPhase==='yard-out'&&Math.hypot(b.x-bay.x,b.z-bay.z)<7, JSON.stringify({phase:b.opsPhase,x:b.x,z:b.z,bay:bay.index})); }
  seen.add(b.opsPhase);
  if(b.inService===false) {
    off=true;
    const sign=traffic._busDisplay(b);
    // 1609 changed outbound pre-departure PIS; this non-revenue run still
    // must never appear on public en-route arrival boards.
    if (b.opsTrip && (b.opsPhase==='yard-out'||b.opsPhase==='deadhead-out')) {
      assert.equal(sign.depotDeparture,true);
      assert.equal(sign.origin,b.depotBoarding&&!b.depotBoarding.closing?'场站上车':'非运营');
      assert.match(sign.destination,/^\d{2}:\d{2}开$/);
    } else assert.equal(sign.off,true);
    assert.equal(upcomingBusSlot(b),null);
    assert.equal(predictStopArrivals(city,[b]).size,0);
  }
  if(b.opsPhase==='service'&&b.state==='drive'&&!b.rev&&!outward){
    outward=true;assert(now>=chosen.departure-.2,'public run began before timetable');
  }
  if(b.opsPhase==='service'&&b.state==='drive'&&b.rev&&!returnDepart){
    returnDepart=true;assert(now>=chosen.next.departure-.2,'return began before timetable');
  }
}
assert(off&&outward&&returnDepart,JSON.stringify({off,outward,returnDepart,seen:[...seen],last}));
for(const phase of expected)assert(seen.has(phase),'missing live phase '+phase);
assert.equal(traffic._opsLive.has(target.fleetId),false,'finished vehicle stopped in bay, no street agent');
assert(traffic._opsFinished.has(chosen.next.key),'paired second trip physically finished');
assert.equal(o.bayFor(chosen),originalIndex);
console.log('verified timed pull-out, drivers, public doors/service, unlit physical turn and return to fixed bay', {maxGateGap,maxGateYaw});
