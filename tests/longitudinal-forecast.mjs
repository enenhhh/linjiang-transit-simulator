// Production Traffic.update in the Donghu Road approach. No graphics; identical observation,
// legal signal, scripted leader and density in both revisions. No feed of future states.
// node tests/longitudinal-forecast.mjs --src=<absolute src> --out=<json> [--check]
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs'; import {pathToFileURL} from 'node:url'; import {resolve} from 'node:path';
const arg=k=>process.argv.find(x=>x.startsWith('--'+k+'='))?.split('=').slice(1).join('=');
const src=arg('src')?pathToFileURL(resolve(arg('src'))+'/'):new URL('../src/',import.meta.url);
const load=k=>import(new URL(k+'.js',src));
const [{buildCity},{Traffic},{SignalSystem},{tuneCarDriver},{BUS_TYPES}]=await Promise.all(['city','traffic','signals','road_driver','vehicles'].map(load));
const city=buildCity(20261029),line=city.lines.find(l=>l.name==='15路');
const round=x=>Number.isFinite(x)?+x.toFixed(5):null;
const res={dt:.05,citySeed:20261029,driverSeed:7331,geometry:'15路 东湖路 1118 straight',settings:{trafficDensity:1,randomAgents:0},runs:[]};
function run(type,scene){
 const sig=new SignalSystem(city,7331),T=new Traffic(null,city,sig,{driverSeed:7331,trafficDensity:1,maxCars:0,maxPeds:0,maxBikes:0,maxBuses:0,passengerRate:0,busPriority:false});
 const L=T._routeGeo(line.id,false).lines.find(l=>l.node===1118),edge=city.edges[L.edge],U=city.usableLength(edge);
 const d=scene==='red'?133:335, dt=.05, n=scene==='red'?760:scene==='launch'?120:248;
 const init=scene==='launch'?0:scene==='red'?13:11.5;
 let a;
 if(BUS_TYPES[type]){
  a=T._addBus(line,false,L.s-80,0,type,'normal',{pace:6,lane:1,horn:4});
  Object.assign(a,{s:L.s-d-a.len*.5-.3,pi:0,laneCooldown:1e5});a.stopIdx=a.geo.stopAt.findIndex(s=>s.s>a.s);T._placeBus(a);
 }else{
  // Real production spawn, physical dimensions/individual dynamics from the selected kind;
  // keep only the controlled actor in this experiment, never modify production densities.
  T._pickEdgeNear=()=>({e:edge,dir:L.dirIn,s:U-d-3});
  for(let k=0;k<250;k++){T.hash.clear();assert(T._spawnCar(0,0,0,1));if(T.cars.at(-1).kind===type){a=T.cars.at(-1);break;}T._drivers.release(T.cars.pop());}
  assert(a);Object.assign(a,{s:U-d-a.len/2-.3,lane:1,lanePos:1,lcCd:1e5,route:[{edge:L.edgeOut,dirSign:L.dirOut}]});T._place(a);
 }
 Object.assign(a,{acc:0,v:init,_humanInspect:true});
 const info=sig.nodes.get(L.node),g=info.groups.get(L.edge);
 sig.time=2*info.cycle-info.offset+(g==='A'?0:info.gA+info.Y+info.R)-(scene==='red'?35:0);
 const x=a.x,z=a.z,fx=Math.sin(a.h),fz=Math.cos(a.h),start=a.s;
 const leader={id:'test-leader',len:4.7,wid:1.82,kind:'sedan',h:a.h,y:a.y,speed:init,acc:0};
 let pos=(a.len+leader.len)*.5+25.5,obs={x,z,h:a.h,ped:true,noHash:true},minGap=Infinity,peakJ=0,minA=Infinity,maxA=-Infinity,mark=null,hit=0,redOver=0,lastA=0,minV=Infinity,reason={},series=[];
 if(scene==='brake')T.extraObstacles.push(leader);
 for(let i=0;i<n;i++){
  const t=i*dt, before=a.v, u=init-Math.min(9,Math.max(0,(t-2)*3.6));
  leader.speed=u;leader.acc=t>=2&&t<4.5?-3.6:0;
  leader.x=x+fx*pos;leader.z=z+fz*pos;
  obs.x=a.x;obs.z=a.z;sig.update(dt);T.update(dt,{grip:1,weather:'clear',timeOfDay:12,player:obs});
  pos+=u*dt;
  // Physical center in world projected on the straight test lane, valid after road transition too.
  const dx=(a.x-x)*fx+(a.z-z)*fz, remaining=d-dx,gap=pos-dx-(a.len+leader.len)*.5;
  const A=(a.v-before)/dt,J=(A-lastA)/dt;lastA=A;
  if(scene==='brake'){hit+=+(gap<0);minGap=Math.min(minGap,gap);}
  if(scene==='red'&&sig.rawState(L.node,L.edge).color==='red'&&remaining<0)redOver++;
  if(mark===null&&(scene!=='brake'||t>=2)&&A<-.08)mark={t:round(t+dt),gap:round(gap),d:round(remaining)};
  if(i>0)peakJ=Math.max(peakJ,Math.abs(J));
  const q=a._humanDrive;if(q)reason[q.capReason]=(reason[q.capReason]||0)+1;
  series.push({t:round(t+dt),v:round(a.v),a:round(A),j:round(J),gap:scene==='brake'?round(gap):null,d:round(remaining),light:sig.rawState(L.node,L.edge).color,leadV:scene==='brake'?round(u):null,
  ...(q?{follow:q.followReason,reason:q.capReason,act:q.action,horizonV:round(q.preview),leadA:round(q.leadA),target:round(q.targetA)}:{})});
  minA=Math.min(minA,A);maxA=Math.max(maxA,A);minV=Math.min(minV,a.v);
 }
 const s={type,scene,style:a.driverStyle,initial:{d,init},rows:n,hit,redOver,mark,peakJ:round(peakJ),minA:round(minA),maxA:round(maxA),minGap:round(minGap),minV:round(minV),finalV:round(a.v),reason};
 console.log(JSON.stringify(s));res.runs.push({...s,series});
 assert(!hit&&!redOver);
 if(process.argv.includes('--check')){assert(Object.keys(reason).length);if(scene==='brake')assert(mark&&mark.t<3.5&&minGap>1.2);if(scene==='red')assert(minV<.04&&mark.d>85);}
}
for(const kind of (arg('types')||'b12,b18,b8,b10,d11,sedan,suv,truck,minibus').split(','))for(const scene of ['launch','brake','red'])run(kind,scene);
if(arg('out'))writeFileSync(arg('out'),JSON.stringify(res));
