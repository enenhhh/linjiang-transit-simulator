// Approximate elapsed simulation seconds, not timetable-clock units. A trial
// bus still drives the real road under normal signals, traffic and yard locks.
// Use the legs of Traffic._makeRouteGeo, not a crow-flight route or stop count.
export function roadSeconds(city, road, bus, signals, queues, weather) {
  if (!road || !Number.isFinite(road.length)) return Infinity;
  if (road.length<=0) return 0;
  const pace=(bus?.speedFactor??.91)*(weather==='rain' ? .88 : weather==='fog' ? .82 : 1);
  const top=bus?.maxSpeed || 18, turn=bus?.turnV || 5.5;
  // Delay of ramping to/from a lower speed under a finite acceleration cap.
  const ramp=.5/(bus?.P?.a||1.22)+.5/(bus?.stopDecel||1.3);
  const speed=edge=>Math.min(top, (city.edges[edge]?.speedLimit || 40)*pace/3.6);
  const start=road.pts[0], v0=speed(start.edge);
  let edge=start.edge, dir=start.dirSign, last=0, seconds=0;
  const segment=end=>{
    const v=speed(edge);
    seconds+=Math.max(0,end-last)/v;
    if (queues && end>last) seconds+=queues.get(edge*2+Number(dir<0)) || 0;
    return v;
  };
  for (const l of road.lines) {
    const v=segment(l.s), bend=l.tt!=='straight';
    const crossV=bend?Math.min(v,turn):v;
    const signal=signals?.nodes?.get(l.node), group=signal?.groups.get(l.edge);
    if (group) {
      // A random arrival waits for red with probability R/C, then on
      // average waits half a red. Add a restart only on those arrivals.
      const green=group==='A'?signal.gA:signal.gB, cycle=signal.cycle;
      const red=cycle-green;
      seconds+=(red/cycle)*(red/2+crossV*ramp+1);
    } else if (!signals && city.nodes[l.node]?.signal) seconds+=17;
    if (bend) seconds+=ramp*(v-crossV)**2/v+(l.tt==='uturn'?4:l.tt==='left'?2:1);
    seconds+=Math.max(0,l.sExit-l.s)/crossV;
    last=l.sExit; edge=l.edgeOut; dir=l.dirOut;
  }
  const v1=segment(road.length);
  return seconds+Math.min((v0+v1)*.5*ramp, Math.sqrt(road.length*ramp));
}

// Gate → apron → spine → reverse in. Match _opsAdvance's final 25 m
// at 1.65 m/s, its 3.60 m/s aisle cap and two stationary starts.
export function yardSeconds(length) {
  return Math.max(0,length-25)/3.6 + Math.min(length,25)/1.65 + 3.3;
}

function ingressTime(depot,bay) {
  const path=bay?.ingress;
  if (!path || path.length<2 || path[0]!==depot.gate || Math.hypot(path.at(-1).x-bay.x,path.at(-1).z-bay.z)>.05) return Infinity;
  let length=0;
  for(let i=1;i<path.length;i++) length+=Math.hypot(path[i].x-path[i-1].x,path[i].z-path[i-1].z);
  return yardSeconds(length);
}

// A trial vehicle uses the signed visitor stall. An apparently empty stall
// belonging to a scheduled vehicle must remain available for its own return.
export function rideBerth(traffic,bus,depot) {
  const used=new Set();
  for (const other of traffic.buses) {
    if (other===bus || other.opsTrip?.depot!==depot) continue;
    const stall=other._yard?.bay || other._yardParkedBay || other.opsTrip.guestBay;
    if (stall) used.add(stall.index);
  }
  const outdoor=traffic._ops.outdoor.get(depot.id);
  for (const row of outdoor?.values() || []) if (!bus._assignedFleetVehicle || row.vehicle!==bus._assignedFleetVehicle) used.add(row.bayIndex);
  // The last strip is a working aisle, not another row of occupied
  // stalls. Allow enough room at the end wall for a long reverse turn.
  const fits=bay=>!used.has(bay.index) && (bay.row==null || bay.row<4+(depot.extraRows||0))
    && (bus.len<=12.1 || bay.col==null || bay.col>=3-(depot.extraCols||0));
  const guest=depot.bays?.[depot.guestBayIndex];
  if (guest && fits(guest) && Number.isFinite(ingressTime(depot,guest))) return guest;
  // Older layouts and simultaneous visits: prefer another unreserved marked
  // bay (or this spare's own berth) to the dispatch shed.
  let best=Infinity, chosen=null;
  for (const bay of depot.bays || []) {
    if (!fits(bay)) continue;
    const t=ingressTime(depot,bay);
    if (t<best) { best=t; chosen=bay; }
  }
  return chosen || (!used.has(-1) && Number.isFinite(ingressTime(depot,depot.storage)) ? depot.storage : null);
}

function queueDelays(t,b) {
  const delays=new Map();
  // Only actual local queues on a matching carriageway. Do not penalize a
  // return for a bus waiting in its parking space or a queue across a median.
  for (const group of [t.cars,t.buses]) for (const a of group) {
    if (a===b || a.v>=3 || a._yard || a._yardParkedBay) continue;
    const edge=a.e?.id??a.roadEdge, dir=a.dir??a.roadDir;
    if (edge==null || !dir) continue;
    const key=edge*2+Number(dir<0), lanes=t.city.edges[edge]?.lanes || 1;
    delays.set(key,Math.min(40,(delays.get(key)||0)+(a.len>7?5:2.5)/lanes));
  }
  return delays;
}

// Trial only. Re-evaluate when the rider stays aboard, using the actual stop
// pose and legal directional road. Do not consult or mutate the reserve
// vehicle's previous duty, assigned garage or timetable. Straight distance
// is only a lower bound, never used as a driving distance.
export function chooseRideReturn(t,b,from) {
  const queues=queueDelays(t,b);
  const ordered=t._ops.depots.map(depot=>({depot,
    floor:Math.hypot(depot.gate.x-b.x,depot.gate.z-b.z)/(b.maxSpeed || 18)}))
    .sort((a,c)=>a.floor-c.floor);
  let best, fallback;
  for (const {depot,floor} of ordered) {
    if (best && floor>=best.total) break;
    const bay=rideBerth(t,b,depot);
    if (!bay || (bay.index<0 && best)) continue;
    const yard=ingressTime(depot,bay);
    if (best && floor+yard>=best.total) continue;
    const road=t._opsRoad(from,depot.gate);
    if (!road) continue;
    const travel=roadSeconds(t.city,road,b,t.signals,queues,t._weather);
    // A busy aisle can clear while we are still on the road.
    let clear=0;
    for (const v of t.buses) {
      const pass=v._yard;
      if (v===b || !pass || v.opsTrip?.depot!==depot) continue;
      if (pass.returning) clear+=yardSeconds(pass.length-pass.s);
      else if (pass.owns) clear+=(pass.length-pass.s)/3.6+3;
    }
    const total=Math.max(travel,clear)+yard+1.8;
    const candidate={depot,road,bay,total};
    if (bay.index<0) { if (!fallback || total<fallback.total) fallback=candidate; }
    else if (!best || total<best.total) best=candidate;
  }
  return best || fallback;
}
