// Rotate both agents around a synthetic junction to check geometric invariance.
// Exercises the actual Traffic preview with an injected set of hash candidates.
// Counts are predicate checks, not complete driving or collision trials.
import assert from 'node:assert/strict';
import {Traffic} from '../src/traffic.js';
const n={id:1,x:-145,z:370,edges:[0,1,2,3]};
let actor;
const sim={city:{nodes:[null,n],nodeRadius:()=>7},hash:{query:()=>[actor]}};
let yes=0,no=0;
for(let degrees=0;degrees<360;degrees+=30)for(const len of [8,12,18])
for(const v of [5,10,15])for(const sign of [-1,1]){
  const h=degrees*Math.PI/180,b={h,len,v,y:0,type:'bus'};
  const from=(bearing,range)=>({x:n.x-Math.sin(bearing)*range,z:n.z-Math.cos(bearing)*range,
    h:bearing,y:0,speed:9,acc:0,len:4.5,kind:'car',ref:{}});
  const side=from(h+sign*Math.PI/2,20);
  function check(label,other,expected,turn='straight',green=false){
    actor=other;
    const got=Traffic.prototype._busPreview.call(sim,b,{node:1,tt:turn},20,green);
    assert.equal(got,expected,JSON.stringify({label,degrees,len,v,sign}));
    expected?yes++:no++;
  }
  check('side',side,true);
  check('departing',{...side,h:side.h+Math.PI},false);
  check('stopped away from mouth',{...side,speed:0},false);
  check('stopped at mouth',{...from(side.h,11),speed:0},true);
  check('grade separation',{...side,y:8},false);
  check('other node',{...side,ref:{mode:'lane',e:{a:6,b:8}}},false);
  check('pedestrian evaluated separately',{...side,kind:'ped'},false);
  check('opposing through',from(h+Math.PI,21),true,'left',true);
  check('same stream',from(h,21),false);
  n.edges=[0,1];
  check('two-arm U-turn',{...from(side.h,7),ref:{mode:'turn',jn:1,decision:{tt:'uturn'}}},true);
  check('not a U-turn',side,false);
  n.edges=[0,1,2,3];
}
console.log(JSON.stringify({yes,no,total:yes+no}));
