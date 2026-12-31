import { SHORT_EXTENSION_DEPOTS } from './baked/short_extension_depots.js';
import {EXTRA_DUTIES} from './baked/duty_supplement.js';
// A depot belongs to a complete duty, not to the first stop alone. For a
// direct pair, "last" is the return platform of the *second* public trip.
import { retainedDutyOrigin } from './stop_zones.js';
import { busDeadheadGeometry } from './bus_deadhead.js';
import { DEPOT_ROADS } from './baked/depot_roads.js';

const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const pose=a=>[a.edge,a.dirSign,Math.round(a.s*100)].join(':');
export const siteStamp=d=>d.id+':'+pose(d.gate);
export function dutyEnds(city,first,last) {
  const a=retainedDutyOrigin(city,first.start,first.line.id), b=last.line.loop?last.start:last.end;
  return {a,b,key:pose(a)+'>'+pose(b)};
}

// Small search radius at each end plus midpoint yards for duties which do
// not return in service. The actual ranking is by legal road traversal,
// not this geometric shortlist. The default city's list is baked offline.
export function shortlist(depots,a,b) {
  const at=q=>depots.map((d,i)=>[i,dist(q,d.gate)]).sort((x,y)=>x[1]-y[1]||x[0]-y[0]).map(v=>v[0]);
  const ids=new Set([...at(a).slice(0,7),...at(b).slice(0,7)]);
  if (dist(a,b)>2400) {
    for (const t of [.35,.65]) for (const id of at({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t}).slice(0,3)) ids.add(id);
  }
  // Include physical overflow facilities for dense central terminals.
  for (const q of [a,b]) for (const i of at(q).filter(i=>depots[i].bays.length>=180).slice(0,3)) ids.add(i);
  return ids;
}
export function rateDuty(index,out,back) {
  // Penalise the longest movement too: simply sending every one-way bus
  // from a garage across the city only moves the problem to the pull-out.
  const a=out.seconds, b=back.seconds;
  const worst=Math.max(a,b);
  const cost=.32*a+.55*b+.13*worst+Math.max(0,b-440)*.4+Math.max(0,a-750)*.3+Math.max(0,worst-1000)*1.4;
  return [index,a,b,Math.round(cost)];
}
export function depotOptions(city,depots) {
  const supplemental=!city.recordDutyRoad && depots.length===EXTRA_DUTIES.sites.length && depots.every((d,i)=>d.gate && siteStamp(d)===EXTRA_DUTIES.sites[i]);
  const rows=new Map(), active=depots.length===DEPOT_ROADS.sites.length &&
    depots.every((d,i)=>d.gate && siteStamp(d)===DEPOT_ROADS.sites[i]);
  const extensions=depots.length===SHORT_EXTENSION_DEPOTS.sites.length && depots.every((d,i)=>d.gate && siteStamp(d)===SHORT_EXTENSION_DEPOTS.sites[i]);
  const road=(a,b)=>{
    const g=busDeadheadGeometry(city,a,b);
    return g && {seconds:Math.max(20,Math.ceil(g.length/7.1+30))};
  };
  return (p,last,exhaustive=false)=>{
    const {a,b,key:k}=dutyEnds(city,p,last), key=k+(exhaustive?":all":"");
    if (rows.has(key)) return rows.get(key);
    let data=active ? DEPOT_ROADS.courses[key] : supplemental && EXTRA_DUTIES.courses[key];
    if(!data && extensions && !exhaustive)data=SHORT_EXTENSION_DEPOTS.courses[k];
    // A custom city, changed stop position or new yard must not reuse stale
    // arclengths. Never turn a missing connection into a straight-line run.
    if (!data) {
      data=[];
      for (const i of exhaustive?depots.keys():shortlist(depots,a,b)) {
        const gate=depots[i].gate, out=road(gate,a), back=road(b,gate);
        if (out && back) data.push(rateDuty(i,out,back));
      }
      data.sort((u,v)=>u[3]-v[3]||u[0]-v[0]);
      city.recordDutyRoad?.(key,data);
    }
    const values=data.map(([i,out,back,score])=>({depot:depots[i],out,back,score}));
    rows.set(key,values);
    return values;
  };
}
