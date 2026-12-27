// Shared physical boarding point and presentation for the outbound yard lane.
// The platform is not a road-network stop and must never enter public ETAs.
import { yardPathLength, yardPathPose } from './bus_depot_ops.js';
import { busClock } from './bus_pis.js';

export function depotTripLabel(trip) {
  const time = trip?.departure;
  return Number.isFinite(time) ? busClock(((time%86400)+86400)%86400/3600)+'开' : '待发';
}

export function depotDisplay(line, trip, boarding = false) {
  return { lineName:line?.name || '公交', origin:boarding?'场站上车':'非运营', destination:depotTripLabel(trip), depotDeparture:true };
}

export function boardingYardProgress(depot, yard, length) {
  const spot = depot.boarding;
  if (!spot || yard.returning || length>12.3) return null;
  const i=yard.points.indexOf(depot.entry);
  if (i<1) return null;
  const a=yard.points[i-1], b=depot.entry;
  const dx=b.x-a.x,dz=b.z-a.z,D=Math.hypot(dx,dz);
  if (D<5 || Math.cos(Math.atan2(dx,dz)-spot.h)<.995) return null;
  const advance=((spot.x-a.x)*dx+(spot.z-a.z)*dz)/D;
  if (advance<2 || advance>D-2) return null;
  const s=yardPathLength(yard.points.slice(0,i))+advance;
  // Entire boarding position is inside the gate and before the merge yield.
  if (s>yard.access.stop-.55 || Math.hypot(spot.x-yardPathPose(yard.points,s).x,spot.z-yardPathPose(yard.points,s).z)>.08) return null;
  return s;
}

export function atDepotPlatform(spot, p, allowApproach=false) {
  if (!spot || Math.abs((p.y||0)-(spot.y||0))>1.2) return false;
  const dx=p.x-spot.x, dz=p.z-spot.z;
  const along=dx*Math.sin(spot.h)+dz*Math.cos(spot.h);
  const across=dz*Math.sin(spot.h)-dx*Math.cos(spot.h);
  return along>=-4.3 && along<=10.5 && across>=(allowApproach?1.15:2) && across<7.7;
}
