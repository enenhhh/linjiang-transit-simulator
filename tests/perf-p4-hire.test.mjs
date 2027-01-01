// No city build. Exercise both production A* backends, the real worker
// protocol, and the live quote/receipt side of speculative routing.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {Worker} from 'node:worker_threads';
import {CityFlow,installFlowWorker} from '../src/flow_system.js';
import {createFlowDemand,buildFlowCatchments} from '../src/flow_demand.js';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const baseline=process.env.BASELINE_SOURCE??'../../ext0104-astra/old';
const previousModule=f=>import(pathToFileURL(resolve(baseline,'src',f)).href);
const {createFlowDemand:previousDemand}=await previousModule('flow_demand.js');
import {attachMarket} from '../src/taxi/flow.js';
import {RoadBook,signKey} from '../src/taxi/roads.js';
import {prepareHireGraph,hireGraph,canPrefetchHire,createHireRouter,validHirePath} from '../src/taxi/route_search.js';
import {RoutePreview} from '../src/taxi/route_preview.js';
const {RoadBook:Baseline}=await previousModule('taxi/roads.js');
const {attachMarket:oldMarket}=await previousModule('taxi/flow.js');

function map(){
 const nodes=Array.from({length:12*12+2},(_,id)=>({id,x:id%12*340,z:Math.floor(id/12)*340,edges:[],signal:id%7===3}));
 const edges=[];
 function link(a,b,oneway=0){
  const dx=nodes[b].x-nodes[a].x,dz=nodes[b].z-nodes[a].z,length=Math.hypot(dx,dz),id=edges.length;
  nodes[a].edges.push(id);nodes[b].edges.push(id);
  edges.push({id,a,b,dir:{x:dx/length,z:dz/length},length,oneway,lanes:1,laneWidth:3.5,cls:'secondary',name:'edge'+id,speedLimit:35});
 }
 for(let i=0;i<144;i++){
  if(i%12!==11)link(i,i+1,i%8===4?1:0);
  if(i+12<144)link(i,i+12,i%11===5?-1:0);
 }
 link(144,145,1);
 // Parallel, equal-cost alternatives and a banned last turn.
 link(1,2);link(1,2);
 return {nodes,edges,stops:[{edge:0,dirSign:1,s:125}],finalizeRoadGeometry(){},
  canTurn:(n,a,b)=>a!==b && !(n===2&&a.id===2&&b.id===4),
  canTraverse:(e,d)=>!e.oneway||e.oneway===d,edgesNear:()=>edges,nodeRadius:()=>3,usableLength:e=>e.length-6,
  laneCenter(e,d,i,s,out){const n=nodes[d===1?e.a:e.b],{x,z}=e.dir;
   return Object.assign(out||{},{x:n.x+d*(x*(s+3)-z*1.75),z:n.z+d*(z*(s+3)+x*1.75),h:Math.atan2(d*x,d*z),y:0});}};
}
function prepare(city){
 const gen=prepareHireGraph(city);let step;do{step=gen.next();}while(!step.done);
 assert(step.value && step.value===hireGraph(city));return step.value;
}
const city=map(),graph=prepare(city),router=createHireRouter(structuredClone(graph));
assert.equal(prepare(city),graph);
const next=new RoadBook(city),ref=new Baseline(city),stop=(edge,dir=1,s=52)=>({edge,dir,s});
const states=[];for(const e of city.edges)for(const d of [1,-1])if(city.canTraverse(e,d))states.push(stop(e.id,d));
let packed=0,unreachable=0;
for(let i=0;i<1000;i++){
 const a=states[i*13%states.length],b=states[(i*43+Math.floor(i/7))%states.length];
 const source=signKey(a),target=signKey(b),before=ref.path(a,b,i),after=next.path(a,b,i);
 assert.deepEqual(after,before);if(!before)unreachable++;
 if(source===target||graph.head[source]===graph.head[target^1])continue;
 const path=router(source,target);
 if(!canPrefetchHire(city,source,target))assert.equal(before,null);
 if(path){assert(validHirePath(graph,path));packed++;}
 assert.deepEqual(path&&Array.from(path),before&&before.legs.map(l=>l.edge*2+Number(l.dirSign===1)));
}
assert(packed>500&&unreachable>0);assert.deepEqual([...next.cache],[...ref.cache]);
assert.equal(canPrefetchHire(city,1,529),false);
for(let i=0;i<90;i++){
 const p={x:(127*i)%3700,z:(353*i)%3700,name:'stop'+i};
 assert.deepEqual(next.near(p,260,1),ref.near(p,260,1));
 if(i%9===0){const free=q=>q.s%2<1;assert.deepEqual(next.near(p,260,1,free),ref.near(p,260,1,free));}
}
const a=next.pos(city.edges[2],1,52),b=next.pos(city.edges[20],1,52);
a.walk=b.walk=3;
const route=router(signKey(a),signKey(b));assert(route);
const thread=new Worker(new URL('./perf2601-view-worker-thread.mjs',import.meta.url),
 {workerData:new URL('../src/flow_route_worker.js',import.meta.url).href});
