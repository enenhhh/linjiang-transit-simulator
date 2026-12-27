// Exact old/new router comparison. Run from work/ with --actual [count] for
// the built city; default is a lightweight adversarial timetable/network test.
// This is plan CPU, not whole game FPS. No changes to the graph, fares or demand.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const base=process.env.BUSSIM_BASE?pathToFileURL(resolve(process.env.BUSSIM_BASE)+'/'):new URL('../../baseline/',import.meta.url);
const {hydrateFlowNetwork:previous}=await import(new URL('src/flow_router.js',base));
const variantAt=process.argv.indexOf('--variant'),variant=variantAt>=0?pathToFileURL(resolve(process.argv[variantAt+1])+'/'):new URL('../src/',import.meta.url);
const {hydrateFlowNetwork:current}=await import(new URL('flow_router.js',variant));
const {pickFlowPath:priorPick}=await import(new URL('src/flow_choice.js',base));
const {pickFlowPath:nowPick}=await import(new URL('flow_choice.js',variant));
const median=a=>{a=[...a].sort((a,b)=>a-b);return {p50:a[a.length>>1],p95:a[Math.floor(.95*(a.length-1))],mean:a.reduce((a,b)=>a+b,0)/a.length,max:a.at(-1)};};
let seed=2601;const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
const choose=a=>a[Math.floor(rnd()*a.length)];
const day=86400,svc=(id,mode,stops,travelSec,departures,extras={})=>({id,mode,line:id,dir:1,express:false,stops,travelSec,departures,capacity:50,seats:20,fare:2,...extras});
const depart=[0,60,600,28799,28800,30000,43200,82800,86400,87000];
function smallData(){
  return {
    stops:[
      ...Array.from({length:6},(_,i)=>({id:'b'+i,mode:'bus',x:(i%3-1)*400,z:(Math.floor(i/3)-1)*400})),
      ...Array.from({length:5},(_,i)=>({id:'m'+i,mode:'metro',x:(i%3-1)*400,z:(Math.floor(i/3)-1)*400})),
      {id:'isolated',mode:'bus',x:30000,z:0}
    ],
    services:[
      svc('equalA','bus',['b0','b1','b2'],[60,130],depart),
      svc('equalB','bus',['b0','b1','b2'],[60,130],depart),
      svc('loop','bus',['b2','b3','b4','b2'],[40,50,60],depart,{loop:true}),
      svc('loopback','bus',['b4','b1','b0'],[70,60],depart.map(x=>x+31),{fare:1}),
      svc('night','bus',['b5','b0'],[100],[86400+600,86400+780,86700+1000],{fare:3}),
      svc('limited','bus',['b4','b5'],[360],[82800]),
      svc('mA','metro',['m0','m1','m2'],[80,90],depart,{distances:[6000,6000],line:'A'}),
      svc('mAback','metro',['m2','m1','m0'],[90,80],depart.map(x=>x+17),{distances:[6000,6000],line:'A',dir:-1}),
      svc('mAfast','metro',['m0','m2'],[155],depart.map(x=>x+4),{distances:[12000],line:'A',express:true}),
      svc('mB','metro',['m2','m3','m4'],[80,80],depart,{distances:[10000,10000],line:'B'}),
      svc('mBout','metro',['m4','m0'],[500],depart,{distances:[32001],line:'C'}),
      svc('unreachable','bus',['b5','isolated'],[Infinity],depart),
    ],
    walks:[
      {from:'b1',to:'m0',sec:89,m:80,kind:'entrance'}, {from:'b2',to:'m1',sec:101,m:96,kind:'entrance'},
      {from:'m4',to:'b4',sec:80,m:70,kind:'entrance'}, {from:'m3',to:'b3',sec:45,m:42,kind:'entrance'},
      {from:'b0',to:'b1',sec:55,m:50,kind:'surface'}, {from:'b0',to:'b1',sec:60,m:50,kind:'surface'},
      {from:'m1',to:'m1',sec:5,m:0,kind:'same-platform'}, {from:'m2',to:'m3',sec:60,m:50,kind:'outside'},
    ]
  };
}
// Same fixture without non-finite edge to exercise numeric reverse packing.
const validData=smallData();validData.services=validData.services.filter(s=>s.id!=='unreachable');
function ctx(i){
  const now=[-10.25,0,59.5,28799.99,28800,28800.7,29123,43000.5,82700,86399.9,86400,86700,172799.25,3*day+600.125][i%14];
  let crowding=i%3===0?{'equalA':.79,'equalB':1.43,'mA':.25,'mAfast':.9}:i%3===1?new Map([['equalA',1.2],['mAfast',1.6],['mA',.2]]):undefined;
  if(i%7===0)crowding=id=>id.length%4*.4;
  return {nowSec:now,crowding,crowdEpoch:i%11===0?i:undefined,avoidService:[undefined,undefined,'limited',new Set(['night','equalB']),['mB']][i%5]};
}
function profile(i){
  return {maxTransfers:i%6-1,maxWalkM:[0,50,89,90,150,650,4000][i%7],maxWaitSec:[0,1,60,1000,1800,40000][i%6],
    walkWeight:1.1+i%4*.3,timeWeight:.7+i%5*.3,waitWeight:1+i%7*.12,crowdWeight:i%5*.3,fareWeight:i%7*44,transferPenaltySec:i%5*50};
}
function nearestCases(data,nets){
  let tested=0;const timing=[[],[]];
  for(let i=0;i<200;i++){
    const p=choose(data.stops),x=p.x+(i%4===0?0:(rnd()-.5)*1000),z=p.z+(i%4===0?0:(rnd()-.5)*1000),limit=[0,1,3,8,16,17,30,-1,3.9,Infinity][i%10],
      d=[0,200,480,2500,2501,30000,Infinity,NaN][i%8],mode=[undefined,'bus','metro'][i%3];
    const out=[];
    for(const j of i%2?[1,0]:[0,1]){const t=performance.now();out[j]=nets[j].nearest(x,z,limit,d,mode);timing[j].push(performance.now()-t);}
    assert.deepEqual(out[0],out[1]);tested++;
  }
  return {tested,ms:timing.map(median)};
}
function run(data,queries,label){
  const nets=[],initMs=[];
  for(const factory of [previous,current]){
    const d=structuredClone(data),t=performance.now();nets.push(factory(d));initMs.push(performance.now()-t);
  }
  const timing=[[],[]],digest=createHash('sha256'),actualMode={},counts={null:0,legs:0,fareTotal:0,maxRideSec:0,lastService:0,repeat:0};
  let nearest=nearestCases(data,nets);
  for(let i=0;i<queries.length;i++){
    const item=queries[i],answers=[];
    // Alternating starts mitigate JIT/cache bias. Plan uses immutable shared arguments.
    for(const j of i%2?[1,0]:[0,1]){
      const net=nets[j],start=performance.now();
      const result=net.plan(item.from,item.to,item.profile,item.context);
      timing[j].push(performance.now()-start);answers[j]=result;
    }
    assert.deepEqual(answers[0],answers[1],label+' plan '+i+' '+item.from+'->'+item.to);
    digest.update(JSON.stringify([item.from,item.to,item.context.nowSec,answers[0]]));
    const legs=answers[0];
    if(!legs)counts.null++;
    else{
      counts.legs+=legs.length;
      counts.fareTotal+=legs.reduce((x,l)=>x+l.fareYuan,0);
      counts.maxRideSec=Math.max(counts.maxRideSec,legs.reduce((x,l)=>x+l.rideSec,0));
      const key=legs.map(x=>x.mode).join('+');actualMode[key]=(actualMode[key]||0)+1;
    }
  }
  assert.deepEqual(nets[0].stats,nets[1].stats,'cache/work-count differences');
  console.log(JSON.stringify({label,stops:data.stops.length,services:data.services.length,walks:data.walks.length,queries:queries.length,nearest,initMs,
    planMs:timing.map(median),counts,actualMode,stats:nets[1].stats,sha256:digest.digest('hex'),exactPlanParity:true}));
  return nets;
}
const actual=process.argv.includes('--actual');
if(!actual){
  for(const data of [validData,smallData()]){
    const queries=[];
    for(let i=0;i<2200;i++)queries.push({from:choose(data.stops).id,to:choose(data.stops).id,profile:profile(i),context:ctx(i)});
    // Fixed exact boundaries and repeat-cache behavior on non-null paths.
    for(const now of [-.125,0,59.5,60,59.9,28799.5,28800,86400,86699.9,86700,87001,day*2+600]){
      for(const [from,to] of [['b0','b2'],['b5','b0'],['m0','m4'],['b0','m0'],['m0','b4'],['b2','b4']])
        queries.push({from,to,profile:{maxTransfers:5,maxWaitSec:1800,maxWalkM:600},context:{nowSec:now}});
    }
    run(data,queries,data.services.some(s=>s.id==='unreachable')?'fixture-fallback-reverse':'fixture-packed-reverse');
  }
}else{
  const count=Math.max(100,Number(process.argv[process.argv.indexOf('--actual')+1])||600);
  const {buildCity}=await import('../src/city.js'),{buildFlowNetworkData}=await import('../src/flow_network.js');
  const city=buildCity(),data=buildFlowNetworkData(city),all=data.stops,bus=all.filter(s=>s.mode==='bus'),metro=all.filter(s=>s.mode==='metro');
  const queries=[];
  // Distinct destination count deliberately exceeds the 256-entry tree LRU.
  // Subsequent repeated OD/time/crowd options exercise plan and template cache.
  const shuffled=[...all];
  for(let i=shuffled.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];}
  for(let i=0;i<count;i++){
    const dest=shuffled[i%shuffled.length], origin=choose(i%5===0?metro:bus);
    const p={maxTransfers:3+(i%4===0?1:0),maxWalkM:450+i%8*55,maxWaitSec:1200+i%7*100,walkWeight:1.2+i%4*.1,timeWeight:1,waitWeight:1.2,crowdWeight:i%5*.1,fareWeight:[0,10,20,40,90][i%5],transferPenaltySec:80+i%5*15};
    // 85% service hours, remainder overnight/next-civil-day.
    const nowSec=[28800,28801,64800,43200,21600,28800,32400,70200,46800,86100,86400+600][i%11]+(i%9)*.11;
    const crowding={};for(let k=0;k<4;k++){const s=choose(data.services);crowding[s.id]=rnd()*1.75;}
    queries.push({from:origin.id,to:dest.id,profile:p,context:{nowSec,crowding,avoidService:i%17===0?choose(data.services).id:undefined}});
  }
  for(let i=0;i<Math.min(count,100);i++){
    const item=queries[i];queries.push({...item,context:{...item.context,nowSec:item.context.nowSec+17}});
    queries.push({...item,profile:{...item.profile,fareWeight:item.profile.fareWeight+3}});
  }
  // Deliberate rail-long, ring-wrap and minute/midnight last departures
  // supplement random OD (which can be geographically disconnected).
  for(let i=0;i<90;i++){
    const a=metro[(i*17)%metro.length],b=metro[(i*71+19)%metro.length];
    queries.push({from:a.id,to:b.id,profile:{maxTransfers:5,maxWalkM:650,maxWaitSec:3600,fareWeight:[0,20,100][i%3]},context:{nowSec:[28800,43200,64800,85800,day+420][i%5]+i*.13}});
  }
  const checkServices=data.services.filter(s=>s.loop||s.mode==='metro'&&s.express).slice(0,16);
  for(const s of checkServices){
    const from=s.loop?s.stops.at(-3):s.stops[0],to=s.loop?s.stops[1]:s.stops.at(-1);
    if(!from||!to)continue;
    for(const t of [28800,(s.departures.at(-1)||86400)-.125,(s.departures.at(-1)||86400)+.125,day+37])
      queries.push({from,to,profile:{maxTransfers:5,maxWalkM:650,maxWaitSec:2700},context:{nowSec:t}});
  }
  const nets=run(data,queries,'actual Linjiang routing '+variant.href);
  // Multi-candidate OD choice, actual source worker module. Native Node
  // threads host the identical onmessage handler with structured clone.
  const jobs=[];
  for(let i=0;i<60;i++){
    const a=queries[i],starts=nets[0].nearest(nets[0].stopById.get(a.from).x,nets[0].stopById.get(a.from).z,3,700);
    const ends=nets[0].nearest(nets[0].stopById.get(a.to).x,nets[0].stopById.get(a.to).z,3,700);
    jobs.push([i,{from:a.from,to:a.to,profile:a.profile,accessChoices:starts.map(s=>({id:s.id,m:s.d*1.2})),egressChoices:ends.map(s=>({id:s.id,m:s.d*1.2}))},a.context.avoidService]);
  }
  function workerRun(path){
    return new Promise((resolve,reject)=>{
      const w=new Worker(new URL('./perf2601-view-worker-thread.mjs',import.meta.url),{workerData:path});
      const timeout=setTimeout(()=>{w.terminate();reject(Error('worker timeout'));},120000);
      w.once('error',e=>{clearTimeout(timeout);w.terminate();reject(e);});
      w.on('message',out=>{
        if(out.ready){w.postMessage({network:data});w.postMessage({jobs,now:28800.77,crowding:{}});}
        else {clearTimeout(timeout);w.terminate();if(out.error)reject(Error(out.error));else resolve(out.results);}
      });
    });
  }
  const [a,b]=[await workerRun(new URL('src/flow_route_worker.js',base).href),await workerRun(new URL('flow_route_worker.js',variant).href)];
  assert.equal(a.length,jobs.length);assert.deepEqual(a,b,'full worker receipt including every fare and duration');
  const [n0,n1]=[previous(structuredClone(data)),current(structuredClone(data))];
  assert.deepEqual(a,jobs.map(([i,g,avoid])=>[i,priorPick(n0,g,28800.77,{},avoid)]),'baseline worker vs sync');
  assert.deepEqual(b,jobs.map(([i,g,avoid])=>[i,nowPick(n1,g,28800.77,{},avoid)]),'candidate worker vs sync');
  console.log(JSON.stringify({workerQueries:jobs.length,workerParity:true,sha256:createHash('sha256').update(JSON.stringify(a)).digest('hex')}));
}
