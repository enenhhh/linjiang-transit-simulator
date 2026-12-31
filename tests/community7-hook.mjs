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
const R=v=>Number.isFinite(v)?+v.toFixed(3):null;
function sat(a,b){
 const dx=b.x-a.x,dz=b.z-a.z,C=Math.abs(Math.cos(a.h-b.h)),S=Math.abs(Math.sin(a.h-b.h));
 return Math.max(Math.abs(dx*Math.cos(a.h)-dz*Math.sin(a.h))-(a.wid+b.wid*C+b.len*S)/2,Math.abs(dx*Math.sin(a.h)+dz*Math.cos(a.h))-(a.len+b.len*C+b.wid*S)/2);
}
// Paired controlled replay. The opposite main-road car has a physical
// body in the spatial hash and a real incoming lane, but no scripted
// effect on the riders. _giveWay and IDM decide if the queue stops.
// All positions are metres before the lane attachment. Speeds use m/s.
const line=c.lines.find(l=>l.name==='社区7');
function run({name,back=5.5,vel=0,d=2,slot=0,n=4,spacing=3.2,speed=0,drift=false,stop=false,hold=0,turn='straight',until=55,release=0,cross=0,slots=null,follow=false}){
 let rseed=7331;Math.random=()=>((rseed=Math.imul(1664525,rseed)+1013904223>>>0)/4294967296);
 const sg=new SignalSystem(c,seed),T=new Traffic(null,c,sg,options);
 const b=T.addRideBus(line.id,'normal','b8',false,{pace:5,lane:5,horn:5});
 const L=b.geo.lines.find(q=>q.node===1292),nd=c.nodes[L.node],e=c.edges[L.edge],U=c.usableLength(e);
 assert.equal(L.tt,'right');assert.equal(e.speedLimit,40);
 const ctx={timeOfDay:12,weather:'clear',grip:1,player:{x:nd.x+16,z:nd.z+13,y:0,noHash:true,ped:true,len:.4,wid:.4,speed:0,h:0}};
 const out=getApproachLanes(c,e,L.dirIn).exits.find(q=>q.turn===turn);
 Object.assign(b,{s:L.s-back,v:vel,pi:0,acc:0,stopIdx:stop?1:b.geo.stopAt.length});
 if(stop)b.skipChance=0;
 T._placeBus(b);T._driverWatch=new DrivingWatch(b,1000,12);
 const riders=[];
 for(let i=0;i<n;i++){
  if(slots)slot=slots[i];
  const lane=e.lanes-1;
  const a={id:9001+i,e,dir:L.dirIn,lane,lanePos:lane,s:U-d-i*spacing,mode:'lane',route:[{edge:out.edgeId,dirSign:out.dirSign}],lc:null,
   type:'bike',kind:'ebike',bike:true,busOK:true,pers:'normal',P:{s0:1.2,T:1,a:1.5,b:2,v0:1,jUp:2,jDn:2.5},reckless:false,slot,slotT:slot,slotCd:drift?1:999,
   vBike:speed||6.5,v:speed,len:1.8,wid:.6,latExtra:e.laneWidth/2+e.bikeW/2+slot,
   roll:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:1e9,prevColor:null,decision:null};
  T._decide(a);assert.equal(a.decision.tt,turn);T._place(a);T.bikes.push(a);riders.push(a);
 }
 if(cross){
  const road=c.edges[L.edgeOut],dir=-L.dirOut,lane=road.lanes-1,s=c.usableLength(road)-3.5;
  T.extraObstacles.push({id:8900,type:'car',kind:'car',mode:'lane',e:road,dir,lane,s,len:4.65,wid:1.88,v:0,...c.laneCenter(road,dir,lane,s)});
 }
 const first=riders[0],trace=process.env.TRACE===name;
 if(trace)console.error(JSON.stringify({L,stops:b.geo.stopAt.slice(0,3).map(q=>q.s),type:b.typeKey,road:e.id,width:e.laneWidth,cycle:e.bikeW,exit:out.edgeId,radius:c.nodeRadius(nd),x:b.x,z:b.z,h:b.h}));
 let arrived=null,gateStart=null,gateEnd=null,contacts=0,overlap=false,identified=0,minGap=Infinity,exit=null,wait=0,watch=0,brakes=0,braking=false,reason={},start=null,firstPass=null;
 for(let i=1;i<=until/dt;i++){
  const now=i*dt;
  if(now>cross&&cross)T.extraObstacles.length=0;
  if(hold&&now<=hold)for(const a of riders)a.vBike=.01;
  else if(hold)for(const a of riders)a.vBike=6.5;
  if(release&&i===Math.round(release/dt))while(T.bikes.length)T._despawn(T.bikes,T.bikes.length-1);
  const prev=b.v;sg.update(dt);T.update(dt,ctx);
  const dec=(prev-b.v)/dt;
  if(dec>=4&&!braking){brakes++;braking=true}if(dec<2)braking=false;
  const w=T._driverWatch.latest;
  if(b.v<.1){wait+=dt;reason[w?.reason]=(reason[w?.reason]||0)+1}
  if(b.v>.2)start??=R(now);
  if(w?.stoppedBy==='bike-crossing'){
   watch+=dt;
   if(T.bikes.some(a=>a.id===w.conflict?.id)&&w.conflict?.speed!=null)identified++;
  }
  if(b._bikeGate)gateStart??=R(now);
  else if(gateStart)gateEnd??=R(now);
  const hit=T.bikes.some(a=>Math.max(sat(a,b),sat(b,a))<=0);
  if(hit&&!overlap)contacts++;
  overlap=hit;
  for(const a of T.bikes)minGap=Math.min(minGap,Math.max(sat(a,b),sat(b,a)));
  if(first?.e===out.edge)firstPass??=R(now);
  if(trace&&(i===1||i%20===0&&now<=20||i%200===0)){
   const a=first,lead=a&&T.probe(a,a.x,a.z,a.h,40,a.wid,a.len);
   console.error(JSON.stringify({t:R(now),bus:[R(b.s-L.s),R(b.v),w?.reason,w?.stoppedBy,w?.conflict?.id],riders:T.bikes.map(a=>[a.mode,R(a.mode==='turn'?a.ts:a.s-U),R(a.v),a.decision?.tt]),first:a&&[R(a.acc),a._pyObj?.ref?.id,R(a._plGap),R(lead.gap),lead.obj?.ref?.id,R(a.slot),!!b._bikeGate,a._rcBlocked],sep:R(minGap)}));
  }
  if(b.s>=L.sExit+b.len*.5){
   exit??=R(now);
   if(stop && b.state==='dwell')arrived??=R(now);
   if((!follow||firstPass)&&(!stop||arrived||b.s>b.geo.stopAt[1].s+5))break;
  }
 }
 console.log(JSON.stringify({name,back,vel,d,slot,n,spacing,speed,drift,stop,hold,turn,release,cross,slots,follow,until,exit,arrived,start,firstPass,gateStart,gateEnd,contacts,identified,wait:R(wait),watch:R(watch),brakes,minGap:R(minGap),reason}));
 T.dispose();
}
const cases=[{name:'alreadyClose',cross:12,slot:-.2,d:1.2,follow:true},{name:'removed',cross:60,release:6.5},{name:'noRiders',cross:60,n:0},{name:'unavailable',cross:60,d:1.2,slot:-.2,until:18},{name:'short',cross:7,follow:true},{name:'midturn',cross:10,follow:true},{name:'close',cross:60,slot:-.2},{name:'stagger',cross:60,slots:[.1,-.2,.15,-.14]},{name:'outerhold',cross:60,slot:.2},{name:'more',cross:60,n:9},{name:'actualStop',cross:60,stop:true},{name:'clearearly',cross:3.5,follow:true},{name:'blocked',cross:60},{name:'resume',cross:15,follow:true},{name:'blockedRear',cross:60,d:4.5},{name:'blockedMoving',cross:60,d:19,back:28,vel:6,speed:4.5,spacing:7},{name:'empty',n:0},{name:'queue'},{name:'rear',d:5.5},{name:'tail',d:9},{name:'tight',slot:-.2},{name:'outer',slot:.2},
 {name:'drift',d:5,drift:true},{name:'moving',back:32,vel:7,d:16,speed:5.5,spacing:8},{name:'arrive',back:32,vel:7,d:36,speed:6.5,spacing:8},
 {name:'cleared',release:8},{name:'wait',hold:12},{name:'right',turn:'right'},{name:'service',back:48,vel:7,d:28,speed:4.5,spacing:7,stop:true}];
if(process.env.GRID)for(const back of [4.31,4.7,5.3,6.5,8,10,13])for(const d of [1.25,2,3.5,5,8,10,13])cases.push({name:'grid'+back+'-'+d,back,d,until:35});
for(const opt of cases)if(!process.env.ONLY||process.env.ONLY.split(',').includes(opt.name))run(opt);