const message=async()=>{const [m]=await once(thread,'message',{signal:AbortSignal.timeout(15000)});assert(!m.error,m.error);return m;};
let reply;
try{
 assert((await message()).ready);
 thread.postMessage({network:{services:[],stops:[],walks:[]}});
 const row=id=>[id,{from:'A',to:'A',profile:{},access:1,egress:2},null];
 thread.postMessage({jobs:[row(1),row(2)],now:100,crowding:{}});
 thread.postMessage({roads:graph});
 thread.postMessage({hireId:1,source:signKey(a),target:signKey(b)});
 thread.postMessage({jobs:[row(3)],now:100,crowding:{}});
 assert.deepEqual((await message()).results.map(x=>x[0]),[1,2]);
 reply=await message();assert.equal(reply.hireId,1);assert.deepEqual(reply.path,route);
 assert.deepEqual((await message()).results.map(x=>x[0]),[3]);
 // An unusable optional graph cannot consume the following real job.
 thread.postMessage({network:{services:[],stops:[],walks:[]},roads:{}});
 thread.postMessage({hireId:2,source:signKey(a),target:signKey(b)});
 thread.postMessage({jobs:[row(4)],now:101,crowding:{}});
 assert.deepEqual(await message(),{hireId:2,disabled:true});
 assert.deepEqual((await message()).results.map(x=>x[0]),[4]);
}finally{await thread.terminate();}

// Generate the very same OD minutes in different slice sizes, including
// interruptions, a real clock catching an unfinished minute, and midnight.
const places=['residential','cbd','school','mall','hospital','park','industrial']
 .map((type,i)=>({type,x:i*900,z:0,r:240}));
