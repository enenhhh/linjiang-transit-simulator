// 无轨集电杆世界坐标、姿态和真实搭线判断。纯函数，不依赖 Three.js、DOM 或车辆/交通状态。
import { sampleWirePair } from './wire_shift.js';

export const TROLLEY_POLE_DEFAULTS = Object.freeze({
  length: 6.2, baseY: 3.2, baseZ: 0.8, baseHalf: 0.3,
  wireHalf: 0.3, wireHeight: 5.75, attachTolerance: 0.35, releaseTolerance: 0.55,
});
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const copy = (p) => ({ x: p.x, y: p.y, z: p.z });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function rotateAxis(v, axis, a) {
  const c = Math.cos(a), s = Math.sin(a), { x, y, z } = v;
  if (axis === 'x') return { x, y: y * c - z * s, z: y * s + z * c };
  if (axis === 'y') return { x: x * c + z * s, y, z: -x * s + z * c };
  return { x: x * c - y * s, y: x * s + y * c, z };
}
function anglesOf(pose) {
  return { x: pose.pitch || 0, y: pose.h ?? pose.yaw ?? 0, z: pose.roll || 0 };
}

/** Three.js Euler（默认 YXZ，与车辆 mesh 一致）的局部坐标转世界坐标。 */
export function vehicleToWorld(point, pose = {}) {
  const angles = anglesOf(pose), order = pose.order || 'YXZ';
  let v = copy(point);
  for (let i = order.length - 1; i >= 0; i--) v = rotateAxis(v, order[i].toLowerCase(), angles[order[i].toLowerCase()]);
  return { x: v.x + (pose.x || 0), y: v.y + (pose.y || 0), z: v.z + (pose.z || 0) };
}

/** Three.js Euler（默认 YXZ）的世界坐标转车辆局部坐标；车辆局部 +x 向左、+z 向前。 */
export function worldToVehicle(point, pose = {}) {
  const angles = anglesOf(pose), order = pose.order || 'YXZ';
  let v = { x: point.x - (pose.x || 0), y: point.y - (pose.y || 0), z: point.z - (pose.z || 0) };
  for (let i = 0; i < order.length; i++) { const axis = order[i].toLowerCase(); v = rotateAxis(v, axis, -angles[axis]); }
  return v;
}

/**
 * 由单个目标杆头的车辆局部坐标求杆姿态，并返回受杆长/转角限制后的真实杆头。
 * 与 vehicles.js 的几何一致：head = base + (-L cos(pitch) sin(yaw), L sin(pitch), -L cos(pitch) cos(yaw))。
 */
export function solvePolePose(base, target, options = {}) {
  const length = options.length ?? options.poleLength ?? TROLLEY_POLE_DEFAULTS.length;
  const up = options.up !== false, b = copy(base), t = copy(target);
  const dx = t.x - b.x, dy = t.y - b.y, dz = t.z - b.z, horizontal = Math.hypot(dx, dz);
  const desiredPitch = Math.atan2(dy, horizontal), desiredYaw = Math.atan2(-dx, -dz);
  const minPitch = options.minPitch ?? Math.asin(-0.2), maxPitch = options.maxPitch ?? Math.asin(0.9);
  const maxYaw = options.maxYaw ?? Math.asin(0.8);
  const pitch = up ? clamp(desiredPitch, minPitch, maxPitch) : (options.downPitch ?? 0.035);
  const yaw = up ? clamp(desiredYaw, -maxYaw, maxYaw) : 0;
  const cp = Math.cos(pitch);
  const head = { x: b.x - length * cp * Math.sin(yaw), y: b.y + length * Math.sin(pitch), z: b.z - length * cp * Math.cos(yaw) };
  return { base: b, target: t, head, pitch, yaw, desiredPitch, desiredYaw, error: distance(head, t), clamped: Math.abs(pitch - desiredPitch) > 1e-8 || Math.abs(yaw - desiredYaw) > 1e-8 };
}

