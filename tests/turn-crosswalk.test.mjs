// A persistent walking person physically occupies the destination crossing, then leaves.
// Enforce real geometry, a settled hold and subsequent legal discharge, not a fixed elapsed stop threshold.
// Verify the same vehicle/path also discharges without a walker (no false win from unrelated stalls).
import assert from 'node:assert/strict';import{pathToFileURL}from'node:url';import{resolve}from'node:path';
const src=process.argv[2]?pathToFileURL(resolve(process.argv[2],'src')+'/'):new URL('../src/',import.meta.url),load=n=>import(new URL(n+'.js',src));
const [{buildCity},{Traffic},{getApproachLanes,allowedLaneIndices},{tuneCarDriver}]=await Promise.all(['city','traffic','lane_rules','road_driver'].map(load));
const city=buildCity(20261029),c=Object.assign(Object.create(city),{busDepots:[],depots:[]}),n=c.nodes[96];
const r=x=>+x.toFixed(2);for(const dt of [.05,.1,.2])for(const tt of ['right','left'])for(const walking of [true,false]){
 const T=new Traffic(null,c,null,{driverSeed:7331,maxCars:0,maxPeds:0,maxBikes:0,maxBuses:0,passengerRate:0}),e=c.edges[n.edges[0]],dir=e.b===n.id?1:-1,ap=getApproachLanes(c,e,dir),to=ap.exits.find(m=>m.turn===tt),o=c.edges[to.edgeId],od=to.dirSign,lane=allowedLaneIndices(ap,tt,{busLanePeak:false})[0];
 const U=c.usableLength(e),a={id:33,e,dir,lane,lanePos:lane,v:3,vf:1,len:4.65,wid:1.88,type:'car',kind:'sedan',s:U-9,mode:'lane',latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:4,roll:0,route:[{edge:o.id,dirSign:od}],P:{v0:1,T:1.5,s0:2,a:1.6,b:2,p:.3,th:.3,cool:10,honk:3.5,yellow:'smart',jUp:2,jDn:2.5}};
 T._drivers.take(a,'auto',{pace:7,lane:5,horn:5});tuneCarDriver(a);T._decide(a);T._place(a);T.cars.push(a);
 const k=n.id+':'+o.id,ol=T._outLane(a,a.decision),point=c.laneCenter(o,od,ol,0),u=o.a===n.id?c.nodeRadius(n)-3:o.length-c.nodeRadius(n)+3;
 const b=T.passengerAtCrosswalk({id:'walker',h:Math.atan2(-o.dir.z,o.dir.x)},{cw:{node:n.id,edge:o.id},sd:1,u},1.5);
 Object.assign(b,{mode:'cross',off:T._latOn(o,point.x,point.z),offV:0,v:0});const A=c.nodes[o.a];b.x=A.x+o.dir.x*u-o.dir.z*b.off;b.z=A.z+o.dir.z*u+o.dir.x*b.off;
 if(walking){T.peds.push(b);T._cwState(k).peds.push(b);T.cwOcc.set(k,1);}
 const release=30,ctx={timeOfDay:12,weather:'rain',grip:.75};let min=1000,done=null,still=0,prior=null,enteredEarly=null,lastAdvance=0,tail=0,ticks=[];
 for(let i=0;i<=Math.round(62/dt);i++){
  if(i===Math.round(release/dt)){T.peds.length=0;T._cwState(k).peds.length=0;T.cwOcc.delete(k)}
  T.time+=dt;T._rebuildHash();if(a.mode==='turn')T._updateTurnAgent(a,dt,ctx);else T._updateLaneAgent(a,dt,ctx);T._place(a);
  if(i<Math.round(release/dt)){
   const step=prior?Math.hypot(a.x-prior.x,a.z-prior.z):0;prior={x:a.x,z:a.z};
   if(step>.002)lastAdvance=i*dt;
   if(i*dt>=release-5)tail+=step;
   if(a.mode==='lane'&&a.e===o&&a.s>=8){enteredEarly??=i*dt;if(!walking)break;}
   const dx=b.x-a.x,dz=b.z-a.z,si=Math.sin(a.h),co=Math.cos(a.h);const d=Math.max(Math.abs(dx*si+dz*co)-a.len/2,Math.abs(-dx*co+dz*si)-a.wid/2)-.25;
   min=Math.min(min,d);if(a.v<.35)still+=dt;if(i%Math.round(1/dt)===0)ticks.push([r(i*dt),r(a.v),r(d),r(a.x),r(a.z)]);
  }else if(a.mode==='lane'&&a.e===o&&a.s>=8){done=i*dt-release;break}
 }
 console.log(JSON.stringify({node:n.id,tt,dt,weather:'rain',walking,minClearance:walking?r(min):null,haltSeconds:r(still),lastAdvanceS:r(lastAdvance),travelDuringLast5sM:r(tail),enteredBeforeRelease:enteredEarly,clearedAfterRemoval:done===null?null:r(done)}));
 if(walking){assert(min>=.50,'keep physical clearance while crossing occupied');
  assert(enteredEarly===null,'must not pass an occupied crossing');
  assert(tail<.03,'vehicle must actually settle before the obstacle is removed');
  assert(done!==null&&done<=8,'vehicle must clear independently after removal');}else{assert(enteredEarly!==null&&enteredEarly<20,'an empty crossing must not inherit the walker hold');}
}
