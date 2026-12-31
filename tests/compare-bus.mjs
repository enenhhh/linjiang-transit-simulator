// node tests/compare-bus.mjs /path/to/bussim -- fixed demand, no ambient producers
// 单车复现，不安排沿线停站或其它随机来车。固定信号相位起点，不改配时。
// 速度输入用 m/s。分离轴检测每 50ms 读一次原始物理姿态，hits 为负间隙事件，deep 为侵入 > 3cm 的事件。
// 实际速度差对应减速度达到 4 m/s² 时记一次急刹，回落至 2 以下才重置。
// 空口、无交叠的停车支路车单列，电动车冲突中的制动不能一概计为非必要。
// Optional PLAN=... points to tools/record-startup.mjs output or dist_single/index.html of the same map.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const src=pathToFileURL(resolve(process.argv[2]||'.','src')+'/'),load=n=>import(new URL(n+'.js',src));
const [{buildCity:buildDirect,buildCitySteps},{Traffic},{getApproachLanes},{SignalSystem},{DrivingWatch}]=await Promise.all(['city','traffic','lane_rules','signals','driving_observer'].map(load));
function cityFromPlan(file){
 const data=readFileSync(file,'utf8'),at=data.indexOf('{"seed":20261029,"routes":');
 const plan=JSON.parse(file.endsWith('.html')?data.slice(at,data.indexOf("')",at)):data);
 const steps=buildCitySteps(20261029,false,{plan});
 let v;do { v=steps.next() }while(!v.done);return v.value;
}
const buildCity=seed=>process.env.PLAN?cityFromPlan(process.env.PLAN):buildDirect(seed);
const city=buildCity(20261029),c=Object.assign(Object.create(city),{busDepots:[],depots:[]});
const seed=7331,dt=.05,options={driverSeed:seed,maxCars:0,maxBuses:0,maxPeds:0,maxBikes:0,passengerRate:0,trafficDensity:1,busPriority:false,timeScale:1};
const mk=(line,rev,sig=null)=>{
 const T=new Traffic(null,c,sig,options),b=T.addRideBus(line.id,'normal','b12',rev,{pace:5,lane:5,horn:5});return {T,b};
};
const sites=[];
for(const name of ['102路','119路','127路','61路']){
 const line=c.lines.find(x=>x.name===name);if(!line)continue;
 {
  const rev=false,b=mk(line,rev).b;
  for(const L of b.geo.lines){
   const n=c.nodes[L.node],e=c.edges[L.edge],o=c.edges[L.edgeOut];
   if(!n||n.edges.length<3||n.roundaboutId||n.grade||!e||!o||e.gradeSep||e.ramp||o.gradeSep||o.ramp||L.s<110||b.geo.length-L.sExit<115||c.usableLength(e)<98||c.usableLength(o)<90)continue;
   const x=getApproachLanes(c,e,L.dirIn).exits.find(q=>q.turn==='straight'&&c.edges[q.edgeId].bikeW>0&&c.usableLength(c.edges[q.edgeId])>90);
   if(L.tt==='right'&&(!x||!e.bikeW))continue;
   if(!['straight','right'].includes(L.tt))continue;
   if(L.tt==='straight'&&(e.speedLimit!==50||o.speedLimit!==50))continue;
   if(sites.some(q=>q.L.node===n.id&&q.L.edge===e.id&&q.L.tt===L.tt))continue;
   sites.push({line,rev,L,n,e,o,x});
  }
 }
}

