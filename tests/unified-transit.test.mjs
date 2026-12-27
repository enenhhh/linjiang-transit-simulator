import assert from 'node:assert/strict';
import {connectSteering} from '../src/input.js';
import {createPedestrianMesh} from '../src/vehicles.js';
import {personGeometry} from '../src/indoor_people.js';
import {person,MB} from '../src/tram/model.js';
import {advance,createTrain,profile,setNotch,OVERSPEED} from '../src/tram/ops.js';
const node=new EventTarget(),touch={wheelAngle:0};
node.getBoundingClientRect=()=>({top:0,left:0,width:200,height:200});
const reset=connectSteering(node,touch,240,()=>{});
const ptr=(type,x,y,id=1)=>node.dispatchEvent(Object.assign(new Event(type),{clientX:x,clientY:y,pointerId:id}));
ptr('pointerdown',100,0);ptr('pointermove',200,100);assert.equal(touch.wheelAngle,90);
ptr('pointermove',100,200,2);assert.equal(touch.wheelAngle,90);
ptr('pointercancel',200,100);assert(!touch.wheel);reset();
for(const sit of [true,false]){
 const mesh=personGeometry({sit});assert.equal(mesh,personGeometry({sit}));
 const m=new MB();person(m,0,0,0,1,3,sit);
 assert.equal(m.count,mesh.index.count);m.free();
}
const ped=createPedestrianMesh(31);ped.userData.walk(.82,1);ped.userData.setUmbrella(true);
assert.equal(ped.children[0].children[0].geometry,personGeometry({section:0}));
for(const dir of [1,-1]){
 const t=createTrain(dir===1?0:18,dir);
 for(let i=0;i<50000&&t.visits.length<19;i++){
  advance(t,.05);assert(t.v*3.6<=profile(t.s,dir).limit+.05);assert(!t.door||!t.v);
 }
 assert.equal(t.visits.length,19);
}
const t=createTrain(0,1,false);
assert(!setNotch(t,1));assert(setNotch(t,-1));assert.equal(t.notch,-1);assert(setNotch(t,0));
Object.assign(t,{door:0,phase:'run',i:1,v:(50+OVERSPEED.instant+1)/3.6});advance(t,.05);
assert(t.trip&&t.panic);assert(!setNotch(t,4));
console.log('Steering, shared passengers, T1 automated round trip, door and overspeed interlocks passed');
