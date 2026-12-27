// Single-axis diagnostic experiment: strict 2401 vs a cloned 2601 in which
// ONLY metro emitMat's original shader+program key are used. No production
// file or output directory is replaced. Do not run amid other benchmarks.
import fs from 'node:fs';import {resolve,join,dirname} from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
const [original0,root0,out0]=process.argv.slice(2),candidate=fs.realpathSync(dirname(dirname(fileURLToPath(import.meta.url)))),
 original=fs.realpathSync(original0),workspace=fs.realpathSync(dirname(resolve(root0))),probe=join(workspace,resolve(root0).split('/').at(-1)),out=resolve(out0);
assert(!fs.existsSync(probe)&&!fs.existsSync(out)&&probe!==candidate&&probe!==original&&![candidate,original].some(x=>probe.startsWith(x+'/')||out.startsWith(x+'/')));
assert.equal(fs.realpathSync(dirname(out)),dirname(out));const h=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
for(const v of [[original,'2026.1224.1'],[candidate,'2026.1226.1']])assert.equal(JSON.parse(fs.readFileSync(join(v[0],'package.json'))).version,v[1]);
const rel='src/metro/render_util.js',a0=fs.readFileSync(join(original,rel),'utf8'),b0=fs.readFileSync(join(candidate,rel),'utf8');
const patched=b0.replace("import {exactZeroPBR} from '../local_lights.js';\n",'').replace('    exactZeroPBR(sh,{emissiveGuard:true});\n','').replace("'metroEmitZ1'","'metroEmit'");
assert.equal(patched,a0,'Isolating only the shader must restore this file byte-for-byte.');
fs.mkdirSync(probe);fs.mkdirSync(out);
for(const name of ['src','tools','vite.config.single.js','index.html','package.json','package-lock.json'])fs.cpSync(join(candidate,name),join(probe,name),{recursive:true});
fs.writeFileSync(join(probe,rel),patched);fs.writeFileSync(join(out,'treatment.json'),JSON.stringify({change:rel,oldSHA256:h(join(original,rel)),releaseSHA256:h(join(candidate,rel)),probeSHA256:h(join(probe,rel)),scope:'one source file; output is a diagnostic candidate, not the delivery'},null,2));
const vite=fs.realpathSync(import.meta.resolve('vite/package.json').replace('file://','')).replace(/package\.json$/,'bin/vite.js');
function invoke(args,cwd,log){const fd=fs.openSync(join(out,log),'wx');try{const p=spawnSync(process.execPath,args,{cwd,stdio:['ignore',fd,fd],env:process.env,timeout:1200000});return p.status;}finally{fs.closeSync(fd);}}
assert.equal(invoke([vite,'build','-c','vite.config.single.js','--outDir',join(out,'candidate')],probe,'build.log'),0);
const p=invoke([join(candidate,'tests/perf-benchmark.mjs'),join(original,'dist_single/index.html'),join(out,'candidate/index.html'),'--phone','--native-preset','--quality','low','--scenes','metro','--frames','20','--warmup','5','--rounds','2','--settled','--actor-trace','--gpu-timer','--profile-phases','--require-parity','--out',join(out,'compare')],candidate,'compare.log');
console.log('Native-low metro strict original parity:',p,'(read compare/report.json and captures)');process.exitCode=p??1;
