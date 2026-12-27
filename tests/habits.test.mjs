import assert from 'node:assert/strict';
import {queueReady,HABITS,assignHabits,queuePreview,liftForStop} from '../src/bus_habits.js';
import {DriverDeck,tuneBusDriver} from '../src/road_driver.js';
import {takeUp} from '../src/human_longitudinal.js';
const bands={slow:[1,3],gentle:[2,5],normal:[4,7],brisk:[6,9],extreme:[8,10],auto:[1,10]};
function driver(seed,mode,habit,manual,crew){
 const b={type:'bus',id:'bus'+seed,typeKey:'b12',v:0,acc:0,roadEdge:3,h:0};
 new DriverDeck(seed).take(b,mode,manual);
 tuneBusDriver(b);assignHabits(b,habit,crew);return b;
}
let samples=0,high=0;
for(const [mode,[lo,hi]] of Object.entries(bands)){
 for(let seed=1;seed<=300;seed++){
  const a=driver(seed,mode,'auto');
  if(mode==='auto'&&a.driverStyle.pace>=6)high++;
  for(const k of Object.keys(HABITS)){
   const b=driver(seed,mode,k);samples++;
   assert.deepEqual(a.driverStyle,b.driverStyle);
   assert.equal(b.habit,k);assert.deepEqual(a.P,b.P);
   assert.equal(a.speedFactor,b.speedFactor);assert.equal(a.turnV,b.turnV);
   assert(b.driverStyle.pace>=lo&&b.driverStyle.pace<=hi);
   const custom={pace:10,lane:2,horn:8};
   assert.deepEqual(driver(seed,mode,k,custom).driverStyle,custom);
  }
 }
}
assert.equal(driver(1,'auto','auto',null,'D701').habit,driver(555,'auto','auto',null,'D701').habit);
const mk=k=>driver(30,'normal',k);
const a=mk('smooth'),b=mk('direct');
assert(takeUp(a,.1,1,1,2)<takeUp(b,.1,1,1,2));
a.v=b.v=10;
assert(liftForStop(a,62,1.3)<liftForStop(b,62,1.3));
assert.equal(liftForStop(a,120,1.3),Infinity);
let n=0,far={acc:-3,h:0,ref:{type:'car',mode:'lane',e:{id:3}}};
const t={time:1,probe(){n++;return {obj:far,gap:13,v:7}}};
const lead={gap:22,obj:{h:0,speed:10,acc:0,ref:{type:'car',mode:'lane',e:{id:3}}}};
assert.equal(queuePreview(t,b,lead,false,0),-b.driver.coast);
t.time+=.1;queuePreview(t,b,lead,false,0);assert.equal(n,1);
assert.equal(queuePreview(t,b,lead,true,0),Infinity);
for(const invalid of [{h:Math.PI},{ref:{type:'car',mode:'lane',e:{id:4}}},{ref:{type:'car',mode:'turn',e:{id:3}}}]){
 t.time+=.3;const prev=far;far={...far,...invalid};assert.equal(queuePreview(t,b,lead,false,0),Infinity);far=prev;
}
console.log(JSON.stringify({samples,high,auto:300,manual:samples,preview:'pass'}))
const front={gap:8,v:1.3,obj:{h:0,speed:1.3,acc:.5,ref:{type:'car',mode:'lane',e:{id:3}}}};
const bus=mk('smooth');
assert.equal(queueReady(bus,front,true),true);
assert.equal(queueReady(bus,front,false),false);
assert.equal(queueReady(bus,{...front,gap:2},true),false);
assert.equal(queueReady(bus,{...front,v:.1},true),false);
assert.equal(queueReady(bus,{...front,obj:{...front.obj,acc:-2}},true),false);
front.obj.ref.lc={};assert.equal(queueReady(bus,front,true),false);
assert.equal(takeUp(bus,.05,-3,1,2,true),takeUp(bus,.05,-3,1,2,false));
assert(takeUp(bus,.05,1,1,2,true)>takeUp(bus,.05,1,1,2,false));
assert(takeUp(bus,.05,1,1,2,true)<=.05);
