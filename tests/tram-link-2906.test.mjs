import assert from 'node:assert/strict';import fs from 'node:fs';import {buildCitySteps} from '../src/city.js';
const html=fs.readFileSync(new URL('../dist_single/index.html',import.meta.url),'utf8'),at=html.indexOf('{\"seed\":20261029,\"routes\":');if(at<0)throw Error('build single HTML first');const plan=JSON.parse(html.slice(at,html.indexOf("')",at)));function cityFromHTML(){const it=buildCitySteps(20261029,false,{plan});let v;while(!(v=it.next()).done);return v.value;}
import {installCorridor,stops,T1,pos,pose,SPEC} from '../src/tram/ops.js';import {WorldQuery} from '../src/explore/world_query.js';import {Traffic} from '../src/traffic.js';import {TramNetwork} from '../src/tram/network.js';import {SignalSystem} from '../src/signals.js';import {tramStationInfo} from '../src/tram/public_info.js';
import {buildFlowNetworkData,hydrateFlowNetwork} from '../src/flow_network.js';import {buildTramFlowNetworkData} from '../src/flow_tram_network.js';
const city=await cityFromHTML('game');installCorridor(city);const q=new WorldQuery(city),sg=new SignalSystem(city,7331),traffic=new Traffic(null,city,sg,{maxBuses:0,maxCars:0,maxPeds:0,trafficDensity:0,driverSeed:7331}),net=traffic.trams=new TramNetwork(traffic);net.view.update=()=>{};
const D=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z),a=city.tramPedAccess.find(a=>a.station===8),links=a.connections.filter(w=>w.id==='bus:72'||w.id==='bus:73');
assert.equal(links.length,2);const results=[];
function walk(points){
 let p={...points[0],y:net.platform(points[0])?.y??q.surface(points[0].x,points[0].z).y},steps=0,distance=0,road=0,platform=0,walk=0,cross=new Map();
 for(const b of points.slice(1)){
  const from={...p},len=D(from,b),N=Math.ceil(len/.14);
  for(let j=1;j<=N;j++){
   const want={x:from.x+(b.x-from.x)*j/N,z:from.z+(b.z-from.z)*j/N},r=q.moveCircle(p.x,p.z,want.x,want.z,.32,p.y),s=q.surface(r.x,r.z,p.y),plat=net.platform({...r,y:p.y});
   assert(D(r,want)<.025,JSON.stringify({want,r}));assert(!q.metroEntryAt(r.x,r.z,p.y),'wrong metro trigger during bus walk');
   if(plat)platform++;else if(s.kind==='walk')walk++;else if(s.kind==='road'){
    const c=q.crosswalkAt(r.x,r.z,.4,p.y);assert(c&&!c.closed&&!c.blocked,JSON.stringify({r,s:s.kind}));
    const e=city.edges[c.edge];assert(!e.closed&&!e.gradeSep&&!e.ramp&&!e.noPed&&!e.barrier);cross.set(c.node+':'+c.edge,{node:c.node,edge:c.edge,signal:!!city.nodes[c.node].signal});road++;
   }else throw Error('illegal walk '+JSON.stringify({r,kind:s.kind}));
   distance+=D(p,r);p={...r,y:plat?.y??s.y};steps++;
  }
 }
 return {steps,distance,road,platform,walk,cross:[...cross.values()],end:p};
}
for(const w of links){
 const f=walk(w.points),r=walk(w.points.slice().reverse()),target=city.stops[+w.id.slice(4)];
 assert(Math.abs(f.distance-w.m)<.22&&Math.abs(r.distance-w.m)<.22);
 assert(D(f.end,{x:target.x-Math.cos(target.h)*.65,z:target.z+Math.sin(target.h)*.65})<.06);
 assert(D(r.end,w.points[0])<.025);
 assert(f.road>0&&r.road>0&&f.cross.length>=1);
 results.push({id:w.id,name:w.name,m:w.m,lines:w.lines,forward:f,reverse:r});console.log('PASS',w.id,w.m,f.steps+r.steps,f.cross);
}
const base=buildFlowNetworkData(city),newData={},oldData={};
for(const scale of [1,4]){
 newData[scale]=buildTramFlowNetworkData(city,scale,base);
 a.connections=a.connections.filter(w=>!links.includes(w));
 oldData[scale]=buildTramFlowNetworkData(city,scale,base);
 a.connections.push(...links);
 const old=oldData[scale],now=newData[scale],diff=now.walks.filter(w=>!old.walks.some(x=>x.from===w.from&&x.to===w.to&&x.m===w.m&&x.sec===w.sec));
 assert.deepEqual(old.stops,now.stops);assert.deepEqual(old.services,now.services);
 assert.equal(diff.length,4);assert.deepEqual(old.walks,now.walks.filter(w=>!diff.includes(w)));assert.equal(now.walks.length,old.walks.length+4);
 console.log('GRAPH',scale,old.walks.length,now.walks.length,JSON.stringify(diff));
}
for(const w of links)assert(tramStationInfo(city,8).walks.some(x=>x.id===w.id));
assert.equal(results.length,2);traffic.dispose();
console.log('PASS 2906: two actual bus walks, four directed edges, unchanged original graph and services');