function normalizeWires(wires) {
  if (!wires) return null;
  if (wires.left && wires.right) return { left: wires.left, right: wires.right };
  // 数组顺序固定为 [left, right]，与杆底座 [+0.3, -0.3] 一一对应。
  if (Array.isArray(wires) && wires.length >= 2) return { left: wires[0], right: wires[1] };
  return null;
}

/**
 * 两根杆分别瞄准各自接触线，并用真实杆头距离判定搭线。
 * vehicle: { x,y,z,h,pitch,roll,order }；wires: { left,right } 世界坐标（也接受 [left,right]）。
 * options.previousConnected 启用 0.35/0.55 m 滞回；legacyLat 是旧 setPoles 所需的“向左为正”横向量。
 */
export function evaluateTrolleyContact(vehicle, wires, options = {}) {
  const pair = normalizeWires(wires), up = options.up !== false && !!pair;
  const length = options.poleLength ?? options.length ?? TROLLEY_POLE_DEFAULTS.length;
  const baseY = options.poleBaseY ?? options.baseY ?? TROLLEY_POLE_DEFAULTS.baseY;
  const baseZ = options.poleBaseZ ?? options.baseZ ?? TROLLEY_POLE_DEFAULTS.baseZ;
  const half = options.poleBaseHalf ?? options.baseHalf ?? TROLLEY_POLE_DEFAULTS.baseHalf;
  const bases = options.poleBases || [{ x: half, y: baseY, z: baseZ }, { x: -half, y: baseY, z: baseZ }];
  const targets = pair ? [pair.left, pair.right] : [null, null];
  const poles = bases.map((base, i) => {
    const b = { x: base.x, y: base.y ?? baseY, z: base.z ?? baseZ };
    // 无目标时也返回确定的收杆姿态，避免调用方保留上一帧的错误杆头。
    const targetWorld = targets[i] || vehicleToWorld({ x: b.x, y: b.y + Math.sin(0.035) * length, z: b.z - Math.cos(0.035) * length }, vehicle);
    const targetLocal = worldToVehicle(targetWorld, vehicle);
    const solved = solvePolePose(b, targetLocal, { ...options, length, up });
    const headWorld = vehicleToWorld(solved.head, vehicle);
    return { ...solved, targetWorld: copy(targetWorld), targetLocal, headWorld, baseWorld: vehicleToWorld(b, vehicle), error: distance(headWorld, targetWorld), side: i === 0 ? 'left' : 'right' };
  });
  const attach = options.attachTolerance ?? TROLLEY_POLE_DEFAULTS.attachTolerance;
  const release = options.releaseTolerance ?? TROLLEY_POLE_DEFAULTS.releaseTolerance;
  const inContact = up && poles.every(p => p.error <= attach);
  const connected = up && poles.every(p => p.error <= (options.previousConnected ? release : attach));
  const legacyLat = pair ? (poles[0].targetLocal.x + poles[1].targetLocal.x) / 2 : 0;
  return { up, connected, inContact, poles, legacyLat, maxError: Math.max(...poles.map(p => p.error)), attachTolerance: attach, releaseTolerance: release };
}

/** 语义化别名，便于调用方按“求解搭线”查找。 */
export const solveTrolleyContact = evaluateTrolleyContact;

/** 短时采样丢失不收杆，持续离线才切电池；重新搭线也需连续有效。 */
export function updateTrolleyLatch(state, contact, dt) {
  if (state.connected == null) { state.connected = !!contact?.connected; state.elapsed = 0; }
  const next = !!contact?.connected;
  state.elapsed = next === state.connected ? 0 : state.elapsed + Math.max(0, Math.min(dt || 0, 0.1));
  if (state.elapsed >= (next ? 0.45 : 0.8)) { state.connected = next; state.elapsed = 0; }
  if (next) state.held = contact;
  return state.connected ? state.held : null;
}

/**
 * 从路线几何取得车身后方的线对，再做世界坐标搭线。geometry 可为点数组、routeGeometry 或 traffic 的 g。
 * 站区传 geometry._ws / geometry.wireStops 或 options.stops；内侧转弯时传 jc.pts 及该曲线上的局部里程。
 */
