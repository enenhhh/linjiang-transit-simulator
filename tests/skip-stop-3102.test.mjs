import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const root=process.argv[2]||'.',mod=n=>import(pathToFileURL(resolve(root,'src',n+'.js')));
const [{buildCitySteps,buildCity},{Traffic},{PassengerSystem},{SignalSystem},rules]=await Promise.all(['city','traffic','passengers','signals','stop_rules'].map(mod));
let c;
if(process.env.PLAN){const steps=buildCitySteps(20261029,false,{plan:JSON.parse(readFileSync(process.env.PLAN,'utf8'))});let x;do{x=steps.next()}while(!x.done);c=x.value}else c=buildCity(20261029);
c=Object.assign(Object.create(c),{busDepots:[],depots:[]});
const opts={driverSeed:2419,maxBuses:0,maxCars:0,maxPeds:0,maxBikes:0,passengerRate:0,weather:'clear',timeOfDay:8};
const t=new Traffic(null,c,new SignalSystem(c),opts);
const pickSites={};
for(const l of c.lines){
 if(l.type!=='normal'||l.loop)continue;
 for(const rev of [false,true]){
  const g=t._routeGeo(l.id,rev);
  for(let i=1;i<g.stopAt.length-1;i++){
   const n=g.stopAt[i],st=c.stops[n.stopId],edge=c.edges[st.edge],D=c.districtOf(st.x,st.z);
   if(st.terminalHub!=null||st.brt||edge.closed||edge.ramp||edge.bridge||g.stopAt[i-1].s>n.s-160||g.stopAt[i+1].s<n.s+120||n.s<160||g.lines.some(s=>s.s<n.s+125&&s.sExit>n.s-160))continue;
   const rural= D ? !D.main&&!!D.suburb&&(D.rural||D.density<=.45)&&st.metro==null&&!['station','school','hospital','mall','cbd'].includes(st.zone) : !!edge.outer&&st.metro==null&&!['station','school','hospital','mall','cbd'].includes(st.zone);
   const k=rural?'rural':'city';
   if(!pickSites[k]||edge.speedLimit>pickSites[k].speed)pickSites[k]={line:l.name,id:l.id,rev,index:i,stop:st.name,stopId:st.id,edge:edge.id,speed:edge.speedLimit,region:D?.id??'outer',density:D?.density??null};
  }
 }
}
for(const k of ['city','rural'])assert(pickSites[k],'missing '+k);
console.log(JSON.stringify({sites:pickSites}));
const results=[];
const mode=process.env.BASELINE?'base':'new';
for(const [region,site] of Object.entries(pickSites))for(const test of ['empty','waiting','alighting','late-wait','late-bell','slow-limit','blocked'])for(const riding of test==='empty'?[false,true]:[true]){
 const sig=new SignalSystem(c),T=new Traffic(null,c,sig,opts),P=new PassengerSystem(null,c,opts);
 const line=c.lines[site.id],b=T._addBus(line,site.rev,0,0,'b12','auto',{pace:6,lane:5,horn:5});
 b.ride=riding;
 const i=site.index,n=b.geo.stopAt[i],st=c.stops[n.stopId],next=b.geo.stopAt[i+1].stopId;
 const edge=c.edges[site.edge],origLimit=edge.speedLimit;
 if(test==='slow-limit')edge.speedLimit=20;
 Object.assign(b,{s:n.s-100,stopIdx:i,pi:0,acc:0,state:'drive',passengers:[]});
 T._placeBus(b);b.v=T._busV0(b);
 if(riding){P.player.bus=b;P.player.pax={id:'p',player:true};b.passengers.push(P.player.pax);}
 if(test==='alighting')b.passengers=Array.from({length:b.capacity},(_,j)=>({id:'load'+j,dest:j===0?st.id:next,state:'onboard'}));
 function wait(){P._queueAtPlatform({id:'waiting',stop:st.id,dest:next,lines:new Set([line.id]),state:'wait',x:st.x,z:st.z,h:st.h,slot:0,seed:1,y:0,phase:0,patience:1000,wait:0,bellDone:false,missed:0});}
 if(test==='waiting')wait();
 if(test==='blocked'){
  const s=st.s, q=c.laneCenter(edge,st.dirSign,edge.lanes-1,s+15);
  T.extraObstacles.push({...q,kind:'sedan',len:4.8,wid:1.8,speed:0});
 }
 let departSpeed=b.v, min=Infinity, at=null, open=null, done=null, aMin=0, request=null, waited=false, bumped=false, dt=.05;
 for(let j=1;j<=100/dt;j++){
  const d=n.s-b.s;
  if(test==='late-wait'&&!waited&&d<Math.max(65,b.v*b.v/(2*Math.max(.5,b.stopDecel))+18)){
   wait();waited=true;request={distance:d,speed:b.v};
  }
  if(test==='late-bell'&&!waited&&d<4){
   waited=true;request={distance:d,speed:b.v,bell:P.playerBell(b),next};
  }
  if(test==='blocked'&&j*dt>24&&T.extraObstacles.length){T.extraObstacles.length=0;bumped=true;}
  T.time+=dt;T._dt=dt;sig.update(dt);T._rebuildHash(null);
  const before=b.v;
  T._updateBus(b,dt,{timeOfDay:8,passengers:P,weather:'clear',grip:1});
  if(d<40&&d>-35)min=Math.min(min,b.v);
  if(d>=0&&n.s-b.s<0)at=b.v;
  aMin=Math.min(aMin,(b.v-before)/dt);
  if(b.state==='dwell'&&b.curStop===st.id&&b.doorT>=1){open=j*dt;break;}
  if(b.s>=n.s+100){done=j*dt;break;}
 }
 const rec={region,test,riding,station:site.stop,start:departSpeed*3.6,min:min*3.6,at:at===null?null:at*3.6,seconds:done,open,aMin,request,stopped:open!==null,passed:done!==null};
 results.push(rec);console.log(JSON.stringify(rec));edge.speedLimit=origLimit;
 if(mode==='base')continue;
 if(['waiting','late-wait','alighting'].includes(test)){assert(rec.stopped,JSON.stringify(rec));continue}
 assert(!rec.stopped&&rec.passed,JSON.stringify(rec));
 if(test==='empty'){
  assert(rec.min>rec.start*(region==='rural'?.96:.72));
  assert(rec.min<rec.start*(region==='rural'?1.15:.95));
 }
 if(test==='slow-limit')assert(rec.min<=20&&rec.at<=20.4);
 if(test==='late-bell')assert(request.bell===next&&request.distance<4&&request.speed>6&&aMin>-3);
 if(test==='blocked')assert(bumped&&rec.min<2,'actual blockage must still slow');
}
if(mode==='new'){
 const bus={v:14,acc:0,P:{jDn:2},stopDecel:1.2,laneOffset:0};
 assert(!rules.canAcceptEmptyStop(bus,4));assert(rules.canAcceptEmptyStop({...bus,v:0},1));assert(rules.canAcceptEmptyStop({...bus,v:0},-1));
}
