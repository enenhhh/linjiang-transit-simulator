// Standalone guards for the bounded compatible-movement window and position-based clearance.
// Tests the production classes, including elapsed time with a motionless vehicle.
import assert from 'node:assert/strict';
import { IntersectionController } from '../src/intersection_control.js';
import { reservationConflict, bookedTurnMatches } from '../src/junction_paths.js';
const S=Math.PI/2;
const make=(from,to,h,pts,tt='straight')=>({body:1,tt,from,to,dir:1,outDir:1,lane:0,outLane:0,node:9,
  heading:h,exitHeading:h,pts:pts.map(([x,z])=>({x,z,y:0,grade:0})),radius:1.4,pairs:new WeakMap()});
const east=make(1,2,S,Array.from({length:11},(_,i)=>[3*i-15,0]));
const north=make(3,4,0,[[0,-15],[0,0],[0,15]]);
const follower={plan:east,travel:0},leader={plan:east,travel:0,verified:true};
assert(reservationConflict(follower,leader)); leader.travel=6;assert(reservationConflict(follower,leader));
leader.travel=15;assert(!reservationConflict(follower,leader)); // exact same lane, ample entry separation
assert(reservationConflict({plan:north,travel:0},leader)); // lead still occupies crossing
leader.travel=30;assert(!reservationConflict({plan:north,travel:0},leader)); // tail well clear
const bending=make(5,6,S,[[-15,0],[0,6],[15,0]]);
assert(reservationConflict({plan:bending,travel:0},{plan:bending,travel:15,verified:true}));
assert(reservationConflict(follower,{plan:east,travel:NaN}));
const fake={mode:'turn',decision:{tt:'straight',edge:{id:2},dir:1},jn:9,e:{id:1},dir:1,lane:0,lanePos:0,outLane:0,len:4.7,wid:1.9,pts:east.pts};
assert(bookedTurnMatches(east,fake,0));
assert(!bookedTurnMatches(east,{...fake,pts:[...fake.pts.slice(0,-1),{...fake.pts.at(-1),x:20}]},0));
// With a held east-west stream, a high-age crossing cannot override its hard resources.
// Adjacent eastbound movement may share the initial packet; later arrivals cannot reset its deadline.
const C=new IntersectionController((a,b)=>a.grid===b.grid||a.axis!==b.axis,true);
const req=(id,axis,grid,age)=>({node:1,id,waitAge:age,conflictKeys:['id'+id],path:{axis,grid,heading:axis==='EW'?S:0}});
const a=req('east','EW',1,10), old=req('north','NS',1,8), adjacent=req('parallel','EW',2,4),
  more=req('behind','EW',1,3), more2=req('side','NS',2,2);
C.requestMany([a,old,adjacent,more,more2]);
assert(C.isGranted(1,'east'));assert(C.isGranted(1,'parallel'));assert(!C.isGranted(1,'north'));assert(!C.isGranted(1,'behind'));
C.advance(9);const late=req('late','EW',3,0);assert(!C.request(late).granted);
C.advance(90);assert(!C.request(old).granted); // time alone never clears a physical blocker
C.release(1,'east');assert(!C.isGranted(1,'north'));C.release(1,'parallel');assert(C.isGranted(1,'north'));
for(const x of [old,late,more,more2])C.release(1,x.id);
assert.deepEqual(C.snapshot(1),{node:1,granted:[],waiting:[]});console.log('OK: geometric clearance, fallback, compatible packet, finite deadline and real release.');
