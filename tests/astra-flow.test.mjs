import assert from 'node:assert/strict';
import {CityFlow,installFlowWorker} from '../src/flow_system.js';
import {hydrateFlowNetwork} from '../src/flow_router.js';
import {pickFlowPath} from '../src/flow_choice.js';
const net={stops:[{id:'A',x:0,z:0},{id:'B',x:1,z:0}],services:[{id:'bus:0:1',mode:'bus',line:0,dir:1,name:'R',
 stops:['A','B'],arrivals:[0,120],travelSec:[120],departures:[160,280,400],seats:20,capacity:30}],walks:[]};
const jobs=Array.from({length:149},(_,i)=>[i+1,{from:'A',to:i%4===0?'A':'B',access:i%4===3?900:i,profile:{}},undefined]);
const replies=[];
globalThis.self={postMessage:m=>replies.push(structuredClone(m))};
await import('../src/flow_route_worker.js');
self.onmessage({data:{network:structuredClone(net)}});
self.onmessage({data:{jobs,now:100,crowding:{}}});
assert(!replies.some(r=>r.error),JSON.stringify(replies[0]));
const baseline=hydrateFlowNetwork(net);
assert.deepEqual(replies.flatMap(m=>m.results),jobs.map(([id,j])=>[id,pickFlowPath(baseline,j,100,{})]));
const paths=replies.flatMap(m=>m.results.map(([,path])=>path));
assert(paths.some(p=>p.legs?.length));assert(paths.some(p=>p.walkOnly));assert(paths.some(p=>p.why==='access'));
assert.deepEqual(replies.map(r=>r.results.length),[...Array(37).fill(4),1]);
globalThis.Worker=class {};
installFlowWorker(()=>({postMessage(){},terminate(){}}));
const f=new CityFlow({},{net:baseline,demand:{step(){}}});f._init();
f.now=f.target=100; f.nextDemand=Infinity;
for (const [id] of jobs) f.pending.set(id,{id});
const accepted=[];
f._accept=g=>{assert.equal(f.now,100);accepted.push(g.id)};
for(const data of replies){
 f.worker.onmessage({data}); f.target=101; f.pump(Infinity);
 if(data!==replies.at(-1))assert.equal(f.now,100);
}
assert.equal(f.now,101);assert.equal(f.pending.size,0);assert.deepEqual(accepted,jobs.map(r=>r[0]));
f.stopSession(); console.log('PASS 149 ordered routes, 38 chunks, exact paths, no early clock advance');

// The worker can fail after a prefix has arrived but before its scheduled pump.
// Only the unaccepted suffix may be recomputed. Late callbacks must be inert.
for(const consumed of [true,false]){
 const h=new CityFlow({},{net:baseline,demand:{step(){}}});h._init();
 h.now=h.target=100;h.nextDemand=Infinity;
 for(const [id,j] of jobs.slice(0,9))h.pending.set(id,{...j,at:j.from,id});
 const received=[];h._accept=g=>received.push(g.id);
 const cb=h.worker.onmessage;
 cb({data:replies[0]});if(consumed)h.pump(Infinity);
 cb({data:{error:'fixture'}});cb({data:replies[1]});
 h.pump(Infinity);h.pump(Infinity);
 assert.deepEqual(received,[1,2,3,4,5,6,7,8,9]);assert.equal(h.pending.size,0);
 assert.equal(h.planPerf.fallback,5);h.stopSession();
}
console.log('PASS partial worker failure before and after accepting first prefix');
// A due walk at the opening epoch must not depend on future physics.
const opening=new CityFlow({},{net:baseline,demand:{step(){}}});opening._init();
opening.warm={target:123,deferredSeconds:240};opening.target=opening.now=123;opening.nextDemand=138;
opening.live.walking=1;opening._schedule(123,'egress',{n:1});opening._wake();
await new Promise(r=>setTimeout(r,20));
assert.equal(opening.live.walking,0);assert.equal(opening.live.completed,1);
assert.equal(opening.now,123);assert(!opening.wakeQueued);opening.stopSession();
console.log('PASS settled current-epoch walk without advancing game time');
