// node tests/bus-ops-audio.test.mjs · 无渲染，保留线路里程、实车状态机与场门让行。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { depotPoint } from '../src/bus_depot_layout.js';
import { BusSafetyWarnings, precedingGap, busSpeedLimit } from '../src/bus_safety_warnings.js';

const dt=.05;
function listener(type) {
  const starts=[];
  const safety=new BusSafetyWarnings({
    playBusSafetyWarning(k){ starts.push(k); return k==='overspeed'?3.62:k==='gap'?2.61:1.18; },
    stopBusSafetyWarning(){}
  }, { playbackBusy:true, synth:{speaking:true} },type);
  return {starts,safety};
}
const manual={line:{id:0}, rev:false, routeS:500, type:{length:8}};
const lead={lineId:0, rev:false, len:12, s:540, inService:true, opsPhase:'service', state:'drive'};
const others=[
  {...lead,lineId:1}, {...lead,rev:true}, {...lead,inService:false}, {...lead,state:'layover'},
  {...lead,opsPhase:'turnaround'}, {...lead,dead:true}, {...lead,_opsDone:true},
  {...lead,_recalling:true}, {...lead,s:480}, {...lead,_yard:{}}
];
assert.equal(precedingGap(manual,others),Infinity);
assert.equal(precedingGap(manual,[...others,{...lead,s:660},lead]),30);
assert.equal(precedingGap({...manual,rev:true},[lead]),Infinity);
assert.equal(precedingGap({...manual,line:{id:0,loop:true},geo:{length:530}},[{...lead,s:10}]),30);
// 旧几何、排班多走一小段的轨迹，在跨零点上仍然使用相同的圈长。
const loop={...lead,line:{loop:true},s:520,geo:{length:575,loop:false,stopAt:[{s:33,stopId:1},{s:563,stopId:1}]}};
assert.equal(precedingGap(loop,[loop,{...lead,s:30}]),28);
assert.equal(precedingGap({...manual,line:{id:0,loop:true},geo:{length:530}},[{...lead,s:540}]),30);
{
  const {safety,starts}=listener('b12');
  let scans=0;
  const active=[...others];
  const buses={ [Symbol.iterator](){scans++;return active[Symbol.iterator]();} };
  const tick=(count,speed=10,limit=60)=>{for(let n=0;n<count;n++)safety.update(dt,{speed,service:manual,buses,limit});};
  tick(200);
  assert.deepEqual(starts,[]);
  assert(scans<=64,'do not poll the fleet each frame');
  active.push(lead);
  tick(100,0);tick(10);active.pop();tick(20); // 短时进入跟班范围，播前已经离开。
  assert.deepEqual(starts,[]);
  active.push(lead);tick(200);
  assert.deepEqual(starts,['gap']);
  active.pop();tick(12,18);tick(5); // 短促压线。
  assert.deepEqual(starts,['gap']);
  tick(260,18);
  assert.deepEqual(starts,['gap','overspeed']);
  tick(200,18);
  assert.deepEqual(starts,['gap','overspeed','overspeed']);
}
const city=buildCity();
const t=new Traffic(null,city,null,{driverSeed:365102,maxCars:0,maxPeds:0,maxBuses:0,maxBikes:0,timeScale:1,passengerRate:0});
const d=t._ops.depots.find(a=>a.id==='west'), gate=d.gate;
const plan=t._ops.plans.find(p=>p.depot===d && p.start.edge!==gate.edge);
const player={...depotPoint(gate,0,2),h:gate.h,ped:true,noHash:true};
{
  const b=t._addBus(plan.line,plan.rev,1,0,'c12');
  assert.equal(busSpeedLimit(120,b),100);
  const {safety,starts}=listener();
  const front=t._addBus(plan.line,plan.rev,38,0,'b12');
  b.v=8;
  const ride=()=>safety.updateBus(dt,b,true,1,undefined,t);
  for(let n=0;n<100;n++)ride();
  assert.equal(starts[0],'gap');
  t._removeBus(front);b.v=24;
  b.roadEdge=city.edges.find(e=>e.speedLimit===60).id;
  for(let n=0;n<130;n++)ride();
  assert.deepEqual(starts,['gap','overspeed']);
  t._removeBus(b);
}
for(const type of ['b8','e12','b18']) for(const returning of [false,true]) {
  const b=t._addBus(plan.line,plan.rev,0,0,type);
  const trip={plan,depot:d,departure:43000,index:0,key:'test-'+type+returning};
  assert(t._opsYard(b,trip,d.bays[13],returning));
  const yard=b._yard, cabin=listener(), street=listener();
  let gateEvent=null, steps=0;
  while (b._yard && steps++<3000) {
    t.update(dt,{timeOfDay:12,player});
    cabin.safety.updateBus(dt,b,true,1,undefined,t);
    street.safety.nearby(dt,t.buses,player);
    if (!gateEvent && street.starts.length) {
      gateEvent=Math.hypot(b.x-gate.x,b.z-gate.z);
      if(!returning)assert(yard.committed,'must yield to road traffic first');
    }
  }
  assert(!b._yard && steps<3000);
  for(const receiver of [street,cabin]){
    const gateCalls=receiver.starts.filter(v=>v.startsWith('yard-'));
    assert.deepEqual(gateCalls,[returning?'yard-in':'yard-out']);
  }
  assert(gateEvent<=22);
  console.log(type, returning?'yard-in':'yard-out', gateEvent.toFixed(2)+'m', 'one announcement per listener');
  t._removeBus(b);
}
console.log('OK: same-route directional clearance, loop seam, debounce, cooldown, airport cap, AI rider + real West gate');
