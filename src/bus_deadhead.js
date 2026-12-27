// Deadhead paths run in the legal direction of the departing/arriving kerb,
// using the same per-lane turn curves as the full scheduled route.
import { roadSearch } from './road_search.js';
const searchers = new WeakMap();
const epAt = (city, p, s) => {
  const e=city.edges[p.edge], lane=e.lanes-1;
  return { ...city.laneCenter(e,p.dirSign,lane,s),edge:e.id,dirSign:p.dirSign,lane };
};
const quality = edge => edge.cls==='arterial' ? 1 : edge.cls==='secondary' ? 1.08 : 1.6;
const permitted = e => e && !e.closed && !e.busForbidden && !e.gradeSep &&
  !['highway','expressway'].includes(e.cls) && (e.heightLimit ?? Infinity)>=4.5;

export function busDeadheadGeometry(city, from, to) {
  if (!from || !to) return null;
  const a=city.edges[from.edge], b=city.edges[to.edge];
  // Existing passenger terminals can be on a grade-separated road. Its
  // already-authorized endpoint segment is allowed but no shortcut ramps.
  if (!a || !b || !city.canTraverse(a,from.dirSign) || !city.canTraverse(b,to.dirSign)) return null;
  if (a===b && from.dirSign===to.dirSign && to.s>=from.s) {
    const points=[{ ...epAt(city,from,from.s),s:0 },{ ...epAt(city,to,to.s),s:to.s-from.s }];
    return { points,stopAt:[],length:to.s-from.s };
  }
  const start=from.dirSign>0?a.b:a.a, end=to.dirSign>0?b.a:b.b;
  let search=searchers.get(city);
  if (!search) searchers.set(city,search=roadSearch(city.nodes,city.edges));
  const target=city.nodes[end];
  const h=id=>Math.hypot(city.nodes[id].x-target.x,city.nodes[id].z-target.z);
  const ok= (current,e,d,id,prev) => {
    const next=d>0?e.b:e.a, before=prev<0?a:city.edges[prev];
    if (!permitted(e) || !city.canTraverse(e,d) || !city.canTurn(id,before,e)) return Infinity;
    if (next===end && !city.canTurn(end,e,b)) return Infinity;
    return current+e.length*quality(e);
  };
  let body = start===end ? (city.canTurn(start,a,b) ? [] : null) : search(start,end,h,ok);
  // Opposite platforms of a narrow street normally need the next block,
  // not a hairpin in a two-lane junction. Find a legal local circulation
  // path with distinct ingress and egress edges before using that hairpin.
  const needsLoop=start===end && !body;
  const narrowUTurn=body?.length===0 && a===b && from.dirSign!==to.dirSign &&
      a.lanes<3 && (a.median||0)<5 && city.nodes[start].edges.length>2;
  if (needsLoop || narrowUTurn) {
    let safest=null, best=Infinity;
    for (const eid of city.nodes[start].edges) {
      const e=city.edges[eid];
      if (e===a || !permitted(e) || !city.canTurn(start,a,e)) continue;
      const dirSign=e.a===start?1:-1, n=dirSign>0?e.b:e.a;
      if (!city.canTraverse(e,dirSign)) continue;
      const rest=search(n,end,h,(c,z,dir,node,prev)=>{
        if (prev<0 && (z===e || !city.canTurn(node,e,z))) return Infinity;
        if (node===start && z===a) return Infinity;
        return ok(c,z,dir,node,prev<0?e.id:prev);
      });
      if (!rest?.length) continue;
      const d=e.length+rest.reduce((m,l)=>m+city.edges[l.edge].length,0);
      if (d<best && (needsLoop || d<1900)) { best=d; safest=[{edge:e.id,dirSign},...rest]; }
    }
    if (safest) body=safest;
  }
  // If a gate has a direct topological connection only via the surface
  // expressway network, try the city's full legal graph rather than jump.
  // Generic pathfinding returns [] when the node IDs match, even if this
  // particular inbound→outbound movement is forbidden. Do not mistake
  // that empty result for a valid U-turn.
  if (!body && start!==end) body=city.findPath(start,end,{highway:1.8,expressway:1.7,arterial:1,secondary:1.1,branch:1.4},{first:a,last:b});
  if (!body) return null;
  const legs=[{edge:a.id,dirSign:from.dirSign},...body,{edge:b.id,dirSign:to.dirSign}];
  const raw=city.routeGeometry({ legs,stops:[],loop:false });
  const pts=raw.points;
  const lo=Math.max(0,from.s), hi=Math.max(lo,raw.length-city.usableLength(b)+to.s);
  const points=[{ ...epAt(city,from,from.s),s:0 }, ...pts.filter(p=>p.s>lo+.05&&p.s<hi-.05)
    .map(p=>({...p,s:p.s-lo})),{ ...epAt(city,to,to.s),s:hi-lo }];
  return { points,stopAt:[],length:hi-lo };
}
