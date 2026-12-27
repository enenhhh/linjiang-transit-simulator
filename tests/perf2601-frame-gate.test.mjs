import assert from 'node:assert/strict';import {frameGate} from './perf2601-frame-gate.mjs';
for(const ids of [['before','after'],['after','before']]){
 const q=frameGate(ids),ledger=[];let executing=0;
 async function run(id){for(let k=0;k<4;k++){const v=await q.exec(id,k,async()=>{assert.equal(++executing,1);await new Promise(r=>setTimeout(r,1));ledger.push(id+k);executing--;return id+k});assert.equal(v,id+k)}}
 const a=run(ids[0]);await q.firstReady;assert.equal(ledger.length,0);
 await Promise.all([a,run(ids[1])]);assert.deepEqual(ledger,[ids[0]+'0',ids[1]+'0',ids[1]+'1',ids[0]+'1',ids[0]+'2',ids[1]+'2',ids[1]+'3',ids[0]+'3']);assert.equal(q.orderLog.length,4);
}
const q=frameGate(['a','b']);assert.equal((await Promise.allSettled([q.exec('a',0,()=>{throw Error('fixture')}),q.exec('b',0,()=>1)])).filter(x=>x.status==='rejected').length,2);
console.log('PASS byte-for-byte frame ordinals and sequential execution in both initialization orders; matched failure propagation.');
