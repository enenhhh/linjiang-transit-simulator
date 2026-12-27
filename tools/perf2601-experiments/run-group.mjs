// The caller explicitly identifies two private test source snapshots. Build
// and interrogate them sequentially, never overwrite the release or their
// source dirs. Symlinks are not accepted as input source files.
import fs from 'node:fs';import {join,dirname,resolve} from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
const here=dirname(fileURLToPath(import.meta.url)),[A0,B0,ref0,out0]=process.argv.slice(2),a=fs.realpathSync(A0),b=fs.realpathSync(B0),ref=fs.realpathSync(ref0),out=resolve(out0);
const h=x=>createHash('sha256').update(fs.readFileSync(x)).digest('hex');
assert(!fs.existsSync(out)&&a!==b&&out!==a&&out!==b&&!out.startsWith(a+'/')&&!out.startsWith(b+'/'));fs.mkdirSync(out);
const receipt={started:new Date().toISOString(),reference:h(ref),decision:'pending',steps:[]};const save=()=>fs.writeFileSync(join(out,'candidate-audit.json'),JSON.stringify(receipt,null,2)+'\n');let finish=false;
function run(label,program,args,cwd,timeout=1200000){const fd=fs.openSync(join(out,label+'.log'),'wx'),x={label,startUTC:new Date().toISOString()};receipt.steps.push(x);save();
 try{const t=spawnSync(program,args,{cwd,stdio:['ignore',fd,fd],timeout,env:process.env});x.code=t.status;x.signal=t.signal;x.error=t.error?.message??null;}
 finally{fs.closeSync(fd);x.endUTC=new Date().toISOString();save();}return x.code===0;}
function files(root,rel=''){const out={};for(const entry of fs.readdirSync(join(root,rel),{withFileTypes:true})){const k=join(rel,entry.name);if(entry.isDirectory())Object.assign(out,files(root,k));else if(entry.isFile()&&!entry.isSymbolicLink())out[k]=h(join(root,k));else throw Error('unexpected non-file in source snapshot');}return out;}
try{
 const A=files(join(a,'src')),B=files(join(b,'src'));const diff=[...new Set([...Object.keys(A),...Object.keys(B)])].filter(k=>A[k]!==B[k]).sort();assert.deepEqual(diff,['local_light_group.js','local_lights.js']);receipt.sourceChange=diff.map(k=>({file:k,old:A[k]||null,new:B[k]}));
 const vite=join(dirname(fileURLToPath(import.meta.resolve('vite/package.json'))),'bin/vite.js'),html=[];
 for(const [k,root] of [['original',a],['group',b]]){const d=join(out,'candidate-'+k),ok=run('build-'+k,process.execPath,[vite,'build','-c','vite.config.single.js','--outDir',d],root);assert(ok);html.push(join(d,'index.html'));}
 assert.equal(h(html[0]),h(ref),'The control clone must rebuild the frozen final release, not an unrelated state.');receipt.compiled=html.map(h);
 function check(scenario,n,order){const dest=join(out,scenario);assert(run('render-'+scenario,process.execPath,[join(here,'perf2601-local-light-group-browser.mjs'),...html,dest,scenario,String(n),order,'low','auto'],here));return run('pixel-'+scenario,'python3',[join(here,'perf2601-local-light-group-compare.py'),dest],here);}
 if(!check('day',4,'ABBA')){receipt.decision='reject-day-parity-or-actual-use';}
 else{
  const day=JSON.parse(fs.readFileSync(join(out,'day/report.json'))),median=x=>{const a=[...x].sort((s,t)=>s-t),n=a.length;return n?(a[(n-1)>>1]+a[n>>1])/2:null};
  function stats(r){const gpu=new Map((r.gpuTimes?.results||[]).filter(x=>!x.invalid&&x.ms>0).map(x=>[x.ordinal,x.ms]));const off=r.phases.flatMap(x=>x.samples.slice(1)).filter(x=>x.state.lights.every(l=>l.intensity===0));return {cpu:median(off.map(s=>s.syncedMs)),gpu:median(off.map(s=>gpu.get(s.ordinal)).filter(Number.isFinite)),first:r.phases.slice(1).map(p=>p.samples[0].syncedMs),n:off.length,programs:r.prep.afterWarm.programs};}
  const aa=day.runs.filter(x=>x.id==='A').map(stats),bb=day.runs.filter(x=>x.id==='B').map(stats);assert.equal(aa.length,2);assert.equal(bb.length,2);
  receipt.orders=aa.map((x,i)=>{const y=bb[i];return {control:x,candidate:y,p50SavedPct:(x.cpu-y.cpu)/x.cpu*100,gpuSavedPct:x.gpu&&y.gpu?(x.gpu-y.gpu)/x.gpu*100:null,firstSwitchWorstExtra:Math.max(...x.first.map((v,j)=>y.first[j]-v))}});
  // Screen, do not claim significance from four frames and a software GPU.
  const viable=receipt.orders.every(x=>x.p50SavedPct>=3&&x.gpuSavedPct!==null&&x.gpuSavedPct>0&&x.firstSwitchWorstExtra<=500);
  receipt.decision=!viable?'reject-no-repeatable-benefit-or-long-first-switch':check('rain',3,'AB')?'requires-combined-release-confirmation':'reject-rain-parity';
 }
 finish=true;
}finally{receipt.status=finish?'completed':'incomplete';receipt.ended=new Date().toISOString();save();}
console.log(receipt.decision);
