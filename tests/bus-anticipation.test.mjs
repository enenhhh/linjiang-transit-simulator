// No map or browser required. Distinguish anticipation from a mandatory stop.
import assert from 'node:assert/strict';
import {approachLimit,approachingSide,approachingWalker,reserveBrake,stoppingRoom,boundarySpeed} from '../src/bus_anticipation.js';
const b={h:0,v:10,len:12,acc:0}, node={id:3,x:0,z:0};
const car={x:-22,z:0,h:Math.PI/2,speed:7,acc:0,len:4};
const side=(extra={},left=false,green=false)=>approachingSide(b,{...car,...extra},node,6,20,left,green);
assert(side());
assert(!side({h:-Math.PI/2})); // moving away
assert(!side({x:-65}));
assert(!side({speed:0}));
assert(side({x:-10,speed:0}));
assert(!side({ref:{mode:'lane',e:{a:5,b:6}}}));
assert(!side({},false,true));
assert(side({h:Math.PI,x:0,z:21},true,true)); // unprotected left
assert(!side({h:Math.PI,x:0,z:21,ref:{decision:{tt:'left'}}},true,true));
const pedestrian=(off,offV)=>approachingWalker({off,offV,vw:1.3},0,2.5,7,12,12);
assert(pedestrian(-7,1.1));
assert(pedestrian(7,-1.1));
assert(!pedestrian(7,1.1));
assert(pedestrian(1,1.1));
assert(approachLimit(10,0,31,.8)<approachLimit(10,0,31,1));
assert(approachLimit(10,0,60,1)>0);
assert(stoppingRoom(10,1,4.2,7)>stoppingRoom(10,0,4.2,7));
assert.equal(reserveBrake(b,50,.1),Infinity);
assert(reserveBrake(b,10,.1)<-4.2);
assert.equal(boundarySpeed(10,25,.1,1),Infinity);
for (const dt of [.1,.05,1/60]) for (const grip of [1,.81]) {
  const v=13,gap=3,limit=boundarySpeed(v,gap,dt,grip);
  assert(limit>0 && limit<v-6.4*grip*dt);
  const dv=v-limit;
  let traveled=0;
  for(let u=limit;u>0;u-=dv)traveled+=u*dt;
  assert(Math.abs(traveled-(gap-.05))<1e-7);
}
console.log('bus anticipation, pedestrian approach and stopping reserve OK');
