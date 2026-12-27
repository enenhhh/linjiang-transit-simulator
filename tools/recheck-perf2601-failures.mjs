// Re-run ONLY failed original Node regression commands on a separate pristine
// 2401 checkout. Read-only access to the actual baseline/candidate receipts.
// node tools/recheck-perf2601-failures.mjs PRISTINE_2401_COPY RESULTS/report.json NEW_OUT
import {existsSync,readFileSync,writeFileSync,openSync,closeSync,mkdirSync,realpathSync} from 'node:fs';
import {join,resolve,dirname,basename,relative,sep} from 'node:path';import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
const [base0,r0,out0]=process.argv.slice(2);const base=realpathSync(base0),rp=realpathSync(r0),out=resolve(out0);
assert.equal(JSON.parse(readFileSync(join(base,'package.json'))).version,'2026.1224.1');
assert.equal(createHash('sha256').update(readFileSync(join(base,'dist_single/index.html'))).digest('hex'),'7251167ce17fba1af5a6c636af9eabd87bfe860274ac37ed0ee12a43c6816f81');
assert(!existsSync(out)&&out!==base&&!out.startsWith(base+sep));mkdirSync(out);
const tasks=JSON.parse(readFileSync(rp));assert.equal(tasks.version,'2026.1226.1');assert(tasks.finished&&tasks.pass+tasks.fail===tasks.results.length);
const failures=tasks.results.filter(x=>x.code!==0);
const summary={source:'Baseline repeat of failed final candidate cases; unchanged assertions or failures are not automatically promoted to pass.',started:new Date().toISOString(),candidatePass:tasks.pass,candidateFail:tasks.fail,cases:[]};
const save=()=>writeFileSync(join(out,'report.json'),JSON.stringify(summary,null,2)+'\n');
function signature(text){
 const lines=text.split(/\r?\n/),ix=lines.findIndex(l=>/^\s*(?:AssertionError|Error|TypeError|RangeError|ReferenceError|SyntaxError)(?:\s*\[.*?\])?\s*:/.test(l));
 // The shortest common assertion name is not enough. Include its first
 // message, first script leaf + line, and actual/expected/operator when available.
 if(ix<0)return null;const body=lines.slice(ix),msg=body[0].trim(),frame=body.find(l=>l.match(/(?:\/|\\)tests(?:\/|\\)[\w.-]+\.mjs:\d+:\d+/))?.match(/tests[/\\]([\w.-]+\.mjs:\d+:\d+)/)?.[1];
 const field=s=>body.find(l=>l.trimStart().startsWith(s+':'))?.trim().replace(/,$/,'')??'';
 if(!msg||!frame)return null;
 return {message:msg,assertion:frame,actual:field('actual'),expected:field('expected'),operator:field('operator')};
}
for(const [i,c] of failures.entries()){
 assert(/^(?:(?:tests|src|tools)\/[\w./-]+|smoke)\.mjs$/.test(c.f)&&!c.f.includes('..')&&c.args.every(x=>/^[\w.-]+$/.test(x)));assert(c.log===basename(c.log));assert(!relative(base,realpathSync(join(base,c.f))).startsWith('..'+sep));
 const name=String(i+1).padStart(3,'0')+'-'+basename(c.f,'.mjs')+'.log',fd=openSync(join(out,name),'wx'),t=Date.now();
 const res=spawnSync(process.execPath,[c.f,...c.args],{cwd:base,stdio:['ignore',fd,fd],timeout:300000});closeSync(fd);
 const fSig=signature(readFileSync(join(dirname(rp),c.log),'utf8')),origSig=signature(readFileSync(join(out,name),'utf8'));
 const same=c.code!==null&&c.code===res.status&&fSig!==null&&JSON.stringify(fSig)===JSON.stringify(origSig);
 summary.cases.push({command:[c.f,...c.args],candidateCode:c.code,originalCode:res.status,signal:res.signal,wallSeconds:(Date.now()-t)/1000,candidateSignature:fSig,originalSignature:origSig,assessment:same?'same-failing-assertion':(res.status===0?'candidate-only-failure':'different-or-unresolved-failure'),baselineLog:name});save();
 console.log(summary.cases.at(-1).assessment,c.f);
}
summary.finished=new Date().toISOString();save();
