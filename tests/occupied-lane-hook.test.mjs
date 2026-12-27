// Reproduce the FIRST conflict, not the already-overlapping deadlock.
// B2 straight B18 and a 7 m minibus committed from the neighboring lane
// into a right turn at the measured real 1294 intersection.
import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const provided=process.argv[2], base=provided?resolve(provided):fileURLToPath(new URL('..',import.meta.url));
const load=k=>import(pathToFileURL(resolve(base,'src',k+'.js')));
const [{buildCity},{SignalSystem},{Traffic},{carTurnCurve},{tuneCarDriver}]=await Promise.all(['city','signals','traffic','junction_paths','road_driver'].map(load));
const city=buildCity(20261029), c=Object.assign(Object.create(city),{busDepots:[],depots:[]});
const l=c.lines.find(x=>x.name==='B2');
const quiet={weather:'clear',driverSeed:7331,maxCars:0,maxPeds:0,maxBuses:0,maxBikes:0,busPriority:false,trafficDensity:0};
const finite=n=>Number.isFinite(n)?+n.toFixed(4):null;
function realGap(a,b) {
 const ax=[a.h,b.h,a.h+Math.PI*.5,b.h+Math.PI*.5];
 const px=b.x-a.x,pz=b.z-a.z;
 return Math.max(...ax.map(t=>Math.abs(px*Math.sin(t)+pz*Math.cos(t))-[a,b].reduce((v,x)=>v+(Math.abs(Math.cos(x.h-t))*x.len+Math.abs(Math.sin(x.h-t))*x.wid)*.5,0)));
}
function run(dt,caseName) {
 let b,T,L,rev=false;
 for(const r of [false,true]){
  const g=new Traffic(null,c,null,quiet),k=g.addRideBus(l.id,'auto',null,r,{pace:7,lane:7,horn:5});
  const ln=k.geo.lines.find(L=>L.node===1294&&L.edge===13367&&L.tt==='straight');
  if(ln){rev=r;break}
 }
 const sig=new SignalSystem(c);
 T=new Traffic(null,c,sig,quiet);
 b=T._addBus(l,rev,2,0,'b18','auto',{pace:6,lane:5,horn:5});b.ride=true;
 L=b.geo.lines.find(L=>L.node===1294&&L.edge===13367&&L.tt==='straight');
 assert(L,'B2 real line unavailable');
 const e=c.edges[L.edge], n=c.nodes[L.node], o=c.edges[caseName==='notCrossing'?L.edgeOut:3906], dir=caseName==='notCrossing'?L.dirOut:1;
 const d={node:L.node,edge:o,dir,tt:caseName==='notCrossing'?'straight':'right'};
 const ln=caseName==='curbCar'?e.lanes-1:e.lanes-2;
 const a={id:11896,type:'car',kind:'minibus',e,dir:L.dirIn,lane:ln,lanePos:ln,mode:'turn',jn:L.node,latExtra:0,latExtraOut:0,
  len:7,wid:2.1,decision:d,ts:.7,pi:0,s:c.usableLength(e),v:1.63,vf:1,acc:0,route:[{edge:o.id,dirSign:dir}],waitT:0,blockT:0,honkCd:0,panic:0,cutT:0,lcCd:15,roll:0,
  P:{v0:1,T:1.62,s0:2.2,a:1.23,b:2.03,p:.3,th:.3,cool:10,honk:3.5,yellow:'smart',jUp:2,jDn:2.5}};
 T._drivers.take(a,'auto',{pace:7,lane:5,horn:5});tuneCarDriver(a);a.outLane=T._outLane(a,d);
 a.pts=carTurnCurve(c,L.node,e,L.dirIn,ln,o,dir,a.outLane,a);
 a.cum=[0];for(let i=1;i<a.pts.length;i++)a.cum.push(a.cum.at(-1)+Math.hypot(a.pts[i].x-a.pts[i-1].x,a.pts[i].z-a.pts[i-1].z));
 T._place(a);
 if(caseName!=='empty'){T.cars.push(a);T.junctionOcc.set(L.node,new Set([a]));}
 const s0=L.s-b.len*.5-14.1;
 Object.assign(b,{s:s0,v:4.06,pi:0,acc:-.1,stopIdx:b.geo.stopAt.findIndex(q=>q.s>s0),laneOffset:0,laneStep:0,laneTarget:0});T._placeBus(b);
 let slot=sig.rawState(L.node,e.id),limit=0;
 while((slot?.color!=='green'||slot.remain<18)&&limit++<500){sig.update(.5);slot=sig.rawState(L.node,e.id)}
 assert(slot?.color==='green'&&slot.remain>=18);
 let gap=Infinity,guardEvents=0,guardMin=Infinity,red=0,entered=null,finished=null,out=null,time=0;
 if(T._busHookGuard){const orig=T._busHookGuard.bind(T);T._busHookGuard=(a,L,d)=>{const result=orig(a,L,d);if(result){guardEvents++;guardMin=Math.min(guardMin,d);}return result;};}
 for(let i=0;i<Math.round(75/dt);i++){
   const p=b.s+b.len*.5-L.s;sig.update(dt);T.update(dt,{timeOfDay:8,weather:'clear',grip:1,player:{x:b.x+40,z:b.z+40,h:b.h,noHash:true}});
   time=(i+1)*dt; if(p<0&&b.s+b.len*.5-L.s>=0){entered??=time;if(sig.rawState(L.node,e.id)?.color==='red')red++;}
   if(a.mode==='lane'&&a.e.id===o.id&&a.s>=12)out??=time;
   if(caseName!=='empty')gap=Math.min(gap,realGap(b,a));
   if(b.s>L.sExit+15){finished=time;break;}
 }
 return {caseName,dt,entered:finite(entered),finish:finite(finished),rightExited:finite(out),minGap:finite(gap),guardEvents,guardMin:finite(guardMin),red};
}
for(const dt of [.05,.1,.2])for(const name of ['mixed','empty','notCrossing']){
 const d=run(dt,name);console.log(JSON.stringify(d));
 if(process.env.COMPARE==='1')continue;
 assert.equal(d.red,0,JSON.stringify(d));
 assert(d.finish>0,JSON.stringify(d));
 if(name==='mixed')assert(d.rightExited>0 && d.guardEvents>0 && d.minGap>=-.03,JSON.stringify(d));
 else assert.equal(d.guardEvents,0,JSON.stringify(d));
}
