import {buildCity} from '../src/city.js';
import {SignalSystem} from '../src/signals.js';
import {defaults} from '../src/settings.js';
import {Traffic} from '../src/traffic.js';
import {PassengerSystem} from '../src/passengers.js';
import {installCorridor,pose,profile,T1} from '../src/tram/ops.js';
import {TramNetwork} from '../src/tram/network.js';
import assert from 'node:assert/strict';
const city=buildCity(20261029);installCorridor(city);
assert(city.tram);
console.log('swMin',Math.min(...T1.edges.map(i=>city.edges[i].sw)),'full gates',T1.gates.length);
const dt=.1;
for(const dir of [Number(process.argv[2]??1)]){
 const signals=new SignalSystem(city,7331),cfg={...defaults},traffic=new Traffic(null,city,signals,cfg),pax=new PassengerSystem(null,city,cfg);
 const network=traffic.trams=new TramNetwork(traffic);network.view.update=()=>{};
 assert(dir===1||dir===-1);
 const t=network.add(dir>0?0:18,dir,true,true);
 const lim={},reasons={},locks=new Set();let waiting=0,peak=0,last=0,mx=0;
 let guards=0;for(let i=0;i<36000&&t.visits.length<19;i++){
  const p=pose(t);Object.assign(p,{speed:0,y:0,len:0,wid:0,noHash:true});
  signals.update(dt);
  traffic.update(dt,{timeOfDay:8,weather:'clear',grip:1,passengers:pax,player:p});
  pax.update(dt,{timeOfDay:8,weather:'clear',player:p,buses:traffic.buses});
  if(t.guards>guards){guards=t.guards;console.log('guard',t.lastGuard)}
  if(t.priority)locks.add(t.priority.node);
  reasons[t.permit]=(reasons[t.permit]||0)+1;
  const limit=profile(t.s,dir).limit;lim[limit]=Math.max(lim[limit]||0,t.v*3.6);
  mx=Math.max(mx,t.v*3.6-limit);
  if(t.visits.length!==last){console.log(dir,t.i,Math.round(t.clock),t.load,traffic.cars.length,t.guards||0);last=t.visits.length}
  if(t.v<.05&&t.phase==='run')waiting+=dt;else waiting=0;
  peak=Math.max(peak,waiting);
  if(waiting>=55){
   console.log('stalled',t.s,t.i,t.permit,t.risk,t.priority,pose(t,15),t.obs,network.live.map(v=>[v.s,v.dir,v.phase]));
   const q=pose(t,15);for(const a of traffic.obstacles){if(Math.hypot(a.x-q.x,a.z-q.z)<18)console.log(a.kind,a.ref.mode,a.ref.e?.id,a.x,a.z,a.speed)}
   break
  }

 }
 console.log('results',dir,t.visits.length,peak,mx,lim,locks.size,t.guards||0,reasons);
 assert.deepEqual(t.visits,Array.from({length:19},(_,i)=>dir>0?i:18-i));assert(mx<.15);assert.equal(locks.size,39);
 traffic.dispose()
}
