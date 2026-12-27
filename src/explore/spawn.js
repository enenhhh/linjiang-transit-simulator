import { visitSpawn } from './visit_sites.js';
// 地图只提交“想去哪里”，不提交海拔、朝向或已校验标记。预览、确认、进入游戏共用这套判定。
import { edgeSample } from '../road_vehicle.js';
import { hallSpawn } from '../hub_layout.js';
import { clamp, fromLocal } from './util.js';
import { towerHeading } from '../metro/lift.js';
import { getMetroLayout } from '../metro/layout.js';
import { stationLabel } from '../metro/service.js';
import { depotReservesAt, depotDrivewayAt } from '../bus_depot_layout.js';

export const MAX_SPAWN_SNAP = 120;
const dist = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const onMap = ({bounds:b}, {x,z}) => Number.isFinite(x) && Number.isFinite(z) &&
  x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
const street = e => e && !e.closed && !e.outer && !e.removed && !e.gradeSep && !e.elevated &&
  !e.ramp && !e.bridge && !e.roundaboutRole && e.cls !== 'expressway' && e.cls !== 'highway';

function unobstructed(wq, {x,z}) {
  const city = wq.city, depots = city.busDepots || [];
  if (!onMap(city,{x,z}) || wq.inWater(x,z,1) || wq.inLandmark(x,z,.7) ||
      wq.pushOutLots(x,z,.7).hit || wq.pushOutMetro(x,z,.7).hit || wq.metroEntryAt(x,z) ||
      depotReservesAt(depots,x,z,1) || depotDrivewayAt(depots,x,z,1)) return false;
  return true;
}
function clear(wq, {x,z}) {
  const city=wq.city; if (!unobstructed(wq,{x,z})) return null;
  const s = wq.surface(x,z,0);
  // 不把高架投影、立交、路口转角中央、水面、车场口当作可落脚的人行道。
  if ((s.kind !== 'ground' && (s.kind !== 'walk' || !street(s.e))) ||
      Math.abs(s.y) > .4 || city.carriageDist(x,z) < .85) return null;
  return s;
}

// 用步行角色同一碰撞半径检测整段通路；地铁口还必须能触发同一座车站的同一个口。
function reachable(wq, start, end, stationId, exitIndex) {
  const n = Math.ceil(dist(start,end) / (stationId == null ? .45 : .12));
  let p = start;
  for (let i=1; i<=n; i++) {
    const x = start.x+(end.x-start.x)*i/n, z = start.z+(end.z-start.z)*i/n;
    p = wq.moveCircle(p.x,p.z,x,z,.32,0);
    if (p.blocked || !['walk','ground'].includes(wq.surface(x,z,0).kind)) return false;
    const trigger = wq.metroEntryAt(x,z);
    if (trigger) return trigger.station.id === stationId && trigger.idx === exitIndex;
  }
  return stationId == null;
}

