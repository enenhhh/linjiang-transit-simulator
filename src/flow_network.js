// Passenger-only adapter. Timetables belong to dispatch; no vehicle, road or station is modified.
import {busTimetable} from './bus_service.js';
import {busDirections} from './bus_directions.js';
import {platformAccess} from './platform_access.js';
import {FLOW_WALKS} from './generated_flow_walks.js';
import {BUS_METRO_GUIDES} from './generated_bus_metro_guides.js';
import {AIRPORT_LINE,AIRPORT_FAST_NAMES} from './metro/airport10.js';
import {headwayAt} from './metro/headway.js';
import {METRO_SERVICE} from './metro/service.js';
import {BUS_TYPES,busTypeForLine} from './vehicles.js';
import {trainSpec,METRO_SEATS} from './metro/train.js';

const SPEED=1.3;
import {hydrateFlowNetwork} from './flow_router.js';
export {hydrateFlowNetwork} from './flow_router.js';
export const busStopId=id=>'bus:'+id, metroStopId=id=>'metro:'+id;
export const busServiceId=(lineId,rev=false)=>'bus:'+lineId+':'+(rev?-1:1);
export const metroServiceId=(lineId,dir=1,express=false)=>'metro:'+lineId+':'+(dir<0?-1:1)+':'+(express?'express':'local');
const dist=(p,q)=>Math.hypot(p.x-q.x,p.z-q.z);