const town={zones:places,railHubs:[{x:2700,z:0,id:'hsr',sid:0,weight:3}]};
const net={stops:places.map(({x,z},i)=>({x,z,id:'bus:'+i,mode:'bus'}))};
net.stops.push({x:2700,z:0,id:'metro:0',mode:'metro'});
const opts={seed:7331,dailyTrips:650000,startDate:'2027-01-01',eventDay:'workday',catchments:buildFlowCatchments(town,net)};
const prev=previousDemand(town,net,opts),liveDemand=createFlowDemand(town,net,opts);
function emit(d,start,end){
 const list=[];const total=d.step(start,end,g=>list.push(g));return {total,list};
}
const from=28800,base=emit(prev,from,from+60);assert(base.list.length>20);
assert.equal(liveDemand.upcomingTrips(from,from+15,-1),null);
assert.deepEqual(liveDemand.cacheSize(),{minutes:0,links:0,days:0});
function partial(d,start,end){
 const clock=globalThis.performance;let t=0;
 try{
  globalThis.performance={now:()=>t++};
  return d.upcomingTrips(start,end,1);
 }finally{globalThis.performance=clock;}
}
assert.equal(partial(liveDemand,from,from+15),null);
assert.equal(liveDemand.cacheSize().minutes,0);assert(liveDemand.cacheSize().links>0);
// Interrupt a partially generated minute with a failing read. A closed
// generator must not make the same minute empty at real settlement.
const retry=createFlowDemand(town,net,opts),hypot=Math.hypot;
assert.equal(partial(retry,from,from+15),null);
try{
 Math.hypot=()=>{throw Error('interrupted preview');};
 assert.throws(()=>retry.upcomingTrips(from,from+15),/interrupted preview/);
}finally{Math.hypot=hypot;}
assert.deepEqual(emit(retry,from,from+60),base);
const firstSlice=liveDemand.upcomingTrips(from,from+15,Infinity);
assert.deepEqual(firstSlice,base.list.filter(g=>g.departSec<from+15));
firstSlice.reverse();assert.deepEqual(emit(liveDemand,from,from+60),base);
for(const start of [28860,28911,86390,86400,28800]){
 partial(liveDemand,start,start+15);
 assert.deepEqual(emit(liveDemand,start,start+60),emit(prev,start,start+60));
 assert(liveDemand.cacheSize().minutes<=2);
}
const trip={originZone:0,destinationZone:1,profile:{maxWalkM:750}};
function demand(){return {zones:[a,b],upcomingTrips:()=>[trip],step(){}};}
function quote(attach,mode){
 const flow={city,now:28800,target:28800,opts:{},pending:new Map(),live:{},demand:demand(),
  lastDemand:28800,nextDemand:28815,net:{stopById:new Map()},_schedule(){}};
 const m=attach(flow,{fleet:0,scale:4}),r=m.roads;
 for(const z of [a,b])r.zones.set(z,z);
 const drivers=[1,2].map(()=>m.register(r.pos(city.edges[0],1,100),'eco'));
 let hints;
 if(attach===attachMarket){
  const queue=[];hints=new RoutePreview({postMessage(q){queue.push(q);}},graph);
  hints.step(flow,-1);assert.equal(queue.length,0);
  hints.step(flow,Infinity);hints.step(flow,Infinity);
  assert.deepEqual(queue,[{hireId:1,source:signKey(a),target:signKey(b)}]);
  hints.receive({...reply,hireId:7});assert(hints.request);
  if(mode==='wrong')hints.receive({...reply,path:Uint32Array.of(signKey(b),3,signKey(a))});
  else if(mode==='broken')hints.receive({...reply,path:Uint32Array.of(signKey(a),528,signKey(b))});
  else if(mode!=='late')hints.receive(reply);
  assert.equal(r.solved+r.hits+r.cache.size,0);
 }
 if(mode==='pause')m.pause(drivers[0]);
 if(mode==='delay'||mode==='expiry')r.observe(route[2],18.625,mode==='delay'?0:-90);
 const g={id:42,demandId:'42',orig:0,dest:1,n:8,profile:{walkWeight:1,timeWeight:1,waitWeight:1,
  fareWeight:1,crowdWeight:0,transferPenaltySec:0,maxWaitSec:1800}};
 const left=m.offer(g,{from:'A',access:0,egress:0,legs:[{mode:'bus',rideSec:1600}]});
 assert.equal(left,4);m.check();const o=m.active.get(1);assert.equal(o.driver.id,mode==='pause'?2:1);
 if(hints){
  if(mode==='late')hints.receive(reply);
  assert.equal(hints.stats.used,['late','wrong','broken'].includes(mode)?0:1);
  assert.equal(hints.paths.size,0);hints.close();
 }
 return {left,live:flow.live,order:[o.driver.id,o.route,o.pickup,o.eta,o.quote,o.channel,o.readyAt,o.deadline],
  solved:r.solved,hits:r.hits,cache:[...r.cache],summary:m.summary()};
}
for(const mode of ['unchanged','pause','delay','expiry','wrong','broken','late']){
 assert.deepEqual(quote(attachMarket,mode),quote(oldMarket,mode),mode);
}

