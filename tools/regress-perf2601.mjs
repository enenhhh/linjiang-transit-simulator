// Run explicit, offline, in-project Node test scripts independently: a known
// failing historical assertion cannot suppress unrelated coverage. Never eval
// package script text, allow no external commands, do not refresh goldens.
import {readFileSync,writeFileSync,mkdirSync,existsSync,realpathSync,openSync,closeSync} from 'node:fs';
import {resolve,relative,basename,join,sep} from 'node:path';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const [root0,out0,...suites]=process.argv.slice(2);assert(root0&&out0&&suites.length);
const root=realpathSync(root0),requested=resolve(out0),out=join(realpathSync(resolve(requested,'..')),basename(requested));
assert(!existsSync(out)&&out!==root&&!out.startsWith(root+sep),'Use a fresh output folder outside the source tree.');
const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8')), jobs=new Map();
for(const suite of suites){assert(suite==='test'||/^test:[\w-]+$/.test(suite));const text=pkg.scripts[suite];assert.ok(text, 'unknown test suite '+suite);
 for(const step of text.split(/\s+&&\s+/)){const words=step.trim().split(/\s+/);assert.equal(words.shift(),'node','only offline Node cases');const f=words[0],args=words.slice(1);
  assert(/^[\w./-]+\.mjs$/.test(f)&&!f.startsWith('/')&&!f.includes('..'));assert.ok(!relative(root,realpathSync(join(root,f))).startsWith('..'+sep));assert(args.every(a=>/^[\w.-]+$/.test(a)));
  const k=JSON.stringify(words);if(!jobs.has(k))jobs.set(k,{f,args,suites:[]});jobs.get(k).suites.push(suite);
 }}
mkdirSync(out);
const report={kind:'offline-node-regressions',version:pkg.version,started:new Date().toISOString(),suites,results:[]};
const save=()=>writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2));
let i=0;for(const j of jobs.values()){
 const name=String(++i).padStart(3,'0')+'-'+basename(j.f,'.mjs')+'.log',fd=openSync(join(out,name),'w'),begin=performance.now();
 const r=spawnSync(process.execPath,[j.f,...j.args],{cwd:root,stdio:['ignore',fd,fd],timeout:300000});
 closeSync(fd);report.results.push({...j,log:name,code:r.status,signal:r.signal,error:r.error?.message,wallSeconds:+((performance.now()-begin)/1000).toFixed(3)});
 save();console.log(i+'/'+jobs.size,j.f,...j.args,r.status??r.signal,report.results.at(-1).wallSeconds+'s');
}
report.finished=new Date().toISOString();report.pass=report.results.filter(r=>r.code===0).length;report.fail=report.results.length-report.pass;save();console.log(JSON.stringify({pass:report.pass,fail:report.fail}));if(report.fail)process.exitCode=1;
