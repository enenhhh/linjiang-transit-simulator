import assert from 'node:assert/strict';
import {slice,sweep,touches,eta,simultaneous} from '../src/motion_zones.js';
import {railOccupied,restriction} from '../src/tram/priority.js';
import {roadZones,separateArrival,reservationConflict} from '../src/junction_paths.js';
const stop={x:0,z:0,h:0},end={x:1,z:2,h:Math.PI/2};
const box=slice(stop,end,12,2.55,0,1);
for(let j=0;j<=100;j++)for(const a of [-6,6])for(const b of [-1.275,1.275]){
 const f=j/100,h=f*Math.PI/2;
 const corner={x:f+Math.sin(h)*a+Math.cos(h)*b,z:f*2+Math.cos(h)*a-Math.sin(h)*b,h};
 assert(touches(box,slice(corner,corner,0,0,0,0,0)));
}
assert.equal(eta(3,0),Infinity);
assert.equal(eta(8,0,1),4);
const zone={lo:12,hi:18,start:12,end:18};
assert(simultaneous(zone,0,7,0,7));
assert(!simultaneous(zone,-100,1,10,8));
assert(!simultaneous(zone,13,6,19,0));
const route=(x,z,h,id)=>({node:1,heading:h,exitHeading:h,from:id,to:id+1,lane:0,outLane:0,body:1,dir:1,outDir:1,tt:'straight',
 pts:Array.from({length:11},(_,i)=>({x:x+3*i*Math.sin(h),z:z+3*i*Math.cos(h)})),pairs:new WeakMap()});
const A=route(0,-15,0,1),B=route(-15,0,Math.PI/2,3),C=route(3.5,-15,0,5);
const spans=roadZones(A,B);
assert(spans.length);assert.strictEqual(spans,roadZones(A,B));assert.equal(roadZones(A,C).length,0);
assert(separateArrival(A,B,-100,1,10,8));assert(!separateArrival(A,B,8,5,14,0));
const holds=travel=>reservationConflict({plan:A},{plan:B,verified:true,travel});
assert(holds(15));assert(holds(spans.clearBy));assert(!holds(spans.clearBy+.01));
const rail=sweep(x=>({x,z:0,h:Math.PI/2}),-20,20,10,2.56);
const data={rail,thresholds:new Map([['2:straight',-Infinity],['2:left',16]])};
const c={age:3,data,progress:0},d={age:2,data,progress:-3};
const lock={claims:new Map([[1,c],[2,d]])};
assert.equal(restriction(lock,2,'straight'),null);assert.equal(restriction(lock,2,'left'),c);
const long=[slice(stop,stop,18,2.55,0,0)];
assert(railOccupied(lock,long));c.progress=40;
assert.equal(restriction(lock,2,'left'),d);assert(railOccupied(lock,long));
lock.claims.delete(2);assert(!railOccupied(lock,long));assert.equal(restriction(lock,2,'left'),null);
console.log('PASS swept corners, time windows, lane separation, physical tail, long body, two concurrent tram claims');