const saved=globalThis.Worker;
try{
 globalThis.Worker=class {};let w;
 installFlowWorker(()=>{w={sent:[],postMessage(m){this.sent.push(m);},terminate(){this.closed=true;}};
  w.hirePreview=new RoutePreview(w,graph);return w;});
 const f=new CityFlow(city,{net:{services:[],stops:[]},demand:demand()});await f.prepare();
 Object.assign(f,{lastDemand:100,nextDemand:115,now:100,target:100});
 const r=new RoadBook(city);for(const p of [a,b])r.zones.set(p,p);f.hire={roads:r};
 f._warmActive=true;f.pump(Infinity);assert.equal(w.sent.length,0);
 f._warmActive=false;
 // A skip or miss can finish without sending a message. Even then six
 // substeps must not each start another pair of kerb scans.
 const clock=globalThis.performance,live=w.hirePreview;
 let ms=0;const calls=[];
 try{
  globalThis.performance={now:()=>ms};
  w.hirePreview={step(flow,until){calls.push([ms,until]);ms+=.25;}};
  const six=()=>{for(let i=0;i<6;i++)f.pump(Infinity);};
  // A pre-launch draw or high-refresh presentation can execute zero ticks.
  f.beginReceiptFrame();f.endReceiptFrame();
  f.beginReceiptFrame();six();f.endReceiptFrame();assert.equal(calls.length,0,'no first-frame speculation');
  f.warm={target:100,deferredSeconds:15};f.beginReceiptFrame();six();f.endReceiptFrame();
  f.warm=null;f.now=99;f.beginReceiptFrame();six();f.endReceiptFrame();
  assert.equal(f.now,100);assert.equal(calls.length,0);
  f.beginReceiptFrame();f._receiptLeft=0;six();f.endReceiptFrame();
  f.beginReceiptFrame();f._receiptLeft=.125;six();
  assert.deepEqual(calls,[[0,.125]]);assert(f._receiptLeft<=0);f.endReceiptFrame();
  f.beginReceiptFrame();six();assert.equal(calls.length,2);assert.equal(f._receiptLeft,1.45);f.endReceiptFrame();
  const accept=f._accept;f._accept=()=>{ms+=.5;};
  f.pending.set(8,{});f.receipts.push([8,null]);f.beginReceiptFrame();f.pump(Infinity);
  assert.equal(calls.length,2);assert.equal(f._receiptLeft,1.2);six();
  assert.deepEqual(calls[2],[1,2.2]);assert.equal(calls.length,3);f.endReceiptFrame();f._accept=accept;
 }finally{globalThis.performance=clock;w.hirePreview=live;}
 f.pump(Infinity);assert.equal(w.sent.length,1);
 const onmessage=w.onmessage;f._warmActive=true;
 onmessage({data:{results:[[1,'one']]}});onmessage({data:reply});onmessage({data:{results:[[2,'two']]}});
 assert.deepEqual(f.receipts,[[1,'one'],[2,'two']]);assert.equal(f.now,100);
 assert.equal(w.hirePreview.paths.size,1);f.cancelWarmHistory();
 onmessage({data:reply});assert(w.closed);assert.equal(w.hirePreview.paths.size,0);assert.equal(f.receipts.length,0);
 const preview=new RoutePreview({postMessage(){throw Error('preview unavailable');}},graph);
 preview.step({...f,_warmActive:false},Infinity);assert(preview.stats.disabled);
 assert.deepEqual(r.path(a,b),new Baseline(city).path(a,b));
 // Late binding: allow a real search to run mid-build. No partial graph,
 // duplicate publication or live cache mutation, even if another session wins.
 const cold=map(),cs=new RoadBook(cold),serial=new Baseline(cold),messages=[];
 const lazy=new RoutePreview({postMessage:m=>messages.push(m)});
 const load={hire:{roads:cs},pending:new Map(),now:100,target:100,nextDemand:115,lastDemand:100,demand:demand()};
 for(const p of [a,b])cs.zones.set(p,p);
 const timer=globalThis.performance;
 try{
  let stamp=0;globalThis.performance={now:()=>stamp++};
  lazy.prepare(cold,1);assert(lazy.builder);assert(!lazy.graph);assert(!hireGraph(cold));
 }finally{globalThis.performance=timer;}
 assert.deepEqual(cs.path(a,stop(4),0),serial.path(a,stop(4),0));
 assert.equal(messages.length,0);
 const other=prepareHireGraph(cold);assert(!other.next().done);
 lazy.step(load,Infinity);assert.equal(messages.length,1);assert.equal(messages[0].roads,hireGraph(cold));
 let done;do{done=other.next();}while(!done.done);assert.equal(done.value,lazy.graph);
 lazy.step(load,Infinity);assert.equal(messages.length,2);assert.equal(messages[1].hireId,1);
 lazy.receive({hireId:1,path:createHireRouter(structuredClone(messages[0].roads))(signKey(a),signKey(b))});
 assert.deepEqual([...cs.cache],[...serial.cache]);assert.deepEqual(cs.path(a,b),serial.path(a,b));
 assert.equal(lazy.stats.used,1);lazy.close();assert(!lazy.builder);
 const fault=new RoutePreview({postMessage(){throw Error('graph transfer');}});
 fault.step(load,Infinity);assert(fault.stats.disabled && !fault.worker && !fault.graph);
 // A live transit job must precede any background index work. Simulate an
 // immediate reply, a normal yield, cutoff, cancellation, and a failed index.
 async function history(mode){
  const sent=[],steps=[],c=map();let worker;
  installFlowWorker(()=>{
   worker={postMessage:m=>sent.push(m),terminate(){this.stopped=true;}};
   const p=worker.hirePreview=new RoutePreview(worker);
   p.prepare=(city,until)=>{
    steps.push(sent.length);assert.equal(city,c);assert(Number.isFinite(until));
    if(mode==='fail')throw Error('index');
    RoutePreview.prototype.prepare.call(p,c,Infinity);
   };return worker;
  });
  const d={step(lo,hi,emit){if(lo===0)emit({count:4,from:'A',to:'A',departSec:2});}};
  const f=new CityFlow(c,{net:{services:[],stops:[]},demand:d});
  await f.prepare();assert.equal(steps.length,0);assert(!hireGraph(c));
  f.hire={start(){},offer:g=>g.n};let replied=false;
  const ok=await f.warmHistory(30,30,()=>{},()=>{
   if(!sent.length||replied)return;
   assert(sent[0].jobs && !sent[0].roads);replied=true;
   const receive=()=>worker.onmessage({data:{results:[[1,{walkOnly:true,access:0,egress:0}]]}});
   if(mode==='immediate')return receive();
   if(mode==='cancel')return f.cancelWarmHistory();
   if(mode==='cutoff')f._warmCutoff=true;
   return Promise.resolve().then(receive);
  });
  assert.deepEqual(steps,mode==='wait'||mode==='fail'?[1]:[]);
  assert.equal(sent.length,1);assert.equal(ok,mode!=='cancel');
  assert.equal(!!hireGraph(c),mode==='wait');
  if(ok){assert.equal(f.live.generated,4);assert.equal(f.live.completed,4);assert(!f.pending.size);
   assert.equal(f.planPerf.workerErrors,0);assert.equal(f.now,30);assert(f.worker===worker);}
  if(ok && mode!=='fail'){assert.equal(f.warm.hireIndex.sent,false);assert.equal(f.warm.hireIndex.ready,mode==='wait');}
  const p=worker.hirePreview;f.stopSession();assert(worker.stopped);
  assert(!p?.builder&&!p?.graph&&!p?.worker);
 }
 for(const mode of ['immediate','wait','cutoff','cancel'])await history(mode);
 // Failed preparation and speculative sampling leave the real worker usable.
 const bad=new CityFlow(city,{net:{services:[],stops:[]},demand:demand()});
 const warnings=[],warn=console.warn;let closed=false;
 try{
  console.warn=(msg,err)=>warnings.push(err.message);
  await history('fail');
  installFlowWorker(()=>({postMessage(){},terminate(){closed=true;}}));
  await bad.prepare();assert(bad.worker);
  bad.worker.hirePreview={step(){throw Error('sample');},close(){}};
  bad.now=bad.target=100;bad.nextDemand=115;bad.pump(Infinity);
  assert.equal(bad.worker.hirePreview,null);assert.equal(bad.planPerf.workerErrors,0);
  bad._warmActive=true;bad.worker.onmessage({data:{results:[[5,'valid']]}});
  assert.deepEqual(bad.receipts,[[5,'valid']]);assert(!closed);
  assert.deepEqual(warnings,['index','sample']);
 }finally{console.warn=warn;bad.cancelWarmHistory();}
 assert(closed);
 const can=city.canTurn;city.canTurn=(...args)=>can(...args);assert.equal(hireGraph(city),undefined);
}finally{globalThis.Worker=saved;installFlowWorker(undefined);}
console.log({paired:1000,packed,unreachable,sites:90,quotes:7,workerFIFO:true,cancelled:true});
