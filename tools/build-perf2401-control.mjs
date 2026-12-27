// Creates a separate, explicitly labelled 2401 A/B control. It contains the
// original game logic/assets plus the same opt-in local sampler as 2601.
// BASE is never written to. Run with approved/local copies of both projects.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))), [base0,temp0,out0]=process.argv.slice(2);
if(!base0||!temp0||!out0)throw Error('usage: node tools/build-perf2401-control.mjs BASE2401_DIR NEW_WORK_DIR EMPTY_OUTPUT_DIR');
const base=fs.realpathSync(base0),tmp=path.resolve(temp0),out=path.resolve(out0);
if(fs.existsSync(tmp)||fs.existsSync(out)||[base,root].some(d=>tmp.startsWith(d+path.sep)||out.startsWith(d+path.sep)))throw Error('Use fresh separate paths; originals cannot be overwritten.');
if(JSON.parse(fs.readFileSync(path.join(base,'package.json'))).version!=='2026.1224.1')throw Error('Expected original version 2026.1224.1');
fs.cpSync(base,tmp,{recursive:true,filter:p=>!['node_modules','dist','dist_single','.git','release'].includes(path.basename(p))});
const files=['src/local_frame_sample.js','src/local_phase_probe.js','src/local_gpu_probe.js'];
for(const f of files)fs.copyFileSync(path.join(root,f),path.join(tmp,f));
const patch=fs.readFileSync(path.join(root,'tools/perf2401-sampler.patch'));
const a=spawnSync('patch',['-p1','--batch','--forward'],{cwd:tmp,input:patch,stdio:['pipe','inherit','inherit']});if(a.status!==0)throw Error('2401 source patch did not match'); 
// Verify that the baseline differs in only these sampler/UI source files.
const code=d=>fs.readdirSync(d,{withFileTypes:true,recursive:true}).filter(x=>x.isFile()).map(x=>path.relative(d,path.join(x.parentPath??x.path,x.name)));
const allowed=new Set(files.map(s=>s.substring(4)).concat(['menu.js','main.js']));
for(const f of code(path.join(tmp,'src')))if(!allowed.has(f)&&!fs.readFileSync(path.join(tmp,'src',f)).equals(fs.readFileSync(path.join(base,'src',f))))throw Error('Control contains other changes: '+f);
const vite=process.env.VITE_BIN||path.join(root,'node_modules/.bin/vite');if(!fs.existsSync(vite))throw Error('VITE_BIN must point to the installed Vite CLI');
const b=spawnSync(path.resolve(vite),['build','-c','vite.config.single.js','--outDir',out],{cwd:tmp,stdio:'inherit'});if(b.status!==0)process.exit(b.status||1);
console.log('2401 diagnostic-only control; executable game logic unchanged. Output file: '+path.join(out,'index.html'));