function atEntrance(wq, station, i) {
  const e = station.entrances[i];
  if (!e || e.closed) return null;
  const E = getMetroLayout(wq.city).stationLayout(station.id)?.entrances?.[i];
  if (!E || E.closed) return null;
  const h = e.stair ? towerHeading(e,station) : e.h + Math.PI;
  for (const d of [8,7,9,6.4,10]) {
    const p = fromLocal(e.x,e.z,h,-d,0), s = clear(wq,p);
    if (!s || !reachable(wq,p,e,station.id,i)) continue;
    return { ...p, y:s.y, h, kind:'metro', stationId:station.id, exitIndex:i,
      name:stationLabel(station.name)+' · '+e.label, detail:station.lines.join('/')+' 号线 · 正对地铁口' };
  }
  return null;
}
function sidewalk(wq,p,h) {
  const s = clear(wq,p);
  if (s?.kind !== 'walk') return null;
  const heading = h ?? Math.atan2(s.e.dir.x,s.e.dir.z);
  if (![1,-1].some(sign => reachable(wq,p,fromLocal(p.x,p.z,heading,sign*2.5,0)))) return null;
  return {...p, y:s.y, h:heading, kind:'walk', name:(s.e.name || '街边')+' · 人行道'};
}
// The selectable point must be inside a real, reserved ground-level platform
// with an existing public walk leg. A projected deck above it is not a lane at
// the passenger's feet; ordinary streets, outer roads and motorways keep the
// original byStreet/clear rules unchanged.
function byAirportPlatform(wq,st) {
  const c=wq.city,h=c.airport?.hub,e=c.edges[st.edge];
  if (!st.airportTransferPlatform || !st.brt || !h?.busIds?.includes(st.id) ||
      !e || e.closed || e.removed || e.gradeSep || e.elevated || e.ramp ||
      e.bridge || e.roundaboutRole || e.cls==='expressway' || e.cls==='highway') return null;
  const path=h.access?.find(l=>l.stopId===st.id)?.points;
  if (!path?.length || dist(path[0],st)>.35) return null;
  // The BRT model's 34m slab is open on its centreline, clear of the
  // roadside glass at -1.55m, rear glass at +2.26m and the end gatehouses.
  for (const shift of [-3,3,-6,6]) {
    const p=fromLocal(st.x,st.z,st.h,shift,0), surf=wq.surface(p.x,p.z,0);
    if (!['ground','walk'].includes(surf.kind) || Math.abs(surf.y)>.4 ||
        !unobstructed(wq,p) || wq.moveCircle(p.x,p.z,p.x,p.z,.4,surf.y).blocked) continue;
    let clearOfTraffic=true;
    for (const rd of c.edgesNear(p.x,p.z,48)) {
      if(rd.removed)continue;
      const A=c.nodes[rd.a], B=c.nodes[rd.b], dx=B.x-A.x,dz=B.z-A.z;
      const t=clamp(((p.x-A.x)*dx+(p.z-A.z)*dz)/(dx*dx+dz*dz||1),0,1);
      const x=A.x+t*dx,z=A.z+t*dz;
      if(Math.hypot(p.x-x,p.z-z)>=c.edgeHalfWidth(rd)+.85)continue;
      const deck=edgeSample(c,rd,t);
      // Same physical layer: preserve the .85m road-edge guard. Only ignore
      // a separate overhead deck with room for the 1.25m beam + a standing rider.
      if (deck.y-1.25<surf.y+1.8+.3){clearOfTraffic=false;break;}
    }
    if(clearOfTraffic && reachable(wq,p,path[0])) return {...p,y:surf.y,
      h:st.h-Math.PI/2, kind:'bus', stopId:st.id, name:st.name,
      detail:'公交站 · 距站牌 '+Math.round(dist(p,st))+' 米'};
  }
  return null;
}
function byStop(wq,st) {
  if (!st?.lines?.length) return null;
  if (st.airportTransferPlatform) return byAirportPlatform(wq,st);
  if (!street(wq.city.edges[st.edge])) return null;
  for (const shift of [-3,3,-6,6,-9,9]) for (const side of [.8,0,1.8,-.6]) {
    const pt = fromLocal(st.x,st.z,st.h,shift,side), found = sidewalk(wq,pt,st.h);
    if (!found || !reachable(wq,pt,fromLocal(st.x,st.z,st.h,0,side))) continue;
    return { ...found, kind:'bus', stopId:st.id, h:st.h-Math.PI/2, name:st.name,
      detail:'公交站 · 距站牌 '+Math.round(dist(pt,st))+' 米' };
  }
  return null;
}
function byStreet(wq, target, yard) {
  const city = wq.city, candidates = [];
  if (!yard) {
    const ent = wq.nearestMetroEntrance(target.x,target.z,12);
    if (ent) {
      const door = atEntrance(wq,ent.station,ent.idx);
      if (door) return {...door, distance:dist(door,target)};
    }
    const here = sidewalk(wq,target);
    if (here) return {...here, distance:0, detail:'所选位置可步行'};
  }
  for (const e of city.edgesNear(target.x,target.z,MAX_SPAWN_SNAP+30)) {
    if (!street(e) || e._sw < 1.8) continue;
    const a = city.nodes[e.a], b = city.nodes[e.b];
    const min = city.nodeRadius(a)+2, max = e.length-city.nodeRadius(b)-2;
    const h = Math.atan2(e.dir.x,e.dir.z);
    const t = (target.x-a.x)*e.dir.x+(target.z-a.z)*e.dir.z;
    if (max < min || t < min-MAX_SPAWN_SNAP || t > max+MAX_SPAWN_SNAP) continue;
    for (const sign of [-1,1]) {
      const projection = fromLocal(a.x,a.z,h,clamp(t,min,max),sign*(e._hw+Math.min(2.3,e._sw*.5)));
      if (dist(target,projection)>MAX_SPAWN_SNAP) continue;
      for (const delta of [0,-5,5,-14,14,-28,28]) {
        if (clamp(t,min,max)+delta<min || clamp(t,min,max)+delta>max) continue;
        const p = fromLocal(projection.x,projection.z,h,delta,0), d = dist(target,p);
        if (d<=MAX_SPAWN_SNAP) candidates.push({p,d,h});
      }
    }
  }
  candidates.sort((a,b)=>a.d-b.d);
  const open = !yard && clear(wq,target)?.kind === 'ground';
  for (const {p,d,h} of candidates) {
    const walk = sidewalk(wq,p,h);
    if (!walk) continue;
    if (yard) return {...walk, name:yard.name, distance:d, h:Math.atan2(yard.x-p.x,yard.z-p.z),
      detail:'场外人行道 · 距场站口 '+Math.round(d)+' 米'};
    if (open && d<=42 && reachable(wq,target,p))
      return {...target, y:0, h:Math.atan2(p.x-target.x,p.z-target.z), kind:'ground',
        distance:0, name:'街区空地', detail:'所选位置可步行 · 距人行道 '+Math.round(d)+' 米'};
    return {...walk,distance:d,detail:'已就近调整 '+Math.ceil(d)+' 米'};
  }
  return null;
}

