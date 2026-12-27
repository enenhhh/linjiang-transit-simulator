import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const src=pathToFileURL(resolve(process.argv[2]||'.','src')+'/');
const [{buildCity},{Traffic},{SignalSystem},{busDirections}]=await Promise.all(['city','traffic','signals','bus_directions'].map(n=>import(new URL(n+'.js',src))));
const city=buildCity(),results=[],dt=1/60;
const opts={driverSeed:365102,maxBuses:34,maxCars:0,maxPeds:0,maxBikes:0,timeScale:4,passengerRate:0};
const other=city.lines.find(l=>l.name==='社区9'&&busDirections(l).length===2&&l.loop)||city.lines.find(l=>l.type==='community'&&l.name!=='社区3'&&busDirections(l).length===2&&l.loop);
for(const line of [city.lines.find(l=>l.name==='社区3'),other])for(const rev of busDirections(line))for(const scheduled of [false,true]){
 const sig=new SignalSystem(city,365102),T=new Traffic(null,city,sig,opts);
 const b=T.addRideBus(line.id,'auto','b8',rev,{pace:10,lane:6,horn:1});
 const plain=T._routeGeo(line.id,rev),g=scheduled?T._opsGeometry({line,rev}):plain;
 const L=plain.lines.at(-1),F=plain.stopAt[0],Z=plain.stopAt.at(-1),D=plain.length;
 const start=Math.min(Z.s-35,L.s-56);
 Object.assign(b,{geo:g,pi:0,s:start,v:6,acc:0,stopIdx:g.stopAt.findIndex(q=>q.s>start),skipChance:0,departT:0,state:'drive',_humanInspect:true});
 b.passengers=[{id:'ride',dest:F.stopId}];T._placeBus(b);
 const r=[],stops=[],ctx={timeOfDay:8,weather:'clear',grip:1};let wrapped=false;
 for(let i=0;i<18000;i++){
  const {x,z,h,s,state}=b;
  sig.update(dt);T.time+=dt;T._dt=dt;T._rebuildHash(null);T._updateBus(b,dt,ctx);
  if(s>b.s+10)wrapped=true;
  const pos=b.s+(wrapped?D:0),err=Math.hypot(b.x-x,b.z-z)-(pos-(s+(wrapped&&s<D/2?D:0)));
  if(b.state==='dwell'&&state!=='dwell')stops.push([b.curStop,pos]);
  // b.s uses the line odometer. For an inside turn compare physical travel
  // to the portion of this tick spent on the selected (shorter) arc.
  const jc=b._jc?.L===L?b._jc:null;
  const ds=pos-(s+(wrapped&&s<D/2?D:0)), scale=jc?jc.len/(L.sExit-L.s):1;
  const arcStep=ds+(scale-1)*Math.max(0,Math.min(pos,L.sExit)-Math.max(pos-ds,L.s));
  if(pos>=L.s-10&&pos<=D+12)r.push({t:T.time,pos,v:b.v,x:b.x,z:b.z,h:b.h,edge:b.roadEdge,delta:Math.hypot(b.x-x,b.z-z),yaw:Math.abs(Math.atan2(Math.sin(b.h-h),Math.cos(b.h-h))),err,speedError:Math.hypot(b.x-x,b.z-z)-b.v*dt,arcStep,scale,arcError:Math.hypot(b.x-x,b.z-z)-arcStep,acc:b.acc});
  if(pos>D-1&&b.state==='dwell'&&b.curStop===F.stopId&&b.doorT>=1)break;
 }
 const stats={name:line.name,rev,scheduled,type:b.typeKey,node:L.node,edge:L.edge,out:L.edgeOut,exp:plain.pts[0].edge,tt:L.tt,missing:D-plain.cum.at(-1),D,duplicates:g.cum.filter((v,i)=>i&&v<=g.cum[i-1]).length,k:L._turnK,stops,expect:[Z.stopId,F.stopId],slots:g.stopAt.length,plainSlots:plain.stopAt.length,n:r.length,pin:r.filter(a=>a.v>.5&&a.delta<1e-7).length,maxJump:Math.max(...r.map(a=>a.delta)),speedErr:Math.max(...r.map(a=>Math.abs(a.speedError))),arcErr:Math.max(...r.map(a=>Math.abs(a.arcError))),maxErr:Math.max(...r.map(a=>Math.abs(a.err))),yaw:Math.max(...r.map(a=>a.yaw)),entry:r.find(a=>a.pos>=L.s)?.v,exit:r.find(a=>a.pos>=D)?.v,elapsed:(r.find(a=>a.pos>=D)?.t-r.find(a=>a.pos>=L.s)?.t),red:T.stats.redRuns,final:b.s};
 console.log(JSON.stringify(stats));results.push({stats,r});
}
fs.writeFileSync(process.argv[3],JSON.stringify(results));
for(const {stats:s} of results){
 assert.equal(s.missing,0);assert.equal(s.out,s.exp);assert.equal(s.duplicates,0);assert(s.exit>0&&s.speedErr<.015&&s.arcErr<.015&&s.pin===0&&s.yaw<.06);assert.deepEqual(s.stops.slice(-2).map(q=>q[0]),s.expect);assert.equal(s.slots,s.plainSlots+Number(s.scheduled));assert(!s.red);
}
