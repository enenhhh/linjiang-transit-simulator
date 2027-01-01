// 固定需求：每个进口每 gap 游戏秒发出一次请求。没有出生空间时保留于场外队列，不删单。
 // 仅在全部路线按序走完并进入指定出口 15m 时计数（短出口取一半长度）；错路单独登记。
 // 默认不预分配本夹具不使用的场站班次，可设 FULL_DEPOTS=1 做完全去优化对照。
 // PULSE=60 仅在前60s进车，余时排空。HITS=1 输出每对车身首次相交，DIAG=1 输出阻塞快照。
// Formal fixed-demand A/B: PULSE=60 node tests/traffic-arrow0103-pair.mjs . 2426 mixed,overlap-demand 5,25 2419,7331 180
import assert from 'node:assert/strict';import{pathToFileURL}from'node:url';import{resolve}from'node:path';
const [root,sites='96,247,nanjiao',moves='mixed',gaps='2',seeds='7331',seconds='180']=process.argv.slice(2),base=pathToFileURL(resolve(root,'src')+'/'), load=n=>import(new URL(n+'.js',base));
const [{buildCitySteps},{SignalSystem},{getApproachLanes,allowedLaneIndices},{tuneCarDriver}]=await Promise.all(['city','signals','lane_rules','road_driver'].map(load));
const {readFileSync}=await import('node:fs');const html=readFileSync(resolve(root,'dist_single/index.html'),'utf8'),at=html.indexOf('{"seed":20261029,"routes":');const plan=JSON.parse(html.slice(at,html.indexOf("')",at)));
const gen=buildCitySteps(20261029,false,{plan});let cc;do{cc=gen.next()}while(!cc.done);const c=cc.value,safenum=n=>Number(n.toFixed(2));function sep(a,b){const dx=b.x-a.x,dz=b.z-a.z,C=Math.abs(Math.cos(a.h-b.h)),S=Math.abs(Math.sin(a.h-b.h));return Math.max(Math.abs(dx*Math.cos(a.h)-dz*Math.sin(a.h))-(a.wid+b.wid*C+b.len*S)/2,Math.abs(dx*Math.sin(a.h)+dz*Math.cos(a.h))-(a.len+b.len*C+b.wid*S)/2)}
const seen=new Set();if(process.env.DONE){const fs=await import('node:fs');for(const file of process.env.DONE.split(',')){if(!fs.existsSync(file))continue;for(const l of fs.readFileSync(file,'utf8').trim().split('\n')){if(l.trim()){const d=JSON.parse(l);seen.add([d.site,d.mode,d.gap,d.seed,d.seconds].join(':'))}}}}
for(const site of sites.split(','))for(const mode of moves.split(','))for(const gap0 of gaps.split(',').map(Number))for(const seed of seeds.split(',').map(Number)){
 if(seen.has([site,mode,gap0,seed,seconds].join(':')))continue;global.gc?.();
 let rng0=seed;Math.random=()=>((rng0=Math.imul(1664525,rng0)+1013904223>>>0)/2**32);const {Traffic}=await import(new URL('traffic.js?'+[site,mode,gap0,seed].join('-'),base));
 const sg=new SignalSystem(c,seed); const r=c.roundabouts.find(r=>r.id===site),n=r||c.nodes[+site],legs=r?r.approaches.map(a=>({e:c.edges[a.edgeId],node:a.nodeId,dir:a.dirSign})):n.edges.map(i=>({e:c.edges[i],node:n.id,dir:c.edges[i].b===n.id?1:-1}));let rnd=seed>>>0;const rand=()=>((rnd=Math.imul(1664525,rnd)+1013904223>>>0)/2**32);
 const carsOnly=process.env.FULL_DEPOTS ? c : Object.assign(Object.create(c),{busDepots:[],depots:[]}); const T=new Traffic(null,carsOnly,sg,{driverSeed:seed,maxCars:5000,maxPeds:0,maxBuses:0,maxBikes:0,passengerRate:0,trafficRadius:800,trafficDensity:1});
 // Boundary source is the deterministic demand below, not ambient producers. No motion/priority methods patched.
 T._spawnCar=T._spawnBike=()=>false;
 const ctx={timeOfDay:Number(process.env.TOD||12),weather:'clear',grip:1,player:{x:n.x,z:n.z,y:0,h:0,speed:0,len:.4,wid:.4,ped:true,noHash:true}};
 let demand=[],exits=0,admit=0,wrong=0,red=0,legalRight=0,maxQ=0,stops=0,hard=0;let externalWait=0,systemTime=0;const completedWait=[];const dt=1/60,stop=+seconds,flowByLeg=Array(legs.length).fill(0),completed=[],waits=[],hits=new Set(),hist={},tails=[],wrongIds=new Set(),blocked={};let serial=0;const zeroEvents=[],contacts=[];let maxTurners=0;
 function routeAt(k,turn){let l=legs[k],path=[],m;const ap=getApproachLanes(c,l.e,l.dir);
 if(r){const offset={right:1,straight:2,left:3,uturn:4}[turn],dest=legs[(k+offset)%legs.length];let at=l.node;
 for(let j=0;j<r.edgeIds.length;j++){const e=c.edges[r.edgeIds.find(i=>c.edges[i].a===at)];path.push({edge:e.id,dirSign:1});at=e.b;if(at===dest.node)break}
 path.push({edge:dest.e.id,dirSign:-dest.dir});m=ap.exits.find(x=>x.edgeId===path[0].edge)?.turn;
 }else{const out=ap.exits.find(x=>x.turn===turn);if(!out)return null;path.push({edge:out.edgeId,dirSign:out.dirSign});m=turn}
 let lanes=allowedLaneIndices(ap,m,{busLanePeak:false});if(!lanes.length)return null;
 // Optional real two-node chain. Never inject a car halfway into the short connector,
 // and do not credit an outbound car while it can still block the upstream bend.
 if(process.env.SHORT_CHAIN){
  const link=c.edges[Number(process.env.SHORT_CHAIN)];assert(link && !r && n.edges.includes(link.id),'invalid connected leg');
  const up=link.a===n.id?link.b:link.a,N=c.nodes[up],F=N.edges.filter(e=>e!==link.id);
  assert.equal(F.length,1,'chain requires a real two-arm adjacent junction');const feed=c.edges[F[0]];
  if(path.at(-1).edge===link.id){const dir=feed.a===up?1:-1;
    assert(getApproachLanes(c,link,path.at(-1).dirSign).exits.some(x=>x.edgeId===feed.id&&x.dirSign===dir));path.push({edge:feed.id,dirSign:dir});}
  if(l.e===link){const dir=feed.b===up?1:-1,pre=getApproachLanes(c,feed,dir),join=pre.exits.find(x=>x.edgeId===link.id&&x.dirSign===l.dir);assert(join);
    const legal=allowedLaneIndices(pre,join.turn,{busLanePeak:false});if(!legal.length)return null;lanes=legal;
    path.unshift({edge:link.id,dirSign:l.dir});l={e:feed,node:up,dir};}
 }
 return{path,lanes,l}}
 for(let k=0;k<legs.length;k++){
 for(let at=rand()*.6;at<Math.min(stop,Number(process.env.PULSE||stop));at+=gap0){let tt;if(mode==='overlap-demand'){
  const list=legs[k].e.id===12730?['right','right','right','straight']:legs[k].e.id===979?['left','right','uturn','left']:['straight','left','uturn','straight'];
  tt=list[Math.floor(rand()*list.length)];
 }else tt=mode==='mixed'?['straight','straight','straight','right','left','uturn'][Math.floor(rand()*6)]:mode;
 let p=routeAt(k,tt); if(!p)continue;let lane=p.lanes[Math.floor(rand()*p.lanes.length)];demand.push({k,at,tt,lane,p,id:++serial,style:[1+Math.floor(rand()*10),1+Math.floor(rand()*10),1+Math.floor(rand()*10)],truck:rand()<.1})}}
 demand.sort((a,b)=>a.at-b.at||a.id-b.id);
 const bins=new Map();let ai=0;const live=new Map();
 let invalidSkewOwnerFrames=0,remainingSkewClaims=0,invalidOwnerFrames=0,lastDeparture=null,remainingReservations=0,maxAge=0;let emptyQueueSec=0,grantPre=0,grantIn=0,emptyNoGrant=0;const patterns={};
 const readFns=['_roundaboutBusy','_turnYield','_pathYield','_junctionStop','_exitBlocked','_rcRequest','probe'],trace=new Map();if(process.env.DIAG)for(const m of readFns){ const prev=T[m];T[m]=function(a,...args){const ans=prev.call(this,a,...args);if(a?.type==='car'){let v=trace.get(a);if(!v)trace.set(a,v={});v[m]=m==='probe'?{gap:ans.gap,v:ans.v,id:ans.obj?.ref?.id}:m==='_rcRequest'?{ok:ans.granted,ids:ans.blockedBy}:ans;}return ans}}
 for(let f=1;f<=Math.round(stop/dt);f++){let now=f*dt;while(demand[ai]?.at<=now){let d=demand[ai++],key=d.k+':'+d.lane; if(!bins.has(key))bins.set(key,[]);bins.get(key).push(d)}
 for(const [k,q] of bins){const d=q[0];if(!d)continue;const {l,path}=d.p, e=l.e,dir=l.dir;let s=c.usableLength(e)-Math.min(60,c.usableLength(e)-8),len=d.truck?7.2:4.65,wid=d.truck?2.3:1.88;
 if(T.cars.some(a=>a.mode==='lane'&&a.e===e&&a.dir===dir&&Math.abs(a.lanePos-d.lane)<.95&&Math.abs(a.s-s)<(a.len+len)/2+3))continue;
 const a={id:d.id,e,dir,lane:d.lane,lanePos:d.lane,len,wid,v:3,vf:1,type:'car',kind:d.truck?'truck':'sedan',s,mode:'lane',latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:3,roll:0,route:path.map(x=>({...x})),P:{v0:1,T:1.5,s0:2,a:1.6,b:2,p:.3,th:.3,cool:10,honk:3.5,yellow:'smart',jUp:2,jDn:2.5},_test:d}; T._drivers.take(a,'auto',{pace:d.style[0],lane:d.style[1],horn:d.style[2]});tuneCarDriver(a);T._decide(a);T._place(a);T.cars.push(a);live.set(a,{edge:a.e.id,dir:a.dir,phase:a.mode,rep:0,stopped:0,everEntered:false,birth:now,prevDist:9999});q.shift();admit++}
 sg.update(dt);T.update(dt,ctx);const done=[];
 for(const a of T.cars){const v=live.get(a);if(!v)throw Error('unexpected producer');const d=a._test,route=d.p.path;
 if(v.rep===0&&a.mode==='lane'&&a.e===d.p.l.e){const dist=c.usableLength(a.e)-a.s-a.len*.5-.3;if(!r&&dist<0&&v.prevDist>=0){const color=sg.rawState(n.id,a.e.id,d.tt)?.color;if(color==='red'){if(a.decision?.tt==='right'&&a._rightRed)legalRight++;else red++}}v.prevDist=dist;if(dist<16&&a.v<.35){const reason=a._yieldPed?'ped':a._rcBlocked?.length?'reservation':a._redTime>0?'red':a._pyObj?'path':a._slowJ?'slow':'other';blocked[reason]=(blocked[reason]||0)+1;}}
 if(v.phase==='turn'&&a.mode==='lane'){const step=route[v.rep];if(process.env.TRACE&&a.id<3)console.error('edge',now,a.id,step,a.e.id,a.dir);if(!step||a.e.id!==step.edge||a.dir!==step.dirSign){if(v.rep<route.length&&!wrongIds.has(a.id)){wrong++;wrongIds.add(a.id);if(process.env.WRONG_TRACE)console.error(JSON.stringify({id:a.id,leg:d.k,turn:d.tt,startEdge:d.p.l.e.id,spawnLane:d.lane,route:d.p.path,stepsCompleted:v.rep,actualEdge:a.e.id,actualDir:a.dir,actualLane:a.lane,time:now}))}}else v.rep++}
 if(v.pv>=2 && a.v<.1)zeroEvents.push({t:now,id:a.id,fromSpeed:v.pv,toSpeed:a.v,node:a.jn??a.decision?.node,phase:a.mode,edge:a.e.id,py:a._pyObj?.ref?.id,rc:a._rcBlocked});v.pv=a.v;
 if(a.v<.35){v.stopped+=dt;stops++;} if(a.acc< -5)hard++; v.phase=a.mode;
 if(!wrongIds.has(a.id)&&v.rep===route.length&&a.mode==='lane'&&a.s>=Math.min(15,c.usableLength(a.e)/2)){done.push(a);exits++;lastDeparture=now;flowByLeg[d.k]++;completed.push(now-d.at);waits.push(v.stopped);completedWait.push(v.birth-d.at+v.stopped);d.completedWait=v.birth-d.at+v.stopped;hist[d.tt]=(hist[d.tt]||0)+1}
 }
 for(let i=0;i<T.cars.length;i++)for(let j=0;j<i;j++){let a=T.cars[i],b=T.cars[j];if(Math.abs(a.x-b.x)>12||Math.abs(a.z-b.z)>12)continue;if(Math.max(sep(a,b),sep(b,a))<-.03){const key=[Math.min(a.id,b.id),Math.max(a.id,b.id)].join(':');const depth=-Math.max(sep(a,b),sep(b,a));const q=contacts.find(q=>q.key===key);if(q){q.frames++;q.last=now;q.max=Math.max(q.max,depth)}if(!hits.has(key))contacts.push({key,t:now,frames:1,last:now,max:depth,penetration:-Math.max(sep(a,b),sep(b,a)),pair:[a,b].map(x=>({mode:x.mode,id:x.id,s:x.s,vel:x.v,from:x.e.id,to:x.decision?.edge?.id,tt:x.decision?.tt,jn:x.jn,x:x.x,z:x.z}))});if(process.env.HITS&&!hits.has(key)) console.error('overlap',now,[a,b].map(x=>[x.id,x.mode,x.e.id,x.e.roundaboutRole,x.decision?.node,x.decision?.edge?.id,x.lane,safenum(x.s),safenum(x.v),x.decision?.tt,x.lanePos,x.lc?.phase,x.lc?.to]).join('|'));hits.add(key)}}
 for(const a of T.cars){ if(wrongIds.has(a.id)&&!done.includes(a)&&a.mode==='lane'&&a.s>=15){done.push(a);}}for(const a of done){live.delete(a);T._despawn(T.cars,T.cars.indexOf(a))}if(T.cars.length!==live.size){for(const [x,v] of live)if(!T.cars.includes(x)){console.error('unexpected loss',x.id,x._test.tt,x._test.p.path,x.e.id,x.dir,x.s,v);throw Error('lost before credited exit')}};maxQ=Math.max(maxQ,ai-exits);externalWait+=(ai-admit)*dt;systemTime+=(ai-exits-wrongIds.size)*dt;
 if(process.env.DIAG&&f%400===0){const filtered=[...T.cars].map(a=>({a,d:c.usableLength(a.e)-a.s-a.len/2-.3})).filter(x=>(x.a.mode==='turn'||x.d<8)&&x.a.v<1).slice(0,20);console.error('diag',JSON.stringify({now,holder:r?null:T.roadControl.snapshot(+site),cars:filtered.map(({a,d})=>({id:a.id,tt:a.decision?.tt,from:a.e.id,to:a.decision?.edge?.id,road:a.e.roundaboutRole,phase:a.mode,ts:a.ts,d:safenum(d),v:safenum(a.v),acc:safenum(a.acc),py:a._pyObj?.ref?.id,y:a._yTo,front:T.probe(a,a.x,a.z,a.h,30,a.wid,a.len).obj?.ref?.id,obs:trace.get(a)}))}));}
 if(!r && T._skewHolders)for(const q of T._skewHolders.get(n.id)?.values()||[]){
    const a=q.a;
    if(!live.has(a) || !(a.mode==='turn' && a.jn===n.id || a.mode==='lane' &&
      ((a.e===q.e && a.dir===q.dir && a.decision?.node===n.id) || (a.e===q.out && a.dir===q.od && a.s<a.len*.5+2))))invalidSkewOwnerFrames++;
 }
 if(!r&&T.cars.length){const heads=T.cars.filter(x=>x.e&&x.mode==='lane'&&T.endNode(x.e,x.dir)===n.id&&c.usableLength(x.e)-x.s-x.len/2<16), doing=T.cars.filter(x=>x.mode==='turn'&&x.jn===n.id), snapshot=T.roadControl.snapshot(n.id);
 const owners=[...snapshot.granted,...snapshot.waiting];
 for (const q of owners) { const a=T.cars.find(x=>x.id===q.id); if(!a||(a._rcNode!==n.id&&!a._rcPendingExit?.some(p=>p.node===n.id)))invalidOwnerFrames++; maxAge=Math.max(maxAge,q.waitAge); }
 if(heads.length>=2 && !doing.length){emptyQueueSec+=dt;if(!snapshot.granted.length)emptyNoGrant+=dt;}
 for(const x of snapshot.granted){const a=T.cars.find(v=>v.id===x.id);if(a?.mode==='turn')grantIn+=dt;else if(a?.mode==='lane'&&T.endNode(a.e,a.dir)===n.id)grantPre+=dt;}
 const count=doing.length;maxTurners=Math.max(maxTurners,count);patterns[count]=(patterns[count]||0)+1;
 }
 if(f%300===0)tails.push([now,ai,admit,exits,T.cars.filter(a=>a.v<.35).length]);
 } if(!r){const z=T.roadControl.snapshot(n.id);remainingReservations=z.granted.length+z.waiting.length;remainingSkewClaims=T._skewHolders?.get(n.id)?.size||0;} const quant=(v,q)=>v.length?safenum(v.slice().sort((a,b)=>a-b)[Math.max(0,Math.ceil(v.length*q)-1)]):null;
 const rows=demand.map(d=>{
   const q=[...live].find(([a])=>a.id===d.id),v=q?.[1];
   return {id:d.id,leg:d.k,turn:d.tt,wait:d.completedWait??(v?v.birth-d.at+v.stopped:Math.max(0,stop-d.at)),done:d.completedWait!==undefined};
 });
 const by=(f)=>Object.fromEntries([...new Set(rows.map(f))].map(k=>{const a=rows.filter(v=>f(v)===k),w=a.filter(v=>v.done).map(v=>v.wait);return[k,{requested:a.length,done:w.length,meanAllWait:safenum(a.reduce((s,x)=>s+x.wait,0)/a.length),p95Completed:quant(w,.95),maxAllWait:safenum(Math.max(...a.map(x=>x.wait)))}]}));
 console.log(JSON.stringify({byLeg:by(d=>d.leg),byTurn:by(d=>d.turn),arrow:!!sg.arrowPlans?.has(n.id),overlap:sg.nodes.get(n.id)?.overlap?{events:sg.nodes.get(n.id).overlap.events,extraGreen:sg.nodes.get(n.id).overlap.extraGreen,uHold:sg.nodes.get(n.id).overlap.uHold}:null,signalized:sg.isSignalized(n.id),cycle:sg.nodes.get(n.id)?.cycle,zeroEvents,contacts,maxTurners,dt,shortChain:process.env.SHORT_CHAIN||undefined,invalidSkewOwnerFrames,remainingSkewClaims,pulseSec:Math.min(stop,Number(process.env.PULSE||stop)),lastDeparture:lastDeparture===null?null:safenum(lastDeparture),invalidOwnerFrames,remainingReservations,maxPriorityAge:safenum(maxAge),occupancy:{emptyQueueSec:safenum(emptyQueueSec),emptyNoGrant:safenum(emptyNoGrant),grantPre:safenum(grantPre),grantIn:safenum(grantIn),patterns},sampleLive:[...live].slice(0,4).map(([a,v])=>({id:a.id,rep:v.rep,from:a._test.p.l.e.id,to:a._test.p.path.at(-1).edge,e:a.e.id,dir:a.dir,s:a.s,v:a.v,mode:a.mode})),roadNames:legs.map(x=>x.e.name),site,mode,gap:gap0,seed,seconds:stop,requested:demand.length,admit,exits,counts:hist,flowByLeg,maxBacklog:maxQ,wrongRoutes:wrong,overlapPairs:hits.size,illegalRedEntries:red,legalRight,extraAmbient:T.buses.length+T.bikes.length+T.peds.length,completedQueueWaitMean:completedWait.length?safenum(completedWait.reduce((a,b)=>a+b,0)/completedWait.length):null,completedQueueWaitP95:quant(completedWait,.95),censoredQueueWaitPerDemand:ai?safenum((externalWait+stops*dt)/ai):null,externalWait:safenum(externalWait),meanTravel:completed.length?safenum(completed.reduce((a,b)=>a+b)/completed.length):null,p95Travel:quant(completed,.95),meanStopped:waits.length?safenum(waits.reduce((a,b)=>a+b)/waits.length):null,p95Stopped:quant(waits,.95),stoppedTime:safenum(stops*dt),headStopped:blocked,hardBraking:safenum(hard*dt),checkpoints:tails}));
}
