import assert from 'node:assert/strict';
import { Traffic } from '../src/traffic.js';
import { reservationConflict } from '../src/junction_paths.js';
const S=Math.PI/2;
const make=(from,to,h,pts)=>({body:1,tt:'straight',from,to,dir:1,outDir:1,lane:0,outLane:0,node:9,heading:h,exitHeading:h,pts:pts.map(([x,z])=>({x,z,y:0,grade:0})),radius:1.4,pairs:new WeakMap()});
const east=make(1,2,S,Array.from({length:11},(_,i)=>[3*i-15,0]));
const fresh=()=>({plan:east,travel:15,verified:true}), follower={plan:east,travel:0};
const e={id:2}, controller={release(){throw Error('must retain physical reservation')}}, t={roadControl:controller};
for(const difference of [{lc:{phase:'move'}},{lcCarry:true},{lanePos:0.1},{hOff:0.03},{latExtra:.22},{e:{id:3}}]){
 const booking=fresh(), pending={node:9,edge:e,dir:1,lane:0,left:4,booking};
 const a={mode:'lane',e,dir:1,lane:0,lanePos:0,_rcPendingExit:[pending],...difference};
 assert.equal(reservationConflict(follower,booking),false);
 Traffic.prototype._rcAdvanceExit.call(t,a,.1);
 assert.equal(booking.travel,0); assert.equal(booking.verified,false); assert.equal(reservationConflict(follower,booking),true);
 assert.equal(pending.booking,null); assert.equal(pending.left,3.9);
}
const booking=fresh(), pending={node:9,edge:e,dir:1,lane:0,left:4,booking};
Traffic.prototype._rcAdvanceExit.call(t,{mode:'lane',e,dir:1,lane:0,lanePos:0,_rcPendingExit:[pending]},.1);
assert.equal(booking.travel,15.1);assert(booking.verified);
console.log('PASS: six invalid continuations reset the live reservation; truly aligned travel advances as before.');
let outLane=0;
const origin={id:10},dest={id:11},calls=[];
const city={turnCurve(node,edge,dir,lane,out,od,ol){calls.push(ol);return [{x:0,z:10,y:0,grade:0},{x:ol*3,z:20,y:0,grade:0},{x:ol*3,z:30,y:0,grade:0}]}};
const scout={city,_op:[],_tmpA:{},_q:{},_outLane:()=>outLane};
const a={x:0,z:0,h:0,len:4.7,mode:'lane',e:origin,dir:1,lane:0,decision:{node:9,edge:dest,dir:1,tt:'straight'}};
Traffic.prototype._ownPath.call(scout,a,30,5);assert.equal(a.decision._ol,0);
Traffic.prototype._ownPath.call(scout,a,30,5);assert.deepEqual(calls,[0]);
outLane=1;scout.busLanePeak=true;Traffic.prototype._ownPath.call(scout,a,30,5);assert.equal(a.decision._ol,1);assert.deepEqual(calls,[0,1]);
console.log('PASS: forecast recalculates when the receiving lane changes; unchanged polls reuse it.');
