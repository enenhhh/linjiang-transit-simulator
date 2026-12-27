// Player-only connectors. Scheduled AI trips keep their own allocation and control.
import { busDeadheadGeometry } from './bus_deadhead.js';
import { hasBusReverse } from './bus_directions.js';
import { rideBerth } from './ride_return.js';
import { yardPathLength } from './bus_depot_ops.js';
import { zoneOrigin } from './stop_zones.js';

const dist = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
export function driveAnchor(city, lane) {
  const {edge, dirSign} = lane, e=city.edges[edge];
  const s=Math.max(0, Math.min(city.usableLength(e),lane.s));
  return {...city.laneCenter(e,dirSign,e.lanes-1,s),edge,dirSign,s};
}

function connect(road, yard, outbound) {
  const points=[];
  const append = p => {
    const a=points.at(-1), d=a?dist(a,p):0;
    if (a && d<.005) {
      Object.assign(a,p,{s:a.s});
      return;
    }
    points.push({...p,s:(a?.s||0)+d});
  };
  const mapped = yard.map((p,i)=> {
    const q=yard[i+1], r=yard[i-1];
    return {...p, h:p.h ?? (q?Math.atan2(q.x-p.x,q.z-p.z):r?Math.atan2(p.x-r.x,p.z-r.z):0)};
  });
  const parts=outbound?[mapped,road.points]:[road.points,mapped];
  for (const section of parts) for (const p of section) append(p);
  return {points,length:points.at(-1).s,stopAt:[]};
}

export function playerYardRoute(city, traffic, from, length, outward=false) {
  if (!traffic?._ops?.depots?.length || !from) return null;
  const available = traffic._ops.depots;
  const ordered=available.map(depot=>({depot, lower:dist(depot.gate,from)})).sort((a,b)=>a.lower-b.lower);
  let best=null;
  for (const {depot,lower} of ordered) {
    if (best && lower>best.cost) break;
    const bay=rideBerth(traffic,{len:length},depot);
    if (!bay || bay.index<0) continue; // choose a marked outdoor parking position
    const yard=outward?[bay,...bay.exit]:bay.ingress;
    const road=outward?busDeadheadGeometry(city,depot.gate,from):busDeadheadGeometry(city,from,depot.gate);
    if (!road) continue;
    const cost=road.length+yardPathLength(yard);
    if (!best || cost<best.cost) best={depot,bay,cost,geo:connect(road,yard,outward),target:outward?from:bay};
  }
  return best;
}

export function firstBusPlatform(city,line,rev) {
  const id=(rev?line.stopsBack:line.stops)?.[0], stop=city.stops[id];
  return stop && {...stop,...driveAnchor(city,zoneOrigin(city,stop,line.id))};
}

export function continuation(city,line,rev,from,completed) {
  if (completed>=2 || !hasBusReverse(line)) return null;
  const nextRev=!rev, target=firstBusPlatform(city,line,nextRev), geo=busDeadheadGeometry(city,from,target);
  return geo && {rev:nextRev,geo,target};
}

export function reachedDriveTarget(p,target,dirTolerance,radius) {
  return dist(p,target)<=radius && Math.abs((p.y||0)-(target.y||0))<1.2 &&
    Math.cos(p.h-target.h)>dirTolerance && Math.abs(p.speed)<.5;
}
