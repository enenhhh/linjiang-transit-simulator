import assert from 'node:assert/strict';
import {DrivingWatch,settleDriveReceipt} from '../src/driving_observer.js';
function run(start,samples){
 const a={id:'bus',type:'bus',state:'drive',x:1,z:1,h:0,v:start}, t={time:0};
 const w=new DrivingWatch(a);w.speedAt=0;w.speed=start;
 for(const [i,[v,tag]] of samples.entries()){
  t.time+=1/60;a.v=v;if(tag){a._berthZeroAt=t.time;a.state='dwell';}
  if(i===samples.length-1){w.push({time:t.time,tick:1/60,length:8,width:2.3,x:1,z:1,heading:0,speed:v,acceleration:(a.v-w.speed)*60,lateral:{},flags:{},lights:{}});w.lastWrite=t.time;}
  settleDriveReceipt(t,w);
 }
 const r=w.latest;console.log(JSON.stringify([start,samples,r.events,r.peakBrake,r.motionPeakBrake,r.peakStartSpeed,r.peakDeltaV,r.peakSource]));return r;
}
const both=run(.16,[[.09,false],[0,true],[0,false]]);
assert(both.events.includes('急刹')&&both.events.includes('停稳归零'));
assert.equal(both.peakBrake,-5.4);assert.equal(both.motionPeakBrake,-4.2);
assert.deepEqual(run(.09,[[0,true]]).events,['停稳归零']);
assert.deepEqual(run(.09,[[0,false]]).events,['急刹']);
assert.deepEqual(run(.2,[[0,true]]).events,['急刹']);
