import assert from 'node:assert/strict';
import {T1,stops,pos,createTrain} from '../src/tram/ops.js';
import {ACCESS_AUDIT,tramStationInfo,tramBusRefs,tramPublicTimes,tramPublicMap,tramVisibleETA} from '../src/tram/public_info.js';
assert.equal(stops.length,19);assert.equal(T1.departures.length,142);assert.equal(ACCESS_AUDIT.stations.length,19);
for(const [i,s] of stops.entries()){
 for(const d of [1,-1]){
  const t=tramPublicTimes(i,d,8*3600);assert.equal(t.times.length,142);assert(t.times.every((v,n)=>v===T1.departures[n]*60+(d===1?s.a:s.b)));
  assert.equal(t.terminal,d===1?i===18:i===0);
  assert(t.next===null||t.next>=8*3600);
  if(t.terminal)assert.equal(t.next,null);
 }
}
assert.equal(tramPublicTimes(0,1,0).first,6*3600);
assert.equal(tramPublicTimes(18,-1,0).last,23*3600);
assert.equal(tramPublicTimes(0,1,23*3600+1).next,null);
assert.equal(tramPublicTimes(18,1,8*3600).next,null);
const t=createTrain(6,1,true);t.phase='open';t.door=1;t.stopped=6;
assert.equal(tramVisibleETA({live:[t]},6,1).open,true);
assert.equal(tramVisibleETA({live:[t]},6,-1),null);
assert.equal(tramVisibleETA({live:[t]},5,1),null);
assert.equal(tramVisibleETA({live:[t]},7,1).at,false);
const unknown={seed:-1,tram:T1,stops:[],metro:{stations:[]}};
assert.equal(tramStationInfo(unknown,6).walkingVerified,false);
assert.deepEqual(tramStationInfo(unknown,6).metro,[]);
const map=tramPublicMap(unknown,{live:[t]},6,1);
assert.equal(map.stations.length,19);assert.equal(map.markers.length,1);
assert.equal(tramPublicMap(unknown,{},6,-1).points,map.points);
assert.equal(tramPublicMap(unknown,{},6,-1).stations,map.stations);
assert.deepEqual(tramBusRefs({bus:[{name:'甲',m:30,lines:['8路','41路']},{name:'甲',m:24,lines:['41路','8路']}]}),[{name:'甲',m:24,lines:['8路','41路'],count:2}]);
console.log('19 real stations / 142 departures per direction / terminal direction, last trip, live train direction, cached geometry and no verified walking claim PASS');
