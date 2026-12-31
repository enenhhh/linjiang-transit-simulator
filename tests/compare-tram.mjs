// node tests/compare-tram.mjs /absolute/path/to/project > tram.json
// 1x; normal signal cycles. Compare identical controlled boundary demand, not ambient city totals.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const root=resolve(process.argv[2]||'.');
const load=file=>import(pathToFileURL(resolve(root,'src',file+'.js')));
const [{buildCity,buildCitySteps},{SignalSystem},{Traffic},{tuneCarDriver},{getApproachLanes,allowedLaneIndices},
 {T1,limits,installCorridor,pose,stops,advance,createTrain,tramBodyParts},{TramNetwork}]=await Promise.all(
 ['city','signals','traffic','road_driver','lane_rules','tram/ops','tram/network'].map(load));
// Optional PLAN=dist_single/index.html or the JSON from tools/record-startup.mjs.
function recordedCity(path){
 const data=readFileSync(path,'utf8'),start=data.indexOf('{"seed":20261029,"routes":');
 const plan=JSON.parse(path.endsWith('.html')?data.slice(start,data.indexOf("')",start)):data);
 const build=buildCitySteps(20261029,false,{plan});
 let next;do{next=build.next()}while(!next.done);return next.value;
}
const seed=7331,dt=.05,city=process.env.PLAN?recordedCity(process.env.PLAN):buildCity(20261029);
installCorridor(city);assert(city.tram);
const rnd=x=>Math.round(x*1000)/1000;
function create(){
 const signals=new SignalSystem(city,seed);
 const road={signals,city,extraObstacles:[],obstacles:[],cwOcc:new Map()};
 const net=new TramNetwork(road);
 net.view.update=()=>{};net.seed(0,1);
 return {signals,road,net};
}
const plain=new SignalSystem(city,seed);
const approaches=new Map(limits.map(({node})=>[node,city.nodes[node].edges.map(id=>{
 const e=city.edges[id],dir=e.b===node?1:-1;
 const turns=[...new Set(getApproachLanes(city,e,dir).exits.map(a=>a.turn))];
 return {id,turns,cw:city.crosswalks.some(c=>c.node===node&&c.edge===id)};
})]));
// Integrate seconds per actual legal turn and zebra, against an identically phased unlocked signal.
function corridor(dir){
 const {road,signals,net}=create(),start=dir===1?0:18;
 const t=net.add(start,dir,true,true),free=createTrain(start,dir,true);
 const nodes=new Set(),kept={straight:0,right:0,left:0,uturn:0},base={...kept};
 let openWalk=0,baseWalk=0,unexpectedGreen=0,unexpectedWalk=0,blocked=0,lock=0,stationApproach=0;
 for(let i=0; i<3600/dt && (t.visits.length<19||free.visits.length<19);i++){
  if(free.visits.length<19)advance(free,dt,{block:Infinity});
  if(t.visits.length===19)continue;
  road.extraObstacles.length=0;
  signals.update(dt);plain.time=signals.time;
  net.tick(dt,pose(t),0);
  if(t.phase==='run'&&t.v<.05&&t.permit!=='对标停车')blocked+=dt;
  for(const [node] of net.locks){
   lock+=dt;nodes.add(node);
   if(t.phase==='run'&&Math.abs(stops[t.i].s-t.s)<100)stationApproach+=dt;
   if(!plain.isSignalized(node))continue;
   for(const {id,turns,cw} of approaches.get(node)){
    const green=plain.rawState(node,id)?.color==='green';
    for(const turn of turns){
     if(green)base[turn]+=dt;
     if(signals.rawState(node,id,turn)?.color==='green'){
      if(green)kept[turn]+=dt;else unexpectedGreen++;
     }
    }
    if(cw){
     const walk=plain.pedState(node,id)?.walk;
     if(walk)baseWalk+=dt;
     if(signals.pedState(node,id)?.walk){if(walk)openWalk+=dt;else unexpectedWalk++}
    }
   }
  }
 }
 const round=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,rnd(v)]));
 const sum=o=>Object.values(o).reduce((a,b)=>a+b,0);
 return {dir,visits:t.visits,locks:nodes.size,lockNodeS:rnd(lock),within100mOfNextStopNodeS:rnd(stationApproach),
  openToOpenS:rnd(t.clock),freeOpenToOpenS:rnd(free.clock),extraVsFreeS:t.visits.length===19?rnd(t.clock-free.clock):null,
  stoppedOutsideStationS:rnd(blocked),hardGuards:t.guards||0,
  normalGreenMovementS:round(base),retainedGreenMovementS:round(kept),lostMovementS:rnd(sum(base)-sum(kept)),
  normalZebraWalkS:rnd(baseWalk),retainedZebraWalkS:rnd(openWalk),unexpectedGreen,unexpectedWalk};
}
// Use the actual station access occupancy keys, hold for 22s then clear.
function crosswalk(a,dir){
 const {road,signals,net}=create();
 const fromPlatform=Math.sign(a.crossS-stops[a.station].s)===dir;
 const s=fromPlatform?stops[a.station].s:a.crossS-dir*80;
 const i=dir===1?stops.findIndex(p=>p.s>s+.001):stops.findLastIndex(p=>p.s<s-.001);
 const t=net.add(a.station,dir,true,true);
 Object.assign(t,{dir,i,s,v:fromPlatform?0:8,phase:'run',door:0,stopped:-1});
 road.cwOcc.set(a.node+':'+a.edge,1);
 let min=Infinity,permitted=0,hold=0,clear=null,locked=0;
 for(let j=0;j<70/dt;j++){
  if(j===22/dt)road.cwOcc.clear();
  road.extraObstacles.length=0;
  signals.update(dt);net.tick(dt,pose(t),0);
  const gap=(a.crossS-t.s)*dir-15-a.crossHalf;
  if(j<22/dt){
   if(net.locks.has(a.node)){locked++;if(signals.pedState(a.node,a.edge)?.walk)permitted++}
   min=Math.min(min,gap);
   if(gap<5&&t.v<.03)hold+=dt;
  }else if(gap< -30-2*a.crossHalf){clear=rnd((j+1)*dt-22);break}
 }
 return {station:a.station+1,node:a.node,dir,fromPlatform,lockedS:rnd(locked*dt),minNoseGapM:rnd(min),
  stopS:rnd(hold),tailClearAfterReleaseS:clear,conflictingWalkFrames:permitted,hardGuards:t.guards||0};
}
function projectedGap(a,b){
 const x=a.x-b.x,z=a.z-b.z,c=Math.abs(Math.cos(a.h-b.h)),s=Math.abs(Math.sin(a.h-b.h));
 return Math.max(Math.abs(x*Math.sin(a.h)+z*Math.cos(a.h))-(a.len+c*b.len+s*b.wid)/2,
   Math.abs(x*Math.cos(a.h)-z*Math.sin(a.h))-(a.wid+c*b.wid+s*b.len)/2);
}
function parallel(dir){
 const node=1005,N=city.nodes[node],gate=limits.find(g=>g.node===node);
 const signals=new SignalSystem(city,seed),info=signals.nodes.get(node);
 const phase=info.groups.get(13257)==='A'?0:info.gA+info.Y+info.R;
 // Select the beginning of the existing corridor green without changing its duration.
 signals.time=(phase-info.offset+info.cycle)%info.cycle;
 const c=Object.assign(Object.create(city),{busDepots:[],depots:[]});
 const road=new Traffic(null,c,signals,{driverSeed:seed,maxCars:60,maxPeds:0,maxBuses:0,maxBikes:0,passengerRate:0,trafficRadius:800,trafficDensity:1,timeScale:1});
 road._spawnCar=road._spawnBike=()=>false;
 const net=road.trams=new TramNetwork(road);
 net.view.update=()=>{};net.seed(0,1);
 const t=net.add(dir===1?4:5,dir,true,true);
 Object.assign(t,{s:gate.s-112*dir,i:dir===1?5:4,v:9,phase:'run',door:0,stopped:-1});
 const ctx={timeOfDay:0,weather:'clear',grip:1,player:{x:N.x,z:N.z,h:0,speed:0,len:0,wid:0,noHash:true}};
 const waits=[],hits=new Set(),penetrations=new Set(),carHits=new Set(),carOverlap=new Set(),exits=[0,0],headway=[],prevExit=[null,null];
 const arms=[13257,13258].map(id=>{
  const e=city.edges[id],dir=e.b===node?1:-1,ap=getApproachLanes(city,e,dir);
  const out=ap.exits.find(q=>q.turn==='straight');
  const lane=allowedLaneIndices(ap,'straight',{busLanePeak:false}).at(-1);
  return {e,dir,lane,out,admitted:0};
 });
 let throughS=null,entriesInLock=0,wrong=0,illegal=0,minGap=Infinity,stopped=0,brake=0;
 for(let f=0;f<40/dt;f++){
  const now=f*dt;
  for(const [k,arm] of arms.entries()){
   const {e,dir,lane,out}=arm,s=c.usableLength(e)-57;
   if(arm.admitted>=10||arm.admitted*3>now||road.cars.some(a=>a.e===e&&a.s<s+12))continue;
   const a={id:k*100+1+arm.admitted,e,dir,lane,lanePos:lane,len:4.65,wid:1.88,v:8,vf:1,type:'car',kind:'sedan',s,
    mode:'lane',latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:3,roll:0,
    route:[{edge:out.edgeId,dirSign:out.dirSign}],P:{v0:1,T:1.5,s0:2,a:1.6,b:2,p:.3,th:.3,cool:10,honk:3.5,yellow:'smart',jUp:2,jDn:2.5},
    _arm:k,_delay:now-arm.admitted*3};
   road._drivers.take(a,'auto',{pace:5,lane:5,horn:5});tuneCarDriver(a);road._decide(a);road._place(a);
   road.cars.push(a);arm.admitted++;
  }
  signals.update(dt);road.update(dt,ctx);
  if(throughS===null&&(t.s-gate.s)*dir>15)throughS=rnd(now+dt);
  const bodies=tramBodyParts(t).map(p=>({...p,len:10,wid:2.56}));
  for(let i=0;i<road.cars.length;i++)for(let j=0;j<i;j++){
   const a=road.cars[i],b=road.cars[j],gap=Math.max(projectedGap(a,b),projectedGap(b,a));
   if(gap>=0)continue;
   const pair=[a.id,b.id].sort().join('-');
   carHits.add(pair);if(gap<-.03)carOverlap.add(pair);
  }
  for(const a of [...road.cars]){
   const decel=((a._prevSpeed??8)-a.v)/dt;
   if(decel>=4&&!a._hardBrake){brake++;a._hardBrake=true}
   if(decel<2)a._hardBrake=false;
   a._prevSpeed=a.v;
   const arm=arms[a._arm];
   if(a.v<.35){a._delay+=dt;stopped+=dt}
   if(!a._entered&&a.e===arm.e&&c.usableLength(a.e)-a.s<a.len*.5+.3){
    a._entered=true;
    if(net.locks.has(node))entriesInLock++;
    if(signals.rawState(node,arm.e.id,'straight')?.color==='red')illegal++;
   }
   for(const b of bodies){
    const gap=Math.max(projectedGap(a,b),projectedGap(b,a));
    minGap=Math.min(minGap,gap);
    if(gap<0)hits.add(a.id);
    if(gap<-.03)penetrations.add(a.id);
   }
   if(a.mode==='lane'&&a.e!==arm.e&&a.s>=15){
    if(a.e.id===arm.out.edgeId){const k=a._arm;exits[k]++;waits.push(a._delay);
     if(prevExit[k]!=null)headway.push(now-prevExit[k]);prevExit[k]=now}else wrong++;
    road._despawn(road.cars,road.cars.indexOf(a));
   }
  }
 }
 road.dispose();waits.sort((a,b)=>a-b);
 return {node,dir,durationS:40,requested:20,admitted:arms.map(a=>a.admitted),exits,wrong,entriesInLock,redEntries:illegal,
   meanExitHeadwayS:headway.length?rnd(headway.reduce((a,b)=>a+b,0)/headway.length):null,
   hardBrakeEvents4mss:brake,carTouchPairs:carHits.size,carOverlapPairs3cm:carOverlap.size,
   tramTailPastNodeS:throughS,tramHardGuards:t.guards||0,minTramCarSATGapM:rnd(minGap),tramCarTouchPairs:hits.size,tramCarOverlapPairs3cm:penetrations.size,
   completedMeanWaitS:waits.length?rnd(waits.reduce((a,b)=>a+b,0)/waits.length):null,completedP95WaitS:waits.length?rnd(waits[Math.ceil(.95*waits.length)-1]):null,stoppedCarS:rnd(stopped)};
}
function cancellation(dir){
 const {road,signals,net}=create(),gate=limits.find(g=>g.node===1005);
 const t=net.add(dir===1?4:5,dir,true,true);
 Object.assign(t,{s:gate.s-103*dir,i:dir===1?5:4,v:9,phase:'run',door:0,stopped:-1});
 const step=()=>{signals.update(dt);road.extraObstacles.length=0;net.tick(dt,pose(t),0)};
 for(let j=0;j<30;j++)step();
 const active=net.locks.has(gate.node);
 net.live.length=0;net.focal=null;
 let elapsed=0;
 while(net.locks.has(gate.node)&&elapsed<5){step();elapsed+=dt}
 return {dir,active,released:!net.locks.has(gate.node),ageAfterCancellationS:rnd(elapsed)};
}
const result={seed,mapSeed:20261029,dt,timeScale:1,corridor:[1,-1].map(corridor),
 crosswalk:city.tramPedAccess.filter(a=>a.station!==18).flatMap(a=>[1,-1].map(d=>crosswalk(a,d))),parallel:[1,-1].map(parallel),cancellation:[1,-1].map(cancellation)};
console.log(JSON.stringify(result,null,2));
