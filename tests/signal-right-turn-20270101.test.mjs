import assert from 'node:assert/strict';
import {readFileSync}from'node:fs';
import{pathToFileURL}from'node:url';import{resolve}from'node:path';
const root=process.argv[2]||new URL('..',import.meta.url).pathname,src=pathToFileURL(resolve(root,'src')+'/'),load=n=>import(new URL(n+'.js',src));const [{buildCitySteps},{Traffic},{SignalSystem},{getApproachLanes,allowedLaneIndices},{tuneCarDriver}]=await Promise.all(['city','traffic','signals','lane_rules','road_driver'].map(load));const raw=readFileSync(resolve(root,'dist_single/index.html'),'utf8'),at=raw.indexOf('{"seed":20261029,"routes":');const plan=JSON.parse(raw.slice(at,raw.indexOf("')",at)));const gen=buildCitySteps(20261029,false,{plan});let r;do{r=gen.next()}while(!r.done);const city=r.value,c=Object.assign(Object.create(city),{busDepots:[],depots:[]});const site=1292,n=c.nodes[site],line=c.lines.find(l=>l.name==='社区7');
for(const actor of ['bus','car'])for(const scenario of ['round-clear','arrow-red','round-conflict','round-queue','round-ped']){
 const v={};let rng=7331;Math.random=()=>((rng=Math.imul(1664525,rng)+1013904223>>>0)/4294967296);
 const sg=new SignalSystem(c,7331);const actual=sg.rawState.bind(sg);sg.rawState=(nd,e,tt)=>nd===site?{color:'red',remain:90,arrow:scenario==='arrow-red',allowRedRight:scenario!=='arrow-red'}:actual(nd,e,tt);const is=sg.isSignalized.bind(sg);sg.isSignalized=id=>id===site||is(id);
 const T=new Traffic(null,c,sg,{driverSeed:7331,maxCars:0,maxBuses:0,maxPeds:0,maxBikes:0,passengerRate:0,trafficDensity:1,busPriority:false});T._spawnBike=T._spawnCar=T._spawnPed=()=>false;
 const ctx={timeOfDay:12,weather:'clear',grip:1,player:{x:n.x+16,z:n.z+13,y:0,ped:true,noHash:true,h:0,len:.4,wid:.4,speed:0}};
 let a,e,dir,lane,goal,L=null;
 if(actor==='bus'){a=T.addRideBus(line.id,'normal','b8',false,{pace:5,lane:5,horn:5});L=a.geo.lines.find(q=>q.node===site);e=c.edges[L.edge];dir=L.dirIn;lane=e.lanes-1;goal=L.sExit+a.len*.5;Object.assign(a,{s:L.s-a.len*.5-.3-2,pi:0,v:.5,acc:0,stopIdx:a.geo.stopAt.length});T._placeBus(a);}
 else{e=c.edges[3881];dir=e.b===site?1:-1;const ap=getApproachLanes(c,e,dir),turn=ap.exits.find(q=>q.turn==='right'),lanes=allowedLaneIndices(ap,'right',{busLanePeak:false});lane=lanes.at(-1);a={id:420,e,dir,lane,lanePos:lane,len:4.65,wid:1.88,v:.5,vf:1,type:'car',kind:'sedan',s:c.usableLength(e)-4.65*.5-.3-2,mode:'lane',latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:3,roll:0,route:[{edge:turn.edgeId,dirSign:turn.dirSign}],P:{v0:1,T:1.5,s0:2,a:1.6,b:2,p:.3,th:.3,cool:10,honk:3.5,yellow:'smart',jUp:2,jDn:2.5}};T._drivers.take(a,'auto',{pace:5,lane:5,horn:5});tuneCarDriver(a);T._decide(a);T._place(a);T.cars.push(a);goal=turn.edgeId;}
 if(scenario==='round-conflict'){
   const cross=c.edges[n.edges.find(i=>i!==e.id)],cd=cross.b===site?1:-1,cs=c.usableLength(cross)-10,cl=cross.lanes-1;
   T.extraObstacles.push({id:991,type:'car',kind:'car',mode:'lane',e:cross,dir:cd,s:cs,lane:cl,lanePos:cl,v:4,len:4.65,wid:1.88,...c.laneCenter(cross,cd,cl,cs)});
 }
 if(scenario==='round-queue'){
   const s0=c.usableLength(e)-1,l=c.laneCenter(e,dir,lane,s0);
   T.extraObstacles.push({id:992,type:'car',kind:'car',mode:'lane',e,dir,s:s0,lane,lanePos:lane,v:0,len:4.65,wid:1.88,...l});
 }
 if(scenario==='round-ped')T.setPlayerCrosswalk(site+':'+e.id);
 let crossed=null,finished=null,maxV=0,zero=0,pv=a.v;for(let frame=1;frame<=45*60;frame++){
  sg.update(1/60);T.update(1/60,ctx);
  maxV=Math.max(maxV,a.v);if(pv>=2&&a.v<.1)zero++;pv=a.v;
  if(actor==='bus'){if(a.s>L.s-a.len*.5-.3)crossed??=frame/60;if(a.s>goal){finished=frame/60;break}}
  else{if(a.mode==='turn'||a.s>c.usableLength(e)-a.len*.5-.3&&a.e===e)crossed??=frame/60;if(a.mode==='lane'&&a.e.id===goal&&a.s>5){finished=frame/60;break}}
 }
 console.log(JSON.stringify({actor,scenario,crossed,finished,maxV,zero,finalSpeed:a.v,redRuns:T.stats.redRuns}));if(scenario==='round-clear')assert(finished!==null,actor+' must finish clear circle red right');else assert(crossed===null,actor+' must hold '+scenario);assert.equal(zero,0);assert.equal(T.stats.redRuns,0);T.dispose();
}
