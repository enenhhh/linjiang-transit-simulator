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

// New platform demand after an empty first look must never cause emergency
// braking. Reserve the same reaction, jerk and 3 m normal berth margin used
// by plannedStop; also retain enough longitudinal room for a lateral return.
export function canReconsiderEmptyStop(bus, distance) {
  const v=bus.v, a=bus.acc||0, brake=Math.min(1.65,Math.max(.5,bus.stopDecel||1.2));
  if (!(distance>=0 && distance<=120 && v>=0)) return false;
  const lateral=Math.max(0,Math.abs(bus.laneOffset||0)-.35)/.29;
  const reserve=v*(.43+Math.max(0,a)/Math.max(.5,bus.P?.jDn||2)*.66)+.13;
  return distance>=Math.max(lateral+3,3+reserve+v*v/(2*brake)) ||
    (distance<=6 && v<.12 && lateral===0);
}
