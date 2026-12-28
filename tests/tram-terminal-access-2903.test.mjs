import fs from 'node:fs';import assert from 'node:assert/strict';import {buildCitySteps} from '../src/city.js';
const html=fs.readFileSync(new URL('../dist_single/index.html',import.meta.url),'utf8'),at=html.indexOf('{\"seed\":20261029,\"routes\":');if(at<0)throw Error('build single HTML first');const plan=JSON.parse(html.slice(at,html.indexOf("')",at)));function cityFromHTML(){const it=buildCitySteps(20261029,false,{plan});let v;while(!(v=it.next()).done);return v.value;}
import {T1,stops,pos,pose,createTrain,installCorridor} from '../src/tram/ops.js';import {TramNetwork} from '../src/tram/network.js';
import {WorldQuery} from '../src/explore/world_query.js';import {Traffic} from '../src/traffic.js';import {SignalSystem} from '../src/signals.js';import {metroApronRects,metroApronPoint} from '../src/tram/ped_access.js';
import {tramStationInfo} from '../src/tram/public_info.js';
const city=await cityFromHTML('game');installCorridor(city);const q=new WorldQuery(city),sg=new SignalSystem(city,7331),traffic=new Traffic(null,city,sg,{maxBuses:0,maxCars:0,maxPeds:0,trafficDensity:0,driverSeed:7331}),net=traffic.trams=new TramNetwork(traffic);net.view.update=()=>{};
const out={};const D=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
assert.deepEqual(city.tramPedAccess.map(a=>[a.station+1,a.connections.length,a.metroConnections.length]),[[8,3,0],[9,2,1],[19,2,1]]);
// New short entrance pavement must cover only ground/sidewalk, never road or rail.
out.aprons=[];
for(const a of city.tramPedAccess.filter(a=>a.metroConnections.length)){
 const paths=a.metroConnections;a.metroConnections=[];
 for(const m of paths){
  let samples=0,ground=0,walk=0,obstacles=0;
  for(const r of metroApronRects(m.ent))for(let f=r.f0;f<=r.f1+.01;f+=.15)for(let b=r.b0;b<=r.b1+.01;b+=.15){
   const p=metroApronPoint(m.ent,f,b),s=q.surface(p.x,p.z);samples++;
   assert(['ground','walk'].includes(s.kind),JSON.stringify({m:m.label,p,s:s.kind}));
   if(q.pushOutLots(p.x,p.z,.15,s.y).hit||q.pushOutMetro(p.x,p.z,.15).hit)obstacles++; // Existing kiosk/sign is still solid; route itself must avoid it.
   if(s.kind==='ground')ground++;else walk++;
   assert(!q.inWater(p.x,p.z,.15)&&!q.inLandmark(p.x,p.z,.15));
  }
  out.aprons.push({station:a.station+1,id:m.id,label:m.label,samples,ground,walk,existingSolidSubsamples:obstacles});
 }
 a.metroConnections=paths;
}
function walk(points,{metro=null}={}){
 let p={...points[0],y:net.platform(points[0])?.y??q.surface(points[0].x,points[0].z).y},steps=0,cross=0,paved=0,platform=0,street=0,dist=0,entries=[];
 for(const b of points.slice(1)){
  const a={...p},len=D(a,b),N=Math.max(1,Math.ceil(len/.14));for(let j=1;j<=N;j++){
   const t=j/N,want={x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t},r=q.moveCircle(p.x,p.z,want.x,want.z,.32,p.y);
   assert(D(r,want)<.025,'collision '+JSON.stringify({want,r}));
   const s=q.surface(r.x,r.z,p.y),plat=net.platform({...r,y:p.y}),entry=q.metroEntryAt(r.x,r.z,p.y);
   if(entry){assert(metro&&entry.station.id===Number(metro.id.slice(6))&&entry.idx===metro.idx,'wrong metro entry');entries.push([entry.station.id,entry.idx]);}
   if(plat)platform++;else if(s.tramMetroApron!=null)paved++;else if(s.kind==='walk')street++;else if(s.kind==='road'&&q.crosswalkAt(r.x,r.z,.4,p.y))cross++;else throw Error('illegal '+JSON.stringify({r,s:s.kind,entry:entry?.idx}));
   dist+=D(p,r);p={...r,y:plat?.y??s.y};steps++;
  }
 }
 return {steps,cross,paved,platform,street,dist,end:p,entries:entries.length};
}
out.paths=[];
for(const a of city.tramPedAccess){
 if(a.station===18||a.station===8)for(const m of [...(a.station===18?a.connections:[]),...a.metroConnections]){
  const isMetro=m.id.startsWith('metro:'),f=walk(m.points,{metro:isMetro?m:null}),rev=walk(m.points.slice().reverse(),{metro:isMetro?m:null});
  assert(Math.abs(f.dist-m.m)<.16);assert(Math.abs(rev.dist-m.m)<.16);assert(D(rev.end,m.points[0])<.03);
  if(isMetro){const entry=q.metroEntryAt(f.end.x,f.end.z,f.end.y);assert.equal(entry.station.id,Number(m.id.slice(6)));assert.equal(entry.idx,m.idx);assert(f.paved>0&&rev.paved>0);assert(f.entries>0);}
  else{const b=city.stops[Number(m.id.slice(4))];assert(D(f.end,{x:b.x-Math.cos(b.h)*.65,z:b.z+Math.sin(b.h)*.65})<.06)}
  out.paths.push({station:a.station+1,id:m.id,label:m.label,name:m.name,m:m.m,forward:f,back:rev});
  console.log('PASS real pedestrian path',a.station+1,m.id,m.label??'',m.m,{steps:f.steps+rev.steps,paved:f.paved+rev.paved,cross:f.cross+rev.cross});
 }
}
const a=city.tramPedAccess.find(a=>a.station===18),e=city.edges[a.edge],cw=a.cw,r={x:Math.cos(cw.h),z:-Math.sin(cw.h)},centre=pos(T1.len);
out.terminalStreet=[];
for(const side of [-1,1]){
 const curb={x:cw.x+r.x*side*(city.edgeHalfWidth(e)+.7),z:cw.z+r.z*side*(city.edgeHalfWidth(e)+.7)},f=walk([curb,a.b,a.a,centre]),b=walk([centre,a.a,a.b,curb]);
 assert(f.cross>0&&b.cross>0);out.terminalStreet.push({side,forward:f,back:b});
}
// Existing signal-controlled zebra and real road-car collision/yield query.
const key=a.node+':'+a.edge,dir=e.b===cw.node?1:-1,fx=e.dir.x*dir,fz=e.dir.z*dir,point={x:cw.x+r.x*(e.median/2+e.laneWidth*.5),z:cw.z+r.z*(e.median/2+e.laneWidth*.5),h:0,len:.5,wid:.5,y:0,ped:true,v:0};
assert.equal(q.crosswalkAt(point.x,point.z).node,a.node);traffic.player=point;traffic.setPlayerCrosswalk(key);
const car={id:'probe',kind:'sedan',x:point.x-fx*23,z:point.z-fz*23,v:7,h:Math.atan2(fx,fz),y:0,len:4.5,wid:1.82,e,dir,mode:'lane'};
assert(traffic._cwHit(key,e,traffic._latOn(e,car.x,car.z),car,20));const stopped=traffic._junctionStop(car,20,{});assert.equal(stopped,20);
out.road={key,stopped,pedYield:!!car._yieldPed,signal:!!city.nodes[a.node].signal};
// Actual inbound tram stops/opens/reverses while the existing crossing is occupied.
// Outward zebra lies beyond the physical rail stop, so no need for fabricated tram gate.
net.seconds=8*3600+180;net.min=Math.floor(net.seconds/60);
const t=createTrain(18,1,true,701);Object.assign(t,{s:T1.len-95,i:18,dir:1,v:8,door:0,phase:'run',stopped:-1,cross:false});
net.live=[t];net.focal=t;
let minClear=Infinity,arrived=false,reversed=false,begun=false,steps=0,maxKmh=0;
for(;steps<5400;steps++){
 traffic.extraObstacles.length=0;sg.update(1/60);net.tick(1/60,point,8);
 assert(t.s<=T1.len+.001&&t.s>=0);
 // Body occupancy actual submitted 3 section OBBs. Nearest chainage face with buffers.
 for(const u of [-10,0,10]){const b=pose(t,u),dx=cw.x-b.x,dz=cw.z-b.z,f=dx*Math.sin(b.h)+dz*Math.cos(b.h),l=dx*Math.cos(b.h)-dz*Math.sin(b.h);
  minClear=Math.min(minClear,Math.hypot(Math.max(0,Math.abs(f)-5.03-cw.width/2),Math.max(0,Math.abs(l)-1.32)));}
 maxKmh=Math.max(maxKmh,t.v*3.6);
 if(t.stopped===18&&t.phase==='open')arrived=true;
 if(t.dir===-1)reversed=true;if(reversed&&t.s<T1.len-40){begun=true;break;}
}
assert(arrived&&reversed&&begun);assert(minClear>40);assert(!(t.guards>0));out.tram={steps,arrived,reversed,begun,minsClearM:minClear,maxKmh,guards:t.guards||0,occupancyStill:traffic.cwOcc.has(key)};
assert(traffic.cwOcc.has(key));traffic.setPlayerCrosswalk(null);
for(const i of [7,8,18]){const st=tramStationInfo(city,i);assert.equal(st.metroWalks.length,i===7?0:1);if(i!==7)assert(!st.metro.some(m=>m.id===st.metroWalks[0].id));}
console.log('PASS terminal road yields, occupied zebra, inbound arrives, reverses and drives away',JSON.stringify(out.tram));
console.log(JSON.stringify(out));traffic.dispose();
