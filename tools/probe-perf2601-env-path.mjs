// Preregistered conditional recovery: only eligible if restoring an original
// shader actually fixed the low preset's previously nonidentical output, while
// the full-quality path was exact in the prior two-order high comparison.
// node tools/probe-perf2601-env-path.mjs 2401.html F1.html CAMPAIGN_DIR NEW_DIR
import fs from 'node:fs';import {join,resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
const [a0,f0,c0,o0]=process.argv.slice(2),A=fs.realpathSync(a0),F=fs.realpathSync(f0),c=fs.realpathSync(c0),out=resolve(o0),src=fs.realpathSync(dirname(dirname(fileURLToPath(import.meta.url))));
const H=x=>createHash('sha256').update(fs.readFileSync(x)).digest('hex'),R=f=>JSON.parse(fs.readFileSync(f));assert(!fs.existsSync(out)&&out!==src&&!out.startsWith(src+'/'));fs.mkdirSync(out);
const rec={createdUTC:new Date().toISOString(),original:H(A),F1:H(F),productionHTMLUnchanged:true,decision:'pending',cases:[]},save=()=>fs.writeFileSync(join(out,'conditional.json'),JSON.stringify(rec,null,2)+'\n');save();
const core=R(join(c,'campaign.json')),tr=join(c,'bus-metro-triage/metro-shader-fallback/compare/report.json');
assert(core.pristineSHA256===rec.original&&core.candidateSHA256===rec.F1&&H(join(src,'dist_single/index.html'))===rec.F1);
function eligible(){
 if(!fs.existsSync(tr))return false;const f2=R(tr),low=R(join(c,'final-low/report.json')),high=R(join(c,'final-night/report.json'));const a=low.comparisons.filter(x=>x.scene==='metro'),b=high.comparisons.filter(x=>x.scene==='metro');return f2.parityGate?.passed===true&&a.length===2&&a.every(x=>x.visual.changed>0)&&b.length===2&&b.every(x=>x.visual.changed===0&&x.delta.syncedMs.medianReductionPct>0);
}
if(!eligible()){rec.decision='skip-no-qualified-original-shader-recovery';rec.finishedUTC=new Date().toISOString();save();console.log(rec.decision);process.exit(0);}
function run(n,args,cwd=src,timeout=1800000){const fd=fs.openSync(join(out,n+'.log'),'wx'),r={name:n,started:new Date().toISOString()};rec.cases.push(r);save();
 try{const p=spawnSync(process.execPath,args,{cwd,stdio:['ignore',fd,fd],env:process.env,timeout});r.code=p.status;r.signal=p.signal;r.error=p.error?.message;}finally{fs.closeSync(fd);r.finished=new Date().toISOString();save();}return r.code===0;}
const dst=join(out,'candidate-env-src');fs.mkdirSync(dst);for(const k of ['src','tools','package.json','package-lock.json','vite.config.single.js','index.html'])fs.cpSync(join(src,k),join(dst,k),{recursive:true});
const rel='src/metro/render_util.js',fn=join(dst,rel),prev=fs.readFileSync(fn,'utf8'),needle='    exactZeroPBR(sh,{emissiveGuard:true});';assert.equal(prev.split(needle).length,2);
const next=prev.replace(needle,"    // r170's actual linked environment variant, not a user-visible quality setting.\n    // No-environment shaders keep the original 2401 code; lighting changes keep Three's existing variant policy.\n    if (sh.envMap === true) exactZeroPBR(sh,{emissiveGuard:true});");fs.writeFileSync(fn,next);
rec.patch={file:rel,from:H(join(src,rel)),to:H(fn),scope:'Real three.r170 getParameters.envMap is a Boolean determined from the supplied material or scene environment. The if is evaluated in JS at compile time, not per fragment. No new render-state toggle, reduced precision, or lower detail.'};save();
const v=join(dirname(fileURLToPath(import.meta.resolve('vite/package.json'))),'bin/vite.js'),dest=join(out,'candidate-env-build');assert(run('build',[v,'build','-c','vite.config.single.js','--outDir',dest],dst));const html=join(dest,'index.html');rec.F3=H(html);save();
const bench=join(src,'tests/perf-benchmark.mjs');function compare(name,quality,scenes,n,rounds,other=[]){return run(name,[bench,A,html,'--phone','--native-preset','--quality',quality,'--scenes',scenes,'--frames',String(n),'--warmup','5','--rounds',String(rounds),'--settled','--actor-trace','--gpu-timer','--profile-phases','--shader-receipt','--require-parity','--out',join(out,name),...other]);}
const l=compare('conditional-final-low','low','bus-driving,metro',20,2);const h=compare('conditional-final-night','high','bus,metro',12,2,['--weather','rain','--hour','21']);
let compiled=null;
if(l&&h){
 const runs=['conditional-final-low','conditional-final-night'].flatMap(k=>R(join(out,k,'report.json')).runs.map(r=>({test:k,id:r.id,round:r.round,scene:r.scene,shader:r.shaderReceipt})));
 rec.linkedRailShaders=runs;
 const metros=runs.filter(x=>x.scene==='metro');
 // If the backend withholds shader source, make no specialisation claim.
 // Incidental cached linked variants are allowed to differ; they do not by
 // themselves prove a fragment cost reduction. Pictures/counters gate separately.
 compiled=metros.every(x=>x.shader?.metro>0&&!x.shader.missingGLSource)&&metros.filter(x=>x.id==='before').every(x=>!x.shader.envGuarded&&!x.shader.noEnvGuarded)
   &&metros.filter(x=>x.id==='after').every(x=>!x.shader.noEnvGuarded&&!x.shader.envOriginal);
 rec.envActiveAmongLinkedHigh=metros.filter(x=>x.id==='after'&&x.test.endsWith('night')).some(x=>x.shader?.envGuarded>0);
}
rec.linkedVariantsMatchPolicy=compiled;
rec.decision=l&&h?'visual-state-pass-review-timing-before-release':'reject-unmatched-or-error';rec.finishedUTC=new Date().toISOString();save();console.log(rec.decision,rec.F3);
