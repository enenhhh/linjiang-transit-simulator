import assert from 'node:assert/strict';
import {CityFlow} from '../src/flow_system.js';
const make=()=>{
 const svc={id:'bus:0:1',mode:'bus',line:0,dir:1,name:'测试',stops:['bus:0','bus:1'],arrivals:[0,120],travelSec:[120],departures:[60,180],seats:20,capacity:30};
 const legs={service:svc.id,from:'bus:0',to:'bus:1',boardIndex:0,alightIndex:1,walkSec:0,rideSec:120};
 const times=[45,60,75,90,105,120];const emitted=[];
 const f=new CityFlow({},{sync:true,net:{services:[svc],stops:svc.stops.map(id=>({id})),serviceById:new Map([[svc.id,svc]])},
  demand:{step(a,b,out){for(const t of times)if(t>=a&&t<b){emitted.push(t);out({count:1,from:'bus:0',to:'bus:1',departSec:t,demandId:'d:'+t,direct:legs});}}}});
 // Force deterministic slices; use the actual event and demand engines.
 f.pump=()=>f._drain(Math.min(f.target,f.now+15),Infinity);
 return {f,emitted};
};
function balance(f){const l=f.live;assert.equal(l.generated,l.planning+l.walking+l.waiting+l.bus+l.metro+l.tram+l.completed+l.abandoned);}
const {f,emitted}=make();await f.warmHistory(100,60,()=>{if(f.now>=55)f._warmCutoff=true;});
assert.deepEqual(emitted,[45]);assert.equal(f.live.bus,1);balance(f);
assert.deepEqual(f._warmDeferred,{from:55,to:100});
f.activateDeferredWarm();f.activateDeferredWarm();assert.deepEqual(emitted,[45,60,75,90]);balance(f);
assert.equal(f.live.generated,4);
f.advanceTo(131);while(f.now<131)f.pump();assert.deepEqual(emitted,[45,60,75,90,105,120]);assert.equal(f.live.generated,6);balance(f);
console.log('PASS: replayed real earlier service, unissued demand retained exactly once, game clock resumes, no duplicate group');
