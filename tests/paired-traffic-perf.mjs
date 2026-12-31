// PLAN=results/plan.json taskset -c 0 node tests/paired-traffic-perf.mjs ../baseline . results
import {fork} from 'node:child_process';
import {resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const [base,next,out]=process.argv.slice(2);
const both=[base,next].map((path,i)=>{
 const stream=fork(new URL('./merge3002-source-trace.mjs',import.meta.url),[path,'7331','30','600','180','plain','8'],{
   execArgv:['--expose-gc','--v8-pool-size=1'],silent:true,env:{...process.env,PAIRED_STEPS:'15'}
 });
 const item={stream,result:'',id:i,ready:false};
 stream.stderr.pipe(process.stderr);
 stream.stdout.on('data',d=>item.result+=d);
 stream.on('message',tick=>{item.ready=true;item.tick=tick;advance()});
 stream.on('exit',code=>{
   assert.equal(code,0);
   item.done=true;item.ready=true;
   const stats=JSON.parse(item.result);
   writeFileSync(resolve(out,i?'paired-new.json':'paired-base.json'),item.result);
   console.log(i,stats.stats.totalCpu,stats.trace);
   advance();
 });
 return item;
});
let which=0,half=false;
function advance(){
 if(!both.every(x=>x.ready)||both.every(x=>x.done))return;
 const child=both[which];assert(!child.done);
 child.ready=false;
 child.stream.send('continue');
 if(!half)which=1-which;
 half=!half;
}