const R=v=>Number.isFinite(v)?+v.toFixed(3):null;
function sat(a,b){
 const dx=b.x-a.x,dz=b.z-a.z,C=Math.abs(Math.cos(a.h-b.h)),S=Math.abs(Math.sin(a.h-b.h));
 return Math.max(Math.abs(dx*Math.cos(a.h)-dz*Math.sin(a.h))-(a.wid+b.wid*C+b.len*S)/2,Math.abs(dx*Math.sin(a.h)+dz*Math.cos(a.h))-(a.len+b.len*C+b.wid*S)/2);
}
function trial(q,{speed,dist,parked,red,profile='steady'}={}){
 const {line,rev,L,n,e,o,x}=q,signals=new SignalSystem(c,seed),{T,b}=mk(line,rev,signals);
 const ctx={timeOfDay:12,weather:'clear',grip:1,player:{x:n.x+16,z:n.z+13,y:0,noHash:true,ped:true,len:.4,wid:.4,speed:0,h:0}};
 if(n.signal){
  let found=false;
  for(let t=0;t<200;t+=.5){
   signals.time=t;const st=signals.rawState(n.id,e.id);
   if(st.color===(red?'red':'green')&&st.remain>=24){found=true;break}
  }
  assert.ok(found,'unable to schedule signal '+n.id);
 }
 const turn=L.tt==='right',start=L.s-(turn?35:92);
 Object.assign(b,{s:start,v:turn?7:50/3.6,pi:0,acc:0,stopIdx:b.geo.stopAt.length});
 T._placeBus(b);
 T._driverWatch=new DrivingWatch(b,1000,12);
 let a,other,exitBike=null,closest=null;
 if(speed){
  const lane=e.lanes-1;
  a={id:9001,e,dir:L.dirIn,lane,lanePos:lane,s:c.usableLength(e)-dist,mode:'lane',route:[{edge:x.edgeId,dirSign:x.dirSign}],lc:null,
   type:'bike',kind:'ebike',bike:true,busOK:true,pers:'normal',P:{s0:1.2,T:1,a:1.5,b:2,v0:1,jUp:2,jDn:2.5},reckless:false,slot:0,slotT:0,slotCd:60,
   vBike:speed,v:speed,len:1.8,wid:.6,latExtra:e.laneWidth/2+e.bikeW/2,
   roll:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:1e9,prevColor:null,decision:null};
  T._decide(a);assert.equal(a.decision.tt,'straight');T._place(a);T.bikes.push(a);other=a;
 }else if(parked){
  const side=n.edges.map(i=>c.edges[i]).find(f=>f!==e&&f!==o&&!f.oneway&&Math.abs(f.dir.x*e.dir.x+f.dir.z*e.dir.z)<.5);
  assert.ok(side);
  const dir=side.b===n.id?1:-1,s=c.usableLength(side)-3.3;
  other={...c.laneCenter(side,dir,side.lanes-1,s),kind:'sedan',speed:0,len:4.65,wid:1.88};
  T.extraObstacles.push(other);
 }
 const startClock=signals.time,brakes={bus:0,ebike:0},was={};
 let minV=Infinity,entry=null,mid=null,exit=null,minGap=Infinity,hits=0,deep=0,prevGap=Infinity,maxBrake=0,maxBikeBrake=0,stopSec=0,delayAt=null,trigger=0,redBuffer=Infinity;
 const reasons={};
 for(let i=1;i<=55/dt;i++){
  const now=i*dt,v=b.v,w=a?.v;
  if(a&&profile!=='steady'&&now>=2&&now<=4)a.vBike=profile==='accel'?8:2;
  else if(a)a.vBike=speed;
  signals.update(dt);T.update(dt,ctx);
  const dec=(v-b.v)/dt,decBike=a?(w-a.v)/dt:0;
  for(const [k,d]of [['bus',dec],['ebike',decBike]]){
   if(d>=4&&!was[k])brakes[k]++;
   if(d>=4)was[k]=true;else if(d<2)was[k]=false;
  }
  maxBrake=Math.max(maxBrake,dec);maxBikeBrake=Math.max(maxBikeBrake,decBike);
  if(b.v<.35)stopSec+=dt;
  if(b.s<=L.sExit+b.len*.5&&b.v<minV){minV=b.v;delayAt=b.s-L.s}
  if(b.s>=L.s)entry??=b.v;
  if(b.s>=(L.s+L.sExit)/2)mid??=b.v;
  if(b.s>=L.sExit+b.len*.5)exit??=now;
  if(a&&a.mode==='lane'&&a.e.id===x.edgeId&&a.s>a.len*.5)exitBike??=now;
  if(other){
   const gap=Math.max(sat(b,other),sat(other,b));if(gap<minGap){
    minGap=gap;
    closest={t:R(now),busS:R(b.s-L.s),busV:R(b.v),bikeV:R(a?.v),bikeMode:a?.mode,phase:signals.rawState(n.id,e.id)?.color,reason:T._driverWatch.latest?.reason};
   }
   if(gap<0&&prevGap>=0)hits++;
   if(gap<-.03&&prevGap>=-.03)deep++;
   prevGap=gap;
  }
  if(b._previewLine?.node===n.id&&T.time<b._previewUntil)trigger+=dt;
  if(b.s<L.s&&signals.rawState(n.id,e.id)?.color==='red')redBuffer=Math.min(redBuffer,L.s-b.s-b.len/2);
  if(exit&&(!a||exitBike))break;
 }
 for(const r of T._driverWatch.history())if(r.acceleration<-.2)reasons[r.reason]=(reasons[r.reason]||0)+1;
 return {node:n.id,line:line.name,rev,turn:L.tt,signal:!!n.signal,startClock,posted:e.speedLimit,scenario:parked?'stationary-side':red?'red':speed?'ebike':'empty',
  speed,dist,profile,minKmh:R(minV*3.6),minAt:R(delayAt),entryKmh:R(entry==null?NaN:entry*3.6),midKmh:R(mid==null?NaN:mid*3.6),exit:R(exit),exitBike:R(exitBike),redBuffer:R(redBuffer),
  brakes,maxBrake:R(maxBrake),maxBikeBrake:R(maxBikeBrake),stopSec:R(stopSec),minGap:R(minGap),closest,hits,deep,previewSec:R(trigger),reasons};
}
function run(id,opts){
 if(process.env.BUS_NODE&&id!==Number(process.env.BUS_NODE))return;
 const site=sites.find(s=>s.n.id===id);assert.ok(site,'missing site '+id);
 console.log(JSON.stringify(trial(site,opts)));
}
for(const id of [1094,7156,2565,1088,1092,1099,1629,1093,2564,1090]){
 run(id);
 const {n,e,o}=sites.find(s=>s.n.id===id);
 if(!n.signal&&n.edges.some(i=>{const f=c.edges[i];return f!==e&&f!==o&&!f.oneway&&Math.abs(f.dir.x*e.dir.x+f.dir.z*e.dir.z)<.5}))run(id,{parked:true});
}
run(1093,{red:true});
for(const id of [1100,1344,268]){
 run(id);
 for(const speed of [4.5,6.5,8])for(const dist of [16,27,35,43,55])run(id,{speed,dist});
 for(const profile of ['brake','accel'])run(id,{speed:6.5,dist:35,profile});
}
