import assert from 'node:assert/strict';
import {CityFlow,installFlowWorker} from '../src/flow_system.js';
const oldWorker=globalThis.Worker;globalThis.Worker=class {};
let worker;
installFlowWorker(()=>worker={postMessage(){},terminate(){this.ended=true}});
function make(){
 const f=new CityFlow({}, {sync:false,net:{services:[],stops:[],serviceById:new Map()},demand:{}});
 f._init();f.now=f.target=200;f.nextDemand=Infinity;f.receipts.length=0;f.receiptHead=0;
 const order=[];f._accept=(g,r)=>{assert.equal(f.now,200);order.push([g.id,r]);f.live.planning-=g.n;f.live.completed+=g.n;};
 for(let i=1;i<=6;i++){f.pending.set(i,{id:i,n:1});f.live.generated++;f.live.planning++;}
 return {f,order,worker};
}
let {f,order,worker:w}=make();
f._warmActive=true;
w.onmessage({data:{results:[[1,'a'],[2,'b'],[3,'c']]}});w.onmessage({data:{results:[[4,'d'],[5,'e'],[6,'f']]}});
assert.equal(order.length,0);assert.equal(f.pending.size,6);
const pause=performance.now();const before=f._accept;let budgetCalls=0;f._accept=(...args)=>{before(...args);if(++budgetCalls===1)while(performance.now()-pause<6){}};
f._applyReceipts(pause+3);
assert.deepEqual(order,[[1,'a']]);assert.equal(f.pending.size,5);
f._applyReceipts(Infinity);assert.deepEqual(order,[[1,'a'],[2,'b'],[3,'c'],[4,'d'],[5,'e'],[6,'f']]);assert.equal(f.pending.size,0);assert.equal(f.receipts.length,0);assert.equal(f.live.generated,f.live.completed);
({f,order,worker:w}=make());f._warmActive=true;w.onmessage({data:{results:[[1,'a'],[2,'b']]}});f.cancelWarmHistory();f._applyReceipts(Infinity);assert.equal(order.length,0);assert.equal(f.receipts.length,0);assert(w.ended);
({f,order,worker:w}=make());w.onmessage({data:{results:[[1,'a'],[2,'b'],[3,'c'],[4,'d'],[5,'e'],[6,'f']]}});
const started=performance.now();while(f.pending.size&&performance.now()-started<1000)await new Promise(r=>setTimeout(r,1));assert.equal(order.length,6);assert.equal(f.pending.size,0);
globalThis.Worker=oldWorker;console.log('PASS: FIFO across worker messages, budgeted acceptance and no logical clock advancement during batch, exact conservation, cancellation, live wake even target=now');
