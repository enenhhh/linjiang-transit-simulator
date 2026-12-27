// Physical, finite gate checks with a persistent blocker then removal. No traffic method is replaced.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const root=(process.argv[2]?pathToFileURL(resolve(process.argv[2],'src')+'/'):new URL('../src/',import.meta.url)),load=n=>import(new URL(n+'.js',root));
const [{buildCity},{Traffic},{SignalSystem},{tuneCarDriver}]=await Promise.all(['city','traffic','signals','road_driver'].map(load));
const c=buildCity(20261029),r=c.roundabouts.find(q=>q.id==='nanjiao'),ap=r.approaches[0],n=c.nodes[ap.nodeId],arm=c.edges[ap.edgeId],first=c.edges[r.edgeIds.find(id=>c.edges[id].a===n.id)],last=c.edges[r.edgeIds.find(id=>c.edges[id].b===n.id)],dt=.05;
function run(kind,dt,sz) {
 const t=new Traffic(null,c,new SignalSystem(c,20261029),{driverSeed:7331,maxCars:0,maxBuses:0,maxBikes:0,maxPeds:0,passengerRate:0});
 const leaving=kind==='blockedExit'||kind==='pedExit',e=leaving?last:arm,dir=leaving?1:ap.dirSign,out=leaving?arm:first,ds=leaving?-ap.dirSign:1;
 const len=sz==='truck'?7.2:4.65,wid=sz==='truck'?2.3:1.88;
 const U=c.usableLength(e),a={id:101,e,dir,lane:0,lanePos:0,len,wid,v:3,vf:1,type:'car',kind:sz,s:U-len/2-.3-6,mode:'lane',latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:3,roll:0,route:[{edge:out.id,dirSign:ds}],P:{v0:1,T:1.5,s0:2,a:1.6,b:2,p:.3,th:.3,cool:10,honk:3.5,yellow:'smart',jUp:2,jDn:2.5}};
 t._drivers.take(a,'auto',{pace:7,lane:5,horn:2});tuneCarDriver(a);t._decide(a);t._place(a);t.cars.push(a);const lane=t._outLane(a,a.decision);
 let ped,block;const key=n.id+':'+arm.id;
 if(kind==='ped'||kind==='pedExit'){const cw={node:n.id,edge:arm.id},u=arm.a===n.id?c.nodeRadius(n)-3:arm.length-c.nodeRadius(n)+3;
  ped=t.passengerAtCrosswalk({id:'gate-walker',h:Math.atan2(-arm.dir.z,arm.dir.x)},{cw,sd:1,u},1.5);
  const target=kind==='pedExit'?c.laneCenter(out,ds,lane,0):a;
  Object.assign(ped,{mode:'cross',off:t._latOn(arm,target.x,target.z),offV:0,v:0});
  const A=c.nodes[arm.a];ped.x=A.x+arm.dir.x*u-arm.dir.z*ped.off;ped.z=A.z+arm.dir.z*u+arm.dir.x*ped.off;t.peds.push(ped);t._cwState(key).peds.push(ped);t.cwOcc.set(key,1);
 }else{const pos=c.laneCenter(out,ds,lane,3.5); block={...pos,len:7.2,wid:2.3,speed:0};t.extraObstacles.push(block);}
 let wait=0,minLine=Infinity,minPed=Infinity,cleared=null;const release=kind==='pedExit'?24:12;
 for(let i=0;i<Math.ceil((release+28)/dt);i++){
  if(i===Math.ceil(release/dt)){t.peds.length=0;t.extraObstacles.length=0;t.cwOcc.delete(key);t._cwState(key).peds.length=0;}
  t.time+=dt;t._rebuildHash();if(a.mode==='turn')t._updateTurnAgent(a,dt,{});else t._updateLaneAgent(a,dt,{});t._place(a);
  if(i<release/dt){if(ped){const dx=ped.x-a.x,dz=ped.z-a.z;minPed=Math.min(minPed,Math.max(Math.abs(dx*Math.sin(a.h)+dz*Math.cos(a.h))-a.len/2,Math.abs(-dx*Math.cos(a.h)+dz*Math.sin(a.h))-a.wid/2)-.25);}minLine=Math.min(minLine,a.e===e&&a.mode==='lane'?U-a.s-a.len/2-.3:-999);if(a.v<.15) wait+=dt;}
  else if(a.mode==='lane'&&a.e===out&&a.s>=3){cleared=+(t.time-release).toFixed(2);break;}
 }
 const result={kind,dt,sz,minLine:kind==='pedExit'?null:+minLine.toFixed(3),minPed:ped?+minPed.toFixed(3):null,halted:+wait.toFixed(3),clearedAfter:cleared};console.log(JSON.stringify(result));assert((kind==='pedExit'||minLine>=-.01)&&(!ped||minPed>0)&&wait>4&&cleared>0&&cleared<18);
}
for(const kind of ['ped','blockedEntry','blockedExit','pedExit'])for(const dt of [.05,.1,.2])for(const sz of ['sedan','truck'])run(kind,dt,sz);
