import fs from 'node:fs';import assert from 'node:assert/strict';import {buildCitySteps} from '../src/city.js';
const html=fs.readFileSync(new URL('../dist_single/index.html',import.meta.url),'utf8'),at=html.indexOf('{\"seed\":20261029,\"routes\":');if(at<0)throw Error('build single HTML first');const plan=JSON.parse(html.slice(at,html.indexOf("')",at)));function cityFromHTML(){const it=buildCitySteps(20261029,false,{plan});let v;while(!(v=it.next()).done);return v.value;}
import {installCorridor,pose,pos,stops,createTrain,T1} from '../src/tram/ops.js';import {TramNetwork} from '../src/tram/network.js';import {WorldQuery} from '../src/explore/world_query.js';import {Traffic} from '../src/traffic.js';import {SignalSystem} from '../src/signals.js';import {tramPedStopGap} from '../src/tram/ped_access.js';
const city=await cityFromHTML('access-lab');installCorridor(city);const q=new WorldQuery(city),sg=new SignalSystem(city,7331),traffic=new Traffic(null,city,sg,{maxBuses:0,maxCars:0,maxPeds:0,trafficDensity:0,driverSeed:7331}),net=traffic.trams=new TramNetwork(traffic);net.view.update=()=>{};
assert.deepEqual(city.tramPedAccess.map(v=>v.station),[7,8,18]);
const rec=[];
function d(a,b){return Math.hypot(a.x-b.x,a.z-b.z)}
function walk(p,points){let n=0,cross=0,walk=0,platform=0;let y=p.y||0,prev=p,dist=0;
 for(const target of points){const L=d(prev,target),N=Math.ceil(L/.14);const orig={...prev};for(let i=1;i<=N;i++){
   const t=i/N,x=orig.x+(target.x-orig.x)*t,z=orig.z+(target.z-orig.z)*t;
   const r=q.moveCircle(prev.x,prev.z,x,z,.32,y);assert(d(r,{x,z})<.025,'static obstacle at '+JSON.stringify({x,z,r}));
   const s=q.surface(r.x,r.z,y),plat=net.platform({...r,y});y=plat?.y??s.y;
   const cw=s.kind==='road'?q.crosswalkAt(r.x,r.z,.4,y):null;
   if(plat)platform++;else if(cw)cross++;else if(s.kind==='walk')walk++;else throw Error('unmarked '+JSON.stringify({x,z,s:s.kind,e:s.e?.id}));
   dist+=d(prev,r);prev={...r,y};n++;
 }}return {n,cross,walk,platform,dist,end:prev};
}
// Original crossing-in-track tests; terminal crossing beyond the tracks has its own 2903 test.
for(const a of city.tramPedAccess.filter(v=>v.station!==18)){
 const cw=a.cw,e=city.edges[a.edge],A=city.nodes[e.a],centre=pos(stops[a.station].s),r={x:Math.cos(cw.h),z:-Math.sin(cw.h)};
 const lots=[];for(const side of [-1,1]){const curb={x:cw.x+r.x*side*(city.edgeHalfWidth(e)+.7),z:cw.z+r.z*side*(city.edgeHalfWidth(e)+.7),y:.15};
  assert.equal(q.surface(curb.x,curb.z).kind,'walk');
  // Actual curb, same zebra centre, new median walkway, original platform ramp.
  const p=walk(curb,[a.b,a.a,centre]);const back=walk({...centre,y:.485},[a.a,a.b,curb]);assert(d(p.end,centre)<.025);assert(d(back.end,curb)<.025);lots.push({side,forward:p,back});
 }
 const key=a.node+':'+a.edge;traffic.setPlayerCrosswalk(null);sg.tramLocks=net.locks;net.locks.clear();
 // Real road car at same lateral slice as player on the existing marked crossing.
 const dir=e.b===cw.node?1:-1,fx=e.dir.x*dir,fz=e.dir.z*dir;const point={x:cw.x+r.x*(e.median/2+e.laneWidth*.5),z:cw.z+r.z*(e.median/2+e.laneWidth*.5),h:0,len:.5,wid:.5,y:0,ped:true,v:0};
 assert.equal(q.crosswalkAt(point.x,point.z).node,cw.node);
 traffic.player=point;traffic.setPlayerCrosswalk(key);
 const car={id:'probe-car',kind:'sedan',x:point.x-fx*23,z:point.z-fz*23,v:7,h:Math.atan2(fx,fz),y:0,len:4.5,wid:1.82,e,dir,mode:'lane'};
 assert.equal(traffic._cwHit(key,e,traffic._latOn(e,car.x,car.z),car,20),true);
 const stop=traffic._junctionStop(car,20,{});assert.equal(stop,20);assert.equal(car._yieldPed,true);
 traffic.setPlayerCrosswalk(null);assert.equal(traffic._cwHit(key,e,traffic._latOn(e,car.x,car.z),car,20),false);
 const trains=[];
 for(const direction of [1,-1]){
  net.live=[];net.locks.clear();net.seconds=8*3600+180;net.min=Math.floor(net.seconds/60);net.focal=null;net.time=0;traffic.cwOcc.clear();traffic.setPlayerCrosswalk(null);
  const fromPlatform=Math.sign(a.crossS-stops[a.station].s)===direction;
  const s=fromPlatform?stops[a.station].s: a.crossS-direction*80;
  const idx=direction===1?stops.findIndex(v=>v.s>s+.001):stops.findLastIndex(v=>v.s<s-.001);
  const t=createTrain(idx,direction,true,100+direction);Object.assign(t,{s,v:fromPlatform?0:8,a:0,i:idx,door:0,phase:'run',stopped:-1,cross:false});net.live=[t];net.focal=t;
  traffic.player=point;traffic.setPlayerCrosswalk(key);
  const before=tramPedStopGap(city,traffic.cwOcc,t);assert(before>0);let moved=false,hold=false,min=Infinity,red=false,rows=[];
  for(let k=0;k<3600;k++){
   const dt=1/60;traffic.extraObstacles.length=0;sg.update(dt);net.tick(dt,point,8);
   const margin=(a.crossS-t.s)*direction-15-a.crossHalf;min=Math.min(min,margin);
   assert(margin>0.9,'vehicle entered occupied zebra '+JSON.stringify({a:a.station,dir:direction,m:margin,v:t.v,permit:t.permit}));if(t.v>.25)moved=true;
   if(sg.rawState(a.node,a.edge)?.tram){red=true;assert.equal(sg.pedState(a.node,a.edge).walk,false);}
   if(k%60===0)rows.push([k/60,t.s,t.v,margin,t.permit]);
   if(moved&&t.v<.03&&margin<5){hold=true;break;}
  }
  assert(hold&&red,'did not genuinely approach/hold '+JSON.stringify({hold,moved,red,margin:min,t}));
  traffic.setPlayerCrosswalk(null);traffic.player=null;
  let cleared=false;
  for(let k=0;k<3600;k++){
   traffic.extraObstacles.length=0;sg.update(1/60);net.tick(1/60,point,8);
   if((t.s-a.crossS)*direction>15+a.crossHalf+2){cleared=true;break;}
  }
  assert(cleared,'did not clear after actual crossing released');trains.push({direction,fromPlatform,stoppedWithMargin:min,cleared,red,rows});
 }
 rec.push({station:a.station+1,walkLength:a.L,cw,key,walks:lots,carStopsAtActualCrosswalk:stop,rail:trains});
 console.log('PASS',a.station+1,'real both sides/returns',lots.map(x=>[x.forward.n,x.back.n]),'road yields',stop,'tram clears',trains.map(t=>[t.direction,t.stoppedWithMargin,t.cleared]));
}
assert.deepEqual(city.tramPedAccess.map(v=>v.connections.length),[3,4,2]);traffic.dispose();
