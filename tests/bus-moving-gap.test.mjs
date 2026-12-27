import {strict as assert} from 'node:assert';import{pathToFileURL}from'node:url';import{resolve}from'node:path';
const args=process.argv.slice(2),roots=args.length?args:['.'],load=(rt,n)=>import(pathToFileURL(resolve(rt,'src',n+'.js')));
const {buildCity}=await load(roots[0],'city'),city=buildCity(20261029),c=Object.assign(Object.create(city),{busDepots:[],depots:[]});
const l=c.lines.find(l=>l.name==='102路');const R=x=>Number.isFinite(x)?+x.toFixed(3):null;
function sep(a,b){const dx=b.x-a.x,dz=b.z-a.z;let mx=-Infinity;for(const h of [a.h,b.h])for(const ang of[h,h+Math.PI/2]){const sn=Math.sin(ang),cs=Math.cos(ang);const pr=o=>Math.abs(Math.sin(o.h)*sn+Math.cos(o.h)*cs)*o.len/2+Math.abs(-Math.cos(o.h)*sn+Math.sin(o.h)*cs)*o.wid/2;mx=Math.max(mx,Math.abs(dx*sn+dz*cs)-pr(a)-pr(b))}return mx}
for(const root of roots){
 const [{Traffic},{SignalSystem},{tuneCarDriver}]=await Promise.all(['traffic','signals','road_driver'].map(n=>load(root,n)));
 for(const mode of ['van','noVan','rear','slow','tailgater','rain']){
 const sg=new SignalSystem(c),T=new Traffic(null,c,sg,{driverSeed:7331,maxCars:0,maxBikes:0,maxPeds:0,maxBuses:0,busPriority:false,trafficDensity:0});
 const b=T.addRideBus(l.id,'auto',null,false,{pace:7,lane:9,horn:5}),L=b.geo.lines.find(n=>n.node===1092&&n.edge===13295),e=c.edges[L.edge],start=L.s-b.len/2-145;
 Object.assign(b,{s:start,v:12.85,acc:0,pi:0,stopIdx:b.geo.stopAt.findIndex(q=>q.s>start),laneOffset:0,laneStep:0,laneTarget:0});T._placeBus(b);
 function veh(id,lane,along,v){const a={id,e,dir:L.dirIn,lane,lanePos:lane,len:5.3,wid:1.95,v,vf:1,type:'car',kind:'van',s:0,mode:'lane',latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:80,roll:0,route:[{edge:L.edgeOut,dirSign:L.dirOut}],P:{v0:1,T:1.5,s0:2,a:1.6,b:2,p:.3,th:.3,cool:10,honk:3.5,yellow:'smart',jUp:2,jDn:2.5}};const p=c.laneCenter(e,L.dirIn,lane,0);const fx=Math.sin(p.h),fz=Math.cos(p.h);a.s=(b.x-p.x)*fx+(b.z-p.z)*fz+along;T._drivers.take(a,'auto',{pace:6,lane:5,horn:5});tuneCarDriver(a);T._decide(a);T._place(a);T.cars.push(a);return a}
 let v=mode!=='noVan'&&veh(910,0,5.31,mode==='slow'?2:13.17);if(mode==='rear')veh(911,0,-14,13.1);if(mode==='tailgater')veh(912,1,-10,13.4);
 // Orthogonal scope negatives: preserve the true city raster, two physical
 // vehicles and projected spacing. Vary one applicability precondition, call
 // the production lane mover once and assert the optional longitudinal
 // request never grants a lateral movement into the occupied lane.
 if(mode==='van'&&root!=='r4e-freeze'&&!root.endsWith('base')){
  const same=b;const init=Object.assign({},b);const gaps=[];
  for(const test of ['positive','right','uturn','afterStraight','wrongEdge','far','near','activelyChanging','inJ','waitingSignal','otherArmSignal','alreadyTurning','changingVan','wrongRoad']){
   Object.assign(same,init,{_nl:{node:L.node,edge:e.id},_waitingSignal:false,laneStep:0,laneOffset:0,_lcWait:0});
   const plan={needLane:true,must:true,d:144,goal:-e.laneWidth,tt:'left',directTurnEdge:e.id};
   const before={mode:v.mode,lc:v.lc,e:v.e};const prior=sg.isSignalized.bind(sg);
   if(test==='right'||test==='uturn')plan.tt=test;
   if(test==='afterStraight')delete plan.directTurnEdge;
   if(test==='wrongEdge')same._nl={node:L.node,edge:L.edgeOut};
   if(test==='far')plan.d=250;if(test==='near')plan.d=20;
   if(test==='activelyChanging')Object.assign(same,{laneOffset:-.5,laneStep:-e.laneWidth});
   if(test==='inJ')plan.inJ=true;
   if(test==='waitingSignal')same._waitingSignal=true;
   if(test==='otherArmSignal')sg.isSignalized=n=>n===L.node||prior(n);
   if(test==='alreadyTurning')v.mode='turn';
   if(test==='changingVan')v.lc={from:0,to:1};
   if(test==='wrongRoad')v.e=c.edges[L.edgeOut];
   T._rebuildHash(null);T._busLaneMove(same,plan,{gap:Infinity,v:0,obj:null},.1,b.geo);
   gaps.push([test,plan.slotCoast??null]);
   if(test==='positive')assert(plan.slotCoast<0 && same.laneStep===0,'let moving neighbor clear first, do not grant lane');
   else assert.equal(plan.slotCoast,undefined,test);
   Object.assign(v,before);sg.isSignalized=prior;
  }Object.assign(b,init);console.log(JSON.stringify({root,applicability:gaps}));
 }
 const orig=T._busLaneMove.bind(T),probe=T.probe.bind(T);let coast=0,minAdj=Infinity,first=null,firstMerge=null,stepClear=null,before=null,entered=null,done=null,minSep=Infinity,during=false,picked=[],minCoast=Infinity;
 T.probe=(a,...x)=>{const rr=probe(a,...x);if(a===b&&during&&x[6]<-.1)picked.push({back:x[7]===true,gap:R(rr.gap),v:R(rr.v)});return rr};
 T._busLaneMove=(a,p,...x)=>{if(a!==b)return orig(a,p,...x);picked=[];during=true;const prev=a.laneStep;const ret=orig(a,p,...x);during=false;if(p.slotCoast!=null){coast++;first??=R(T.time);minCoast=Math.min(minCoast,p.slotCoast);assert(p.slotCoast>=-1.050001&&p.slotCoast<=0)}if(a.laneStep<prev-2&&!firstMerge){firstMerge=R(T.time);stepClear=picked.map(x=>({...x}));}
 return ret;};
 for(let k=0;k<1200;k++){const dt=.1;sg.update(dt);T.update(dt,{timeOfDay:8,weather:mode==='rain'?'rain':'clear',grip:mode==='rain'?.75:1,player:{x:b.x+30,z:b.z+30,h:b.h,noHash:true,len:.5,wid:.5}});
 for(const a of T.cars)minSep=Math.min(minSep,sep(b,a));if(b.s+b.len/2>L.s&&entered==null){entered=R(T.time);before=R(b.laneOffset)}
 if(b.s>L.sExit+15){done=R(T.time);break}}
 const result={root,mode,coast,first,minCoast:R(minCoast),firstMerge,stepClear,entryTime:entered,entryLane:before,done,minBodyGap:R(minSep)};console.log(JSON.stringify(result));assert(done!==null&&minSep>=-.03,JSON.stringify(result));
 if(root!=='r4e-freeze' && !root.endsWith('base')){
   if(mode==='van'||mode==='rain'){assert(coast>20&&firstMerge<7&&stepClear[0].gap>=6&&before< -3,'实际有净距才并');}
   if(mode==='rear'||mode==='noVan'||mode==='slow')assert.equal(coast,0,'不对空路、慢车、后车占用做额外收油');
   if(mode==='tailgater')assert(first>=.9&&minSep>.03,'紧跟时不增加减速');
 }
 }
}
