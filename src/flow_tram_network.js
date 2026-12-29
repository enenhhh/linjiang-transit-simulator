// Physical T1 services. Existing land-use catchments always use
// the base bus/metro graph, never a radial shortcut to an island platform.
import {T1,stops,pos,SPEC} from './tram/ops.js';
import {WorldQuery} from './explore/world_query.js';
import {buildFlowNetworkData} from './flow_network.js';
function zebraDelay(points,world){
 const cws=new Set();
 for(let k=1;k<points.length;k++){
  const a=points[k-1],b=points[k],n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.20));
  for(let j=0;j<=n;j++){
   const x=a.x+(b.x-a.x)*j/n,z=a.z+(b.z-a.z)*j/n,s=world.surface(x,z);
   if(s.kind==='road'){const c=world.crosswalkAt(x,z,.4,s.y);if(c&&!c.closed&&!c.blocked)cws.add(c.node+':'+c.edge);}
  }
 }
 return cws.size*12;
}
export function buildTramFlowNetworkData(city,scale,base=buildFlowNetworkData(city)){
 if(!Number.isFinite(scale)||scale<1||scale>4||!city.tramPedAccess)throw Error('T1 requires legal access and operating scale');
 const world=new WorldQuery(city),tramStops=stops.map(st=>({id:'tram:'+st.id,rawId:st.id,name:st.name,...pos(st.s),mode:'tram'})),
  valid=new Set(base.stops.map(s=>s.id)),walks=[];
 for(const a of city.tramPedAccess)for(const w of [...a.connections,...a.metroConnections]){
  if(!valid.has(w.id)||!Number.isFinite(w.m)||!w.points?.length)continue;
  const metro=w.id.startsWith('metro:');
  if(metro){const p=w.points.at(-1),entry=world.metroEntryAt(p.x,p.z,.15);if(!entry||entry.station.id!==+w.id.slice(6)||entry.idx!==w.idx)continue;}
  const stop='tram:'+stops[a.station].id,delay=zebraDelay(w.points,world);
  for(const reverse of [false,true])walks.push({from:reverse?w.id:stop,to:reverse?stop:w.id,m:w.m,
   sec:w.m/1.3+delay+(metro?(reverse?55:90):0),kind:metro?'entrance':'tram-access',label:w.label});
 }
 const services=[1,-1].map(dir=>{
  const seq=dir>0?stops:stops.slice().reverse(),times=seq.map(s=>dir>0?s.a:s.b);
  return {id:'tram:T1:'+dir,mode:'tram',line:'T1',name:'T1 江南文体线',dir,loop:false,capacity:SPEC.capacity,seats:44,
   stops:seq.map(st=>'tram:'+st.id),travelSec:seq.slice(1).map((s,i)=>(times[i+1]-times[i])*scale),
   distances:seq.slice(1).map((s,i)=>Math.abs(s.s-seq[i].s)),departures:T1.departures.map(m=>m*60)};
 });
 return {stops:[...base.stops,...tramStops],services:[...base.services,...services],walks:[...base.walks,...walks]};
}
