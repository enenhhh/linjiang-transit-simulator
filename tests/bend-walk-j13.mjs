// node tests/bend-walk-j13.mjs [project-root] [raw.json]
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
const base=pathToFileURL(resolve(process.argv[2]||'.','src')+'/');
const [{buildCity},{Traffic},{SignalSystem}]=await Promise.all(['city','traffic','signals'].map(k=>import(new URL(k+'.js',base))));
const city=buildCity(20261029),dt=1/60,all=[];
for(const [line,node] of [['102路',6780],['3路',4274],['28路',7832]]){
 for(const kind of ['empty','walk','outbound','queue','cross']){
 const signals=new SignalSystem(city,365102),T=new Traffic(null,city,signals,{driverSeed:365102,maxBuses:36,trafficDensity:1,timeOfDay:8});
 const b=T.addRideBus(city.lines.find(l=>l.name===line).id,'auto','b12',false,{pace:8,lane:5,horn:6});
 const L=b.geo.lines.find(l=>l.node===node);assert(T._flowBend(L));
 const start=L.sExit-18, e=city.edges[L.edgeOut],du=-L.dirOut, radial=city.nodeRadius(node)+1.5;
 Object.assign(b,{s:start,v:5.25,pi:0,acc:0,stopIdx:b.geo.stopAt.findIndex(q=>q.s>start),skipChance:0});
 T._placeBus(b); b.passengers=[{id:'ride',dest:b.geo.stopAt.at(-1).stopId}];
 const p={id:'walk',type:'ped',mode:'walk',e,sd:L.dirOut,du,u:du>0?e.length-radial:radial,vw:1.13,v:1.13,latOff:0,h:Math.atan2(e.dir.x*du,e.dir.z*du),life:200,phase:0};
 if(kind==='outbound'){p.du=-du;p.h+=Math.PI;}
 Object.assign(p,T._pedPos(p));
 if(kind!=='empty')T.peds.push(p);
 // Independent moving crossing target, along normal to the actual bus path.
 const cross=T._busXZ(b,start+15,true);
 if(kind==='cross')Object.assign(p,{mode:'cross',id:'crossing',v:1.4,h:cross.h-Math.PI/2});
 const obstacleS=L.sExit+14,point=T._busXZ(b,obstacleS,true);
 if(kind==='queue')T.extraObstacles.push({...point,id:'queue',kind:'sedan',speed:0,len:4.7,wid:1.82});
 const ctx={weather:'clear',timeOfDay:8,grip:1},r=[];
 for(let i=0;i<(kind==='cross'?900:720);i++){
   T.time+=dt;T._dt=dt;signals.update(dt);
   if(kind==='cross'){
    const offset=-2.8+T.time*p.v;
    p.x=cross.x-Math.cos(cross.h)*offset;p.z=cross.z+Math.sin(cross.h)*offset;
   }else if(kind!=='empty')T._updatePed(p,dt,ctx);
   T._rebuildHash(null);
   const args=[b,b.x,b.z,b.h+(b._yawOff||0),40,b.wid,b.len,0,false];
   const old=T.probe(...args).obj?.ref.id,main=T.probe(...args,L).obj?.ref.id;
   T._updateBus(b,dt,ctx);
   const dx=p.x-b.x,dz=p.z-b.z,sn=Math.sin(b.h),cs=Math.cos(b.h);
   const net=Math.hypot(Math.max(0,Math.abs(dx*sn+dz*cs)-b.len/2),Math.max(0,Math.abs(-dx*cs+dz*sn)-b.wid/2))-Math.hypot(.25,.25);
   r.push({t:T.time,s:b.s-L.sExit,v:b.v,a:b.acc,x:b.x,z:b.z,h:b.h,px:p.x,pz:p.z,mode:p.mode,e:p.e.id,old,main,net:kind==='empty'?null:net,queueGap:kind==='queue'?obstacleS-b.s-8.35:null});
   if(b.s>L.sExit+6)break;
 }
 const stats={line,node,kind,atExit:r.find(a=>a.s>=0)?.t,brake:Math.min(...r.map(a=>a.a)),minV:Math.min(...r.map(a=>a.v)),minNet:kind==='empty'?null:Math.min(...r.map(a=>a.net)),queueGap:r.at(-1).queueGap,changed:r.filter(a=>a.old!==a.main).length,red:T.stats.redRuns};
 console.log(JSON.stringify(stats));all.push({stats,r});
 }
}
if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify(all));
for(const {stats:s} of all){
 assert.equal(s.red,0);
 if(s.kind!=='empty')assert(s.minNet>0);
 if(s.kind==='cross')assert(s.brake<-1&&s.changed===0&&s.atExit>0);
 if(s.kind==='queue')assert(s.queueGap>0&&s.minV<.5);
 if(['walk','outbound'].includes(s.kind)&&Traffic.prototype._clearBendWalk)assert(s.changed>0&&s.atExit>0);
}
