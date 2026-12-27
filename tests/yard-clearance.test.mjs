/** No WebGL. Observe, rather than remove, all physical queues. */
import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {Traffic} from '../src/traffic.js';
import {accessBodiesOverlap} from '../src/bus_depot_access.js';
import {depotPoint} from '../src/bus_depot_layout.js';
import {CIRCULATION,FLEET_CRUISE} from '../src/bus_depot_ops.js';

const city=buildCity(), t=new Traffic(null,city,null,{driverSeed:365102,maxCars:0,maxBuses:0,maxPeds:0,maxBikes:0,timeScale:1,passengerRate:0});
const o=t._ops,d=o.depots.find(x=>x.id==='west'),gate=d.gate;
const plan=o.plans.find(p=>p.depot===d && p.start.edge!==gate.edge) || o.plans.find(p=>p.sites?.includes(d));
assert(plan);
const player={...depotPoint(gate,-80,10),h:gate.h,ped:true,noHash:true};
function enter(slot,returning=false,model='b12') {
  const b=t._addBus(plan.line,plan.rev,0,0,model),trip={plan,depot:d,departure:43000,index:0,key:'trial-'+slot};
  assert(t._opsYard(b,trip,d.bays[slot],returning));
  return b;
}
function clear() {
  t.extraObstacles=[]; for (const b of t.buses.slice())t._removeBus(b);
  assert.equal(t._yardLocks.size,0);
}
const dt=.1, tick=()=>t.update(dt,{timeOfDay:12,player});
for (const model of ['b8','e12','b18']) {
  // The neighbour remains stopped parallel to the curb. No overlapping or
  // making this obstacle disappear to let the rear of the bus swing out.
  const bus=enter(13,true,model);
  const actor={...depotPoint(gate,city.edges[gate.edge].laneWidth,-1),h:gate.h,len:12,wid:2.55,kind:'bus',speed:0};
  t.extraObstacles=[actor];
  for (let n=0;n<1200 && !bus._opsDone;n++) {
    tick();
    assert(!accessBodiesOverlap(bus,bus.len,bus.wid,actor),model+' tail swept into the adjacent lane');
  }
  assert(bus._opsDone && bus._yardParkedBay===d.bays[13],model+' inbound failed');
  clear();
}
console.log('8m/12m/18m arrivals clear a stationary parallel bus, with contact checks enabled.');

// The old global lock forced this group to idle through entire jobs. A
// single incoming bus waiting on the separate apron should be granted a
// turn without preventing departures from the other rows.
const slots=[77,33,20,74,8,15,32,69,18,39,42,73,78,81,83,68];
const out=slots.map((i,k)=>enter(i,false,k%4===3?'b18':'b12'));
const first=enter(54,true), acquired=[], done=[], collisions=new Map(), waits=new Map();
const arrivals=[first], pending=[34,82,13];
let peak=0,cleared=0;
for (let n=0;n<12000;n++) {
  const incoming=arrivals.at(-1);
  if (pending.length && (!incoming._yard || incoming._yard.s>=incoming._yard.apron+20)
    && t.buses.every(b=>Math.hypot(b.x-gate.x,b.z-gate.z)>22)) arrivals.push(enter(pending.shift(),true));
  tick();
  const crew=[...out,...arrivals], live=crew.filter(v=>!v.dead&&!v._opsDone);
  for(const b of crew) {
    if (!b._yard && !done.includes(b)) {
      done.push(b); assert(!b.dead && (b.opsPhase==='deadhead-out' || b._yardParkedBay));
    }
    if (b._yard?.owns && !acquired.includes(b)) acquired.push(b);
  }
  peak=Math.max(peak,live.filter(v=>v._yard&&v.v>.1).length);
  for(let i=0;i<live.length;i++) for(let j=i+1;j<live.length;j++) {
    const a=live[i], b=live[j];
    if (!a._yard && !b._yard) continue;
    if(Math.abs(a.x-b.x)>21||Math.abs(a.z-b.z)>21) continue;
    if(accessBodiesOverlap(a,a.len,a.wid,b,-.09)) {
      const k=a.id+'/'+b.id;
      if(!collisions.has(k)) {const fmt=u=>[u.id,u.len,u._yard?.bay?.index,u._yard?.s,u._yard?.owns,u.v,u.x,u.z,u.h];console.log('TOUCH', n/10, JSON.stringify([fmt(a),fmt(b)]));collisions.set(k,1);}
    }
  }
  if (!pending.length && done.length===crew.length) { cleared=n*dt;break; }
}
console.log('20-bus current', {peak,cleared,done:done.length,collisions:[...collisions].slice(0,10)});
assert(cleared && done.length===20,'at least one physical bus has not moved through the yard');
assert(peak>=2,'independent yard movements should proceed concurrently');
assert.deepEqual(acquired.filter(b=>out.includes(b)).map(x=>x.id),out.map(x=>x.id),'departure FIFO');
assert.equal(collisions.size,0,'overlap at or inside the gate');
clear();
