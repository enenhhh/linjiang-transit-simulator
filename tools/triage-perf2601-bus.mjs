// Explicit, optional release-operator diagnostics. Runs only when called with
// both already-tested game files; no auto-discovery, process signals, or background
// workloads. Every render test is serial. Timings for separate child cases are kept.
import fs from 'node:fs';import {join,resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';import {spawnSync} from 'node:child_process';import assert from 'node:assert/strict';
const [A0,F10,out0]=process.argv.slice(2),A=fs.realpathSync(A0),F1=fs.realpathSync(F10),out=resolve(out0),src=fs.realpathSync(dirname(dirname(fileURLToPath(import.meta.url)))),base=fs.realpathSync(join(src,'../baseline'));
const sha=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');assert.equal(sha(A),'7251167ce17fba1af5a6c636af9eabd87bfe860274ac37ed0ee12a43c6816f81');
assert(!fs.existsSync(out)&&out!==src&&!out.startsWith(src+'/')&&out!==base&&!out.startsWith(base+'/'));fs.mkdirSync(out);
const receipt={createdUTC:new Date().toISOString(),original:sha(A),f1:sha(F1),method:'A/A negatively controls label/order/setting drift. A/B then alternates every fixed physics frame between two visible browser pages; peer idle during draw/readback. Unlike normal play, both worlds are resident. Verify same geometry and actors and original-size canvas. Percentages are observations, not handset causal gains.',runs:[]};const save=()=>fs.writeFileSync(join(out,'triage.json'),JSON.stringify(receipt,null,2)+'\n');
function run(name,args,timeout=1500000){
 const record={name,startUTC:new Date().toISOString()};receipt.runs.push(record);save();const fd=fs.openSync(join(out,name+'.log'),'wx');
 try{const c=spawnSync(process.execPath,args,{cwd:src,stdio:['ignore',fd,fd],env:process.env,timeout});record.code=c.status;record.signal=c.signal;record.error=c.error?.message??null;}
 finally{fs.closeSync(fd);record.endUTC=new Date().toISOString();record.wallSeconds=(new Date(record.endUTC)-new Date(record.startUTC))/1000;save();}
 return record.code;
}
const bench=join(src,'tests/perf-benchmark.mjs'),opts=['--phone','--native-preset','--quality','low','--scenes','bus-driving','--frames','20','--warmup','5','--rounds','2','--settled','--gpu-timer','--actor-trace','--profile-phases','--require-parity','--frame-lockstep'];
run('same-2401-noise',[bench,A,A,...opts,'--out',join(out,'same-2401-noise')]);
run('final-bus-interleaved',[bench,A,F1,...opts,'--out',join(out,'final-bus-interleaved')]);
// This copy restores exactly one file to 2401; original and current game HTML
// remain intact. A difference in the following test may be a rounding effect,
// not evidence that every visible or logical property is unchanged.
run('metro-shader-fallback',[join(src,'tools/probe-perf2601-metro-material.mjs'),base,join(out,'candidate-metro-original-src'),join(out,'metro-shader-fallback')]);
const F2=join(out,'metro-shader-fallback/candidate/index.html');
if(fs.existsSync(F2)){receipt.f2=sha(F2);save();run('fallback-bus-interleaved',[bench,A,F2,...opts,'--out',join(out,'fallback-bus-interleaved')]);}
// Optional explicit call from an operator-selected source checkout, both path
// arguments required. No snapshot is downloaded or copied into user production.
const renderArgs=process.argv.slice(5);if(renderArgs.length){assert.equal(renderArgs.length,2);run('group-guard-experiment',[join(src,'tools/perf2601-experiments/run-group.mjs'),...renderArgs,F1,join(out,'group-guard-experiment')],1800000);}
receipt.finishedUTC=new Date().toISOString();save();console.log(JSON.stringify(receipt));
