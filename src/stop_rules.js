// 玩家与 AI 共用的公交站服务规则（纯逻辑）。
// wantStop 表示本车有人要在该站下车，或有人已按该站下车铃。
export function shouldStopAtStop({ waiting = 0, wantStop = false, count = 0, capacity = Infinity } = {}) {
  if (wantStop) return true;
  // 只有确实设置了容量时才按满员处理，保留未提供容量时的旧规则。
  const full = Number.isFinite(capacity) && count >= capacity;
  return waiting > 0 && !full;
}

export function canSkipStop(stats) {
  return !shouldStopAtStop(stats);
}

// How much road is needed before a newly requested stop can be accepted?
// Use current grip, ordinary braking, reaction/jerk and actual lateral return;
// no demand decision or speed preview may bypass the independent road guards.
function stopRoom(bus, v) {
  const brake=Math.min(1.65,Math.max(.5,bus.stopDecel||1.2))*Math.max(.1,bus._adhesion||1);
  const lateral=Math.max(0,Math.abs(bus.laneOffset||0)-.35)/.29;
  const reserve=v*(.43+Math.max(0,bus.acc||0)/Math.max(.5,bus.P?.jDn||2)*.66)+.13;
  return Math.max(lateral+3,3+reserve+v*v/(2*brake));
}
export function emptyStopDecisionDistance(bus, desired=bus.v) {
  const speed=Math.max(bus.v,desired);
  return Math.max(120,stopRoom(bus,speed)+speed*1.35+10);
}
export function canReconsiderEmptyStop(bus, distance) {
  const v=bus.v, aligned=Math.abs(bus.laneOffset||0)<=.35;
  if (!(distance>=0 && v>=0)) return false;
  return distance>=stopRoom(bus,v) || (distance<=6 && v<.12 && aligned);
}
// Already at a legal low-speed berth is still a service opportunity. The
// actual berth geometry/availability is checked by the normal arrival branch.
export function canAcceptEmptyStop(bus, distance) {
  return canReconsiderEmptyStop(bus,distance) ||
    (distance>=-6 && distance<0 && bus.v<.12 && Math.abs(bus.laneOffset||0)<=.35);
}
// Read the true land-use map at the station, not the name/type of the route.
// Quiet land outside the built-up area requires no gratuitous speed limit;
// town centers, developed suburbs, schools and interchanges use the city rule.
export function lowDensityBusStop(city, stop) {
  if (!stop) return false;
  const edge=city.edges?.[stop.edge], area=city.districtOf?.(stop.x,stop.z);
  if (stop.brt||stop.metro!=null||stop.terminalHub!=null||
      ['station','school','hospital','mall','cbd'].includes(stop.zone)) return false;
  return area
    ? !area.main && !!area.suburb && (!!area.rural || Number.isFinite(area.density)&&area.density<=.45)
    : !!edge?.outer;
}
export function emptyStopSpeed(city,stop,desired,distance) {
  if (!(distance>=-6 && distance<=100) || !stop || lowDensityBusStop(city,stop)) return Infinity;
  const posted=city.edges?.[stop.edge]?.speedLimit/3.6;
  const normal=Math.min(desired,Number.isFinite(posted)?posted:desired);
  // 15% below ordinary approach speed, max 50 km/h at a built-up platform.
  // Anticipatory ordinary deceleration, with no lower-bound throttle mandate.
  const target=Math.min(normal*.85,50/3.6);
  return Math.sqrt(target*target+2*.85*Math.max(0,distance-12));
}