function roadChain(city,line,rev,raw) {
  const legs=rev?(line.legsBack||[...(line.legs||[])].reverse().map(l=>({edge:l.edge,dirSign:-l.dirSign}))):(line.legs||[]);
  let total=0,lastIndex=0;const occurrences=new Map();
  for(let k=0;k<legs.length;k++){
    const l=legs[k],e=city.edges?.[l.edge];if(!e)continue;
    const id=l.edge+':'+l.dirSign,arr=occurrences.get(id)||[];
    arr.push({k,at:total,len:e.length});occurrences.set(id,arr);total+=e.length;
  }
  const along=raw.map(id=>{
    const s=city.stops[id],seq=occurrences.get(s.edge+':'+s.dirSign);
    const p=seq?.find(o=>o.k>=lastIndex);
    if(!p)return NaN; lastIndex=p.k;
    return p.at+Math.min(p.len,Math.max(0,s.s||0));
  });
  const lengths=raw.slice(1).map((id,i)=>along[i+1]-along[i]>0?along[i+1]-along[i]:Math.max(10,dist(city.stops[id],city.stops[raw[i]])*1.15));
  if(line.loop&&raw[0]!==raw.at(-1))lengths.push(total+along[0]-along.at(-1)>0?total+along[0]-along.at(-1):Math.max(10,dist(city.stops[raw.at(-1)],city.stops[raw[0]])*1.15));
  return lengths;
}
function metroTable(id,express) {
  const tab=[];let t=METRO_SERVICE.first*3600;
  // MetroOps starts the airport's express slots half a headway after local slots;
  // these are *planning* slots, not a substitute for physical train calls.
  if(express)t+=headwayAt(t/3600,id)/2;
  for(;t<=METRO_SERVICE.last*3600;t+=headwayAt(t/3600,id))tab.push(t);
  return tab;
}
// Split out to allow callers to yield between batches on a handset, or build once for a worker.
export function* buildFlowNetworkDataSteps(city) {
  const stops=[],services=[],walks=[];
  for(const s of city.stops||[])if(s&&s.lines?.length)stops.push({id:busStopId(s.id),rawId:s.id,name:s.name,x:s.x,z:s.z,mode:'bus',zone:s.zone});
  for(const s of city.metro?.stations||[])stops.push({id:metroStopId(s.id),rawId:s.id,name:s.name,x:s.x,z:s.z,mode:'metro'});
  yield;
  for(const line of city.lines||[]){
    for(const rev of busDirections(line)){
      const raw=rev?line.stopsBack:line.stops;if(!raw||raw.length<2)continue;
      const distances=roadChain(city,line,rev,raw),ids=raw.map(busStopId);
      if(line.loop&&ids.at(-1)!==ids[0])ids.push(ids[0]); // at the end a yard duty ends even for a ring
      const vehicleType=busTypeForLine(line),spec=BUS_TYPES[vehicleType];
      const travelSec=distances.map(d=>Math.max(5,Math.round(1.25*(d/7.6+8))));
      services.push({id:busServiceId(line.id,rev),mode:'bus',line:line.id,name:line.name,dir:rev?-1:1,rev,express:false,
        vehicleType,capacity:spec.maxPassengers,seats:spec.seats,fare:line.fare??2,stops:ids,travelSec,distances,
        loop:!!line.loop,departures:busTimetable(line,rev)});
    }
    if(services.length%16<2)yield;
  }
  for(const l of city.metro?.lines||[])for(const dir of [1,-1])for(const express of (l.id===AIRPORT_LINE?[false,true]:[false])){
    const seq=(l.stations||[]).filter(q=>!express||AIRPORT_FAST_NAMES.includes(city.metro.stations[q.station]?.name));if(dir<0)seq.reverse();
    if(seq.length<2)continue;
    const distances=seq.slice(1).map((q,k)=>Math.abs(q.s-seq[k].s));
    services.push({id:metroServiceId(l.id,dir,express),mode:'metro',line:l.id,name:l.name,dir,express,loop:false,
      capacity:trainSpec(l.maxSpeed).capAW3,seats:METRO_SEATS.reduce((sum,n)=>sum+n,0),fare:2,stops:seq.map(q=>metroStopId(q.station)),distances,
      travelSec:distances.map(d=>Math.max(18,Math.round(d/(express?21:15)+28))),departures:metroTable(l.id,express)});
  }
  const access=platformAccess(city);
  let it=0;
  for(const s of city.stops||[]){
    if(!s)continue;
    if(s.pair>=0&&s.lines?.length){
      const crossing=access.crossing(s.id);if(crossing)walks.push({from:busStopId(s.id),to:busStopId(s.pair),m:crossing.dist,sec:crossing.time,kind:'crosswalk'});
    }
    // Do not infer pedestrian passages from a straight line across a road or water.
    const g=BUS_METRO_GUIDES[s.id],st=g&&city.metro?.stations?.[g[0]],entrance=st?.entrances?.find(e=>e.label===g[1]&&!e.closed);
    if(entrance&&s.lines?.length&&g[0]===s.metro){
      for(const reverse of [false,true])walks.push({from:reverse?metroStopId(g[0]):busStopId(s.id),to:reverse?busStopId(s.id):metroStopId(g[0]),
        m:g[2],sec:g[2]/SPEED+(reverse?55:90),kind:'entrance',label:g[1]});
    }
    if(++it%64===0)yield;
  }
  // Additional stops can be within one walk of the same intersection but not the
  // same platform. These links are collision-sampled in the actual pedestrian world.
  // Never reuse links when testing a different seed or a moved platform.
  if(city.seed===FLOW_WALKS.seed){
    const valid=new Set();for(const [id,x,z,edge] of FLOW_WALKS.anchors){
      const s=city.stops[id];if(s?.edge===edge&&s.lines?.length&&Math.round(s.x*10)===x&&Math.round(s.z*10)===z)valid.add(id);
    }
    for(const [a,b,m,delay] of FLOW_WALKS.bus)if(valid.has(a)&&valid.has(b))for(const [p,q] of [[a,b],[b,a]])walks.push({
      from:busStopId(p),to:busStopId(q),m,sec:m/SPEED+delay,kind:'sidewalk'});
    for(const [a,b,m,delay,label] of FLOW_WALKS.metro)if(valid.has(a)&&city.metro?.stations[b]?.entrances?.some(e=>e.label===label&&!e.closed)){
      walks.push({from:busStopId(a),to:metroStopId(b),m,sec:m/SPEED+delay+90,kind:'entrance',label});
      walks.push({from:metroStopId(b),to:busStopId(a),m,sec:m/SPEED+delay+55,kind:'entrance',label});
    }
  }
  // The outdoor airport feeder link is a measured, paved public path, not
  // a new paid-area interchange. Match the currently open entrance.
  const air=city.airport?.brtMetroTransfer, sta=air&&city.metro?.stations[air.stationId];
  if(sta?.entrances.some(e=>e.label===air.entrance&&!e.closed))for(const p of air.routes){
    if(!city.stops[p.stopId]?.airportTransferPlatform)continue;
    const stop=busStopId(p.stopId), metro=metroStopId(sta.id), delay=p.crossings.length*12;
    walks.push({from:stop,to:metro,m:p.length,sec:p.length/SPEED+90+delay,kind:'entrance',label:air.entrance});
    walks.push({from:metro,to:stop,m:p.length,sec:p.length/SPEED+55+delay,kind:'entrance',label:air.entrance});
  }
  const outside=city.metro?.airportTransfer;
  if(outside){for(const [a,b] of [[outside.from,outside.to],[outside.to,outside.from]])walks.push({
    from:metroStopId(a.sid),to:metroStopId(b.sid),m:outside.metres,sec:145+outside.metres/SPEED,kind:'outside',label:a.label+' / '+b.label});}
  return {stops,services,walks};
}
export function buildFlowNetworkData(city){const g=buildFlowNetworkDataSteps(city);let v;do{v=g.next()}while(!v.done);return v.value}
export function createFlowNetwork(city){return hydrateFlowNetwork(buildFlowNetworkData(city))}

