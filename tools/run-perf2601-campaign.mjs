// Serial, non-destructive release validation. No parallel GPU, build or physics
// workloads. An independent case failure is recorded, not hidden by a short
// circuit, and does not stop unrelated modes from being verified.
// CHROMIUM_PATH=... node tools/run-perf2601-campaign.mjs OLD.html NEW.html NEW_OUT CONTROL.html
import {openSync,writeFileSync,readFileSync,closeSync,mkdirSync,realpathSync,existsSync} from 'node:fs';
import {resolve,join,dirname,basename,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
const [a0,b0,out0,control0]=process.argv.slice(2);
assert(a0&&b0&&out0&&control0,'Four explicit args including handset-only control.');
const s=realpathSync(dirname(dirname(fileURLToPath(import.meta.url)))),a=realpathSync(a0),b=realpathSync(b0),control=realpathSync(control0);
const d0=resolve(out0),parent=realpathSync(dirname(d0)),out=join(parent,basename(d0));
const sha=x=>createHash('sha256').update(readFileSync(x)).digest('hex');
assert.equal(sha(a),'7251167ce17fba1af5a6c636af9eabd87bfe860274ac37ed0ee12a43c6816f81');assert(sha(b)!==sha(a));
assert(!existsSync(out)&&!out.startsWith(s+'/')&&out!==s,'New output outside release source required.');
// A pristine code checkout for the 48h far-field baseline must sit alongside
// the candidate checkout, with the original embedded offline HTML.
const base=realpathSync(join(s,'../baseline'));assert.equal(sha(join(base,'dist_single/index.html')),sha(a));
mkdirSync(out);
const js=process.execPath;
const cases=[];function add(name,program,args){cases.push({name,program,args});}
for(const stage of ['low','night','normal','lifecycle','lighting']){
 add('final-'+stage,'bash',['tools/verify-perf2601.sh',stage,a,b,join(out,'final-'+stage)]);
}
add('original-moving-diagnostic',js,['tests/perf2601-live-entry.mjs',control,join(out,'normal-control-moving'),'bus-moving','low','32','--native-preset','--device-sample','--cadence-only','--arm-while-playing','--expected-version=2026122401']);
add('original-leak-cycle',js,['tests/perf2601-mode-cycle.mjs',a,join(out,'base-cycle-final'),'2']);
add('full-48h',js,['tools/flow-perf2601-pair.mjs',base,s,join(out,'flow48-final'),'2']);
const tests=['test','test:flow','test:tram','test:architecture','test:metro-passenger','test:airport10','test:concourse','test:bus-doors','test:ai-human-driving','test:road-city','test:junction-throughput','test:road-102'];
add('gameplay-regressions',js,['tools/regress-perf2601.mjs',s,join(out,'regress-final'),...tests]);
// After correctness & memory, push the native mobile recipe through a populated
// city rush. Counts and simulated time are recorded for each actual source.
add('final-rush','bash',['tools/verify-perf2601.sh','rush',a,b,join(out,'final-rush')]);
const report={createdUTC:new Date().toISOString(),method:'Sequential runs; no two benchmark programs compete, each entry independent.',candidateSHA256:sha(b),pristineSHA256:sha(a),controlSHA256:sha(control),cases:[]};
const receipt=()=>writeFileSync(join(out,'campaign.json'),JSON.stringify(report,null,2)+'\n');
for(const {name,program,args} of cases){
 const now=new Date();const item={name,startUTC:now.toISOString(),endUTC:null,returnCode:null};report.cases.push(item);receipt();console.log('BEGIN',item.startUTC,name);
 const fd=openSync(join(out,'campaign-'+name+'.log'),'wx');
 const status=await new Promise(resolveResult=>{
  // Bash can read a script incrementally between long stages. Execute a
  // point-in-time in-memory copy so later engineering edits cannot corrupt the
  // file descriptor offset after an already-passed stage ('unexpected ;;').
  const shellScript=program==='bash'?readFileSync(join(s,args[0]),'utf8'):null;
  const argv=shellScript===null?args:['-c',shellScript,args[0],...args.slice(1)];
  if(shellScript!==null){item.wrapperSHA256=createHash('sha256').update(shellScript).digest('hex');receipt();}
  const child=spawn(program,argv,{cwd:s,stdio:['ignore',fd,fd],env:process.env});
  child.once('error',e=>resolveResult({code:null,error:String(e)}));child.once('close',(code,signal)=>resolveResult({code,signal}));
 });
 closeSync(fd);item.endUTC=new Date().toISOString();item.wallSeconds=(Date.now()-now.getTime())/1000;item.returnCode=status.code;item.signal=status.signal;if(status.error)item.error=status.error;
 receipt();console.log('END',item.endUTC,name,status.code,item.wallSeconds+'s');
}
report.allPassed=report.cases.every(x=>x.returnCode===0);report.endUTC=new Date().toISOString();receipt();if(!report.allPassed)process.exitCode=1;