export function resolveSpawn(wq, request) {
  if (!request || typeof request !== 'object') return null;
  const city = wq.city;
  if ('estate' in request) {
    const place = city.skyline?.places.find(p=>p.estate && p.id===request.estate), access=place && clear(wq,place);
    return access ? {x:place.x,z:place.z,h:place.h,y:access.y,name:place.name,kind:'estate',detail:place.kind} : null;
  }
  if ('visit' in request) return visitSpawn(wq,request.visit);
  if ('hall' in request) return hallSpawn(wq,request.hall);
  if ('stationId' in request) {
    const id = request.stationId;
    const station = Number.isInteger(id) && city.metro?.stations[id];
    if (!station || station.id !== id) return null;
    if ('exitIndex' in request) return Number.isInteger(request.exitIndex) ? atEntrance(wq,station,request.exitIndex) : null;
    const exits = station.entrances.map((e,i)=>({i,d:dist(e,station)})).sort((a,b)=>a.d-b.d);
    for (const {i} of exits) { const result = atEntrance(wq,station,i); if (result) return result; }
    return null;
  }
  if ('stopId' in request) return Number.isInteger(request.stopId) ? byStop(wq,city.stops[request.stopId]) : null;
  if ('depotId' in request) {
    const yard = city.busDepots?.find(d=>d.id===request.depotId);
    if (yard?.boarding) {
      const p=yard.boarding.wait, solid=wq.moveCircle(p.x,p.z,p.x,p.z,.32,p.y);
      if (!solid.blocked && !wq.inWater(p.x,p.z,1) && wq.city.carriageDist(p.x,p.z)>.8)
        return {...p,y:wq.groundY(p.x,p.z,p.y),kind:'depot',depotId:yard.id,name:yard.name+' · 场站候车区',detail:'提前上车 · 途中不停站'};
    }
    return yard ? byStreet(wq,yard.gate,yard) : null;
  }
  const target = {x:request.x,z:request.z};
  return onMap(city,target) ? byStreet(wq,target) : null;
}

// 一次性移交已建立的静态空间索引。调试/外部参数不能替换 WorldQuery；进入实景仍会重验落点。
const ready = new WeakMap();
export function prepareSpawn(request,wq) {
  const ticket = Object.freeze({...request});
  ready.set(ticket,wq);
  return ticket;
}
export function takeSpawnQuery(request,city) {
  const q = ready.get(request);
  ready.delete(request);
  return q?.city === city ? q : null;
}
