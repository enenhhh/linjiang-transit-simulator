// Two complete logical days per source checkout, on the production city,
// timetables, trip generator, dispatcher and route planner. No rendering.
// Games and packages are read only; each run gets a NEW output directory.
// node tools/flow-perf2601-pair.mjs ../baseline . ../new-evidence-dir 2
import {readFileSync,writeFileSync,existsSync,mkdirSync,symlinkSync,copyFileSync,realpathSync,openSync,closeSync} from 'node:fs';
import {resolve,dirname,join,relative,isAbsolute,basename} from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';import {spawnSync} from 'node:child_process';import assert from 'node:assert/strict';
const [orig,changed,out0,days0='2']=process.argv.slice(2);assert(orig&&changed&&out0);
// Resolve the longest existing prefix, including symlinks. Validate BOTH source
// trees and versions before any directory creation, test execution or write.
function prospective(p){let q=resolve(p);const rest=[];while(!existsSync(q)){const u=dirname(q);if(u===q)throw Error('Unresolvable output');rest.unshift(basename(q));q=u;}return join(realpathSync(q),...rest);}
function within(child,parent){const d=relative(parent,child);return d===''||(!isAbsolute(d)&&d!=='..'&&!d.startsWith('../'));}
const days=Number(days0),out=prospective(out0);assert(Number.isInteger(days)&&days>0&&days<=4);
const self=dirname(dirname(fileURLToPath(import.meta.url))),harness=join(self,'tests','flow-city-day.mjs'),h=f=>createHash('sha256').update(readFileSync(f)).digest('hex');
const pairs=[['2401',orig],['2601',changed]].map(([id,s])=>{
 const base=realpathSync(s);assert(!within(out,base)&&!within(base,out),'Store outputs outside both sources.');
 const pkg=JSON.parse(readFileSync(join(base,'package.json'),'utf8'));assert.equal(pkg.version,id==='2401'?'2026.1224.1':'2026.1226.1');
 assert(existsSync(join(base,'src','flow_system.js')));return {id,base,pkg};
});
assert(!existsSync(out),'Choose a new output folder.');mkdirSync(out,{recursive:true});
const runs=[];
for(const {id,base,pkg} of pairs){
 const run=join(out,'run-'+id);
 mkdirSync(join(run,'tests'),{recursive:true});symlinkSync(join(base,'src'),join(run,'src'),'dir');symlinkSync(join(base,'package.json'),join(run,'package.json'),'file');
 copyFileSync(harness,join(run,'tests','flow-city-day.mjs'));
 const log=join(out,'flow-'+id+'.log'),fd=openSync(log,'wx'),started=new Date(),t=performance.now();let c;
 try{c=spawnSync(process.execPath,['--expose-gc','tests/flow-city-day.mjs'],{cwd:run,env:{...process.env,FLOW_DAYS:String(days)},stdio:['ignore',fd,fd],timeout:3600000});}finally{closeSync(fd)}
 if(c.status!==0)throw Error('Simulation failed: '+id+' code='+c.status+' signal='+c.signal);
 const file=join(out,'flow-'+id+'.json');copyFileSync(join(run,'tests/artifacts/flow-city-day.json'),file);
 const v=JSON.parse(readFileSync(file));assert.equal(v.hours.length,24*days);assert.equal(v.sourceVersion,pkg.version);
 runs.push({id,version:pkg.version,started,wallSeconds:(performance.now()-t)/1000,harnessSHA256:h(harness),rawSHA256:h(file),simulatedHours:v.hours.length});
 writeFileSync(join(out,'paired-run.json'),JSON.stringify({isolatedOutput:true,days,method:'serial full-city logical simulation; not GPU or phone frames',runs},null,2));console.log(id,'complete in',runs.at(-1).wallSeconds,'s');
}
const cmp=spawnSync(process.execPath,[join(self,'tools/compare-perf2601-days.mjs'),join(out,'flow-2401.json'),join(out,'flow-2601.json')],{encoding:'utf8'});
writeFileSync(join(out,'comparison.json'),cmp.stdout);if(cmp.stderr)process.stderr.write(cmp.stderr);assert.equal(cmp.status,0,'48h hourly/day/line/transfer/count fingerprints changed');console.log(cmp.stdout);