export function solveTrolleyRouteContact(vehicle, geometry, routeS, options = {}) {
  const pts = Array.isArray(geometry) ? geometry : (geometry && (geometry.points || geometry.pts));
  if (!pts || pts.length < 2) return { ...evaluateTrolleyContact(vehicle, null, options), wire: null, sampleS: null };
  const length = options.poleLength ?? options.length ?? TROLLEY_POLE_DEFAULTS.length;
  const baseY = options.poleBaseY ?? options.baseY ?? TROLLEY_POLE_DEFAULTS.baseY;
  const baseZ = options.poleBaseZ ?? options.baseZ ?? TROLLEY_POLE_DEFAULTS.baseZ;
  const wireHeight = options.wireHeight ?? TROLLEY_POLE_DEFAULTS.wireHeight;
  const nominalPitch = Math.asin(clamp((wireHeight - baseY) / length, -0.2, 0.9));
  const headBack = options.headBack ?? Math.max(0, length * Math.cos(nominalPitch) - baseZ);
  const sampleS = options.headS ?? routeS - headBack;
  const stops = options.stops || (!Array.isArray(geometry) && (geometry.wireStops || geometry._ws)) || [];
  const wireOptions = { cum: options.cum || (!Array.isArray(geometry) && geometry.cum), half: options.wireHalf ?? TROLLEY_POLE_DEFAULTS.wireHalf, height: wireHeight };
  const nominal = sampleWirePair(pts, stops, sampleS, wireOptions);
  if (!nominal || options.headS != null || options.up === false) return { ...evaluateTrolleyContact(vehicle, nominal, options), wire: nominal, sampleS };
  // 杆头可沿电线滑动。分别求左右线与杆座球面的交点，而非把两根杆头锁在同一里程。
  const sAt = i => wireOptions.cum?.[i] ?? pts[i].s ?? i;
  const lo = Math.max(sAt(0) - 8, sampleS - 7), hi = Math.min(sAt(pts.length - 1) + 8, sampleS + 7);
  const wire = { ...nominal };
  if (lo < hi) {
    const cuts = [lo];
    for (let i = sampleWirePair(pts, stops, lo, wireOptions).index + 1; i < pts.length && sAt(i) < hi; i++) {
      if (sAt(i) > cuts[cuts.length - 1]) cuts.push(sAt(i));
    }
    cuts.push(hi);
    const points = cuts.map(s => sampleWirePair(pts, stops, s, wireOptions));
    const half = options.poleBaseHalf ?? options.baseHalf ?? TROLLEY_POLE_DEFAULTS.baseHalf;
    for (const [i, side] of ['left', 'right'].entries()) {
      const base = options.poleBases?.[i] ?? { x: i === 0 ? half : -half, y: baseY, z: baseZ };
      const localBase = { ...base, y: base.y ?? baseY, z: base.z ?? baseZ };
      const origin = vehicleToWorld(localBase, vehicle);
      let best = Infinity;
      for (let k = 1; k < points.length; k++) {
        const a = points[k - 1][side], b = points[k][side];
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const x = a.x - origin.x, y = a.y - origin.y, z = a.z - origin.z;
        const A = dx * dx + dy * dy + dz * dz;
        if (A < 1e-8) continue;
        const B = x * dx + y * dy + z * dz, C = x * x + y * y + z * z - length * length;
        const disc = B * B - A * C;
        if (disc < 0) continue;
        for (const t of [(-B - Math.sqrt(disc)) / A, (-B + Math.sqrt(disc)) / A]) {
          if (t < -1e-7 || t > 1 + 1e-7) continue;
          const score = Math.abs(cuts[k - 1] + t * (cuts[k] - cuts[k - 1]) - sampleS);
          if (score >= best) continue;
          const target = { x: a.x + t * dx, y: a.y + t * dy, z: a.z + t * dz };
          const solved = solvePolePose(localBase, worldToVehicle(target, vehicle), options);
          if (solved.clamped) continue;
          best = score; wire[side] = target;
        }
      }
    }
  }
  return { ...evaluateTrolleyContact(vehicle, wire, options), wire, sampleS };
}
