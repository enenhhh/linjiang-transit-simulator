import {separateRight,separateWalk} from './right_turn_clearance.js';
import { pointRuns, outsideRun } from './trajectory_bounds.js';
import {railOccupied} from './tram/priority.js';
import {riderEnvelope,busEnvelope,busStop,bikeStop,sideRisk,yieldingBeside} from './bus_conflicts.js';
import { busAdmission, advanceBusReservations, clearBusReservations, cancelApproach, yieldingToBus, transitTravel } from './bus_reservation.js';
import {obbOverlap} from './physics.js';
import { localDoors, doorPoint } from './door_geometry.js';
import {observeRightOverlap,overlapCrosswalkHold} from './right_overlap.js';
import {sampleDemand} from './traffic_demand.js';
import {personGeometry} from './indoor_people.js';
import {localService} from './bus_infill.js';
import { queueReady, assignHabits, queuePreview, liftForStop } from './bus_habits.js';
import { boundarySpeed, approachLimit, approachingSide, approachingWalker, reserveBrake } from './bus_anticipation.js';
import {changeSignal,berthCheck,resolveIndicators,carSignal,detectLine,updateDriver,nearestDetour} from './driver_policy.js';
import { prepareMotorwayEntry, motorwayEntryAllowed } from './motorway_entry.js';
import { motorwayMergeLead } from './motorway_merge.js';
import { mirrorWindow, gapDecision, mergingContender, comfortableDuration, observedPassRest } from './human_lateral.js';
import { surfaceGrip, roadTurnTarget, bendAngle, pathCurvature } from './turn_reference.js';
import { atDepotPlatform, boardingYardProgress, depotDisplay } from './depot_boarding.js';
import { zoneBerth, zoneOrigin } from './stop_zones.js';
import { busDirections, hasBusReverse, loopDirection } from './bus_directions.js';
// 交通系统：社会车辆(IDM + MOBIL 受约束变道)、AI 公交、非机动车、行人
// 坐标约定见 SPEC：前向 f=(sin h, cos h)，右向 r=(-cos h, sin h)
import * as THREE from 'three';
import * as V from './vehicles.js';
import { fleetBusWrap } from './bus_liveries.js';
import { edgeSample, canDrive, outgoingLegs, heightOverlap } from './road_vehicle.js';
import { wireStops, wireShift } from './wire_shift.js';
import { solveTrolleyRouteContact, updateTrolleyLatch } from './trolley_contact.js';
import { getApproachLanes, canLaneTurn, preferredLane, maxUsableLane, busLaneRestriction } from './lane_rules.js';
import { separateArrival, carTurnCurve, signalSeparated, reservationConflict, bookedTurnMatches, reservePath, sweepClass, independentRightTurn, segmentAngles, REAR_CLEARANCE } from './junction_paths.js';
import { IntersectionController } from './intersection_control.js';
import { assignStopBerths } from './stop_berths.js';
import { medianRate, stepLateral, getLateralRate, getLateralYaw } from './bus_driving.js';
import { canOpenGap, mergeLimit, prepareMergeCourtesy } from './merge_courtesy.js';
import { autoPace, DriverDeck, tuneBusDriver, tuneCarDriver, followLook, anticipation, approachRed, plannedStop } from './road_driver.js';
import { followCommand, driveCap, endCommand, takeUp } from './human_longitudinal.js';
import { signalStart, holdForStart } from './road_driver.js';
import { lineInService } from './bus_fit.js';
import { busHeadway as plannedBusHeadway, busTimetable } from './bus_service.js';
import { BusServiceClock, BusDepotOperations, BUS_DAY, FLEET_CRUISE, CIRCULATION, YARD_ALLOWANCE, yardPathLength, yardPathPose } from './bus_depot_ops.js';
import { busDeadheadGeometry } from './bus_deadhead.js';
import { permitYardMove, releaseYardLead, berthSteering, steeringAt } from './yard_clearance.js';
import { chooseRideReturn, rideBerth } from './ride_return.js';
import { depotAccess, drivewayIsBlocked, accessBodiesOverlap, returnGateHold, yardObstacleAt, yardObstacleRoom } from './bus_depot_access.js';
import { emptyStopDecisionDistance, canAcceptEmptyStop, emptyStopSpeed } from './stop_rules.js';
import { upcomingBusSlot, busInteriorText } from './arrival_board.js';
import { BusCalendar } from './bus_pis.js';
import { IS_MOBILE } from './settings.js';
import { beginDriveReceipt as inspectBegin, recordConstraint as inspectLimit, recordCap as inspectCap, finishDriveReceipt as inspectEnd, boundedPath as inspectPath, settleDriveReceipt as inspectSettle } from './driving_observer.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => t * t * (3 - 2 * t);
const wrapA = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
const RANK_T = { highway: 5, expressway: 4, arterial: 3, secondary: 2, branch: 1 };
const roadRank = cls => RANK_T[cls] ?? 2;
const SPAWN_WEIGHT = Object.fromEntries(Object.entries(RANK_T).map(([cls, rank]) => [cls, Math.min(1, (rank / 3) ** 1.5)]));
const PRIO = { straight: 2, right: 1, left: 1, uturn: 0 };   // 路口内通行次序：直行 > 转弯 > 掉头
export const isMotorway = (e) => e.cls === 'highway' || e.cls === 'expressway';
let _seed = 987654321;
export const rnd = () => { _seed = (_seed * 1664525 + 1013904223) >>> 0; return _seed / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

// ---------------------------------------------------------------------------
// Range decisions do not need a distance value. Use the squared comparison
// away from the boundary, but keep the original robust Math.hypot for
// exceptional numbers and an oversized floating-point boundary band.
export function distanceAbove(dx,dz,r){
  if(r>=0){const d=dx*dx+dz*dz,q=r*r,eps=(q+1)*1e-12;
    if(d>q+eps)return true;if(d<q-eps)return false;}
  return Math.hypot(dx,dz)>r;
}
export function distanceBelow(dx,dz,r){
  if(r>=0){const d=dx*dx+dz*dz,q=r*r,eps=(q+1)*1e-12;
    if(d<q-eps)return true;if(d>q+eps)return false;}
  return Math.hypot(dx,dz)<r;
}
export function distanceAtMost(dx,dz,r){
  if(r>=0){const d=dx*dx+dz*dz,q=r*r,eps=(q+1)*1e-12;
    if(d<q-eps)return true;if(d>q+eps)return false;}
  return Math.hypot(dx,dz)<=r;
}
// 变道以车心的实际纵、横位移为输入。后轴沿车身滚动，不能跟车心同时横滑。
// 在本步中间航向投影：横向分量 = 2 * 后轴距车心 * sin(偏航变化 / 2)。
// 解半角公式而非按帧追目标角；停车时不再回正车身，继续前进才逐步拉直。
function laneYaw(yaw, forward, side, rear) {
  if (!(forward > 1e-6) || !(side || yaw)) return yaw;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const next = yaw + 2 * Math.atan2(side * c - forward * s, 2 * rear + forward * c + side * s);
  return !side && (Math.abs(next) < .0005 || next * yaw < 0) ? 0 : next;
}

// 两个物理姿态之间的路程、曲率驱动近景车轮。转向为右正；不能假定渲染是 30 帧。
// 用上一帧位置兼顾远处降频、坡道、环线里程归零；重定位不当成一次急转。
function wheelMotion(a, x, y, z, h, dt) {
  const dx = a.x - x, dz = a.z - z, dy = (a.y || 0) - (y || 0);
  const d2 = dx * dx + dy * dy + dz * dz;
  if (!(d2 > 1e-10)) return;
  if (d2 > (dt * 50 + .5) ** 2) { a._steer = 0; return; }
  const travel = Math.sqrt(d2);
  a.roll = (a.roll || 0) + travel;
  const turn = wrapA(h - a.h);
  if (a.bike || (!turn && !a._steer)) return;
  const bus = a.kind === 'bus', wheelbase = a._wheelbase || (a.kind === 'truck' ? a.len - 2.6 : a.kind === 'minibus' ? a.len - 3 : a.kind === 'moto' ? 1.4 : a.len * .61);
  const mid = h - turn * .5, along = dx * Math.sin(mid) + dz * Math.cos(mid);
  const maxSteer = a._wheelMaxSteer ?? .63;
  const desired = along > .0001 ? clamp(Math.atan2(2 * Math.sin(turn * .5) * wheelbase, along), -maxSteer, maxSteer) : 0;
  const rate = (a._wheelSteerRate ?? (bus ? .72 : 1.05)) * dt;
  const prev = a._steer || 0;
  a._steer = prev + clamp(desired - prev, -rate, rate);
}

// 规划器的短视线角只用于探测邻车；从真实位移解车身朝向，并在所有车走完后查净空。
// 仅收集并线中的少数几辆。场内车辆已有独立的有符号路程和倒车转角，不参与叠加。
function trackBody(queue, a, x, y, z, h, dt, bus, before) {
  const off = bus ? a._yawOff : a.hOff, prev = a._pose;
  const lane = bus ? a.roadNode == null && !a._roadSeam && !(a._jc && a.s + a.len * .2 >= a._jc.L.s) : a.mode === 'lane' && !a.bike;
  if (!lane || (!prev && !off && (bus ? before === a.laneOffset : before === a.lanePos))) {
    wheelMotion(a, x, y, z, prev?.heading ?? h, dt);
    if (prev) a._pose = null;
    return;
  }
  const p = prev || (a._pose = { bus });
  p.x=x; p.y=y; p.z=z; p.dt=dt; p.oldH=prev?.heading ?? h;
  p.offset=off; p.aim=a.h; p.endX=a.x; p.endZ=a.z;
  queue.push(a);
}

function resolveBody(t, a) {
  const p = a._pose, road = p.aim + (p.offset || 0), fx = Math.sin(road), fz = Math.cos(road);
  const dx = a.x - p.x, dz = a.z - p.z, ds = dx * fx + dz * fz, dl = dz * fx - dx * fz;
  const rear = p.bus ? (a._rearArm || 2.6) : a.kind === 'truck' ? a.len * .5 - 1.4 : a.kind === 'minibus' ? a.len * .5 - 1.75 : a.kind === 'moto' ? .7 : a.len * .3;
  const prior = wrapA(road - p.oldH), yaw = Math.abs(prior) > 1 || ds < -.001 || ds > 50*p.dt+.5 ? 0 :
    laneYaw(prior, ds, Math.abs(dl)<1e-7 ? 0 : dl, rear);
  const target = road - clamp(yaw, -.61, .61);
  const delta = wrapA(target - p.aim);
  // 头尾扫掠比车心宽。沿半步和终点查两次有向包围盒，贴近邻车时只采用有余量的角度。
  if (Math.abs(delta) > .0001) {
    const obs = t.hash.query(a.x, a.z, 24, t._poseObs || (t._poseObs=[]));
    const q = t._poseProbe || (t._poseProbe={});
    let k = 1;
    for (const o of obs) {
      if (o.ref===a || !heightOverlap(a,o.ref)) continue;
      const b = o.ref, r = (a.len + o.len)*.5 + 3;
      if (Math.abs(a.x-b.x)>r || Math.abs(a.z-b.z)>r) continue;
      const near = t._poseNear || (t._poseNear={});
      near.len = o.len; near.wid = o.wid;
      while (k > 0) {
        const h = p.aim + delta*k;
        q.h = h; q.x = a.x; q.z = a.z;
        near.x = b.x; near.z = b.z; near.h = b.h;
        let touch = accessBodiesOverlap(q,a.len,a.wid,near,.15);
        if (!touch && ds > .02) {
          q.x -= dx*.5; q.z -= dz*.5; q.h = p.oldH + wrapA(h-p.oldH)*.5;
          near.x = (o.x+b.x)*.5; near.z = (o.z+b.z)*.5;
          touch = accessBodiesOverlap(q,a.len,a.wid,near,.1);
        }
        if (!touch) break;
        k = k > .125 ? k*.5 : 0;
      }
      if (!k) break;
    }
    a.h = p.aim + k*delta;
    if (p.bus) a._yawOff = road-a.h; else a.hOff = road-a.h;
  }
  p.heading = a.h;
  wheelMotion(a,p.x,p.y,p.z,p.oldH,p.dt);
  if (!p.offset && a.h===p.aim) a._pose=null;
}

// Signed oriented separation, four longitudinal/lateral axes; no circle
// shortcut or change in physical dimensions.
function bodyGap(a,len,wid,b){
  const delta=b.h-a.h,si=Math.sin(delta),co=Math.cos(delta),s=Math.abs(si),c=Math.abs(co),
    dx=b.x-a.x,dz=b.z-a.z,sn=Math.sin(a.h),cs=Math.cos(a.h),
    u=dx*sn+dz*cs,v=dx*cs-dz*sn;
  return Math.max(Math.abs(u)-(len+b.len*c+b.wid*s)*.5,
    Math.abs(v)-(wid+b.wid*c+b.len*s)*.5,
    Math.abs(u*co+v*si)-(b.len+len*c+wid*s)*.5,
    Math.abs(v*co-u*si)-(b.wid+wid*c+len*s)*.5);
}

// For a boolean gap threshold, the four original projections need all
// be below the limit. Reject obvious disjoint shapes before relative
// heading trig; exact threshold comparisons retain original arithmetic.
// sn/cs are the same Math.sin/Math.cos of the current, private pose.
export function bodyWithinGap(a,len,wid,b,limit,sn=Math.sin(a.h),cs=Math.cos(a.h)){
  const dx=b.x-a.x,dz=b.z-a.z,u=dx*sn+dz*cs,v=dx*cs-dz*sn;
  if(b.len>=0&&b.wid>=0&&len>=0&&wid>=0&&limit>=0){
    const extent=(b.len+b.wid)*.5;
    if(Math.abs(u)>len*.5+extent+limit+.000001||Math.abs(v)>wid*.5+extent+limit+.000001)return false;
  }
  const delta=b.h-a.h,si=Math.sin(delta),co=Math.cos(delta),s=Math.abs(si),c=Math.abs(co);
  if(!(Math.abs(u)-(len+b.len*c+b.wid*s)*.5<limit))return false;
  if(!(Math.abs(v)-(wid+b.wid*c+b.len*s)*.5<limit))return false;
  if(!(Math.abs(u*co+v*si)-(b.len+len*c+wid*s)*.5<limit))return false;
  return Math.abs(v*co-u*si)-(b.wid+wid*c+len*s)*.5<limit;
}

// Keep hot probe records in one layout, including freshly spawned actors.
// Never borrow a live actor as a pose: retained collision records are distinct.
// A missing acceleration or initial bike pitch must stay undefined.
function obstaclePose(ref, kind, len, wid, speed, pitch, height, acc) {
  return {x:ref.x, y:ref.y||0, pitch, height, z:ref.z, h:ref.h, len, wid, speed, acc, kind, ref};
}

// 空间哈希（障碍物查询）
export class SpatialHash {
  constructor(cell = 25) {
    this.cell = cell; this.map = new Map();
    // 主活动区 64×64 个格（25 m 格时为 1.6 km 方形）。格外对象保留在稀疏表，
    // 例如跨城区传送前留在路上的公交、玩家停放的车，不能因移出主区而消失。
    // Keep both sets of cells homogeneous. Pick the layer once per query,
    // rather than branching on .vehicles at every occupied cell.
    this.grid = new Array(64 * 64).fill(null);
    this._vehicleGrid = new Array(64 * 64).fill(null);
    this.used = [];
    this._junctionLists = new Map();
    this._listPool = []; this._listCount = 0;
    // 两段32位掩码：只遍历非空格，保留原来的 u→v→桶内插入顺序。
    // 查询范围往往有几十上百个空格；无需改变格大小、候选范围或精确检查。
    this._rowLo = new Uint32Array(64);
    this._rowHi = new Uint32Array(64);
    // Vehicle-only probes can skip cells occupied exclusively by walkers.
    // Set on the first non-ped insertion, even if it follows a spawn/query.
    this._vehicleLo = new Uint32Array(64);
    this._vehicleHi = new Uint32Array(64);
    this.ix = -32; this.iz = -32;
  }
  clear(x = 0, z = 0) {
    // Buckets usually hold one or two entries. Pop to drop actor references
    // without discarding every small backing store at 60 Hz.
    for (const a of this.used) while (a.length) a.pop();
    for (let i = 0; i < this._listCount; i++) this._listPool[i].length = 0;
    this._listCount = 0; this._junctionLists.clear();
    this.used.length = 0; this.map.clear();
    this._rowLo.fill(0); this._rowHi.fill(0);
    this._vehicleLo.fill(0); this._vehicleHi.fill(0);
    this.ix = Math.floor(x / this.cell) - 32; this.iz = Math.floor(z / this.cell) - 32;
  }
  key(ix, iz) { return (ix + 2048) * 4096 + (iz + 2048); }
  add(o) {
    // New vehicles can be spawned after the first query of a tick. Never
    // overwrite a borrowed list until clear(), even on such an insertion.
    if (o.kind !== 'ped' && this._junctionLists.size) this._junctionLists.clear();
    const ix = Math.floor(o.x / this.cell), iz = Math.floor(o.z / this.cell);
    const u = ix - this.ix, v = iz - this.iz;
    if (u >= 0 && u < 64 && v >= 0 && v < 64) {
      const i = u * 64 + v, a = this.grid[i] || (this.grid[i] = []);
      if (!a.length) {
        this.used.push(a);
        if (v < 32) this._rowLo[u] |= 1 << v;
        else this._rowHi[u] |= 1 << (v - 32);
      }
      a.push(o);
      // 仅基于本时间步障碍物快照的 kind；车辆/行人的逻辑状态仍逐步更新。
      if (o.kind !== 'ped') {
        const vehicles = this._vehicleGrid[i] ??= [];
        if (!vehicles.length) {
          this.used.push(vehicles);
          if (v < 32) this._vehicleLo[u] |= 1 << v;
          else this._vehicleHi[u] |= 1 << (v - 32);
        }
        vehicles.push(o);
      }
      return;
    }
    const k = this.key(ix, iz);
    let a = this.map.get(k); if (!a) this.map.set(k, a = []); a.push(o); if(o.kind!=='ped') (a.vehicles??=[]).push(o);
  }
  query(x, z, r, out = [], vehiclesOnly = false, borrow = false) {
    let used = 0;
    const grid = vehiclesOnly ? this._vehicleGrid : this.grid;
    const c = this.cell, x0 = Math.floor((x - r) / c) - this.ix, x1 = Math.floor((x + r) / c) - this.ix;
    const z0 = Math.floor((z - r) / c) - this.iz, z1 = Math.floor((z + r) / c) - this.iz;
    if (x0 >= 0 && x1 < 64 && z0 >= 0 && z1 < 64) {
      // Only internal read-only junction scans borrow. Four 6-bit indices
      // identify exactly the same ordered cells; no distance or decision is
      // cached. The default API always returns the caller's own array.
      if (borrow && vehiclesOnly && x0 <= x1 && z0 <= z1) {
        const key = (x0 << 18) | (x1 << 12) | (z0 << 6) | z1;
        const saved = this._junctionLists.get(key);
        if (saved) return saved;
        if (this._listCount < 128) {
          out = this._listPool[this._listCount++] ??= [];
          this._junctionLists.set(key, out);
        }
      }
      if (z1 - z0 < 3) {
        // 窄条查询的直接访问比构造掩码更便宜。
        for (let u = x0; u <= x1; u++) {
          const end = u * 64 + z1;
          for (let k = u * 64 + z0; k <= end; k++) {
            const a = grid[k];
            if (a && a.length) {
              out[used++] = a[0];
              for (let j = 1; j < a.length; j++) out[used++] = a[j];
            }
          }
        }
      } else {
        const ml = z0 >= 32 ? 0 : (-1 << z0) & (z1 >= 31 ? -1 : -1 >>> (31 - z1));
        const mh = z1 < 32 ? 0 : (z0 <= 32 ? -1 : -1 << (z0 - 32)) & (-1 >>> (63 - z1));
        const lo = vehiclesOnly ? this._vehicleLo : this._rowLo;
        const hi = vehiclesOnly ? this._vehicleHi : this._rowHi;
        for (let u = x0; u <= x1; u++) {
          const base = u * 64;
          let bits = lo[u] & ml;
          while (bits) {
            const a = grid[base + 31 - Math.clz32(bits & -bits)];
            // A mask bit guarantees the bucket has at least one occupant.
            out[used++] = a[0];
            for (let j = 1; j < a.length; j++) out[used++] = a[j];
            bits &= bits - 1;
          }
          bits = hi[u] & mh;
          while (bits) {
            const a = grid[base + 63 - Math.clz32(bits & -bits)];
            // A mask bit guarantees the bucket has at least one occupant.
            out[used++] = a[0];
            for (let j = 1; j < a.length; j++) out[used++] = a[j];
            bits &= bits - 1;
          }
        }
      }
    } else {
      // 保留桶遍历及桶内插入顺序，等净距/等优先级的跟车与让行逻辑依赖此顺序。
      for (let u = x0; u <= x1; u++) for (let v = z0; v <= z1; v++) {
        let a;
        if (u >= 0 && u < 64 && v >= 0 && v < 64) a = grid[u * 64 + v];
        else {
          const bucket = this.map.get(this.key(u + this.ix, v + this.iz));
          a = vehiclesOnly ? bucket?.vehicles : bucket;
        }
        if (a) for (let j = 0; j < a.length; j++) out[used++] = a[j];
      }
    }
    // Most successive probes differ by a handful of candidates. Shrink
    // short tails in place; a large public buffer should still truncate once.
    if (out.length - used > 16) out.length = used;
    else while (out.length > used) out.pop();
    return out;
  }
}

// ---------------------------------------------------------------------------
// 行人 LOD：近处 ≤maxDetailed 个精细模型（带摆臂动画，<animDist 才动画），
// 中远处用一个 InstancedMesh 低模，超过 farDist 不画。
export class PedLOD {
  constructor(scene, factory, opt = {}) {
    this.scene = scene; this.factory = factory;
    this.maxDetailed = opt.maxDetailed ?? 40;
    this.detailDist = opt.detailDist ?? 90;
    this.animDist = opt.animDist ?? 55;
    this.farDist = opt.farDist ?? 260;
    this.pool = []; // {mesh, owner}
    this.byOwner = new Map();
    this.list = [];
    const maxFar = opt.maxFar ?? 400;
    const g = personGeometry({far:true});
    const m = new THREE.MeshLambertMaterial({vertexColors:true});
    this.far = new THREE.InstancedMesh(g, m, maxFar);
    this.far.instanceMatrix.setUsage?.(THREE.DynamicDrawUsage);
    this.far.count = 0; this.far.frustumCulled = false;
    scene && scene.add(this.far);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1); this._y = new THREE.Vector3(0, 1, 0);
    this.stats = { detailed: 0, far: 0 };
    this._want = new Set();
    // Exact per-slot transform cache (not a position/animation quantization).
    // The far batch is exclusively written by this class.
    this._farPose = new Float64Array(maxFar * 4).fill(NaN);
  }
  begin() { this.list.length = 0; }
  /** e: {id, x, z, h, moving, phase, run, umbrella, seed, y?} */
  add(e) { this.list.push(e); }
  end(cx, cz) {
    const L = this.list;
    for (const e of L) { const dx = e.x - cx, dz = e.z - cz; e._d2 = dx * dx + dz * dz; }
    L.sort((a, b) => a._d2 - b._d2);
    const dd2 = this.detailDist * this.detailDist, ad2 = this.animDist * this.animDist, fd2 = this.farDist * this.farDist;
    const want = this._want; want.clear();
    let nd = 0;
    for (const e of L) { if (nd >= this.maxDetailed || e._d2 > dd2) break; want.add(e.id); nd++; }
    // 释放不再需要的
    for (const [id, slot] of this.byOwner) if (!want.has(id)) { slot.owner = null; slot.mesh.visible = false; this.byOwner.delete(id); }
    let fi = 0; const far = this.far, maxFar = far.instanceMatrix.count;
    const pose=this._farPose;
    let firstDirty=maxFar,lastDirty=-1;
    for (const e of L) {
      if (want.has(e.id)) {
        let slot = this.byOwner.get(e.id);
        if (!slot) {
          slot = this.pool.find(s => !s.owner);
          if (!slot) {
            const mesh = this.factory.createPedestrianMesh(e.seed ?? Math.floor(rnd() * 1e6));
            this.scene && this.scene.add(mesh); slot = { mesh, owner: null }; this.pool.push(slot);
          }
          slot.owner = e.id; this.byOwner.set(e.id, slot);
        }
        const m = slot.mesh; m.visible = true;
        const y=e.y||0;
        if(!Object.is(m.position.x,e.x)||!Object.is(m.position.y,y)||!Object.is(m.position.z,e.z))m.position.set(e.x,y,e.z);
        if(!Object.is(m.rotation.y,e.h))m.rotation.y=e.h;
        const ud = m.userData;
        if (ud.setUmbrella && ud._umb !== !!e.umbrella) {
          ud.setUmbrella(!!e.umbrella); ud._umb = !!e.umbrella;
          slot._walkFn=null; // toggling umbrella changes the arm pose
        }
        if (e._d2 < ad2 && ud.walk) {
          const phase=e.moving ? e.phase : 0,amp=e.moving ? (e.run ? 1.6 : 1) : 0;
          if(slot._walkFn!==ud.walk||!Object.is(slot._walkPhase,phase)||slot._walkAmp!==amp){
            ud.walk(phase,amp); slot._walkFn=ud.walk;slot._walkPhase=phase;slot._walkAmp=amp;
          }
        }
      } else if (e._d2 < fd2 && fi < maxFar) {
        const base=fi*4,y=e.y||0;
        if(!Object.is(pose[base],e.x)||!Object.is(pose[base+1],y)||
          !Object.is(pose[base+2],e.z)||!Object.is(pose[base+3],e.h)){
          pose[base]=e.x;pose[base+1]=y;pose[base+2]=e.z;pose[base+3]=e.h;
          this._p.set(e.x,y,e.z);this._q.setFromAxisAngle(this._y,e.h);
          this._m.compose(this._p,this._q,this._s);far.setMatrixAt(fi,this._m);
          firstDirty=Math.min(firstDirty,fi);lastDirty=fi;
        }
        fi++;
      }
    }
    far.count = fi;
    if(lastDirty>=0){
      const attr=far.instanceMatrix;
      let start=firstDirty*16,end=(lastDirty+1)*16;
      // Several fixed simulation ticks may elapse before a render. Union,
      // never overwrite pending GPU writes, including ticks when invisible.
      for(const r of attr.updateRanges){start=Math.min(start,r.start);end=Math.max(end,r.start+r.count);}
      attr.clearUpdateRanges();attr.addUpdateRange(start,end-start);attr.needsUpdate=true;
    }
    this.stats.detailed = nd; this.stats.far = fi;
  }
  dispose() {
    for (const s of this.pool) V.disposeObject3D(s.mesh);
    V.disposeObject3D(this.far);
  }
}

// ---------------------------------------------------------------------------
// 性格参数
const PERS = {
  aggressive: { v0: 1.06, T: 1.3, s0: 2.2, a: 2.0, b: 2.4, p: 0.25, th: 0.3, cool: 12, honk: 5, yellow: 'smart' },
  normal: { v0: 1.0, T: 1.7, s0: 2.0, a: 1.6, b: 2.0, p: 0.3, th: 0.3, cool: 10, honk: 3.5, yellow: 'smart' },
  calm: { v0: 0.9, T: 2.2, s0: 3.0, a: 1.1, b: 1.6, p: 0.6, th: 0.5, cool: 20, honk: 6, yellow: 'stop' },
};
// 修复轮 3（S30）：加摩托车、皮卡、小型客车。摩托车是机动车（走机动车道、按机动车信号），不是 bike；碰撞宽度按 0.9 m 算
const CAR_KINDS = [['sedan', 36], ['suv', 17], ['taxi', 13], ['mpv', 7], ['van', 7], ['truck', 5], ['pickup', 5], ['moto', 6], ['minibus', 4]];
const CAR_DIM = { sedan: [4.7, 1.82], taxi: [4.6, 1.8], suv: [4.75, 1.9], mpv: [5.0, 1.9], van: [5.3, 2.0], truck: [7.2, 2.3], pickup: [5.35, 1.9], moto: [2.1, 0.9], minibus: [7.0, 2.1] };
export const TRAFFIC_CAR_KINDS = CAR_KINDS.map(k => k[0]);
function weighted(list) {
  let t = 0; for (const [, w] of list) t += w;
  let r = rnd() * t; for (const [k, w] of list) { if ((r -= w) <= 0) return k; } return list[0][0];
}

/** IDM 加速度 */
function idm(v, v0, gap, dv, P) {
  // 低速（排队起步）时有效车头时距缩短，放行流率接近真实饱和流率；高速保持原值
  const Teff = P.T * (0.5 + 0.5 * Math.min(1, v / 9));
  const ss = P.s0 * (P.smoothGap ? .86 + .14 * Math.min(1, v / 3) : v < 1 ? .7 : 1) + Math.max(0, v * Teff + (v * dv) / (2 * Math.sqrt(P.a * P.b)));
  const free = 1 - Math.pow(v / Math.max(0.1, v0), 4);
  // 起步增益：低速时可用加速度更大（真实车辆起步 2~3 m/s²），速度升到 8 m/s 后恢复原值
  const aEff = P.a * (1 + 0.6 * Math.max(0, 1 - v / 8));
  if (gap === Infinity) return aEff * free;
  return aEff * (free - (ss / Math.max(0.1, gap)) ** 2);
}
/** 停在前方 d 米处的平滑控制 */
function stopAccel(v, d, bc = 1.8) {
  if (d <= 0.15) return -Math.max(3, v * 4);
  const vt = Math.sqrt(2 * bc * Math.max(0, d - 0.15));
  return clamp((vt - v) * 1.6, -6, 2);
}
/** 公交在停止线前预留余量、柔和停车：不越过停止线，也不朝红灯加速 */
function busStopAccel(v, d, bc = 1.2, holdGap = 1.2) {
  const dd = d - holdGap;
  if (dd <= 0.05) return v > 0.05 ? -Math.max(2.5, v * 3) : 0;
  const vt = Math.sqrt(2 * Math.max(0.6, bc) * dd);
  let a = (vt - v) * 1.15;
  const need = (v * v) / (2 * Math.max(0.3, dd));
  if (need > 2.3) a = Math.min(a, -Math.min(4.0, need * 0.9));
  return clamp(a, -4.2, 1.2);
}

/** 沿折线（含累计长度）取点 */
function polyLen(pts) { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)); return c; }
// 每条轨迹有自己的累计里程表；换线路/车道时连表一起换。缓存的是固定线段的
// 朝向、俯仰，而非车辆姿态。里程、车头偏移、扫掠路径仍逐帧逐点插值。
// 物理步内批量求同一路径的有序点。查找提示只往前推进，距离、角度、
// 采样间隔与逐点 polyAt 完全相同。原提示在目标右侧时保留原查找方向，
// 包括累计里程相等（重复顶点）时选左段还是右段的规则。
function turnSweep(path, out, begin, last, start, stride, front) {
  const { pts, cum } = path, end = cum.length - 2, length = cum[end + 1];
  const hint = clamp(path.pi || 0, 0, end);
  const angles = cum._angles || (cum._angles = []);
  const li = path.latExtra || 0, lo = path.latExtraOut || 0;
  const tail = stride === 3, entered = start === null;
  let i = hint, sd = entered ? 0 : start;
  let past = false, x = 0, z = 0, sn = 0, cs = 0;
  for (let pos=begin; pos<=last; pos+=2) {
    const at = tail ? pos : entered ? front + pos : sd;
    if (!past) {
      const s = Math.min(at, length);
      if (s < cum[hint]) i = segmentOf(cum, s, hint);
      else {
        if (i < hint) i = hint;
        while (i < end && cum[i+1] < s) i++;
      }
      const seg = cum[i+1] - cum[i] || 1e-6;
      const t = clamp((s - cum[i]) / seg, 0, 1), a = pts[i], b = pts[i+1];
      const ang = angles[i] || (angles[i] = segmentAngles(pts, i, seg));
      x = a.x + (b.x - a.x) * t;
      z = a.z + (b.z - a.z) * t;
      if (s === length) past = true;
      if (!tail || past || lo || li) {
        const h = ang.h0 + ang.dh * t;
        sn = Math.sin(h); cs = Math.cos(h);
      }
    }
    let px = x, pz = z;
    if (at > length) { px += sn * (at - length); pz += cs * (at - length); }
    if (lo || li) {
      const k = smooth(clamp(at / length, 0, 1)), off = li * (1 - k) + lo * k;
      px -= cs * off; pz += sn * off;
    }
    if (tail) out.push(px, pz, pos - path.ts - front);
    else out.push(px, pz, pos, sn, cs);
    if (!entered) sd += 2;
  }
}

// 公交无内侧转弯曲线时，在一次连续采样内复用几何段游标。跨圈、
// 内侧车道换算和不规则提示由原始 _busXZ 处理。
function busSweep(traffic, b, out, H, hl, body) {
  const { pts, cum } = b.geo, hint = clamp(b.pi || 0, 0, cum.length - 2);
  const first = body ? 1 : 0, offset = b.laneStep || 0, meet = b._meetOffset || 0;
  if (b._jc || (cum._period && (b.s < 0 || b.s + hl + H >= cum._period - 1e-7))) {
    for (let d = first; d <= H; d += 2) {
      const s = body ? b.s + hl + d : closurePosition(b, hl + d);
      const q = traffic._busXZ(b, s, d >= 1, traffic._q, true);
      if (body) out.push(q.x, q.z, d);
      else out.push(q.x, q.z, d, Math.sin(q.h), Math.cos(q.h));
    }
    return;
  }
  const end = cum.length - 2, angles = cum._angles || (cum._angles = []);
  let i = hint;
  for (let d = first; d <= H; d += 2) {
    const s = body ? b.s + hl + d : b.s + (hl + d);
    if (s < cum[hint] || i + 6 < end && cum[i+6] < s) i = segmentOf(cum, s, hint);
    else {
      if (i < hint) i = hint;
      while (i < end && cum[i+1] < s) i++;
    }
    const seg = cum[i+1] - cum[i] || 1e-6, t = clamp((s - cum[i]) / seg, 0, 1);
    const a = pts[i], p = pts[i+1];
    let x = a.x + (p.x - a.x) * t, z = a.z + (p.z - a.z) * t;
    const off = d ? offset + meet : b.laneOffset || 0;
    if (body && !off) { out.push(x,z,d); continue; }
    const ang = angles[i] || (angles[i] = segmentAngles(pts, i, seg, !!cum._period));
    const h = ang.h0 + ang.dh * t, sn = Math.sin(h), cs = Math.cos(h);
    if (off) { x -= cs * off; z += sn * off; }
    if (body) out.push(x,z,d); else out.push(x,z,d,sn,cs);
  }
}

function segmentOf(cum, s, hint) {
  const end = cum.length - 2;
  let i = clamp(hint, 0, end);
  // 远距离随机访问（调度、首次放车）不用从路线起点挨段扫描。
  // 严格保留相等时所选线段：从左走停在左段，从右走停在右段。
  if (i + 6 < end && cum[i + 6] < s) {
    let lo = i + 6, hi = end;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cum[m + 1] < s) lo = m + 1; else hi = m;
    }
    return lo;
  }
  while (i < end && cum[i + 1] < s) i++;
  while (i > 0 && cum[i] > s) i--;
  return i;
}
// The body-center chord only needs points, not the two endpoint headings.
// Use exactly the same segment and interpolation as polyAt; duplicate
// vertices, closed loops, grades and reversal keep their original semantics.
function polyPosition(pts, cum, s, hint, out, vertical) {
  if (cum._period && (s < 0 || s >= cum._period)) {
    s %= cum._period;
    if (s < 0) s += cum._period;
    hint = s < cum._period / 2 ? 0 : cum.length - 2;
  }
  const i=segmentOf(cum,s,hint),seg=cum[i+1]-cum[i]||1e-6;
  const t=clamp((s-cum[i])/seg,0,1),a=pts[i],b=pts[i+1];
  out.x=a.x+(b.x-a.x)*t;out.z=a.z+(b.z-a.z)*t;
  if(vertical)out.y=(a.y||0)+((b.y||0)-(a.y||0))*t;
  return out;
}
function polyAt(pts, cum, s, hint = 0, out = {}, planar = false) {
  // 只对闭环线路按圈取样。调度展开线、内侧弧线和空驶线仍在端点截断。
  if (cum._period && (s < 0 || s >= cum._period)) {
    s %= cum._period;
    if (s < 0) s += cum._period;
    hint = s < cum._period / 2 ? 0 : cum.length - 2;
  }
  const i = segmentOf(cum, s, hint), seg = cum[i + 1] - cum[i] || 1e-6;
  const t = clamp((s - cum[i]) / seg, 0, 1), a = pts[i], b = pts[i + 1];
  const angles = cum._angles || (cum._angles = []);
  const ang = angles[i] || (angles[i] = segmentAngles(pts, i, seg, !!cum._period));
  out.x = a.x + (b.x - a.x) * t;
  if (!planar) out.y = (a.y || 0) + ((b.y || 0) - (a.y || 0)) * t;
  out.z = a.z + (b.z - a.z) * t; out.h = ang.h0 + ang.dh * t;
  if (!planar) { out.pitch = ang.pitch; out.grade = a.grade ?? 0; }
  out.i = i;
  return out;
}

// 行驶路线里程 s 才是 AI 速度积分的自变量。用 6m 弦估计车身航向，再在
// 6m 窗内取航向变化，避免把贝塞尔离散节点的瞬时角度当成整车曲率。
// 内侧车道的弧长不一定等于外侧线路里程，必须换回同一个 s 坐标系。
// 闭合节点按选定车道的真实路程推进，站位和调度仍用线路里程。
// 将弧线外的直线部分原样保留，跨边界的一步只换算弧内的那一段。
function closurePosition(b, distance) {
  const jc = b._jc;
  if (!jc?.L.closing || !jc.frozen || jc.len < 1) return b.s + distance;
  const {s:start, sExit:end} = jc.L, span = end - start;
  if (span < 1) return b.s + distance;
  const wrapped = b.geo.loop && b.s < b.len && end === b.geo.length;
  const rel = b.s + (wrapped ? end : 0) - start;
  const travelled = rel <= 0 ? rel : rel < span ? rel * jc.len / span : jc.len + rel - span;
  const u = travelled + distance;
  return start + (u <= 0 ? u : u < jc.len ? u * span / jc.len : span + u - jc.len) - (wrapped ? end : 0);
}
function turnCurvature(g, L, jc) {
  const holder = jc || L;
  if (holder._turnK != null) return holder._turnK;
  const span = L.sExit - L.s;
  if (!(span > .2)) return holder._turnK = 0;
  const a = {}, b = {};
  const sample = (s, out) => {
    if (jc && s > L.s && s < L.sExit)
      return polyAt(jc.pts, jc.cum, (s - L.s) / span * jc.len, 0, out);
    const p = polyAt(g.pts, g.cum, s, 0, out);
    // 延伸入/出口真实车道，避免内侧曲线两头有一个车道宽的假跳变。
    if (jc) {
      const off = s <= L.s ? jc.offStart : jc.offEnd;
      p.x -= Math.cos(p.h) * off; p.z += Math.sin(p.h) * off;
    }
    return p;
  };
  const heading = s => {
    sample(s - 3, a); sample(s + 3, b);
    return Math.atan2(b.x - a.x, b.z - a.z);
  };
  let k = 0;
  const count = clamp(Math.ceil(span / 3), 2, 96);
  for (let i = 0; i <= count; i++) {
    const s = L.s + span * i / count;
    k = Math.max(k, Math.abs(wrapA(heading(s + 3) - heading(s - 3))) / 6);
  }
  // 末弯内侧车道用实际弧长计算速度上限，短弧不能沿用外侧半径。
  if (jc && L.closing && jc.len > 1) k *= Math.max(1, span / jc.len);
  return holder._turnK = k;
}
// The speed planner quotes a free-flow reference, never a minimum or a right of way.
const RING_REFERENCE_V = 30 / 3.6;
function ringTurnV(a, from, to, k, weather, grip, bus = false) {
  const enter = from.roundaboutRole !== 'ring', exit = to.roundaboutRole !== 'ring';
  const ring = enter ? to : from;
  const adhesion = surfaceGrip(weather,grip);
  const long = a.artic || a.len > 12.5;
  const lat = (long ? 1.35 : bus ? 1.65 : a.len > 5.5 ? 1.85 : 2.2) * adhesion;
  let ref = Math.min(RING_REFERENCE_V, ring.speedLimit / 3.6, from.speedLimit / 3.6, to.speedLimit / 3.6);
  if (enter) ref = Math.min(ref, bus ? 5.5 : 5); // enter only at a speed the gap controller already supports
  if (exit) ref = Math.min(ref, bus ? 5.5 : 5);  // may still be crossing pedestrians at the exit
  if (weather === 'rain') ref *= .88;
  if (weather === 'fog') ref *= .8;
  return k > .001 ? Math.min(ref, Math.sqrt(lat / k)) : ref;
}
// 虚拟班次只用到路程与平面坐标。保留所有原始采样点和双精度，沿用
// polyAt 的区间查找、端点归属与插值顺序；车真正入场时仍用完整道路模型。
function projectionAt(trace, s) {
  const { cum, xz } = trace, n = cum.length, i = segmentOf(cum, s, 0);
  const t = clamp((s - cum[i]) / (cum[i + 1] - cum[i] || 1e-6), 0, 1);
  const x = xz[n + i], z = xz[2 * n + i];
  return { x: x + (xz[n + i + 1] - x) * t, z: z + (xz[2 * n + i + 1] - z) * t };
}
const PROJECTION_LIMIT = 8 * 1024 * 1024;
const roadKey = (from, to) => from.edge+':'+from.dirSign+':'+from.s.toFixed(2)+'>'+to.edge+':'+to.dirSign+':'+to.s.toFixed(2);

// ---------------------------------------------------------------------------
// Dispatch history can contain thousands of trips after a long drive.
// Preserve Map insertion order and EXACT original expiration predicate.
// oldest is a conservative lower bound; replacing/deleting the oldest
// may trigger one unnecessary sweep, never a delayed deletion.
export class OpsHistory extends Map {
  constructor(stamp = v => v) {
    super();
    this.stamp = stamp;
    this.oldest = Infinity;
  }
  set(key, value) {
    const t = this.stamp(value);
    if (t < this.oldest) this.oldest = t;
    return super.set(key, value);
  }
  clear() {
    this.oldest = Infinity;
    super.clear();
  }
  prune(now, age) {
    if (!(now - this.oldest > age)) return;
    let oldest = Infinity;
    for (const [key, value] of this) {
      const t = this.stamp(value);
      if (now - t > age) this.delete(key);
      else if (t < oldest) oldest = t;
    }
    this.oldest = oldest;
  }
}
function pruneOpsHistory(history, now, age, stamp) {
  if (!history) return;
  if (history instanceof OpsHistory) return history.prune(now, age);
  for (const [key, value] of history) if (now - stamp(value) > age) history.delete(key);
}
const historyTime = value => value.t, historySeen = value => value.seen, historyValue = value => value;
// Every road decision follows the same layout. The order in which a driver
// sees a signal, receives a reservation or previews a turn must not change it.
// Optional fields stay undefined until the original decision point.
function movementDecision(node, edge, dir, tt) {
  return { node, edge, dir, tt, borrowOuter:null, linkLane:undefined, alignSince:undefined,
    runRed:undefined, yellowGo:undefined, seenPhase:undefined, seenRemain:undefined,
    _peak:undefined, _permit:undefined, _paired:undefined, _from:undefined,
    _inDir:undefined, _to:undefined, _toDir:undefined, _turn:undefined,
    _pts:undefined, _cum:undefined, _lane:undefined, _ol:undefined,
    _sp:undefined, waiters:undefined, _stripStart:undefined, _stripCommit:undefined,
    _shortArcCurve:undefined, _ringDrivenProfile:undefined, _preview:undefined };
}

// 社会车辆 / 非机动车 共用的 lane-follow agent
class Agent {
  constructor(id) {
    this.id = id;
    // 生成后按不同次序动态追加几十个字段会使 V8 转为字典存储。
    // 常用状态在构造期一次定型；未触发的状态仍为 undefined，特别是
    // 节点 0、时间 0 和未设置必须可区分。随机数与业务初值仍由原处写入。
    // 身份、驾驶参数和车身
    this.type = this.kind = this.bike = this.busOK = this._busLaneDrain = undefined;
    this.driverStyle = this.driver = this.pers = this.P = undefined;
    this.vf = this.len = this.wid = this.height = undefined;
    this.mesh = undefined;
    // 车道、位置和运动
    this.e = this.dir = this.lane = this.lanePos = undefined;
    this.s = this.mode = this.route = this.lc = undefined;
    this.decision = this.x = this.z = this.y = undefined;
    this.h = this.v = this.acc = this.pitch = undefined;
    this.grade = this.latExtra = this.roll = this.hOff = undefined;
    this._pendingDT = this._pose = this._steer = this._yawOff = undefined;
    // 跟车、预警和转向
    this.waitT = this.blockT = this.honkCd = this.panic = undefined;
    this.flash = this.cutT = this.lcCd = this.prevColor = undefined;
    this.ignoreCross = this.overtake = this.deadEnd = this._retryDead = undefined;
    this._seenLeader = this._brakeCue = this._seenA = this._seenSpeed = undefined;
    this._lastPlayerGap = this._slowT = this._pedWarningT = this._pedWarningAt = undefined;
    this._laneMirror = this._mergeYield = undefined;
    // 路口、信号和路权
    this._slowJ = this._yieldPed = this._pedCreep = this._softYield = undefined;
    this._mLead = this._redTime = this._rightRed = this._phase = undefined;
    this._startColor = this._plGap = this._plV = this._squeeze = undefined;
    this._pyObj = this._lineCounted = this._lastLine = this._lineGap = undefined;
    this._ranRed = this._violationAt = this._yieldCross = this._lightVisits = undefined;
    this._lightWait = this._rcKeys = this._rcKeyTag = this._rcBooking = undefined;
    this._rcNode = this._rcBlocked = this._rcGrantT = this._rcPendingExit = undefined;
    this._rcRetryAt = this._skewNode = this._ringWait = undefined;
    // 转弯轨迹和让行
    this.lcCarry = this.pts = this.cum = this.ts = undefined;
    this.pi = this.outLane = this.latExtraOut = this.jn = undefined;
    this._cl = this._clT = this.stuck = this._yTo = undefined;
    this._yToT = this._yAt = this.yieldT = this.pedWaitT = undefined;
    this.ghost = undefined;
    // 驾驶员和骑行参数
    this._stationary = this._duty = this._stress = this._attention = undefined;
    this._adhesion = this.reckless = this.slot = this.slotT = undefined;
    this.slotCd = this.vBike = undefined;
    // 可见性切换、近景灯光以及按需派出的出租车
    this._shownHeading = this._shownFar = this._lk = this._umb = undefined;
    this.hire = this.hireDriver = this.hireStop = this._impactAt = undefined;
  }
}

// Nearby buses are materialized from many timetable phases and models. The
// same update functions see every one; create a single stable object layout,
// instead of adding hot fields in the order each vehicle encounters a stop,
// light, lane movement or depot. Optional values deliberately remain undefined:
// the existing lifecycle and its original initialization still choose them.
class BusAgent {
  constructor(seed) {
    this.P = this.acc = this.ai = this.art = undefined;
    this.artic = this.blinkL = this.blinkR = this.blockT = undefined;
    this.cabinClock = this.cabinKey = this.cabinLeaving = this.cabinSeq = undefined;
    this.called = this.calledStopId = this.capacity = this.curStop = undefined;
    this.dead = this.decision = this.departT = this.depotBoarding = undefined;
    this.doorCount = this.doorLocalZ = this.doorT = this.doorWorldPos = undefined;
    this.driver = this.driverId = this.driverName = this.driverOnboard = undefined;
    this.driverStyle = this.dwell = this.efficiency = this.flash = undefined;
    this.fleetColor = this.fleetId = this.geo = this.grade = undefined;
    this.h = this.habit = this.height = this.honkCd = undefined;
    this.id = this.inService = this.kind = this.laneChangeT = undefined;
    this.laneCooldown = this.laneOffset = this.laneStep = this.laneTarget = undefined;
    this.len = this.line = this.lineId = this.mass = undefined;
    this.maxSpeed = this.mesh = this.opsPhase = this.opsTrip = undefined;
    this.panic = this.passengers = this.pers = this.pi = undefined;
    this.pitch = this.rev = this.ride = this.roadDir = undefined;
    this.roadEdge = this.roadNode = this.roll = this.s = undefined;
    this.shiftLabel = this.skipChance = this.speedFactor = this.state = undefined;
    this.stopDecel = this.stopIdx = this.tripKey = this.turnV = undefined;
    this.type = this.typeKey = this.v = this.wid = undefined;
    this.wrapId = this.x = this.y = this.z = undefined;
    this._adhesion = this._assignedFleetVehicle = this._attention = this._bendChoice = undefined;
    this._berth = this._berthZeroAt = this._bikeGate = this._bikeRetry = undefined;
    this._bodyHeight = this._brakeCue = this._centering = this._cl = undefined;
    this._clT = this._departure = this._dispKey = this._displayVersion = undefined;
    this._duty = this._emptyStopCheckAt = this._experiment = this._frontArm = undefined;
    this._hardStop = this._humanDrive = this._humanInspect = this._interval = undefined;
    this._jc = this._knocked = this._laneMirror = this._lastLine = undefined;
    this._lastPlayerGap = this._latV = this._lcWait = this._lcdRouteGeo = undefined;
    this._lcdRouteStops = this._legacyTurn = this._liftCue = this._lightVisits = undefined;
    this._lightWait = this._lineCounted = this._lineGap = this._lineGeo = undefined;
    this._lineIndex = this._lk = this._mLead = this._meetOffset = undefined;
    this._meetUntil = this._mergeStep = this._mergeYield = this._missedLink = undefined;
    this._missedStop = this._nl = this._opsDone = this._opsLeadKey = undefined;
    this._rightRedLine=undefined;
    this._paVisit = this._pack = this._pass = this._passHold = undefined;
    this._pedWarningAt = this._pedWarningT = this._plGap = this._plV = undefined;
    this._playerTerminalDwell = this._poleGeometry = this._poleLat = this._poleLatch = undefined;
    this._polesUp = this._pose = this._previewLine = this._previewUntil = undefined;
    this._priority = this._pullOut = this._pyObj = this._pyT = undefined;
    this._queueGate = this._queueHold = this._queueMerge = this._rampDrivePitch = undefined;
    this._rcBlocked = this._rcBooking = this._rcGrantT = this._rcKeyTag = undefined;
    this._rcKeys = this._rcNode = this._rcPendingExit = this._rcRetryAt = undefined;
    this._busApproach = this._busClaims = undefined;
    this._rearArm = this._recalling = this._reopened = this._rideYardReturn = undefined;
    this._roadDetail = this._roadSeam = this._routeSignal = this._scanAt = undefined;
    this._scanCar = this._seenA = this._seenLeader = this._seenSpeed = undefined;
    this._shownFar = this._shownHeading = this._skewNode = this._skip = undefined;
    this._skipChecked = this._slowT = this._squeeze = this._startDeparture = undefined;
    this._stationary = this._steer = this._stress = this._sweepPath = undefined;
    this._terminalIdle = this._turnGapStep = this._waitingSignal = this._watchSide = undefined;
    this._wheelMaxSteer = this._wheelSteerRate = this._wheelbase = this._wireAge = undefined;
    this._wireContact = this._yAt = this._yTo = this._yToT = undefined;
    this._yard = this._yardParkedBay = this._yawOff = this._yieldT = undefined;
    Object.assign(this, seed);
  }
}

function vehicleClearance(p,len,wid,q){
  const x=q.x-p.x,z=q.z-p.z,c=Math.abs(Math.cos(p.h-q.h)),s=Math.abs(Math.sin(p.h-q.h));
  return Math.max(Math.abs(x*Math.sin(p.h)+z*Math.cos(p.h))-(len+q.len*c+q.wid*s)*.5,
    Math.abs(x*Math.cos(p.h)-z*Math.sin(p.h))-(wid+q.wid*c+q.len*s)*.5,
    Math.abs(x*Math.sin(q.h)+z*Math.cos(q.h))-(q.len+len*c+wid*s)*.5,
    Math.abs(x*Math.cos(q.h)-z*Math.sin(q.h))-(q.wid+wid*c+len*s)*.5);
}
function conflictEta(dist,v,top,acc){
  dist=Math.max(0,dist);v=Math.min(top,Math.max(0,v));const t=(top-v)/acc,r=(v+top)*.5*t;
  return dist<=r?(Math.sqrt(v*v+2*acc*dist)-v)/acc:t+(dist-r)/top;
}
import {TramNetwork} from './tram/network.js';
export class Traffic {
  /**
   * @param scene THREE.Scene（可为 null：无渲染的逻辑模式）
   * @param factory 车辆/行人建模工厂（默认 vehicles.js，测试可注入 mock）
   */
  constructor(scene, city, signals, settings = {}, factory = V) {
    this.scene = scene; this.city = city; this.signals = signals; this.settings = settings; this.V = factory;
    this.screenCalendar = new BusCalendar();
    this.density = settings.trafficDensity ?? 1;
    this.cars = []; this.bikes = []; this.buses = []; this.peds = [];
    this.hash = new SpatialHash(25);
    this.obstacles = [];
    this.cwOcc = new Map();         // 斑马线占用 `${node}:${edge}` -> 人数
    this.trams = city.tram&&scene?.isScene ? new TramNetwork(this) : null;
    this.extraObstacles = [];       // 游览模式追加的障碍（玩家停放车辆）
    this._playerCw = null;          // 玩家当前占用的斑马线 key
    this.cwSt = new Map();          // 斑马线状态 key -> { peds: 正在过街的行人, blockT/last: 车辆被挡计时, hold: 车辆放行到何时, want: 有人在等 }
    this.junctionOcc = new Map();   // 无信号路口占用 node -> Set(agent)
    const yieldNode=city.seed===20261029?city.nodes[1092]:null;
    const shortYield=yieldNode&&!yieldNode.signal&&yieldNode.edges?.length===4&&[4091,11231,11274,13295].every(id=>yieldNode.edges.includes(id));
    // The 1092 measured short receiving link gets an earlier bounded window
    // for nonconflicting waiters; the active holder is never preempted.
    this.roadControl = new IntersectionController(reservationConflict,true,shortYield?new Map([[1092,{start:3,period:10,span:6}]]):null);
    this.roadControl.scopedNodes = new Set();
    this._rcPaths = new Map();
    this._approachCache = new Map(); // 进口车道功能表缓存
    this._stopBerths = new Map();    // 站台泊位分配 stopId -> Map(busId -> { s, berth, queue })
    this.meshPool = new Map();      // kind -> [mesh]
    this.time = 0; this._nid = 1;
    this._tmp = [];
    this._turnSamples = [];
    this._tmp2 = []; this._depotObs = []; this._op = []; this._q = { x: 0, z: 0, h: 0 }; this._none = {};
    this._tmpA = { pts: null, cum: null, pi: 0, latExtra: 0, latExtraOut: 0 };
    this.player = null;
    this.radius = 420;              // 社会车辆活动半径（以玩家为中心）
    this.mobileFactor = IS_MOBILE ? 0.8 : 1;   // 修复轮 2（D02）：只对手机 / 平板降密度；以前有触摸屏的笔记本也被降
    this.pedLOD = new PedLOD(scene, factory, { maxDetailed: settings.pedDetail ?? 36 });
    this.geoCache = new Map();
    this.stats = { cars: 0, bikes: 0, peds: 0, buses: 0, honks: 0, redRuns: 0, laneChanges: 0 };
    this._initBuses();
    const yards=city.busDepots || city.depots;
    if (Array.isArray(yards)&&yards.length) {
      this._ops=new BusDepotOperations(city,yards,factory,Math.max(1,Math.min(4, settings.timeScale||4)));
      this._opsRoadCache=new Map(); this._opsSnapshots=new Map();
      this._opsLive=new Map(); this._ops.compactLive=this._opsLive; this._opsFinished=new OpsHistory(); this._opsContinuity=new OpsHistory(historyTime); this._yardLocks=new Map();
    }
    // 新开游戏可换司机；无渲染的同种子回放完全确定，也可在设置里注入固定 driverSeed。
    const seed = settings.driverSeed ?? (scene ? Math.floor(Math.random() * 4294967296) : Math.floor(this._busClock * 1e6));
    this.driverSeed=seed;this.spawnSeed=_seed;this._drivers = new DriverDeck(seed);
    try { this.prewarmBuses(); } catch (e) { console.warn('[bus prewarm]', e); }
  }

  bindTramFlow(flow,hour) {
    if(!flow?.physicalTram)return;
    const net=this.trams;
    if(!net)throw Error('T1 network unavailable');
    if(net.passengers?.flow===flow)return;
    const start=flow.target??((hour*3600%86400)+86400)%86400;
    net.serviceScale=flow.tramScale;
    net.bindPassengerLedger(flow);
    net.absoluteSeconds=start;
    if(this._ops)this._ops.clock.value=start;
    else this._tramStart=start;
    if(flow.now==null)flow.advanceTo(start);
  }
  // Metro driving normally suspends road meshes and cars in tunnels.
  // Scheduled trams continue with their own remote physics, under the
  // same dispatch clock used on returning to the surface.
  updateUnderground(dt,tod) {
    const net=this.trams,flow=net?.passengers?.flow;
    if(!flow)return;
    const clock=this._ops?.clock??(this._railClock??=new BusServiceClock());
    if(this._tramStart!=null){clock.value=this._tramStart;this._tramStart=null;}
    const remote=this._remoteCamera??={x:1e6,z:1e6,noHash:true};
    this.player=remote;
    for(let j=this.extraObstacles.length-1;j>=0;j--)if(this.extraObstacles[j]?.tram)this.extraObstacles.splice(j,1);
    net.tick(dt,remote,tod);
    const now=clock.step(dt,tod,1,false);
    net.syncSchedule(now,1);
    flow.advanceTo(now);
  }
  setDensity(d) { this.density = clamp(d, 0, 2); }

  // ---------------- 工具 ----------------
  _mesh(kind) {
    if (!this.scene) return null;
    const pool = this.meshPool.get(kind);
    if (pool && pool.length) { const m = pool.pop(); m.visible = true; return m; }
    let m;
    if (kind === 'bicycle' || kind === 'ebike' || kind === 'moto') m = this.V.createBikeMesh(kind);
    else m = this.V.createCarMesh(kind);
    this.scene.add(m);
    return m;
  }
  _release(kind, m) {
    if (!m) return;
    m.visible = false;
    let pool = this.meshPool.get(kind); if (!pool) this.meshPool.set(kind, pool = []);
    pool.push(m);
  }
  /** 公交车道规则：与 lane_rules.js / 路面箭头共用同一份权限逻辑。 */
  maxLane(e, a, dir = a?.e===e?a.dir:1) {
    // Only a genuine upcoming right turn can plan to borrow the last lane.
    // This is a planning window; _laneChange still gates the lateral move.
    if (a?.e===e && dir===a.dir) {
      const sh=this._borrowPlan(a);
      if(sh && this.city.usableLength(e)-a.s<=sh.start+(a.driver?.signalTime??1.5)*a.v+a.len+6)
        return sh.lane;
    }
    return maxUsableLane(e, dir, { busLanePeak: this.busLanePeak, busOK: !!a?.busOK });
  }
  _rightBorrow(a) {
    if (!this.busLanePeak||a.busOK||a.bike||!a.e?.busLane||a.e.brt||a.decision?.tt!=='right')return null;
    const sh=this._approach(a.e,a.dir)?.sharedRight;
    return sh && sh.rightEdge===a.decision.edge?.id && sh.rightDir===a.decision.dir ? sh : null;
  }
  _borrowPlan(a){
    const sh=this._rightBorrow(a);
    return sh&&(a.decision.borrowOuter===true||a.lane===sh.lane||a.lc?.borrow)?sh:null;
  }
  _considerBorrow(a,U) {
    const sh=this._rightBorrow(a);
    if(!sh || a.decision.borrowOuter!=null || a.lc || a.lane===sh.lane || U-a.s>sh.start+30)return;
    const remaining=U-a.s, off=(sh.lane-a.lanePos)*a.e.laneWidth;
    // If a through bus or queued vehicle already occupies the rest of the
    // outer lane, a right-turning car should use the existing marked backup,
    // not merge merely to queue behind it or ask buses to brake.
    const lead=this.probe(a,a.x,a.z,a.h+(a.hOff||0),remaining+8,a.wid,a.len,off);
    const busy=lead.obj && (lead.gap<remaining-5) &&
      (lead.obj.kind==='bus'||lead.v<4||lead.gap<remaining*.5);
    a.decision.borrowOuter=!busy;
  }
  _approach(e, dir) {
    if (!e) return null;
    const k = e.id * 2 + (dir > 0 ? 1 : 0);
    let ap = this._approachCache.get(k);
    if (!ap) { ap = getApproachLanes(this.city, e, dir); this._approachCache.set(k, ap); }
    return ap;
  }
  endNode(e, dir) { return dir > 0 ? e.b : e.a; }
  startNode(e, dir) { return dir > 0 ? e.a : e.b; }
  timeFactor(t) {
    const g = (c, w) => { let d = Math.abs(t - c); d = Math.min(d, 24 - d); return Math.exp(-(d * d) / (2 * w * w)); };
    let f = 0.45 + 0.6 * g(8, 1.2) + 0.6 * g(18, 1.5) + 0.1 * g(13, 2);   // 平峰约 0.45，高峰约 1.0
    if (t < 5.5 || t > 23) f *= 0.25;
    return clamp(f, 0.1, 1.0);
  }

  /** 前向探测：返回前方最近障碍 {gap, v, obj}（heading 坐标系，latOff 为横向偏移） */
  probe(self, x, z, h, look, wid, len, latOff = 0, back = false, bend = null) {
    const fx = Math.sin(h), fz = Math.cos(h), rx = -fz, rz = fx;
    const sgn = back ? -1 : 1;
    const cx = x + rx * latOff + fx * sgn * look * 0.5, cz = z + rz * latOff + fz * sgn * look * 0.5;
    // A probe only reads its candidates and never adds to the hash. Walk
    // small dense rectangles directly in x / z / insertion order. Keep the
    // public query for sparse, wide and instrumented/custom indexes.
    const hash = this.hash, radius = look * 0.5 + 6;
    let grid = null, cell = 0, end = 0, last = 0, advance = 0, list;
    if (hash instanceof SpatialHash && hash.query === SpatialHash.prototype.query && radius >= 0 && radius <= 2 * hash.cell) {
      const x0 = Math.floor((cx - radius) / hash.cell) - hash.ix, x1 = Math.floor((cx + radius) / hash.cell) - hash.ix;
      const z0 = Math.floor((cz - radius) / hash.cell) - hash.iz, z1 = Math.floor((cz + radius) / hash.cell) - hash.iz;
      if (x0 >= 0 && x1 < 64 && z0 >= 0 && z1 < 64) {
        grid = hash.grid; cell = x0 * 64 + z0; end = x0 * 64 + z1;
        last = x1 * 64 + z1; advance = 63 - (z1 - z0);
      }
    }
    if (!grid) list = hash.query(cx, cz, radius, this._tmp);
    let best = Infinity, bv = 0, bo = null;
    const ghost = !!(self && self.ghost > 0), noCross = !!(self && self.ignoreCross > 0);
    const selfE = self && self.e ? self.e.id : -1, band = wid * 0.5 + 0.15;
    const none = this._none;
    scan: for (let i = 0; ;) {
      while (!list || i >= list.length) {
        if (!grid || cell > last) break scan;
        list = grid[cell++]; i = 0;
        if (cell > end) { cell += advance; end += 64; }
      }
      const o = list[i++];
      if (o.ref === self) continue;
      const dx = o.x - x, dz = o.z - z;
      const along = (dx * fx + dz * fz) * sgn;
      // 并线探测时恰好并排（along=0）的车也占用目标车道，不能被前后两个探针都跳过。
      if (along < 0 || (along === 0 && !latOff) || along > look + o.len) continue;
      const kind = o.kind, isPl = kind === 'player';
      if (ghost && kind !== 'ped' && !isPl) continue;                  // 防死锁
      const lat = dx * rx + dz * rz - latOff;
      // 横向包络含行人额外 0.9m 容差。明显在包络外的目标无需做角度计算。
      if (Math.abs(lat) > band + (o.len + o.wid) * 0.5 + 1) continue;
      const ch = Math.cos(o.h - h);
      // 步行/骑行的玩家与行人同样对待：横向容差加大、朝向不限（迎面走来也要停）
      const pedLike = kind === 'ped' || (isPl && o.ref && o.ref.ped);
      let gap;
      if (pedLike || back || ch > 0.97 || ch < -0.97 || o.len < 3) {
        let tol = (wid + o.wid) * 0.5 + 0.15;
        if (pedLike) tol += 0.9;
        if (Math.abs(lat) > tol) continue;
        // 对向车由中线隔开；但玩家逆行冲进本车道时要刹停
        if (ch < -0.5 && !pedLike && !(isPl && Math.abs(lat) < tol - 0.5)) continue;
        gap = along - (len + o.len) * 0.5;
      } else {
        // 斜向/横向的车（转弯、横穿、变道中）：按真实矩形判断是否伸进本车道，
        // 而不是只看中心点——否则长车的车头车尾挡在面前也“看不见”
        if (Math.abs(lat) > band + (o.len + o.wid) * 0.5) continue;
        if (ch < -0.5 && !isPl) continue;
        const sn = Math.sin(o.h - h), hl = o.len * 0.5, hw = o.wid * 0.5;
        const fa = ch * hl, fl = -sn * hl, ra = sn * hw, rl = ch * hw;
        const A0 = along + fa + ra, L0 = lat + fl + rl, A1 = along + fa - ra, L1 = lat + fl - rl;
        const A2 = along - fa - ra, L2 = lat - fl - rl, A3 = along - fa + ra, L3 = lat - fl + rl;
        let mn = Infinity;
        if (L0 >= -band && L0 <= band && A0 < mn) mn = A0;
        if (L1 >= -band && L1 <= band && A1 < mn) mn = A1;
        if (L2 >= -band && L2 <= band && A2 < mn) mn = A2;
        if (L3 >= -band && L3 <= band && A3 < mn) mn = A3;
        for (let k = 0; k < 4; k++) {
          const la = k === 0 ? L0 : k === 1 ? L1 : k === 2 ? L2 : L3, aa = k === 0 ? A0 : k === 1 ? A1 : k === 2 ? A2 : A3;
          const lb = k === 0 ? L1 : k === 1 ? L2 : k === 2 ? L3 : L0, ab = k === 0 ? A1 : k === 1 ? A2 : k === 2 ? A3 : A0;
          if ((la - band) * (lb - band) < 0) { const v = aa + (ab - aa) * (band - la) / (lb - la); if (v < mn) mn = v; }
          if ((la + band) * (lb + band) < 0) { const v = aa + (ab - aa) * (-band - la) / (lb - la); if (v < mn) mn = v; }
        }
        if (mn === Infinity) continue;
        gap = mn - len * 0.5;
      }
      if (noCross && ch < 0.8 && kind !== 'ped' && !isPl) continue;
      if (gap >= best) continue;
      // 高度（立交上下层）判断放在最后，且不再为每个候选复制整个对象
      if (self) {
        if (selfE >= 0 && o.ref && o.ref.e && o.ref.e.id === selfE && self.pitch) {
          const sy = self.y; self.y = (sy || 0) + Math.tan(self.pitch) * along * sgn;
          const ok = heightOverlap(self, o); self.y = sy;
          if (!ok) continue;
        } else if (!heightOverlap(self, o)) continue;
      } else if (!heightOverlap(none, o)) continue;
      // 只修正公交主探针的切线外推。继续找下一名候选，不能因此丢掉前车。
      if (bend && kind === 'ped' && gap > 3 && this._clearBendWalk(self, o, bend)) continue;
      best = gap; bv = Math.max(0, o.speed * ch); bo = o;
    }
    return { gap: best, v: bv, obj: bo };
  }

  // ---------------- 社会车辆生成 ----------------
  _pickEdgeNear(px, pz, rMin, rMax, bikeOnly = false) {
    const city = this.city, pl = this.player, hide = !this._spawnFirst && pl;
    // 同一帧、同一环带内的若干次生成共用路网候选，不缓存筛选结果或随机数。
    let pool = this._spawnPool;
    if (!pool || this._spawnRadius !== rMax || this._spawnX !== px || this._spawnZ !== pz) {
      this._spawnRadius = rMax; this._spawnX = px; this._spawnZ = pz;
      pool = this._spawnPool = city.edgesNear ? city.edgesNear(px, pz, rMax + 200) : city.edges;
    }
    if (!pool.length) return null;
    const hot = this._hot && rnd() < (this._hot.zone==='school' ? .48 : .62)*this._hot.strength ? this._hot : null;
    const nearby = hot && (hot.edges ??= (city.edgesNear?.(hot.x,hot.z,290) ?? pool).filter(edge => {
      const a = city.nodes[edge.a], dx = hot.x - a.x, dz = hot.z - a.z;
      const along = clamp(dx * edge.dir.x + dz * edge.dir.z, 0, edge.length);
      return !edge.elevated && !edge.gradeSep && !edge.ramp && distanceBelow(dx-edge.dir.x*along,dz-edge.dir.z*along,285);
    }));
    let fallback = null;
    for (let tries = 0; tries < 60; tries++) {
      const candidates = tries<22 && nearby?.length ? nearby : pool;
      const e = candidates[Math.floor(rnd() * candidates.length)];
      const w = SPAWN_WEIGHT[e.cls] ?? SPAWN_WEIGHT.secondary;
      if (rnd() > w) continue;
      const dir = e.oneway || (rnd() < 0.5 ? 1 : -1), U = city.usableLength(e);
      if (!canDrive(city, e, dir)) continue;
      if (bikeOnly && (e.closed || e.ramp || e.elevated || e.gradeSep || Math.abs(e.y0 || 0) > 0.5 || Math.abs(e.y1 || 0) > 0.5)) continue;
      if (U < 20) continue;
      if (bikeOnly && isMotorway(e)) continue;
      if (bikeOnly === 'bike' && !e.bikeW) continue;          // 没有非机动车道的边不生成非机动车
      const s = 5 + rnd() * (U - 40 > 0 ? U - 40 : U - 5);
      const p = city.laneCenter(e, dir, 0, s);
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d < rMin || d > rMax) continue;
      if (!bikeOnly && pl && Math.abs((p.y || 0) - (pl.y || 0)) > 3 && rnd() < 0.65) continue;
      if (hide && d < 340 && this._inView(p.x, p.z, pl)) continue;   // 生成点放到玩家视野外
      if (hot && distanceAbove(p.x-hot.x,p.z-hot.z,bikeOnly?165:275)) {
        fallback ??= {e,dir,s,p};
        if(tries<40) continue;
        return fallback;
      }
      return {e,dir,s,p,focused:!!hot};
    }
    return fallback;
  }
  /** 其他车辆的显示距离（m）：画质档位 × 设置里的视距倍率，见 gfx.js 的 vehView */
  vehView() { return (this.gfx && this.gfx.vehView) || 600; }
  /** 公交模型的显示距离（m） */
  busShowDist() { return Math.min(this.vehView(), 450); }
  /** 点是否落在玩家前方视野锥内（约 ±60°） */
  _inView(x, z, pl) {
    const dx = x - pl.x, dz = z - pl.z, d = Math.hypot(dx, dz) || 1;
    return (dx * Math.sin(pl.h || 0) + dz * Math.cos(pl.h || 0)) / d > 0.5;
  }
  // A hire is an additional ordinary car with an explicit, checked entry.
  // It never consumes an ambient vehicle slot or bypasses the spatial hash.
  spawnHire(spot,kind,mesh,initialSpeed=0) {
    const e=this.city.edges[spot.edge];
    if(!canDrive(this.city,e,spot.dir)||e.closed||e.ramp||e.busLane||e.roundaboutRole||
        spot.lane!==e.lanes-1||spot.s<15||this.city.usableLength(e)-spot.s<15||
        !['sedan','suv','taxi','mpv'].includes(kind))return null;
    const p=this.city.laneCenter(e,spot.dir,spot.lane,spot.s);
    // query() returns *whole cells*, including walkers on the sidewalk
    // or the opposite carriageway. Check the padded swept footprint here.
    const footprint={...p,len:5.45,wid:2.55,height:2};
    for(const b of this.hash.query(p.x,p.z,60,[])){
      if(!heightOverlap(p,b))continue;
      if(obbOverlap(footprint,b))return null;
      const dx=b.x-p.x,dz=b.z-p.z;
      const front=dx*Math.sin(p.h)+dz*Math.cos(p.h),side=dx*Math.cos(p.h)-dz*Math.sin(p.h);
      if(Math.abs(side)<2+(b.wid||1)/2 && Math.abs(front)<6+(b.len||1)/2+
        (front<0?Math.max(8,(b.speed||0)*1.9):Math.max(8,initialSpeed*1.9)))return null;
    }
    const a=this._spawnCar(0,0,0,0,{...spot,e,kind,mesh,initialSpeed});
    if(a){this.hireCount=(this.hireCount||0)+1;return a;}return null;
  }
  retireHire(a){
    if(!a?.hire)return false;
    const i=this.cars.indexOf(a);if(i<0)return false;
    this._despawn(this.cars,i);return true;
  }
  _spawnCar(px, pz, rMin, rMax, hire=null) {
    const c = hire || this._pickEdgeNear(px, pz, rMin, rMax); if (!c) return false;
    const kind = hire?.kind || weighted(CAR_KINDS);
    const a = new Agent(this._nid++);
    a.type = 'car'; a.kind = kind;
    a.busOK = !hire && kind === 'taxi' && rnd() < 0.05;
    const lane = hire ? c.lane : Math.floor(rnd() * (this.maxLane(c.e, a, c.dir) + 1));
    const p = this.city.laneCenter(c.e, c.dir, lane, c.s);
    if (!hire&&this.hash.query(p.x, p.z, 12, this._tmp).some(o => heightOverlap(p, o))) return false;
    const D = this._drivers.take(a);
    a.pers = D.pace < .3 ? 'calm' : D.pace > .75 ? 'aggressive' : 'normal';
    a.P = this._individual(PERS.normal, kind, a);
    tuneCarDriver(a);
    a.vf = 0.95 + rnd() * 0.1;
    [a.len, a.wid] = CAR_DIM[kind];
    Object.assign(a, { e: c.e, dir: c.dir, lane, lanePos: lane, s: c.s, mode: 'lane', route: [], lc: null,
      latExtra: 0, roll: 0, waitT: 0, blockT: 0, honkCd: 0, panic: 0, flash: 0, cutT: 0, lcCd: 2 + rnd() * 4, prevColor: null, decision: null });
    a.v = Math.min(this._v0(a, c.e) * 0.7, 10);
    if(hire){
      a.hire=true;a.lcCd=0;a.v=clamp(hire.initialSpeed,0,a.v);
      a.mesh=hire.mesh;
      if(a.mesh){a.len=a.mesh.userData.length;a.wid=a.mesh.userData.width;this.scene?.add(a.mesh);}
    }else a.mesh = this._mesh(kind);
    this._place(a);
    this.cars.push(a);
    // 立即登记到空间哈希：同一帧内（尤其首帧批量生成）后续车辆不会生成在它身上
    this.hash.add(obstaclePose(a,kind,a.len,a.wid,a.v,a.pitch||0,a.height,a.acc));
    return hire?a:true;
  }
  /** 每辆车独立的驾驶风格：性格基线 + 车型 + 个体随机抖动 */
  _individual(base, kind, a) {
    const j = (s) => 1 + (rnd() * 2 - 1) * s;
    const P = { ...base };
    P.v0 *= j(0.07); P.T *= j(0.22); P.s0 *= j(0.2); P.a *= j(0.2); P.b *= j(0.18);
    P.p = clamp(P.p * j(0.4), 0.05, 0.9); P.honk *= j(0.3); P.cool *= j(0.3);
    const M = { truck: [0.55, 0.8, 0.88, 1.25], van: [0.75, 0.9, 0.95, 1.1], mpv: [0.85, 0.95, 0.97, 1.05],
      suv: [.91, .96, .99, 1.055], taxi: [1.1, 1.05, 1.03, 0.9], sedan: [1, 1, 1, 1],
      pickup: [0.85, 0.92, 0.97, 1.05], minibus: [0.65, 0.85, 0.92, 1.2], moto: [1.25, 1.0, 1.0, 0.85] }[kind] || [1, 1, 1, 1];
    P.a *= M[0]; P.b *= M[1]; P.v0 *= M[2]; P.T *= M[3];
    const calm = a.pers === 'calm', agg = a.pers === 'aggressive';
    P.jUp = (calm ? 1.3 : agg ? 2.8 : 1.9) * j(0.25) * M[0];       // 加速度变化率上限
    P.jDn = (calm ? 1.8 : agg ? 4.5 : 2.8) * j(0.25);              // 制动变化率上限
    if (agg && rnd() < 0.35) P.yellow = 'go';                       // 少数激进司机抢黄灯
    return P;
  }
  _spawnBike(px, pz, rMin, rMax) {
    const c = this._pickEdgeNear(px, pz, rMin, rMax, 'bike'); if (!c) return false;
    const a = new Agent(this._nid++);
    a.type = 'bike'; a.kind = rnd() < 0.6 ? 'ebike' : 'bicycle';
    a.bike = true; a.busOK = true;
    const lane = c.e.lanes - 1;
    const p = this.city.laneCenter(c.e, c.dir, lane, c.s);
    if (this.hash.query(p.x, p.z, 6, this._tmp).some(o => heightOverlap(p, o))) return false;
    a.pers = a.kind === 'ebike' && rnd() < 0.3 ? 'aggressive' : 'normal';
    a.P = { ...PERS[a.pers], s0: 1.2, T: 1.0, a: a.kind === 'ebike' ? 1.5 : 0.9, b: 2 };
    a.reckless = a.pers === 'aggressive';
    const bw = c.e.bikeW, half = Math.max(0, bw / 2 - 0.4);
    a.slot = (rnd() * 2 - 1) * half; a.slotT = a.slot; a.slotCd = 4 + rnd() * 8;   // 非机动车道内的横向位置（可并行）
    a.vBike = a.kind === 'ebike' ? 5.5 + rnd() * 2.5 : 3.5 + rnd() * 1.5;
    a.len = 1.8; a.wid = 0.6;
    Object.assign(a, { e: c.e, dir: c.dir, lane, lanePos: lane, s: c.s, mode: 'lane', route: [], lc: null,
      latExtra: c.e.laneWidth / 2 + c.e.bikeW / 2 + a.slot,
      roll: 0, waitT: 0, blockT: 0, honkCd: 0, panic: 0, flash: 0, cutT: 0, lcCd: 1e9, prevColor: null, decision: null });
    const ax=p.x-Math.cos(p.h)*a.latExtra,az=p.z+Math.sin(p.h)*a.latExtra;
    if(this.hash.query(ax,az,6,this._tmp).some(o=>heightOverlap(p,o)&&distanceBelow(o.x-ax,o.z-az,(a.len+o.len)*.5+.5)))return false;
    a.v = a.vBike * 0.8;
    a.mesh = this._mesh(a.kind);
    this._place(a);
    this.bikes.push(a);
    this.hash.add(obstaclePose(a,'bike',a.len,a.wid,a.v));
    return true;
  }
  _despawn(list, i) {
    const a = list[i];
    this._skewForget(a);
    this._drivers.release(a);
    if(a.hire){this.hireCount--;a.mesh?.removeFromParent();}else this._release(a.kind, a.mesh);
    this._rcRelease(a);
    if (a._rcPendingExit) this._rcAdvanceExit(a, Infinity);
    if (a.jn != null) this.junctionOcc.get(a.jn)?.delete(a);
    list[i] = list[list.length - 1]; list.pop();
  }

  _v0(vehicle, edge) {
    if (vehicle.bike) return vehicle.vBike;
    const posted = edge.speedLimit / 3.6;
    let n =
      (edge.roundaboutRole === 'ring' ? Math.min(posted, RING_REFERENCE_V) : posted) *
      vehicle.P.v0 *
      vehicle.vf;
    if (this._weather === 'rain') {
      n *= 0.88;
    } else {
      if (this._weather === 'fog') {
        n *= 0.8;
      }
    }
    if (edge.rough) {
      n *= 0.85;
    }
    const o = this._hot;
    if (
      o &&
      vehicle.type === 'car' &&
      !isMotorway(edge) &&
      !edge.gradeSep &&
      !edge.elevated &&
      Number.isFinite(vehicle.x + vehicle.z)
    ) {
      const a = (vehicle.x - o.x) ** 2 + (vehicle.z - o.z) ** 2;
      if (a < 240 ** 2) {
        n *= 1 - (o.zone === 'mall' ? 0.31 : 0.18) * o.strength * (1 - a / 240 ** 2);
      }
    }
    if (vehicle.type === 'car' && isMotorway(edge)) {
      if (edge.ramp) {
        n = Math.min(n, this._rampV(edge));
      } else {
        if (edge.lanes > 1) {
          n *= 1.05 - 0.09 * clamp((vehicle.lane || 0) / (edge.lanes - 1), 0, 1);
          if (vehicle.kind === 'truck' || vehicle.kind === 'minibus') {
            n = Math.min(n, 25);
          } else {
            if (vehicle.kind === 'van' || vehicle.kind === 'pickup') {
              n = Math.min(n, 27.8);
            } else {
              if (vehicle.kind === 'moto') {
                n = Math.min(n, 22.2);
              }
            }
          }
        }
      }
    }
    return edge.roundaboutRole === 'ring'
      ? Math.min(n, posted, RING_REFERENCE_V)
      : vehicle.driver
        ? Math.min(n, posted)
        : n;
  }
  _shortSignalReach(node){
    const info=this.signals?.nodes?.get(node);if(!info)return false;
    if(info.shortTail!==undefined)return info.shortTail;
    const n=this.city.nodes[node],E=n.edges.map(id=>this.city.edges[id]);
    return info.shortTail=!n.grade&&!n.roundaboutId&&!info.rePaired&&!info.pedOnlyB&&E.length===4&&
      E.every(e=>e?.dir&&e.lanes===2&&!e.busLane&&!e.gradeSep&&!e.ramp&&!e.roundaboutRole)&&
      E.filter(e=>info.groups.get(e.id)==='A').length===2&&
      E.some(e=>this.city.usableLength(e)<Math.max(56,4.5*e.speedLimit/3.6+2)+(e.speedLimit/3.6)**2/4+7.2);
  }
  _ordinaryTurnSpeed(a,dc,ctx) {
    const e=a.e,out=dc?.edge;
    if (a.bike||!out||!['left','right','uturn'].includes(dc.tt)||e.ramp||out.ramp||
        e.gradeSep||out.gradeSep||e.roundaboutRole||out.roundaboutRole) return null;
    // Recheck the actual exit lane (including peak / BRT rules) each tick.
    // Only the immutable geometry is shared, never a speed or a right of way.
    const ol=this._outLane(a,dc), il=a.lane, longU=e===out && a.len>=6.5;
    const recent=this._decisionGeometry??=new WeakMap();
    let geo=recent.get(dc);
    if(!geo || geo.from!==e || geo.to!==out || geo.dir!==a.dir || geo.outDir!==dc.dir ||
        geo.lane!==il || geo.outLane!==ol || geo.longU!==longU){
      const key=e.id+':'+a.dir+':'+il+':'+out.id+':'+dc.dir+':'+ol+(longU ? ':longU' : '');
      const cache=this._turnGeometry??=new Map();
      geo=cache.get(key);
      if(!geo){
        const pts=carTurnCurve(this.city,dc.node,e,a.dir,il,out,dc.dir,ol,a);
        if(!pts||pts.length<2)return null;
        const hIn=Math.atan2(e.dir.x*a.dir,e.dir.z*a.dir),hOut=Math.atan2(out.dir.x*dc.dir,out.dir.z*dc.dir);
        geo={from:e,to:out,dir:a.dir,outDir:dc.dir,lane:il,outLane:ol,longU,
          angle:bendAngle(e,a.dir,out,dc.dir),k:pathCurvature(pts,hIn,hOut)};
        cache.set(key,geo);
      }
      recent.set(dc,geo);
    }
    const pace=a.driver?.pace??.5, long=(a.len||4.65)>6||(a.kind==='truck');
    return roadTurnTarget(dc.tt,geo.angle,geo.k,pace,surfaceGrip(ctx?.weather,ctx?.grip),
      (long?1.6:2.15)*(.87+.26*pace),Math.min(e.speedLimit,out.speedLimit)/3.6);
  }
  _ringCarV(a, d, ctx) {
    const from=a.e, to=d.edge;
    if (a.bike || !this.city.nodes[d.node]?.roundaboutId ||
        (from.roundaboutRole!=='ring' && to.roundaboutRole!=='ring')) return null;
    const lane = a.lanePos ?? a.lane;
    const outLane = this._outLane(a, d);
    let shape;
    if (a.mode === 'turn') {
      shape = d._ringDrivenProfile ??= this._ringCarProfile(from, a.dir, to, d.dir, a.pts);
    } else {
      const cache = this._ringTurnCurves ??= new Map();
      const key = from.id + ':' + a.dir + ':' + lane + '>' + to.id + ':' + d.dir + ':' + outLane;
      shape = Number.isInteger(lane) ? cache.get(key) : undefined;
      if (!shape) {
        const pts = this.city.turnCurve(d.node, from, a.dir, lane, to, d.dir, outLane);
        shape = this._ringCarProfile(from, a.dir, to, d.dir, pts);
        if (Number.isInteger(lane)) cache.set(key,shape);
      }
    }
    const gap = a.mode==='turn' ? -a.ts : this.city.usableLength(from)-a.s;
    const approachBrake = Math.max(.8,a.P.b*.9), margin=1.6+a.v*.75;
    const weather=ctx?.weather ?? this._weather;
    const ref=ringTurnV(a,from,to,0,weather,ctx?.grip);
    let target2=ref*ref+2*approachBrake*Math.max(0,gap-margin);
    for(let i=0;i<shape.length;i+=2){
      const room=gap+shape[i];
      // A long vehicle does not accelerate while its tail still sweeps the curve.
      if(room < -a.len*.5-1.3) continue;
      const v=ringTurnV(a,from,to,shape[i+1],weather,ctx?.grip);
      target2=Math.min(target2,v*v+2*approachBrake*Math.max(0,room-margin));
    }
    return Math.sqrt(target2);
  }
  _ringCarProfile(from,dir,to,outDir,pts) {
    const p=pts[0], q=pts[pts.length-1];
    // Actual curve with real inlet/outlet tangents; 6 m wheelbase-scale
    // heading window filters sampled Bezier vertices but sees abrupt joins.
    const curve=[{x:p.x-from.dir.x*dir*8,z:p.z-from.dir.z*dir*8}, ...pts,
      {x:q.x+to.dir.x*outDir*8,z:q.z+to.dir.z*outDir*8}];
    const cum=polyLen(curve), len=cum[cum.length-2]-8, sample=[], p0={},p1={};
    const hd=s=>{
      polyAt(curve,cum,s-3,0,p0);polyAt(curve,cum,s+3,0,p1);
      return Math.atan2(p1.x-p0.x,p1.z-p0.z);
    };
    const n=clamp(Math.ceil(len/2.5),2,64);
    for(let i=0;i<=n;i++){
      const s=len*i/n;
      sample.push(s,Math.abs(wrapA(hd(s+11)-hd(s+5)))/6);
    }
    return sample;
  }
  /** 匝道弯道安全车速：按与相邻匝道段的转角估算曲率，横向加速度取 2.2 m/s² */
  _rampV(e) {
    if (e._cv !== undefined) return e._cv;
    const city = this.city; let k = 0;
    for (const nid of [e.a, e.b]) for (const id of city.nodes[nid].edges) {
      const o = city.edges[id]; if (o === e || !o.ramp) continue;
      const sgn = (o.a === nid) === (e.a === nid) ? -1 : 1;             // 统一成沿行进方向的夹角
      const dot = clamp((e.dir.x * o.dir.x + e.dir.z * o.dir.z) * sgn, -1, 1);
      k = Math.max(k, Math.acos(dot) / Math.max(10, (e.length + o.length) / 2));
    }
    return (e._cv = clamp(k > 1e-4 ? Math.sqrt(2.2 / k) : 99, 8, e.speedLimit / 3.6));
  }
  /** 全部由立交/高架路段组成的节点（分流、合流、路段衔接点） */
  _mwNode(n) { if (n._mw === undefined) n._mw = n.edges.length > 0 && n.edges.every(id => this.city.edges[id].gradeSep); return n._mw; }
  /** 当前决策是否为“主线 → 出口匝道” */
  _exitTurn(a, ne) { return !!(ne && ne.ramp && a.e && !a.e.ramp && isMotorway(a.e)); }
  /** 路线前方 450 m 内是否要驶出主线（提前并入最外侧车道） */
  _exitSoon(a, U) {
    if (!a.route || !a.route.length) return false;
    let d = U - a.s;
    for (let i = 0; i < a.route.length && i < 6 && d < 450; i++) {
      const ne = this.city.edges[a.route[i].edge]; if (!ne) return false;
      if (ne.ramp) return true;
      d += ne.length;
    }
    return false;
  }
  /**
   * 合流点“虚拟前车”（见 motorway_merge.js）：按 (node, 出口边, 出口方向, 实际出口车道) 分组，
   * 同一步共用起始快照；连接段内真车先清空，dMin+3m 窗内按等待加权、主线优先和稳定 id 选先行者并短暂保持，
   * 后车在组内严格全序中只跟随更前者（无环）；出口储位不足时给出停线虚拟前车。
   */
  _mergeLead(a, node, distLine) {
    return motorwayMergeLead(this, a, node, distLine);
  }

  /** 由状态计算世界坐标 */
  _place(a) {
    if (a.mode === 'lane') {
      const e = a.e;
      const p = this.city.laneCenter(e, a.dir, a.lanePos, a.s, this._lanePose ??= {});
      const dx = e.dir.x * a.dir, dz = e.dir.z * a.dir;
      let sample;
      if (p.y == null || p.pitch == null || p.grade == null) {
        const along = this.city.nodeRadius(this.startNode(e, a.dir)) + a.s;
        sample = edgeSample(this.city, e, a.dir > 0 ? along / e.length : 1 - along / e.length);
      }
      a.x = p.x - dz * a.latExtra; a.z = p.z + dx * a.latExtra;
      a.y = p.y ?? sample.y; a.pitch = p.pitch ?? sample.pitch * a.dir; a.grade = p.grade ?? sample.grade;
      let h = p.h ?? Math.atan2(dx, dz);
      // 变道时车头先指向目标车道：本坐标系里右向量是 (-cos h, sin h)，h 减小才是向右偏（之前符号反了，看起来像车尾先甩过去）
      if (a.hOff) h -= a.hOff;                               // 变道偏航角（_laneChange 里算好并做了平滑）
      a.h = h; a.height = a.bike ? 1.8 : a.kind === 'truck' ? 3.4 : a.kind === 'minibus' ? 2.7 : a.kind === 'moto' || a.kind === 'pickup' ? 1.8 : 1.65;
    } else {
      const p = polyAt(a.pts, a.cum, a.ts, a.pi || 0, this._turnPose ??= {}); a.pi = p.i;
      const k = smooth(clamp(a.ts / a.cum[a.cum.length - 1], 0, 1));
      const off = a.latExtra * (1 - k) + a.latExtraOut * k;
      a.x = p.x - Math.cos(p.h) * off; a.z = p.z + Math.sin(p.h) * off; a.h = p.h; a.y = p.y; a.pitch = p.pitch; a.grade = p.grade;
    }
  }

  // Ambient destinations on the road we just used need not make a long
  // car turn at a short two-leg seam with nowhere for its tail to clear.
  // Keep the destination: use a legal onward path and append the untouched
  // original route after coming back through the seam in the other direction.
  _deferSeamUTurn(a,node,legs) {
    const city=this.city,incoming=a.e,first=legs[0],n=city.nodes[node],need=2*a.len+6;
    const surface=e=>e?.name===incoming.name&&!e.grade&&!e.gradeSep&&!e.ramp&&!e.roundaboutRole&&!e.closed&&!isMotorway(e);
    if(a.bike||a.type!=='car'||a.len<6.5||!first||first.edge!==incoming.id||first.dirSign!==-a.dir||
       !incoming.name||!surface(incoming)||n.signal||n.grade||n.edges.length!==2||city.usableLength(incoming)>=need)return null;
    const onward=[],seen=new Set([node]);let at=node,prior=incoming,dir=a.dir,distance=0;
    for(let i=0;i<6;i++){
      const j=city.nodes[at];
      if(j.edges.length!==2||j.signal||j.grade||j.roundaboutId)break;
      const edge=city.edges[j.edges.find(k=>k!==prior.id)];
      if(!surface(edge))break;
      const d=edge.a===at?1:-1;
      if(!canDrive(city,edge,d)||!canDrive(city,edge,-d)||
         (city.canTurn&&(!city.canTurn(at,prior,edge)||!city.canTurn(at,edge,prior)))||
         city.turnType(at,prior,dir,0,edge,d)!=='straight')break;
      const target=this.endNode(edge,d);
      if(seen.has(target)||(distance+=edge.length)>350)break;
      seen.add(target);onward.push({edge:edge.id,dirSign:d});
      const end=city.nodes[target];
      if((end.edges.length>=3||end.edges.length===1)&&!end.grade&&!end.roundaboutId&&
         city.usableLength(edge)>=Math.max(26,need)&&(!city.canTurn||city.canTurn(target,edge,edge))){
        return [...onward,...onward.slice().reverse().map(r=>({edge:r.edge,dirSign:-r.dirSign})),...legs];
      }
      at=target;prior=edge;dir=d;
    }
    return null;
  }
  /** 选下一段路 */
  _nextLeg(a) {
    const city = this.city;
    const node = this.endNode(a.e, a.dir);
    if (a.route.length && a.route[0].edge !== undefined) {
      const r = a.route[0];
      const re = city.edges[r.edge];
      if (canDrive(city, re, r.dirSign) && !(re.id === a.e.id && a.e.closed) && (!city.canTurn || city.canTurn(node, a.e, re)) && this.startNode(re, r.dirSign) === node) {
        if (this._ambientRoutes?.has(a.route)) {
          const detour=this._deferSeamUTurn(a,node,a.route);
          if(detour){this._ambientRoutes.add(detour);a.route=detour;return detour[0];}
        }
        return r;
      }
      a.route.length = 0;
    }
    if (rnd() < 0.6) {
      // 目的地限定在 1.5km 内（大城市中避免全图 A*）
      const N = city.nodesNear ? city.nodesNear(city.nodes[node].x, city.nodes[node].z, 1500) : null;
      const dest = N && N.length ? N[Math.floor(rnd() * N.length)] : Math.floor(rnd() * city.nodes.length);
      const p = city.findPath(node, dest);
      if (p && p.length && (!city.canTurn || city.canTurn(node, a.e, city.edges[p[0].edge])) && (!a.bike || p.every(l => { const e = city.edges[l.edge]; return !isMotorway(e) && !e.closed && !e.ramp; }))) {
        a.route=this._deferSeamUTurn(a,node,p)||p;
        (this._ambientRoutes??=new WeakSet()).add(a.route);
        return a.route[0];
      }
    }
    const all = outgoingLegs(city, node).filter(r => !(r.edge === a.e.id && a.e.closed) && (!city.canTurn || city.canTurn(node, a.e, city.edges[r.edge]))).filter(r => !a.bike || (!isMotorway(city.edges[r.edge]) && !city.edges[r.edge].ramp && !city.edges[r.edge].closed));
    const opts = all.filter(r => r.edge !== a.e.id);
    const r = pick(opts.length ? opts : all);
    if (!r) return null;
    a.route = [r];
    return r;
  }
  _desiredLane(a, tt) {
    const m = this.maxLane(a.e, a);
    if (a.bike) return a.e.lanes - 1;
    if (a.decision?.linkLane!=null && a.decision.linkLane<=m)return a.decision.linkLane;
    if (a.decision && this._exitTurn(a, a.decision.edge)) return m;     // 驶出主线：先并到最外侧车道
    const ap = this._approach(a.e, a.dir);
    if (ap && ap.lanes.length) {
      const pref = preferredLane(ap, tt, { busLanePeak: this.busLanePeak, busOK: !!a.busOK, currentLane: a.lane });
      if (pref >= 0) return Math.min(pref,m);
    }
    if (tt === 'left' || tt === 'uturn') return 0;
    if (tt === 'right') return m;
    return clamp(a.lane, 0, m);
  }
  _decide(a) {
    const city = this.city, r = this._nextLeg(a), node = this.endNode(a.e, a.dir);
    if (!r) { a.deadEnd = true; return; }
    a.deadEnd = false; const ne = city.edges[r.edge];
    const tt = city.turnType(node, a.e, a.dir, a.lane, ne, r.dirSign);
    a.decision = movementDecision(node,ne,r.dirSign,tt);
    if(this._rightBorrow(a)&&!a.lc)a.lcCd=0;
    // A short two-arm continuation has too little room for a full lane
    // change after the seam. Read the *next* marked approach while there
    // is still space to indicate, wait for a real gap and change upstream.
    if(!a.bike && tt==='straight' && a.route.length>1 && city.nodes[node].edges.length===2 &&
       !ne.gradeSep && !ne.ramp && !ne.roundaboutRole && ne.lanes===a.e.lanes &&
       city.usableLength(ne)<Math.max(38,ne.speedLimit/3.6*4)){
      const next=a.route[1],ap=this._approach(ne,r.dirSign);
      const out=ap?.exits.find(x=>x.edgeId===next.edge && x.dirSign===next.dirSign);
      if(out && out.turn!=='straight'){
        const lane=preferredLane(ap,out.turn,{busLanePeak:this.busLanePeak,busOK:!!a.busOK,currentLane:a.lane});
        if(lane>=0 && canLaneTurn(this._approach(a.e,a.dir),lane,tt,{busLanePeak:this.busLanePeak,busOK:!!a.busOK})){
          a.decision.linkLane=lane;
          if(a.lane!==lane && !a.lc)a.lcCd=0;
        }
      }
    }
  }
  _laneOK(a, tt, ne = a.decision && a.decision.edge) {
    if (a.bike || a.e.lanes === 1) return true;
    const m = this.maxLane(a.e, a);
    if (this._exitTurn(a, ne)) return motorwayEntryAllowed(this, a);
    const ap = this._approach(a.e, a.dir);
    if (ap && ap.lanes.length && ap.exits.some(ex => ex.turn === tt)) {
      return canLaneTurn(ap,a.lane,tt,{busLanePeak:this.busLanePeak,busOK:!!a.busOK||a._busLaneDrain===a.e});
    }
    if (tt === 'left' || tt === 'uturn') return a.lane === 0;
    if (tt === 'right') return a.lane >= m;
    return a.lane <= m || a.busOK;
  }
  _fixDecision(a) {
    const city = this.city, node = a.decision.node, opts = [];
    for (const id of city.nodes[node].edges) {
      const ne = city.edges[id], ds = ne.a === node ? 1 : -1;
      if (!canDrive(city, ne, ds) || (ne.id === a.e.id && a.e.closed) || (city.canTurn && !city.canTurn(node, a.e, ne)) || (a.bike && (ne.closed || ne.ramp || isMotorway(ne)))) continue;
      const tt = city.turnType(node, a.e, a.dir, a.lane, ne, ds);
      if (this._laneOK(a, tt, ne) && !(tt === 'uturn' && city.nodes[node].edges.length > 1)) opts.push(movementDecision(node,ne,ds,tt));
    }
    const detour=opts.length&&nearestDetour(city,a,opts);
    if(detour){a.decision=detour.o;a.route=[{edge:detour.o.edge.id,dirSign:detour.o.dir},...detour.legs];return;}
    if (opts.length) { a.decision = pick(opts); a.route.length = 0; a.route.push({ edge: a.decision.edge.id, dirSign: a.decision.dir }); }
  }
  // 环内优先：沿单向上游计算到达进口的剩余里程，不把邻近出口或对面环道当成来车。
  _roundaboutBusy(a, n, distLine) {
    const city = this.city, ring = n.roundaboutId;
    // Cache immutable graph distances, never vehicles or priority grants.
    const cache = this._ringMerges ??= new Map();
    let up = cache.get(n.id);
    if (!up) {
      up = new Map();
      let at = n, span = 0;
      while (span < 77) {
        const e = at.edges.map(id => city.edges[id]).find(e => e.roundaboutRole === 'ring' && e.roundaboutId === ring && e.b === at.id);
        if (!e || up.has(e.id)) break;
        up.set(e.id, span); span += e.length; at = city.nodes[e.a];
      }
      cache.set(n.id, up);
    }
    if (distLine < 0) { a._ringWait = null; return false; } // front bumper has committed
    const rad = city.nodeRadius(n), ownLen = a.len || 4.6;
    const toMerge = distLine + rad + ownLen;
    const v = Math.max(.1, a.v || 0), accel = Math.max(.5, a.P?.a || 1);
    const tHit = (d,s,ac) => 2*d/(Math.sqrt(s*s+2*ac*d)+s);
    const tClear = Math.max(tHit(toMerge,v,accel), toMerge / Math.max(4,v)) + .8;
    const tFront = tHit(Math.max(0,distLine + rad*.62 - ownLen*.2),v,Math.max(1.8,accel*1.6));
    const near = distLine < Math.max(4, v * .9);
    if (a._ringWait?.node !== n.id) a._ringWait = {node:n.id, since:Infinity};
    if (!near) a._ringWait.since=Infinity;
    else if (!Number.isFinite(a._ringWait.since)) a._ringWait.since = this.time;
    const query = this.hash.query(n.x, n.z, 79, this._tmp);
    for (const o of query) {
      const r = o.ref;
      if (!r || r === a || o.kind === 'ped' || !heightOverlap(a, o)) continue;
      let e = r.e || city.edges[r.roadEdge];
      if (!e && o.kind === 'player') {
        const lane = city.nearestLane(o.x, o.z, o.y || 0);
        if (lane.onRoad) e = city.edges[lane.edge];
      }
      if (r.roadNode === n.id) return true;
      if (!e || e.roundaboutId !== ring) continue;
      const half = (o.len || 4)*.5;
      // A ring vehicle actually exiting here diverges before the entry merge.
      const exiting = e.roundaboutRole === 'ring' && r.decision?.node === n.id && r.decision.edge?.roundaboutRole === 'approach';
      if (exiting && !r.lc && !r.bike && !a.bike && r.len<=7.2 && ownLen<=7.2) continue;
      // On another arm a vehicle already moving onto its exit no longer
      // passes our merge point. Require both tail clearance and separation.
      if (r.mode==='turn' && r.jn!==n.id && r.decision?.edge?.roundaboutRole==='approach' &&
          e.roundaboutRole==='ring' && r.ts>half+REAR_CLEARANCE && !r.bike && !a.bike &&
          distanceAbove(o.x-n.x,o.z-n.z,rad+half+ownLen+2))continue;
      if (r.mode === 'turn' && r.decision?.edge?.roundaboutRole === 'ring') {
        if (r.jn === n.id) {
          const left=r.cum[r.cum.length-1]-r.ts;
          const s=Math.max(0,r.v||0);
          // Behind a moving tail: allow approach in parallel, not shared merge occupancy.
          if (s>.8 && (left+half+1.8)/s+.4 < tFront) continue;
          return true;
        }
        e = r.decision.edge; // same-frame merge at the preceding arm is circulating traffic, too
      }
      const A = city.nodes[e.a], along = (o.x - A.x) * e.dir.x + (o.z - A.z) * e.dir.z;
      if (e.roundaboutRole === 'approach') {
        // Two entry lanes share a single receiving lane. Among heads actually near the line
        // the earlier arrival wins, with stable ID as a simultaneous-arrival tie-breaker.
        let other = Infinity;
        if (r.mode === 'lane' && r.decision?.node === n.id) other = city.usableLength(e)-r.s-half-.3;
        else if (r._nl?.node === n.id) other = r._nl.d;
        if (other < 0 || (other < Math.max(4,(r.v||0)*.9) && r._ringWait?.node === n.id &&
            (r._ringWait.since < a._ringWait.since || (r._ringWait.since === a._ringWait.since && r.id < a.id)))) return true;
        continue;
      }
      if (e.roundaboutRole !== 'ring') continue;
      if (e.a === n.id) {
        const need=rad+half+(a.P?.s0||2)-along;
        if (need>0 && (o.speed<1 || need/o.speed+.5 >= tFront)) return true;
        continue;
      }
      if (!up.has(e.id)) continue;
      // Check the contiguous, already chosen downstream route. If it leaves the ring
      // before reaching this merge, it does not own anyone else's entry gap.
      if (r.route?.length && r.decision?.edge?.id === r.route[0].edge) {
        let offBefore=false;
        for (const leg of r.route) {
          const ne=city.edges[leg.edge];
          if (ne.roundaboutRole!=='ring'){offBefore=ne.roundaboutId===ring;break;}
          if(ne.a===n.id)break;
        }
        if(offBefore && !r.lc && !r.bike && !a.bike && r.len<=7.2 && ownLen<=7.2) continue;
      }
      const d = Math.max(0, up.get(e.id) + e.length - along - half);
      const speed = Math.max(0,o.speed || 0);
      if (speed>1 && (d + half*2 + rad*.8 + 1.8)/speed+.5 < tFront) continue;
      if (d < 4 || (speed > .2 && Math.max(tHit(d,speed,1.3), d / Math.max(speed,7)) < tClear)) return true;
    }
    return false;
  }
  // ---------------- 路口内冲突预判（路径占用） ----------------
  /** 记录玩家航向变化率，用于预测玩家接下来几秒扫过的区域（每帧调用一次） */
  _trackPlayer(pl, dt) {
    if (!pl) return;
    const prev = this._plH;
    const yr = prev === undefined || dt <= 0 ? 0 : clamp(wrapA(pl.h - prev) / dt, -1.2, 1.2);
    this._plYr = this._plYr === undefined ? yr : this._plYr + (yr - this._plYr) * Math.min(1, dt * 6);
    this._plH = pl.h;
    this._plLane = undefined;
  }
  /** 玩家正驶向路口且相对本车有先行权 */
  _playerROW(a, pj) {
    if (!pj || pj.inJunction != null || pj.d > 70) return false;
    const sg = this.signals;
    if (sg && sg.isSignalized && sg.isSignalized(pj.node)) {
      const st = sg.rawState(pj.node, pj.e.id);
      return !!st && (st === 'green' || st.color === 'green');
    }
    const tt = a.decision ? a.decision.tt : 'straight';
    const ae = a.e || (a.roadEdge != null ? this.city.edges[a.roadEdge] : null);      // AI 公交没有 a.e，用它当前所在路段
    return tt !== 'straight' || !ae || roadRank(pj.e.cls) > roadRank(ae.cls);
  }
  /** 玩家当前所在车道/路口（每帧只算一次） */
  _playerLane() {
    if (this._plLane !== undefined) return this._plLane;
    const pl = this.player, city = this.city;
    let r = null;
    if (pl && !pl.noHash && !pl.ped && city.nearestLane) {
      const ln = city.nearestLane(pl.x, pl.z, pl.y || 0);
      if (ln && ln.onRoad) {
        const e = city.edges[ln.edge];
        // 以车头朝向判断行驶方向（逆行/转弯中以实际朝向为准）
        const dir = Math.cos(pl.h - Math.atan2(e.dir.x, e.dir.z)) >= 0 ? 1 : -1;
        const s = dir === ln.dirSign ? ln.s : city.usableLength(e) - ln.s;
        r = { e, dir, node: dir > 0 ? e.b : e.a, d: city.usableLength(e) - s - (pl.len || 12) * 0.5, inJunction: ln.inJunction,
          laneIdx: ln.laneIdx, lateral: ln.lateral, rightWay: dir === ln.dirSign };
      }
    }
    return (this._plLane = r);
  }
  /** 转弯模式车辆在路口轨迹上里程 sd 处的位置（含非机动车的横向偏移；超出轨迹后沿出口方向直线延伸） */
  _previewBike(a) {
    const d=a.decision,e=d.edge,lane=this._outLane(a,d);
    const pts=this.city.turnCurve(d.node,a.e,a.dir,a.lane,e,d.dir,lane);
    if(!pts?.length)return null;
    return {pts,cum:polyLen(pts),latExtra:a.latExtra,latExtraOut:this._bikeExitOffset(a,e)};
  }
  _bikeExitOffset(a,e) {
    const max=Math.max(0,e.bikeW/2-.4);
    return e.bikeW?e.laneWidth/2+e.bikeW/2+clamp(a.slot||0,-max,max):e.laneWidth/2-.45;
  }
  _turnPos(a, sd, out, planar = false) {
    const L = a.cum[a.cum.length - 1];
    const p = polyAt(a.pts, a.cum, Math.min(sd, L), a.pi || 0, out, planar);
    let x = p.x, z = p.z;
    if (sd > L) { x += Math.sin(p.h) * (sd - L); z += Math.cos(p.h) * (sd - L); }
    const lo = a.latExtraOut || 0, li = a.latExtra || 0;
    if (lo || li) { const k = smooth(clamp(sd / L, 0, 1)), off = li * (1 - k) + lo * k; x -= Math.cos(p.h) * off; z += Math.sin(p.h) * off; }
    out.x = x; out.z = z; out.h = p.h;
    return out;
  }
  /**
   * 车辆 o 接下来要占用的区域：一串圆心 [x, z, d]，d 为该点距 o 车头的里程（车身上的点 d<=0）。
   * 路口内的社会车用真实转弯轨迹，公交用线路轨迹，玩家按当前车速和转向率外推；其余只算车身。每帧缓存。
   */
  _claim(o) {
    const r = o.ref;
    if (r._clT === this.time && r._cl) return r._cl;
    const c = r._cl || (r._cl = []); c.length = 0; r._clT = this.time;
    const len = o.len || 4, hl = len * 0.5, fx = Math.sin(o.h), fz = Math.cos(o.h);
    // 车身：一排圆，首尾两个圆贴住前后保险杠，保证车角也被覆盖
    const hw = Math.min(hl, (o.wid || 1.8) * 0.5), span = len - 2 * hw, nb = Math.max(1, Math.ceil(span / (hw * 1.8))) + 1;
    for (let k = 0; k < nb; k++) { const t = nb === 1 ? 0 : -hl + hw + (span * k) / (nb - 1); c.push(o.x + fx * t, o.z + fz * t, t - hl); }
    const v = o.speed || 0, q = this._q;
    if (o.kind === 'player') {
      if (v > 0.3) {
        const H = clamp(v * 3.5, 3, 44), yr = this._plYr || 0;
        let x = o.x + fx * hl, z = o.z + fz * hl, h = o.h, turned = 0;
        for (let d = 2; d <= H; d += 2) {
          const dh = clamp((yr * 2) / Math.max(v, 1.5), -0.35, 0.35);
          if (Math.abs(turned + dh) < 1.6) { h += dh; turned += dh; }
          x += Math.sin(h) * 2; z += Math.cos(h) * 2; c.push(x, z, d);
        }
      } else for (let d = 2; d <= 10; d += 2) c.push(o.x + fx * (hl + d), o.z + fz * (hl + d), d);   // 停着的玩家：正前方一小段（只给“右转横穿公交道”的判断用，其它规则不理会静止车的预测轨迹）
    } else if (r.mode === 'turn' && r.pts) {
      const L = r.cum[r.cum.length - 1], end = L + 8;
      turnSweep(r, c, r.ts + hl + 1, end, null, 3, hl);
    } else if (o.kind === 'bus' && r._yard) {
      // The previous road geometry is no longer valid inside a yard. A bus
      // stopped before its give-way line must never make road traffic stop
      // for the driveway it has not occupied.
      const yard = r._yard;
      if (v > .3 && (yard.returning || yard.committed)) {
        const limit = yard.returning && !yard.owns ? yard.apron : yard.length;
        for (let s = yard.s + hl + 1; s <= Math.min(limit, yard.s + hl + 14); s += 2) {
          const p = yardPathPose(yard.points, s);
          c.push(p.x, p.z, s - yard.s - hl);
        }
      }
    } else if (o.kind === 'bus' && r.geo && r.state === 'drive') {
      const H = clamp(v * 5, 10, 72);
      busSweep(this, r, c, H, hl, true);
    }
    // 预测圆心的精确包围盒；同一障碍物在本帧通常会被多辆车同时询问。
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < c.length; i += 3) {
      const x = c[i], z = c[i + 1];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    c.x0 = x0; c.x1 = x1; c.z0 = z0; c.z1 = z1;
    c.runs = null; // Every fresh prediction invalidates equal-length old bounds.
    return c;
  }
  /** 本车接下来的行驶轨迹采样 [x, z, d, hx, hz]，d 为距本车车头的里程 */
  _ownPath(a, H, distLine) {
    const P = this._op; P.length = 0;
    const hl = a.len * 0.5, q = this._q;
    if (a.mode === 'turn') {
      turnSweep(a, P, 0, H, null, 5, a.ts + hl);
      return P;
    }
    const fx = Math.sin(a.h), fz = Math.cos(a.h);
    const x0 = a.x + fx * hl, z0 = a.z + fz * hl, dJ = Math.max(0, distLine + 0.3);
    let d = 0;
    for (; d <= Math.min(H, dJ); d += 2) P.push(x0 + fx * d, z0 + fz * d, d, fx, fz);
    const dc = a.decision;
    if (dc && H > dJ) {
      // 预取进入路口后的轨迹（与实际进入路口时用的同一条曲线；变道后重算）
      const rePaired = !!this.signals?.nodes?.get(dc.node)?.rePaired;
      if (!dc._pts || dc._lane !== a.lane || dc._peak !== this.busLanePeak ||
          dc._permit !== !!a.busOK || dc._paired !== rePaired || dc._from !== a.e ||
          dc._inDir !== a.dir || dc._to !== dc.edge || dc._toDir !== dc.dir || dc._turn !== dc.tt) {
        const ol = this._outLane(a, dc);
        dc._peak = this.busLanePeak; dc._permit = !!a.busOK; dc._paired = rePaired;
        dc._from = a.e; dc._inDir = a.dir; dc._to = dc.edge; dc._toDir = dc.dir; dc._turn = dc.tt;
        let pts = carTurnCurve(this.city,dc.node, a.e, a.dir, a.lane, dc.edge, dc.dir, ol,a);
        if (!pts || pts.length < 2) pts = null;
        dc._pts = pts; dc._cum = pts ? polyLen(pts) : null; dc._lane = a.lane; dc._ol = ol;
      }
      if (dc._pts) {
        const tmp = this._tmpA; tmp.pts = dc._pts; tmp.cum = dc._cum; tmp.pi = 0;
        tmp.latExtra = a.latExtra || 0; tmp.latExtraOut = a.bike ? (a.latExtra || 0) : 0;
        turnSweep(tmp, P, d, H, Math.max(0, d - dJ), 5, hl);
      }
    }
    return P;
  }
  // A full short connector blocks two junctions at once. Bounded age credit
  // only when real waiting vehicles occupy that lane AND spill into its actual
  // upstream bend. Never bypass an existing conflict grant or an occupied exit.
  _spillCredit(a){
    const e=a.e,U=this.city.usableLength(e);
    if(U>38||e.gradeSep||e.ramp||e.roundaboutRole)return 0;
    const origin=this.startNode(e,a.dir), occ=this.junctionOcc.get(origin);
    if(!occ?.size)return 0;
    const key=e.id+':'+a.dir+':'+a.lane;const cache=this._spillAges??=new Map(),old=cache.get(key);
    if(old && this.time-old.at<.5)return old.n;
    let spill=0;for(const r of occ)if(r.type==='car'&&!r.bike&&r.mode==='turn'&&r.v<1.2&&
       r.decision?.edge===e&&r.decision.dir===a.dir&&r.outLane===a.lane)spill+=r.len+2;
    let inside=0;
    if(spill){
      const p=this.city.laneCenter(e,a.dir,a.lane,U*.5),list=this.hash.query(p.x,p.z,U*.5+14,this._spillList??=[]);
      for(const o of list){const r=o.ref;if(r?.type==='car'&&!r.bike&&r.mode==='lane'&&r.e===e&&r.dir===a.dir&&
         Math.abs(r.lanePos-a.lane)<.55&&r.v<1.2)inside+=r.len+2;}
    }
    // No special treatment for one stopped car, nor any permanent main-road rank.
    const n=spill && inside>=U*.49 ? Math.min(26,(inside+spill)/Math.max(7,U)*18):0;
    cache.set(key,{at:this.time,n});return n;
  }
  // Read-only with respect to the controller: a braking preview must not
  // replace or release a live booking. The actual request uses the same path.
  _rcPlan(a, node) {
    const tt = a.decision.tt;
    const outLane = this._outLane(a, a.decision);
    const changing = !!(a.lc?.phase === 'move' || Math.abs((a.lanePos ?? a.lane) - a.lane) > .03);
    // 必须记录实际出口道：公交专用道启闭会让两股直行汇到同一车道。
    const body = sweepClass(a, changing);
    // The current approach and its upstream transit preview normally use
    // the same immutable connection. Never cache a permit or a wait age.
    const cached = a._rcBooking?.plan;
    if (cached && !changing && a.e !== a.decision.edge && cached.node === node &&
        cached.from === a.e.id && cached.dir === a.dir && cached.lane === a.lane &&
        cached.to === a.decision.edge.id && cached.outDir === a.decision.dir &&
        cached.outLane === outLane && cached.tt === tt && cached.body === body) return cached;
    const keyTag = `${a.e.id}:${a.dir}:${a.lane}:${a.decision.edge.id}:${a.decision.dir}:${outLane}:${tt}:${+changing}:${body}${a.e===a.decision.edge && a.len>=6.5 ? ':longU' : ''}`;
    let path = this._rcPaths.get(keyTag);
    if (!path) {
      path = reservePath(this.city, node, a, outLane, changing, body, true);
      path.keyTag = keyTag;
      this._rcPaths.set(keyTag, path);
    }
    return path;
  }
  // Enrol only a local simultaneous launch, never a city scan. The grant
  // still uses the normal swept geometry, priorities and occupied-key checks.
  // Other mouths keep their established immediate policy.
  _simultaneousRoadBatch(a,node,distLine) {
    const ctl=this.roadControl, n=this.city.nodes[node];
    if(!ctl.scopedNodes||!ctl._inStep||a.v>.8||distLine<0||distLine>1||a.lc||a.bike||
       !n||ctl.hasRequests(node)||ctl.scopedNodes.has(node))return;
    const heads=[a], plans=[];
    for(const o of this._junctionVehicles(n,this.city.nodeRadius(n)+14)){
      const r=o.ref;
      if(!r||r===a||r.type!=='car'||r.bike||r.lc||r.mode!=='lane'||r.v>.8||
          r.decision?.node!==node||heads.includes(r))continue;
      const gap=this.city.usableLength(r.e)-r.s-r.len*.5-.3;
      if(gap>=0 && gap<=1)heads.push(r);
    }
    if(heads.length<3)return;
    for(let i=0;i<heads.length;i++) for(let j=i+1;j<heads.length;j++){
      const p=heads[i],q=heads[j];
      if(p.e!==q.e||p.dir!==q.dir||p.lane===q.lane||p.decision.tt!=='straight'||
         q.decision.tt!=='straight'||p.decision.edge!==q.decision.edge)continue;
      const b=plans[i]??=this._rcPlan(p,node),c=plans[j]??=this._rcPlan(q,node);
      if(reservationConflict(b,c)||reservationConflict(c,b))continue;
      for(let k=0;k<heads.length;k++){
        if(k===i||k===j||heads[k].e===p.e)continue;
        const x=plans[k]??=this._rcPlan(heads[k],node);
        if(reservationConflict(b,x)&&reservationConflict(c,x)){ctl.scopedNodes.add(node);return;}
      }
    }
  }
  _rcRequest(a, node, distLine) {
    if (node == null || !a.decision) return { granted: true };
    if (a._rcNode != null && a._rcNode !== node) this._rcRelease(a);
    const nd = this.city.nodes[node];
    if (!nd || nd.edges?.length < 3 || this.signals?.isSignalized?.(node)) return { granted: true };
    this._simultaneousRoadBatch(a,node,distLine);
    const tt = a.decision.tt, path = this._rcPlan(a, node), keyTag = path.keyTag;
    if (a._rcNode === node && a._rcKeyTag && a._rcKeyTag !== keyTag) this._rcRelease(a);
    if (!a._rcKeys) { a._rcKeys = [path.node === node && path.tt !== 'uturn' ? keyTag + ':veh:' + a.id : keyTag]; a._rcKeyTag = keyTag; }
    // 优先级与防饥饿统一到预约权重：主路与直行有天然先行优势，但等待年龄随时间增长，确保支路/转弯车不会无限饿死
    const rankBonus = Math.max(0, (roadRank(a.e.cls) || 1) - 1) * 4 + (tt === 'straight' ? 2 : 0);
    const effWait = (a.waitT || 0) + rankBonus + this._spillCredit(a);
    const booking = path.node === node && !a.lc && !a.bike && this._laneOK(a, tt)
      ? (a._rcBooking ??= { plan: path, travel: 0, noseOffset:a.len*.5+.3 }) : path;
    const p = this.roadControl.request({ node, id: a.id, conflictKeys: a._rcKeys, path: booking, waitAge: effWait });
    a._rcNode = node; a._rcBlocked = p.blockedBy;
    if (p.granted) { if (a._rcGrantT == null) a._rcGrantT = this.time; }
    else a._rcGrantT = null;
    return p;
  }
  _rcRelease(a, exitDistance = null) {
    const node = a._rcNode;
    if (node != null) {
      // 进口预约和前一个路口的车尾保护分开。短连接段上，两者可以同时存在。
      const clearance = a.len * 0.5 + REAR_CLEARANCE;
      if (exitDistance != null && exitDistance <= clearance && this.roadControl.isGranted(node, a.id)) {
        (a._rcPendingExit ??= []).push({ node, left: clearance - exitDistance,
          booking:a._rcBooking, edge:a.decision?.edge, dir:a.decision?.dir, lane:a.outLane });
      } else this.roadControl.release(node, a.id);
    }
    a._rcBooking = null; a._rcNode = null; a._rcKeys = null; a._rcKeyTag = null; a._rcBlocked = null; a._rcGrantT = null;
  }
  _rcAdvanceExit(a, travel) {
    // 按车身实际前进里程结算（包括下一段转弯曲线），停车等待不消耗保护距离。
    const pending = a._rcPendingExit;
    for (let i = pending.length - 1; i >= 0; i--) {
      const p = pending[i];
      // Keep the physical tail reservation. Advance the individual
      // conflict envelope only along a verified continuation of its lane.
      if(p.booking?.verified && a.mode==='lane' && a.e===p.edge && a.dir===p.dir &&
          !a.lc && !a.lcCarry && a.lane===p.lane && a.lanePos===a.lane &&
          (a.hOff ?? 0)===0 && (a.latExtra ?? 0)===0 && Number.isFinite(travel))
        p.booking.travel+=travel;
      else if(p.booking) {
        // The controller still owns this object. Keep the full conflict envelope when continuation fails.
        p.booking.travel=0;
        p.booking.verified=false;
        p.booking=null;
      }
      p.left -= travel;
      if (p.left < 0) { this.roadControl.release(p.node, a.id); pending.splice(i, 1); }
    }
    if (!pending.length) a._rcPendingExit = null;
  }
  /** 出口车道能否容下整车、跟车间距和路口清空余量。只认实有排队，不因短路段本身判死路。 */
  // A short connector between junctions is not a holding bay for every
  // vehicle in the upstream turn. Count only an actual queue on the receiving
  // lane, and vehicles already INSIDE the upstream bend bound for that lane.
  _linkedExit(edge,dir){
    return edge && !edge.gradeSep && !edge.ramp && !edge.roundaboutRole &&
      this.city.usableLength(edge)<38 && this.city.nodes[this.endNode(edge,dir)]?.edges.length>=3;
  }
  _shortQueueReserved(a, edge, dir, lane, need){
    if(!this._linkedExit(edge,dir))return false;
    const node=this.startNode(edge,dir),occ=this.junctionOcc.get(node);
    const U=this.city.usableLength(edge);
    // Reserve space for vehicles already committed, plus a slow queue
    // anywhere on the short link, including buses and ongoing lane changes.
    let committed=0,load=0,slow=false;
    if(occ)for(const r of occ) if(r!==a && r.mode==='turn' && !r.bike &&
        r.decision?.edge===edge && r.decision.dir===dir && r.outLane===lane)
      committed+=r.len+Math.max(1,r.P?.s0??2);
    const pos=this.city.laneCenter(edge,dir,lane,U*.5);
    const list=this.hash.query(pos.x,pos.z,U*.5+16,this._shortSeen??=[]);
    for(const o of list){
      const r=o.ref;
      if(!r||r===a||r.bike||!heightOverlap(a,r)) continue;
      const bus=o.kind==='bus';
      if(bus ? r.roadEdge!==edge.id || r.roadDir!==dir :
          r.mode!=='lane'||r.e!==edge||r.dir!==dir||r.s<0) continue;
      const index=bus?edge.lanes-1+(r.laneOffset||0)/edge.laneWidth:r.lanePos??r.lane;
      if(Math.abs(index-lane)>.58 && r.lc?.target!==lane)continue;
      if(o.speed<2.5)slow=true;
      load+=o.len+Math.max(1,r.P?.s0??2);
      if(!bus&&o.speed<=1.5 && r.s-r.len*.5<need+committed)return true;
    }
    // Free-flowing short links are not queues. Never require an empty link
    // to store an entire long vehicle when both junctions are clear.
    return (slow||committed>0) && load+committed+need>U;
  }
  _exitBlocked(a, edge, dir, lane, ring = false) {
    if (!edge || edge.gradeSep || (!ring && edge.roundaboutRole) || edge.ramp) return false;
    const need = a.len + REAR_CLEARANCE + (a.P?.s0 ?? 2);
    if(!ring && this._shortQueueReserved(a,edge,dir,lane,need))return true;
    const p = this.city.laneCenter(edge, dir, lane, 0);
    const fx = edge.dir.x * dir, fz = edge.dir.z * dir;
    const list = this.hash.query(p.x, p.z, need + 12, this._tmp, true);
    for (const o of list) {
      if (o.ref === a || o.kind === 'ped' || o.kind === 'bike' || o.ref?.ped || o.speed > 1.5) continue;
      const dx = o.x - p.x, dz = o.z - p.z, s = dx * fx + dz * fz;
      if (s < -o.len * 0.5 || s > need + o.len * 0.5 + 1) continue;
      const cos = Math.cos(o.h - p.h);
      if (cos < 0.9 || !heightOverlap(p, o)) continue;
      const sin = Math.abs(Math.sin(o.h - p.h));
      const half = (o.len * cos + o.wid * sin) * 0.5;
      if (s + half <= 0 || s - half >= need) continue;
      if (Math.abs(dz * fx - dx * fz) < (a.wid + o.wid * cos + o.len * sin) * 0.5 + 0.1) return true;
    }
    return false;
  }
  /** 进入路口后驶入出口道的车道（匝道汇入主线进最外侧；右转靠外、左转/掉头靠内、直行保持） */
  _outLane(a, d) {
    const e = a.e;
    // Multi-lane turns at a signal: retain the lane's rank across the turn,
    // instead of merging adjacent parallel turning streams onto a single lane.
    if (!a.bike && this.signals?.nodes?.get(d.node)?.rePaired && (d.tt==='left'||d.tt==='right') &&
        this.city.nodes[d.node]?.edges.length>=3 && !e.ramp && !d.edge.ramp && !e.gradeSep && !d.edge.gradeSep) {
      const maxIn=this.maxLane(e,a,a.dir);
      const maxOut=maxUsableLane(d.edge,d.dir,{busLanePeak:this.busLanePeak,busOK:!!a.busOK});
      if (Number.isInteger(a.lane) && a.lane>=0 && a.lane<=maxIn && maxOut>0) {
        const marks=this._approach(e,a.dir).lanes;
        let rank=0;
        for(let i=d.tt==='left'?0:maxIn; i!==a.lane; i+=d.tt==='left'?1:-1)
          if (marks[i]?.turns.includes(d.tt)) rank++;
        if(rank>0) return d.tt==='left'?Math.min(rank,maxOut):Math.max(0,maxOut-rank);
      }
    }
    // 两臂等宽的道路弯折没有横向出口。几何虽可判成“右转”，
    // 两条合法行车道仍须各自接续，不能都倒向外道造成弯内强制抢道。
    if (!a.bike && (d.tt==='left' || d.tt==='right') && this.city.nodes[d.node]?.edges.length===2 &&
        this._approach(e,a.dir)?.continuation===d.edge.id) {
      return Math.min(a.lane,maxUsableLane(d.edge,d.dir,{busLanePeak:this.busLanePeak,busOK:!!a.busOK}));
    }
    return a.bike ? d.edge.lanes - 1 : (e.ramp && !d.edge.ramp && isMotorway(d.edge)) ? this.maxLane(d.edge, a, d.dir)
      : (d.tt === 'right' ? this.maxLane(d.edge, a, d.dir) : d.tt === 'left' || d.tt === 'uturn' ? 0 : Math.min(a.lane, this.maxLane(d.edge, a, d.dir)));
  }
  /**
   * 防御性让行：本车轨迹与“已经在路口里/已经来不及停下”的车辆（含玩家、公交）要占用的区域相交时，
   * 在冲突区前减速停车，让对方先走，不再看见转弯车还直接冲过去。
   * 对方正在让行（它自己在减速等我）且还没挡住我的路时，按路权正常通过。返回应停位置距车头的距离或 Infinity。
   */
  _pathYield(a, distLine, node) {
    let H = clamp((a.v * a.v) / 4 + 10, 14, 54);
    if (a.mode !== 'turn') {
      if (distLine > H) {
        // 下一路口在预测范围外，不能拿上个路口的虚拟前车继续制动。
        this._clearPathLead(a);
        return Infinity;
      }
      if (distLine < 14) H = Math.min(54, Math.max(H, distLine + 34));     // 进路口前把整个路口内的轨迹都看一遍
    }
    return this._pathYieldP(a, this._ownPath(a, H, distLine), H, node, a.mode !== 'turn');
  }
  _clearPathLead(a) {
    a._plGap = Infinity; a._plV = 0; a._squeeze = false; a._pyObj = null;
  }
  // 以道路法线投影两车完整矩形，连同并线剩余量检查。只处理同一直道内的相向会车。
  _separateMeeting(a,o) {
    const r=o.ref,e=this.city.edges[a.roadEdge];
    if(!e||e.oneway||e.gradeSep||e.ramp||e.roundaboutRole||r.roadEdge!==e.id||
       a.roadNode!=null||r.roadNode!=null||!a.roadDir||a.roadDir!==-r.roadDir||
       !Number.isFinite(a.laneStep+r.laneStep+a.laneOffset+r.laneOffset))return false;
    const sn=e.dir.x*a.roadDir,cs=e.dir.z*a.roadDir,h=Math.atan2(sn,cs);
    const dx=o.x-a.x,dz=o.z-a.z, ahead=dx*sn+dz*cs,sep=dx*cs-dz*sn;
    if(Math.cos(a.h-h)<.97||Math.cos(o.h-h)>-.97||sep<=0)return false;
    const clearTime=Math.max(0,ahead+(a.len+o.len)*.5)/Math.max(1,a.v+r.v);
    if([a,r].some(v=>v._nl&&v._nl.d<clearTime*v.v+2))return false;
    const half=(a.wid+o.wid)*.5;
    const yaw=(a.len*Math.abs(Math.sin(a.h-h))+o.len*Math.abs(Math.sin(o.h-h)))*.5;
    const inward=v=>Math.max(0,v.laneOffset-v.laneStep);
    const gap=sep-half-inward(a)-inward(r);
    if(sep-half-yaw<.28||gap<.44)return false;
    if(gap<1.3 && ahead>-(a.len+o.len)*.5 && clearTime<4.2) a._meetUntil=this.time+.65;
    return true;
  }
  // 跨直行路口时两辆车可能已分属相邻路段。只消除有足够净距、局部切线
  // 相向的采样对的长车转弯余量，后续每个可能交叉的采样点仍重新判定。
  _parallelSample(a,o,P,i,C,j,dx,dz){
    const sx=P[i+3],sz=P[i+4],hl=o.len*.5;
    const actual=C[j+2]<=0, q=j+3<C.length?j+3:j;
    const p=j>=3&&C[j-1]>0?j-3:j;
    const x=actual?Math.sin(o.h):C[q]-C[p], z=actual?Math.cos(o.h):C[q+1]-C[p+1];
    const l=Math.hypot(x,z);
    if(l<.001 || (x*sx+z*sz)>(actual?-.948:-.986)*l)return false;
    if(actual){
      // 当前车身已按偏航采样。直接投影整车四角，避免在车头采样圆上把外摆算两遍。
      const center=(o.x-P[i])*sz-(o.z-P[i+1])*sx;
      const extent=(o.wid*Math.abs(x*sx+z*sz)+o.len*Math.abs(x*sz-z*sx))*.5;
      return center-extent-a.wid*.5>.21;
    }
    const gap=dx*sz-dz*sx-(a.wid+o.wid)*.5;
    if(gap<.38)return false;
    // 车头切线偏转大、车尾仍在交叉时不缩减保护范围。
    const prev=Math.max(0,i-15);
    if(sx*P[prev+3]+sz*P[prev+4]<.993)return false;
    const yaw=Math.abs(sx*z-sz*x)/l;
    if(gap<.32+hl*yaw)return false;
    if(gap<1.3 && P[i+2]<Math.max(24,a.v*3.5))a._meetUntil=this.time+.65;
    return true;
  }
  _meetingSpace(b,e){
    if(!e||b._pass||b._lcWait||b.roadNode!=null||!(b._meetUntil>this.time)||b.v<1||
       b.laneStep>-.9*e.laneWidth||Math.abs(b.laneOffset-b.laneStep)>.31||b._nl?.d<15)return 0;
    const offset=Math.min(.22,(e.laneWidth-b.wid)*.5-.12);
    if(!(offset>0))return 0;
    const sn=e.dir.x*b.roadDir,cs=e.dir.z*b.roadDir,h=Math.atan2(sn,cs);
    for(const o of this.hash.query(b.x,b.z,42,this._meetPeers??=[])){
      if(o.ref===b||!heightOverlap(b,o))continue;
      const dx=o.x-b.x,dz=o.z-b.z,delta=o.h-h,v=o.speed||0;
      const x=dz*sn-dx*cs+(b.laneOffset-b.laneStep),z=dx*sn+dz*cs;
      const side=x-v*Math.sin(delta)*1.3,front=z+(v*Math.cos(delta)-b.v)*1.3;
      const w=(o.wid||.7)+Math.abs(Math.sin(delta))*(o.len||1);
      if(Math.max(x,side)>0 && Math.min(x,side)<(b.wid+w)*.5+offset+(o.kind==="ped"||o.kind==="bike"?.9:.4) &&
         Math.min(z,front)<(b.len+(o.len||1))*.5+3 && Math.max(z,front)>-(b.len+(o.len||1))*.5-3)return 0;
    }
    return offset;
  }
  _pathYieldP(a, P, H, node, entry = false) {
    this._clearPathLead(a);
    const v = a.v, n = P.length / 5;
    if (n < 2) return Infinity;
    const mi = (n >> 1) * 5, mx = P[mi], mz = P[mi + 1];
    const list = this.hash.query(mx, mz, H * 0.5 + 18, this._tmp2, true);
    const nd = node != null ? this.city.nodes[node] : null, nR = nd ? this.city.nodeRadius(nd) + 2 : 0;
    const ghost = a.ghost > 0, prio = a.decision ? PRIO[a.decision.tt] ?? 1 : 1.5;
    const skew=a._skewNode===node;
    let best = Infinity, who = null;
    // 原采样点的精确包围盒。跨路口轨迹相隔时，不再逐点重复与同一包围盒比较；
    // 相交/擦边时继续执行下面原有逐点圆覆盖、顺序及路权逻辑。
    let px0 = Infinity, px1 = -Infinity, pz0 = Infinity, pz1 = -Infinity;
    for (let i = 0; i < P.length; i += 5) {
      const px = P[i], pz = P[i + 1];
      if (px < px0) px0 = px; if (px > px1) px1 = px;
      if (pz < pz0) pz0 = pz; if (pz > pz1) pz1 = pz;
    }
    for (const o of list) {
      const r = o.ref;
      if (!r || r === a || o.kind === 'ped') continue;
      const isPl = o.kind === 'player';
      if (isPl && r.ped) continue;
      if(node!=null && a.mode==='turn' && ['left','uturn'].includes(a.decision?.tt) &&
          r?.type==='car' && r.decision?.tt==='straight' && (this._ordinaryCross(node)||this._multiLaneConflict(node)) && this._crossCommitted(a,r,node))continue;
      if (ghost && !isPl) continue;
      // 候选：路口内的车（真实轨迹）、公交、玩家；以及车身停在本车要经过的路口范围内的车（排队溢出）
      const inJ = r.mode === 'turn';
      if(skew&&this._skewUncommitted(a,r,node))continue;
      if (!inJ && !isPl && o.kind !== 'bus') {
        if (!nd || r.mode !== 'lane' || distanceAbove(o.x-nd.x,o.z-nd.z,nR)) continue;
      }
      if (!heightOverlap(a, o)) continue;
      // 对方静止时只留很小的余量（可以贴着慢慢过去），运动中留足余量
      const still = (o.speed || 0) < 0.5;
      // 长车（公交）转弯时车头外摆、车尾内切，扫过的范围比中心线两侧半个车宽要大：多留一点
      const rr = (a.wid + o.wid) * 0.5 + (still ? 0.12 : isPl ? 0.55 : 0.3) + (!still && (o.len || 4) > 9 && !isPl ? 0.7 : 0), rr2 = rr * rr;
      const far = H + (o.len || 4) + 40;
      if (Math.abs(o.x - P[0]) > far || Math.abs(o.z - P[1]) > far) continue;
      const meeting=a.kind==='bus' && o.kind==='bus' && !r._yard && !a._yard &&
        Math.cos(a.h-o.h)<-.9 && !still;
      const straight=meeting && this._separateMeeting(a,o);
      const C = this._claim(o);
      const yieldingBus=a.bike && o.kind==='bus' && yieldingBeside(this,a,r);
      const x0 = C.x0 - rr, x1 = C.x1 + rr, z0 = C.z0 - rr, z1 = C.z1 + rr;
      if (px1 < x0 || px0 > x1 || pz1 < z0 || pz0 > z1) continue;
      // A rider passing a yielding bus still checks its current, full
      // body. Do not extrapolate the bus through its own stop target.
      const margin=yieldingBus?(a.wid+o.wid)*.5+.5:rr;
      const threshold=yieldingBus?margin*margin:rr2;
      // 本车轨迹上最早的冲突点 i0，以及对方到达/离开冲突区的里程
      const parallel=meeting&&(straight||a._nl?.tt==='straight'||r._nl?.tt==='straight'||
        a.roadNode!=null||r.roadNode!=null);
      const grouped=!yieldingBus&&C.length>=48&&rr>=0;
      let runs=grouped?C.runs:null;
      let i0=-1,iL=-1,jIn=1e9,jOut=-1e9,hx=0,hz=0,limit=n;
      for(let i=0;i<limit;i++){
        const px=P[i*5],pz=P[i*5+1];
        if (px < x0 || px > x1 || pz < z0 || pz > z1) continue;
        let hit = false;
        // A yielding bus is a 3101 exception: do not group-skip its
        // current-body-only path. For other paths keep the exact order and
        // distance arithmetic, skipping only certainly separate groups.
        if(grouped&&!runs)runs=C.runs=pointRuns(C,C,C.length/3,true);
        scanClaims: for (let j = 0, k = 0; j < C.length;) {
          const run = runs && runs[k++], end = run ? run.end : C.length;
          if (run && outsideRun(run,px,pz,rr,rr)) { j=end; continue; }
          for (; j < end; j += 3) {
            if(yieldingBus && C[j+2]>0)break scanClaims;
            const dx=C[j]-px,dz=C[j+1]-pz;
            if(dx*dx+dz*dz<threshold){
              if(parallel&&this._parallelSample(a,o,P,i*5,C,j,dx,dz))continue;
              hit = true; const dj = C[j + 2]; if (dj < jIn) jIn = dj; if (dj > jOut) jOut = dj;
            }
          }
        }
        if(hit&&i0<0){i0=i;hx=P[i*5+3];hz=P[i*5+4];limit=Math.min(n,i+6);}
        if (hit) iL = i;
      }
      if (i0 < 0) continue;
      // 同向（跟驰关系）交给跟车模型；对向擦肩（各自左转）不算冲突，玩家除外
      const ch = Math.sin(o.h) * hx + Math.cos(o.h) * hz;
      const dA = P[i0 * 5 + 2];
      const vB = o.speed || 0, inZone = jIn <= 0.6;
      const tA = dA / Math.max(v, 1.5), tAout = (dA + a.len + 2) / Math.max(v, 1.5);
      const dBin = Math.max(0, jIn), tBin = dBin / Math.max(vB, 0.7), tBout = (Math.max(0, jOut) + (o.len || 4) + 1) / Math.max(vB, 0.7);
      // 右转要横穿右侧的公交专用道/外侧车道：右后方直行过来的任何机动车（公交、玩家或普通社会车）都不是“跟在我后面的车”，而是被我横穿的车——按交叉冲突让行
      let hook = false;
      if (ch > 0.5 && o.kind !== 'bike' && a.decision && a.decision.tt === 'right' && !a.bike) {
        const ox = Math.sin(o.h), oz = Math.cos(o.h), ddx = a.x - o.x, ddz = a.z - o.z;
        hook = ddx * -oz + ddz * ox < -1.2 && ddx * ox + ddz * oz > -(o.len || 4) * 0.5 && Math.cos(o.h - a.h) > 0.3;
      }
      if (ch > 0.8 && !hook) {
        // 同向：弯道上的前车（直线探测会漏掉航向已经偏开的前车）或正要并进我这条轨迹的车，按跟驰处理
        let gap = Infinity;
        // 对方在我后面（例如刚从上一个路口拐进我这条车道）：是它跟我，不是我让它
        const fwdO = (o.x - a.x) * Math.sin(a.h) + (o.z - a.z) * Math.cos(a.h);
        // （只在两车现在就同向时才这样判断；我还横着、正要拐进它那条路时，它在我“身后”不代表它在跟我）
        if (Math.cos(o.h - a.h) < 0.75) { /* 汇入：走下面的汇合判断 */ }
        else if (!isPl) { if (fwdO < (a.len || 4) * 0.3) continue; }
        else {
          // 玩家：只有它整车都在我后面（真的在跟我），或者它停在我旁边不动时才不管；并排往同一条车道汇时让玩家先走
          if (fwdO + (o.len || 4) * 0.5 < -(a.len || 4) * 0.5 + 1) continue;
          if (fwdO < (a.len || 4) * 0.3 && vB < 0.5) continue;
        }
        if (inZone) gap = dA - 0.3;
        else if (vB > 0.5 && (dBin < dA - 1 || (isPl && dBin < dA + 5) || (Math.abs(dBin - dA) <= 1 && String(r.id) < String(a.id)))) {
          // 它并进来时我离汇合点还有多远：对方比我快就会自己拉开，不必为一辆从旁边开过去的车刹停（否则一串车经过时会被永远压在原地）
          gap = Math.max(0.5, dA - dBin - (o.len || 4) * 0.8, dA - v * (dBin / Math.max(vB, 1)) - (o.len || 4) * 0.8);
        }
        if (gap < a._plGap) { a._plGap = gap; a._plV = vB * ch; }
        continue;
      }
      const mineTo = a._yTo === r.id && r.id !== undefined && this.time - a._yToT < 0.5;      // 我一直在让它
      const theirsTo = r._yTo === a.id && this.time - r._yToT < 0.5;                          // 它一直在让我
      let yieldTo = false;
      if (inZone) {
        // 冲突只在车头这一小段、往前开反而离开对方：慢慢开走，不要互相顶着不动
        if (vB < 1 && dA < 1.2 && iL - i0 <= 1) { a._squeeze = true; continue; }
        // 双方都快停住时必须只有唯一赢家：直行优先于转弯，同优先级按稳定 id。
        // 否则双方都会把对方视为“正在让我”，形成互撞或永久互等。
        if (still && vB < 0.5) {
          const pB = r.decision ? PRIO[r.decision.tt] ?? 1 : 1.5;
          const aWins = prio > pB || (prio === pB && String(a.id) < String(r.id));
          yieldTo = !aWins;
        } else {
          // 对方车身已经横在我的路上：除非它马上就走完，否则必须等
          yieldTo = !(vB > 1 && tBout + 0.8 < tA);
        }
        if (still) a._squeeze = true;
      } else if (vB > 0.5) {
        if (tBout + 0.8 < tA && !mineTo) continue;            // 我到之前它早已通过
        if (isPl) {
          // 玩家：已经进了路口，或以现在的车速停不下来 → 让；玩家还远、能停住（例如正在接近红灯）→ 不管
          const pj = this._playerLane();
          let committed = (pj && pj.inJunction != null) || dBin < (vB * vB) / 7 + 1 || (r.indicator && r.indicator !== 'off' && r.indicator !== 'hazard' && dBin < 9);
          // 玩家有路权（绿灯直行；无灯路口上本车是转弯车或玩家走的是更高等级的路）且几秒内就到：必须让，不能抢在玩家前面拐出去
          if (!committed && vB > 2.5 && tBin < 5.5 && this._playerROW(a, pj)) committed = true;
          if (!committed) continue;
          yieldTo = !(tAout + 1.5 < tBin && v > 4 && dBin > 10);   // 只有能在玩家到达前完整通过、且玩家还有一段距离时才不让
        } else if (theirsTo && !mineTo) continue;             // 单向历史：对方确实一直在让我才沿用；双向互指必须重新仲裁，不能双方都走
        else if (mineTo && !theirsTo) yieldTo = true;
        else {
          const cantStop = dBin < (vB * vB) / 7;
          const forced = r._force !== undefined && this.time - r._force < 0.25;   // 对方等了太久、已决定强行通过
          let first;                                           // 对方先走？
          if (entry && inJ) first = !(tAout + 1.0 < tBin);     // 还没进路口的车更保守：要能在对方到达前完整通过冲突区才进
          else {
            // 直行优先于转弯、转弯优先于掉头；优先级高的一方只有在对方明显先到时才让
            const pB = r.decision ? PRIO[r.decision.tt] ?? 1 : 1.5, bias = prio > pB ? 1.5 : prio < pB ? -1.5 : 0;
            first = bias === 0 && Math.abs(tBin - tA) < 0.3 ? String(r.id) < String(a.id) : tBin + bias < tA;
          }
          yieldTo = cantStop || forced || first;
        }
      } else if (hook && a.mode === 'lane' && dBin < 12 && (isPl || r.state === 'drive')) yieldTo = true;   // 公交/玩家就停在右边停止线上：绿灯一亮它先走，我再横穿公交道右转
      if (!yieldTo) continue;
      const ds = Math.max(0, dA - (isPl ? 2.2 : 1.4) - rr * 0.5);
      // 对方还没到、我会先到而且已经刹不住了：与其停在它的行驶路线上，不如尽快通过
      if (!inZone && Math.abs(ch) < 0.6 && tA < tBin && (v * v) / (2 * Math.max(0.2, ds)) > 5.5) continue;
      // 右转横穿公交道时车头已经伸进去了：停在公交道里最糟，继续开出去
      if (hook && !inZone && ds <= 0.2 && a.mode === 'turn') continue;
      if (ds < best) { best = ds; who = o; }
    }
    a._pyObj = who;
    if (who && who.ref.id !== undefined) { a._yTo = who.ref.id; a._yToT = this.time; }
    return best;
  }
  _signalPlan(a, node) {
    const d=a?.decision;
    if (a?.type!=='car' || !d || d.node!==node || !d.edge || a.lc || a.lcCarry || a.bike ||
        (a.mode!=='lane' && a.mode!=='turn') || !this._laneOK(a,d.tt)) return null;
    const body=sweepClass(a,false);
    if (!body) return null;
    const out=a.mode==='turn'?a.outLane:this._outLane(a,d);
    if(out>maxUsableLane(d.edge,d.dir,{busLanePeak:this.busLanePeak,busOK:!!a.busOK})) return null;
    // The current decision is short-lived; invalidate on any lane/body/exit change.
    if (d._sp?.body===body && d._sp.from===a.e.id && d._sp.lane===a.lane &&
        d._sp.to===d.edge.id && d._sp.outLane===out && d._sp.validMode===a.mode) return d._sp.plan;
    const cache=this._sigPaths ??= new Map();
    const key=node+':'+a.e.id+':'+a.dir+':'+a.lane+':'+d.edge.id+':'+out+':'+body;
    let plan=cache.get(key);
    if (!plan) {plan=reservePath(this.city,node,a,out,false,body);if(cache.size>=768)cache.clear();cache.set(key,plan);}
    if (plan.node!==node || (a.mode==='turn' && !bookedTurnMatches(plan,a,a.lane))) plan=null;
    d._sp={body,from:a.e.id,lane:a.lane,to:d.edge.id,outLane:out,validMode:a.mode,plan};
    return plan;
  }
  _differentWindow(a,b,node){
    if(!b?.decision || b.decision.node!==node || a.bike || b.bike || a.e===b.e ||
       b.type!=='car' || b.lc || b.lcCarry || a.type!=='car')return false;
    const p=this._signalPlan(a,node), q=p&&this._signalPlan(b,node);
    if(!q)return false;
    const s=a.mode==='turn'?a.ts:a.s-this.city.usableLength(a.e);
    const t=b.mode==='turn'?b.ts:b.s-this.city.usableLength(b.e);
    return separateArrival(p,q,s,a.v,t,b.v);
  }
  _signalSplit(a, b, node) {
    if (a?.decision?.tt!=='right' || b?.decision?.tt!=='right' || a.e===b.e || a.decision.node!==node || b.decision.node!==node || !this.signals?.isSignalized?.(node)) return false;
    // Do not change the discharge order while an unprotected left, U-turn,
    // straight stream or unmodelled vehicle shares the immediate approaches.
    // This check concerns live traffic only, not the programmed demand or route.
    const info=this.signals.nodes.get(node), scenes=this._signalScenes??=new WeakMap();
    let state=scenes.get(info);
    if(!state || state.at!==this.time) {
      if(!state){state={};scenes.set(info,state);}
      state.at=this.time;
      const nd=this.city.nodes[node], list=this.hash.query(nd.x,nd.z,this.city.nodeRadius(nd)+75,this._rightScene??=[]);
      state.onlyRight=true;
      for(const obj of list){
        const r=obj.ref;
        if(!r || r.type!=='car') {state.onlyRight=false;break;}
        if(obj.kind==='ped' || obj.kind==='bike' || obj.kind==='bus' || obj.kind==='player') {state.onlyRight=false;break;}
        if(r.mode==='turn' && r.jn===node || r.mode==='lane' && r.e && this.endNode(r.e,r.dir)===node && this.city.usableLength(r.e)-r.s<70){
          if(r.type!=='car' || r.decision?.tt!=='right' || r.lc || r.bike) {state.onlyRight=false;break;}
        }
      }
    }
    if(!state.onlyRight) return false;
    const p=this._signalPlan(a,node), q=p&&this._signalPlan(b,node);
    return !!q && signalSeparated(p,q);
  }
  // Never exercise right-of-way through another vehicle already occupying the
  // movement. Near-line permits are limited to re-paired skew signals and
  // measured short receiving links; they never override signal or pedestrian priority.
  // A green phase alone is not an exclusive right at a skew junction. Commit
  // near the physical stop line, not while slowly approaching from 18 m away.
  // No waiting reservation: only a real vehicle about to enter / already across
  // can hold another, and same-origin streams retain their ordinary following rules.
  _skewPermit(a,line,free,dt) {
    const d=a.decision,node=d?.node;if(!d||(!this.signals?.nodes?.get(node)?.rePaired&&!this._shortSignalReach(node))||
      a.bike||a.type!=='car'||a.e.gradeSep||a.e.ramp)return true;
    const all=this._skewHolders??=new Map();let state=all.get(node);
    if(!state)all.set(node,state=new Map());
    for(const [id,b] of state){
      const x=b.a;
      if(x.mode==='turn'&&x.jn===node)continue;
      if(x.mode==='lane'&&x.e===b.out&&x.dir===b.od && x.s<x.len*.5+2)continue;
      if(x.mode==='lane'&&x.e===b.e&&x.dir===b.dir && x.decision?.node===node &&
         (this.time-b.at<3||this.city.usableLength(x.e)-x.s-x.len*.5-.3<0))continue;
      state.delete(id);if(x._skewNode===node)x._skewNode=null;
    }
    if(!free&&line>=0){state.delete(a.id);if(a._skewNode===node)a._skewNode=null;return false;}
    const prev=state.get(a.id);
    if(line<0)return true;
    if(prev && prev.e===a.e && prev.lane===a.lane && prev.out===d.edge && prev.od===d.dir &&
       prev.ol===this._outLane(a,d) && prev.changing===!!a.lc)return true;
    if(prev){state.delete(a.id);a._skewNode=null;}
    const plan=this._skewPlan(a);if(!plan)return true;
    for(const b of state.values()){
      const x=b.a;
      if(x===a || (b.e===a.e&&b.dir===a.dir))continue; // queue and same-origin lane rules remain
      if(plan.tt==='straight'&&b.plan.tt==='straight'&&Math.abs(Math.cos(plan.heading-b.plan.heading))>.91)continue;
      const verified=x.mode==='turn'&&x.jn===node && bookedTurnMatches(b.plan,x,b.plan.lane);
      if(reservationConflict({plan,travel:0},{plan:b.plan,travel:verified?x.ts:0,verified}))return false;
    }
    if(line<=Math.max(1.2,(a.v||0)*dt+.5)){a._skewNode=node;state.set(a.id,{a,plan,e:a.e,dir:a.dir,lane:a.lane,ol:this._outLane(a,d),changing:!!a.lc,out:d.edge,od:d.dir,at:this.time,noseBefore:this.signals.nodes.get(node).rePaired?null:line+.3});}
    return true;
  }
  _trackSignalNose(a,booking,node){
    if(booking?.noseBefore==null||a.mode!=='lane'||a.e!==booking.e||a.dir!==booking.dir||a.lc||a.lane!==booking.lane)return;
    const nose=this.city.usableLength(a.e)-a.s-a.len*.5;
    // Only an observed legal *physical front bumper* crossing qualifies.
    // Stopping in the 0.3m approach margin, a timeout, the middle of a red
    // turn, or a reservation on its own is not proof of entry.
    if(booking.noseBefore>=0&&nose<0&&a.decision?.node===node&&a.decision.edge===booking.out&&a.decision.dir===booking.od){
      const col=this.signals.rawState(node,a.e.id,a.decision?.tt)?.color;
      if(col==='green'||col==='yellow'&&a.decision.yellowGo===true)booking.legallyInside=true;
    }
    booking.noseBefore=nose;
  }
  _skewForget(a) {
    if(a._skewNode==null)return;
    const state=this._skewHolders?.get(a._skewNode);
    if(state?.delete(a.id)&&!state.size)this._skewHolders.delete(a._skewNode);
    a._skewNode=null;
  }
  _skewPlan(a) {
    const d=a.decision, ol=this._outLane(a,d), body=sweepClass(a,!!a.lc);
    const key=a.e.id+':'+a.dir+':'+a.lane+':'+d.edge.id+':'+ol+':'+body+':'+(+!!a.lc);
    const cache=this._skewPlans??=new Map();if(cache.has(key))return cache.get(key);
    const plan=reservePath(this.city,d.node,a,ol,!!a.lc,body,true);cache.set(key,plan);return plan;
  }
  _skewUncommitted(a,r,node) {
    if(a._skewNode!==node || !this._skewHolders?.get(node)?.has(a.id) ||
       !r || r===a || r.e?.gradeSep || r.e?.ramp || r.type!=='car'||r.bike||r.mode!=='lane'||r.decision?.node!==node||r.lc)return false;
    return !this._skewHolders.get(node).has(r.id) && this.city.usableLength(r.e)-r.s-r.len*.5-.3>=0;
  }
  // Conflict intervals of the actual left/through lane pair in arc-length metres.
  // Each sampled midpoint encloses continuous translation and corner rotation in the interval.
  // Only the ordinary two-opposed-pairs geometry. The skew-signal controller,
  // pedestrian-only signals, elevated roads and unusual leg arrangements retain
  // their own policies. This static classification holds no vehicle references.
  _ordinaryCross(node){
    const inf=this.signals?.nodes?.get(node);if(!inf)return false;
    if(inf.ordinaryCross!==undefined)return inf.ordinaryCross;
    const n=this.city.nodes[node];
    if(inf.rePaired||inf.pedOnlyB||n.grade||n.roundaboutId||n.edges?.length!==4||inf.groups.size!==4)return inf.ordinaryCross=false;
    const g={A:[],B:[]},R=this.city.nodeRadius(n),L=7.2,W=2.3;
    // A single isolated green must accommodate an unimpeded low-speed turn.
    // This scope check never grants right-of-way or changes signal timings.
    if(!Number.isFinite(R)||Math.min(inf.gA,inf.gB)<conflictEta(Math.PI*R+L,0,2.5,.9)+.6)return inf.ordinaryCross=false;
    for(const id of n.edges){
      const e=this.city.edges[id],group=inf.groups.get(id);
      if(!e?.dir||e.gradeSep||e.ramp||e.roundaboutRole||!g[group]||e.lanes!==2||e.busLane||!(e.laneWidth>W))return inf.ordinaryCross=false;
      const k=e.a===node?1:-1,v=e.speedLimit/3.6;
      // Do not join two junctions' queues. Leave the entire opposing lookahead
      // and a comfortable 2m/s² stop plus a whole vehicle on each receiving link.
      if(!(v>0&&this.city.usableLength(e)>=Math.max(56,4.5*v+2)+v*v/4+L))return inf.ordinaryCross=false;
      g[group].push({e,k,x:e.dir.x*k,z:e.dir.z*k});
    }
    for(const legs of Object.values(g)){
      if(legs.length!==2)return inf.ordinaryCross=false;
      for(let j=0;j<2;j++){
        const a=legs[j],b=legs[1-j],dx=-a.x,dz=-a.z;
        if(dx*b.x+dz*b.z<=0)return inf.ordinaryCross=false;
        for(const cross of (legs===g.A?g.B:g.A))if((R+L/2)*Math.abs(dx*cross.x+dz*cross.z)>Math.min(a.e.laneWidth,cross.e.laneWidth))return inf.ordinaryCross=false;
        for(let lane=0;lane<2;lane++){
          const pts=this.city.turnCurve(node,a.e,-a.k,lane,b.e,b.k,lane),p=pts?.[0];
          if(!p||pts.length<2)return inf.ordinaryCross=false;
          const half=Math.min(a.e.laneWidth,b.e.laneWidth)/2;
          // Every segment of each through path, including the exit tangent,
          // must stay in its own upstream lane band even with the widest truck.
          for(let i=0;i<pts.length;i++){
            const q=pts[i],r=pts[i+1],l=r&&Math.hypot(r.x-q.x,r.z-q.z);
            if(r&&!(l>0))return inf.ordinaryCross=false;
            const fx=r?(r.x-q.x)/l:b.x,fz=r?(r.z-q.z)/l:b.z;
            const dot=dx*fx+dz*fz,side=Math.abs(dx*fz-dz*fx);
            const offset=t=>Math.abs((t.x-p.x)*dz-(t.z-p.z)*dx);
            if(dot<=0||Math.max(offset(q),r?offset(r):0)+(W+L*side)/2>half)return inf.ordinaryCross=false;
          }
        }
      }
    }
    return inf.ordinaryCross=true;
  }
  _crossWindow(left,through,node){
    if(!['left','uturn'].includes(left?.decision?.tt)||through?.decision?.tt!=='straight'||left.decision.node!==node||
        through.decision.node!==node||!left.e||!through.e||
        left.e===through.e||(left.e.dir.x*through.e.dir.x+left.e.dir.z*through.e.dir.z)*left.dir*through.dir>.92)return null;
    const P=this._signalPlan(left,node), Q=P && this._signalPlan(through,node);if(!Q)return null;
    const cache=P.waitWindows??=new WeakMap();let v=cache.get(Q);if(v)return v;
    function cloud(plan){
      if(plan.waitSamples)return plan.waitSamples;
      const len=plan.body===1?5.35:7.2,wid=plan.body===1?2:2.3,C=[];
      let at=0;const pts=plan.pts;
      for(let j=0;j+1<pts.length;j++){
        const a=pts[j],b=pts[j+1],l=Math.hypot(a.x-b.x,a.z-b.z),ang=segmentAngles(pts,j,l);
        const n=Math.max(1,Math.ceil(l/.80),Math.ceil(Math.abs(ang.dh)/.065));
        for(let k=0;k<n;k++){const t=(k+.5)/n;
          C.push({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,h:ang.h0+ang.dh*t,len,wid,
            lo:at+l*k/n,hi:at+l*(k+1)/n,margin:l/(2*n)+Math.hypot(len,wid)*.25*Math.abs(ang.dh)/n});}
        at+=l;
      }
      return plan.waitSamples=C;
    }
    let al=Infinity,ah=-Infinity,bl=Infinity,bh=-Infinity;
    for(const a of cloud(P))for(const b of cloud(Q)){
      if(Math.abs(a.x-b.x)>10||Math.abs(a.z-b.z)>10||!accessBodiesOverlap(a,a.len,a.wid,b,a.margin+b.margin+.15))continue;
      al=Math.min(al,a.lo);ah=Math.max(ah,a.hi);bl=Math.min(bl,b.lo);bh=Math.max(bh,b.hi);
    }v={al,ah,bl,bh};cache.set(Q,v);return v;
  }
  _crossPosition(a){return a.mode==='turn'?a.ts:a.s-this.city.usableLength(a.e);}
  _crossCommitted(left,through,node,area){
    if(left.mode!=='turn'||through?.type!=='car'||!through.e||through.bike||!Number.isFinite(through.v))return false;
    const w=area||this._crossWindow(left,through,node);
    if(!w||!Number.isFinite(w.al)||left.ts>w.ah+.6)return false;
    const sb=this._crossPosition(through), room=w.bl-sb;
    if(sb>w.bl+.1)return false;
    const orders=left.decision.waiters??=new WeakSet();if(orders.has(through))return true;
    const past=left.decision._stripCommit || left.ts>w.al+.1 || (left.ts>1 && through.mode==='lane' &&
      this.signals.rawState(node,left.e.id,left.decision?.tt)?.color!=='green');
    if(!past||room<Math.max(.25,through.v*.28+through.v*through.v/8))return false;
    orders.add(through); return true;
  }
  _adjacentTurnBody(a,line,dt){
    const d=a.decision,origin=a.mode==='lane'&&a.s<12?(a.dir>0?a.e.a:a.e.b):null;
    let departing=false,node=d?.node;
    if(origin!=null&&this.junctionOcc.get(origin)?.size){
      for(const r of this.junctionOcc.get(origin))if(r!==a&&r.e===a.e&&r.decision?.tt==='uturn'){node=origin;departing=true;line=0;break;}}
    if(line>12||a.bike||a.type!=='car')return Infinity;
    const mine=!departing&&d?.tt==='uturn', limited=!this._ordinaryCross(node);
    if(limited){
      // A short receiving link cannot support the opposing-left corridor
      // policy. Only actual same-origin long-vehicle swing is checked here.
      if(departing || !this.signals?.nodes?.has(node) || (mine && a.len<6.5))return Infinity;
      if(!this._shortSignalReach(node))return Infinity;
    }
    if(!mine){const occ=this.junctionOcc.get(node);if(!occ?.size)return Infinity;let found=false;
      for(const r of occ)if(r.e===a.e&&(departing||r.dir===a.dir)&&r.decision?.tt==='uturn'&&(!limited||r.len>=6.5)){found=true;break;}
      if(!found)return Infinity;}
    const near=this.hash.query(a.x,a.z,16,this._tailBodies??=[]),step=.13;
    const lane=a.mode==='lane',pre=departing?Infinity:lane?this.city.usableLength(a.e)-a.s:0;
    const t=lane?(!departing&&d?._pts&&d._cum&&d._lane===a.lane?{pts:d._pts,cum:d._cum}:null):a;
    const P=this._tailP??={},sn=Math.sin(a.h),cs=Math.cos(a.h);
    const head=Math.min(4,Math.max(.35,a.v*a.v/6+.55)),imm=a.v*dt+.15;
    let best=Infinity;
    for(const o of near){
      const r=o.ref;if(r===a||r?.type!=='car'||r.bike||r.e!==a.e)continue;
      const adjacent=r.dir===a.dir&&r.lane!==a.lane&&r.decision?.node===node;
      if(limited&&(!adjacent||!heightOverlap(a,r)||(!mine&&r.len<6.5)))continue;
      const out=mine&&r.mode==='lane'&&r.dir===-a.dir&&r.s<12;
      if(!(adjacent||out||(departing&&r.decision?.tt==='uturn'&&r.jn===node))||(!mine&&r.decision?.tt!=='uturn'))continue;
      // Don't lock ordinary approach platoons: only a neighbouring car and an
      // actual tight turn within a few metres can touch this small horizon.
      if(!((a.mode==='turn'||pre<3)||(r.mode==='turn'||this.city.usableLength(r.e)-r.s<3)))continue;
      if((a.x-r.x)**2+(a.z-r.z)**2>(head+(a.len+r.len)*.5+1)**2)continue;
      let prior=vehicleClearance(a,a.len,a.wid,r);
      for(let ds=.05;ds<head+step && ds<best+.25;ds+=step){
        if(lane&&ds<=pre){P.x=a.x+sn*ds;P.z=a.z+cs*ds;P.h=a.h;}
        else if(t)this._turnPos(t,lane?ds-pre:a.ts+ds,P);else break;
        const clearance=vehicleClearance(P,a.len,a.wid,r);
        // In a small standing buffer, allow a vehicle to move OUT of the
        // buffer, not deeper into it. A moving neighbour's old pose is not
        // considered a fixed obstacle beyond this integration step.
        if(clearance<.13 && clearance<prior-.00001 && (r.v<.65||ds<imm+.22)){
          best=Math.min(best,Math.max(0,ds-step-.015));break;}
        prior=clearance;
      }
    }near.length=0;return best;
  }
  _multiLaneConflict(node){
    const info=this.signals?.nodes?.get(node);
    if(!info || info.rePaired || info.pedOnlyB || info.groups.size!==4)return false;
    if(info.multilane!==undefined)return info.multilane;
    const n=this.city.nodes[node],edges=n.edges.map(id=>this.city.edges[id]);
    return info.multilane=!n.grade&&!n.roundaboutId&&edges.length===4 &&
      edges.some(e=>e.lanes>=3) && edges.every(e=>!e.gradeSep&&!e.ramp&&!e.roundaboutRole&&this.city.usableLength(e)>45);
  }
  _leftPocket(a,line,ctx) {
    const d=a.decision,node=d?.node;
    if(line>32||(!this._ordinaryCross(node)&&!this._multiLaneConflict(node))||a.type!=='car'||a.bike||!['straight','left','uturn'].includes(d.tt))return Infinity;
    let near, key=d.tt!=='straight';
    if(key){if(this.signals.rawState(node,a.e.id,a.decision?.tt)?.color!=='green')return Infinity;
      const nd=this.city.nodes[node];near=this.hash.query(nd.x,nd.z,this.city.nodeRadius(nd)+56,this._lpList??=[]);}
    else{near=this.junctionOcc.get(node);if(!near?.size)return Infinity;}
    const sa=this._crossPosition(a);let stop=Infinity, before=Infinity,unsafe=false;
    for(const o of near){
      const r=key?o.ref:o;
      if(r===a||r?.type!=='car'||r.bike||r.decision?.node!==node||!heightOverlap(a,r))continue;
      if(!key){if(!['left','uturn'].includes(r.decision.tt))continue;const w=this._crossWindow(r,a,node);
        if(w&&this._crossCommitted(r,a,node,w))stop=Math.min(stop,Math.max(0,w.bl-sa-.25));
        continue;}
      if(r.decision.tt!=='straight'||(r.mode!=='turn'&&this.signals.rawState(node,r.e.id,r.decision?.tt)?.color!=='green'))continue;
      const sb=this._crossPosition(r);
      if(sb< -Math.max(12,4.5*r.v+2))continue;
      const w=this._crossWindow(a,r,node);
      if(!w||!Number.isFinite(w.al)||sb>w.bh+.3)continue;
      before=Math.min(before,w.al);
      if(d._stripCommit || sa>w.al+.10) continue;
      const tLeft=conflictEta(w.ah-sa,a.v,Math.max(surfaceGrip(ctx?.weather,ctx?.grip)<1?.8:2.5,this._ordinaryTurnSpeed(a,d,ctx)??5.5),Math.max(.9,a.P.a));
      const tOpp=conflictEta(w.bl-sb,r.v,Math.min(16,r.e.speedLimit/3.6),Math.max(.9,r.P.a));
      if(tOpp<tLeft+.6)unsafe=true;
    }
    if(key && Number.isFinite(before)){
      d._stripStart=Math.min(before,d._stripStart??Infinity);
      if(a.mode==='turn' && sa>d._stripStart+.10)d._stripCommit=true;
      if(unsafe && !d._stripCommit)stop=Math.min(stop,Math.max(0,d._stripStart-sa-.32));
    }
    if(key)near.length=0; // scratch hash wrappers must not retain a departed vehicle
    return stop;
  }
  // Priority resolves arrival order, never permission to drive through a
  // bus that is physically standing across a committed vehicle path.
  // The exact body database is populated while rebuilding the ordinary
  // spatial hash, so roads without a stopped bus in the bend cost no scan.
  // The extra body guard covers a paused bus projecting across a full lane
  // band. Aligned buses still reserve and yield through the existing path
  // model; treating every ordinary stopped centre line as a new fixed cross
  // obstruction can introduce circular wait with matter already clearing.
  _crossLaneStoppedBody(b){
    const e=b.roadEdge==null?null:this.city.edges[b.roadEdge];
    if(!e?.dir||e.gradeSep||e.ramp||!(e.laneWidth>0)||!Number.isFinite(b.h))return false;
    const sn=Math.sin(b.h),cs=Math.cos(b.h);
    const width=b.len*Math.abs(sn*e.dir.z-cs*e.dir.x)+b.wid*Math.abs(sn*e.dir.x+cs*e.dir.z);
    return width>e.laneWidth+.25;
  }
  _stoppedTransitLimit(a,line,dt){
    const d=a.decision,node=d?.node,turning=a.mode==='turn';
    const entries=node!=null&&this._stoppedTransit?.get(node);
    if(!entries?.length || a.bike||a.e.gradeSep||a.e.ramp||a.e.roundaboutRole||
       (!turning && (line<-.5||line>Math.max(19,a.v*a.v/3.8+8))))return Infinity;
    const path=turning?a:d._pts && d._cum && d._lane===a.lane && !a.lc ?
      {pts:d._pts,cum:d._cum,pi:0,latExtra:a.latExtra} : null;
    const p=this._transitSample??={};
    const span=turning?0:this.city.usableLength(a.e)-a.s;
    const pointAt=(travel,out)=>{
      if(travel===0){out.x=a.x;out.z=a.z;out.h=a.h;return;}
      if(turning){this._turnPos(a,a.ts+travel,out);return;}
      if(path&&travel>span){this._turnPos(path,travel-span,out);return;}
      const vx=Math.sin(a.h),vz=Math.cos(a.h);
      out.x=a.x+vx*travel;out.z=a.z+vz*travel;out.h=a.h;
    };
    // No reliance on priority, or the obstacle's intended future trajectory:
    // a stationary actor's actual current rectangle is the obstacle.
    const head=Math.min(25,Math.max(2,a.v*a.v/3.8 + a.v*dt+2));
    let effective=Infinity;
    for(const b of entries) {
      if(b.v>1.2||b.roadNode!==node||!heightOverlap(a,b)||
         distanceAbove(b.x-a.x,b.z-a.z,head+(a.len+b.len)*.5+4))continue;
      pointAt(0,p);
      const initial=bodyGap(p,a.len,a.wid,b);
      for(let x=.38;x<=Math.min(head+.38,effective+.4);x+=.38){
        const test=Math.min(x,head);
        pointAt(test,p);const sep=bodyGap(p,a.len,a.wid,b);
        if(sep>=.12)continue;
        // If an unexpected contact was already present, no move may
        // deepen it. Existing forward-only motion that demonstrably frees
        // the bodies may continue; do not teleport them apart.
        if(initial<.12&&sep>initial+.002)continue;
        let lo=Math.max(0,test-.38),hi=test;
        for(let j=0;j<4;j++){
          const mid=(lo+hi)*.5;pointAt(mid,p);const g=bodyGap(p,a.len,a.wid,b);
          if(g>=.12 || (initial<.12&&g>initial+.002))lo=mid;else hi=mid;
        }
        effective=Math.min(effective,Math.max(0,lo-.08));break;
      }
    }
    return effective;
  }
  _occupiedSkew(a, line) {
    const node=a.decision?.node, inf=this.signals?.nodes?.get(node);
    if (!inf?.rePaired || line>18 || a.bike || !Number.isFinite(a.v)) return Infinity;
    const lane=a.mode==='lane', dc=a.decision, pre=lane?this.city.usableLength(a.e)-a.s:0;
    const turn=lane ? (dc._pts&&dc._cum&&dc._lane===a.lane?{pts:dc._pts,cum:dc._cum,pi:0}:null) : a;
    const P=this._skQ??={}, list=this.hash.query(a.x,a.z,32,this._skList??=[]);
    const head=Math.min(14, Math.max(1.5, a.v*a.v/5+1.5)), step=.40;
    const sn=Math.sin(a.h), cs=Math.cos(a.h);let best=Infinity;
    for(const o of list) {
      const r=o.ref;
      if(!r || r===a || r.e?.gradeSep || r.e?.ramp || r.type!=='car' || r.bike || !heightOverlap(a,r) || !(r.mode==='turn'&&r.jn===node || !lane&&r.mode==='lane'))continue;
      const fx=r.x-a.x,fz=r.z-a.z;
      if(fx*fx+fz*fz>(head+(a.len+r.len)*.5+1)**2)continue;
      const current=accessBodiesOverlap(a,a.len,a.wid,r,.17);
      let escaped=!current,prevD=fx*fx+fz*fz;
      for(let d=.10; d<=head+step&&d<best+.5;d+=step) {
        if(lane && d<=pre) {P.x=a.x+sn*d; P.z=a.z+cs*d;P.h=a.h;}
        else if(turn) this._turnPos(turn,lane?d-pre:a.ts+d,P);
        else break;
        const dist=(P.x-r.x)**2+(P.z-r.z)**2;
        if(!accessBodiesOverlap(P,a.len,a.wid,r,.17)){escaped=true;continue;}
        if(!escaped&&dist>prevD+1e-5 && !accessBodiesOverlap(P,a.len,a.wid,r,.02)) {prevD=dist;continue;}
        best=Math.min(best,Math.max(0,d-step-.03));break;
      }
    }
    return best;
  }
  // Read-only candidate-cell snapshots for synchronous scans. Each live
  // actor ref is read again, and a new vehicle invalidates the cached list.
  _junctionVehicles(n,extra){
    return this.hash.query(n.x,n.z,this.city.nodeRadius(n)+extra,this._tmp,true,true);
  }
  _junctionStop(a, distLine, ctx) {
    const node = a.decision ? a.decision.node : this.endNode(a.e, a.dir);
    a._redTime = 0; a._rightRed=false;a._phase=null;
    a._startColor = null;
    if (distLine > (a.driver ? 140 : 100)) return Infinity;
    const n = this.city.nodes[node];
    if (n.roundaboutId) {
      const dc=a.decision, lane=dc && this._outLane(a,dc);
      if (distLine >= 0 && distLine < Math.max(25, a.v*a.v/4+6)) {
        const key=node+':'+a.e.id;
        if (this._cwHit(key,a.e,this._latOn(a.e,a.x,a.z),a,distLine+3)) {
          a._yieldPed=true; if (a.v<1) this._cwBlocked(key); return distLine;
        }
        if (dc && n.edges.length>=3 && this._exitBlocked(a,dc.edge,dc.dir,lane,true)) return distLine;
      }
      if (a.e.roundaboutRole === 'ring') return Infinity;
      a._slowJ = distLine < 35;
      return distLine < 48 && this._roundaboutBusy(a, n, distLine) ? distLine : Infinity;
    }
    // 高架/立交节点：主线与分流不设停车让行；合流点按到达先后跟驰“虚拟前车”（见 _mergeLead）
    if ((a.e.gradeSep || a.e.ramp) && this._mwNode(n)) {
      if (a.decision && distLine < 90 && n.edges.length >= 3) a._mLead = this._mergeLead(a, node, distLine);
      return Infinity;
    }
    const sig = this.signals && this.signals.rawState ? this.signals.rawState(node, a.e.id,a.decision?.tt) : this.signals ? this.signals.getState(node, a.e.id) : null;
    let stop = false;
    if (sig) {
      a._phase=sig;
      changeSignal(a,sig,this.signals.timeScale,distLine,this.time);
      const held=a._skewNode===node?this._skewHolders?.get(node)?.get(a.id):null;
      const crossedOnOpen=(sig.tram||sig.arrow) && distLine<0 && a._lastLine===node+':'+a.e.id &&
        a._lineGap<0 && !a._ranRed;
      const clearing=crossedOnOpen || distLine+.3<0 && held?.legallyInside===true && a.mode==='lane' && !a.lc &&
        a.e===held.e&&a.dir===held.dir&&a.lane===held.lane&&a.decision?.edge===held.out&&a.decision.dir===held.od;
      if (sig.color === 'red') {
        stop = !clearing;
        const protectedPhase = sig.tram || (this.signals.hasPriorityControl?.(node) ?? this.signals.tramLocks?.has(node));
        if (!sig.tram && !this.signals.tramLocks?.has(node) && sig.allowRedRight!==false && !sig.arrow && a.decision?.tt === 'right' && !a.bike && distLine < 4 && a.v < 2.5 && this._rightRedClear(a, node)) { stop = false; a._rightRed = true; }
        if (!protectedPhase && !sig.arrow && a.reckless && a.kind === 'ebike' && a.decision && distLine < 40 && !this.signals?.nodes?.get(node)?.pedOnlyB) {
          if (a.decision.runRed === undefined) a.decision.runRed = rnd() < 0.08;
          if (a.decision.runRed && !this._crossBusy(a, node)) stop = false;     // 红灯且横向无来车时穿行
        }
      } else if (sig.color === 'yellow') {
        if (!clearing && !(a.decision && a.decision.yellowGo)) stop = true;
      } else if (sig.color === 'green' && distLine > 5 && distLine < 90) {
        const n = this.city.nodes[node];
        if (n) {
          const list = this.hash.query(n.x, n.z, this.city.nodeRadius(n) + 5, this._tmp, true);
          for (const o of list) {
      if (!heightOverlap(a, o)) continue;
            if (o.ref === a || o.kind === 'ped' || (o.speed || 0) < 0.6) continue;
            const rr=o.ref;
            if(sig.overlap&&a.decision?.tt==='right'&&a.e.id===12730&&rr?.type==='car'&&!rr.bike&&!rr.lc&&!rr.lcCarry&&
              rr.e?.id===979&&rr.decision?.node===2426&&['left','right'].includes(rr.decision.tt)&&rr.len<=7.2&&rr.wid<=2.3)continue;
            const ch = Math.cos(o.h - a.h), cross = Math.abs(ch) < 0.62;
            const oncoming = !!(a.decision && a.decision.tt === 'left' && ch < -0.62);
            if (!cross && !oncoming) continue;
            const vx = Math.sin(o.h), vz = Math.cos(o.h);
            if (!(vx * (n.x - o.x) + vz * (n.z - o.z) <= 0) && !this._differentWindow(a,o.ref,node) &&
                !(a.decision?.tt==='right' && separateRight(this,a,o.ref,node)) && !this._signalSplit(a,o.ref,node) && !this._skewUncommitted(a,o.ref,node)) { stop = true; a._yieldCross = true; break; }
          }
        }
      }
      if(!stop&&sig.overlap&&a.decision&&distLine>=0&&overlapCrosswalkHold(this,node,a.e.id,a.decision.edge.id)){stop=true;a._yieldPed=true;}
      if (stop && sig.color === 'red') a._redTime = sig.remain / Math.max(.5, this.signals.timeScale || 1);
      if (sig.color === 'green' || (stop && sig.color === 'red')) a._startColor = sig.color;
      a.prevColor = sig.color;
    } else if (this.city.nodes[node].edges.length >= 3) {
      // 无信号路口：支路让主路、同级让右、左转让对向；
      // 1) 已获路口预约许可的车辆不再被 _giveWay 重复拦停；
      // 2) 仅在近距离且未陷入长期死等时执行软/硬让行，避免支路车被持续车流或循环右让永久卡死。
      const grantedHere = this.roadControl && this.roadControl.isGranted(node, a.id);
      if (!stop && !grantedHere && a.decision && distLine < 45) {
        const y = this._giveWay(a, node, distLine);
        if (y) { if (distLine < 4 && a.v < 1.2) stop = true; else a._softYield = true; }
      }
      if (!stop && a.e.cls === 'branch' && distLine < 12) a._slowJ = true;
    }
    // Cycle lanes run outside the motor lane centre and may intersect
    // the rail independently of the motor vehicle's public arrow.
    if(!stop && a.bike && a.decision && distLine>=0 && this.signals?.tramLocks?.has(node)){
      const boxes=riderEnvelope(this,a);
      if(!boxes || railOccupied(this.signals.tramLocks.get(node),boxes)){
        stop=true;a._yieldCross=true;a._redTime=Math.max(.1,a._redTime||0);
      }
    }
    if (!stop && distLine < Math.max(25, a.v * a.v / 4 + 6)) {
      const k1 = node + ':' + a.e.id, k2 = a.decision ? node + ':' + a.decision.edge.id : null;
      if (this._cwHit(k1, a.e, this._latOn(a.e, a.x, a.z), a, distLine + 3)) { stop = true; a._yieldPed = true; if (a.v < 1) this._cwBlocked(k1); }
      else if (k2 && (this.cwOcc.get(k2) || 0) > 0) {
        const dc = a.decision; let hit = true;
        if (dc._pts && dc._lane === a.lane) { const ex = dc._pts[dc._pts.length - 1]; hit = this._cwHit(k2, dc.edge, this._latOn(dc.edge, ex.x, ex.z), a, distLine + dc._cum[dc._cum.length - 1] - 3.5); }
        if (hit) a._pedCreep = true;
      } else if (!sig && distLine < 45) {
        // 无信号路口：有人在路边等了一会儿，离得远、能平稳停住的车主动停下让他先过（车辆放行时段除外）
        const st = this.cwSt.get(k1);
        if (st && this.time - st.want < 0.6 && this.time > st.hold && Math.abs(this._latOn(a.e, a.x, a.z) - st.wantOff) < 11 && distLine > (a.v * a.v) / 5 + 2) { stop = true; a._yieldPed = true; }
      }
    }
    return stop ? distLine : Infinity;
  }
  // Soft look-ahead before the existing right-of-way decision. Never
  // grant entry from this estimate, or turn a stationary queue into a red.
  _busPreview(b,L,d,green) {
    const n=this.city.nodes[L.node], left=L.tt==='left'||L.tt==='uturn';
    if(!n || n.grade || n.roundaboutId || (green&&!left)) return false;
    const R=this.city.nodeRadius(n);
    const list=this.hash.query(n.x,n.z,R+Math.min(70,26+3*b.v),this._previewNear??=[], true);
    for(const o of list) {
      if(o.ref===b || o.kind==='ped'||o.ref?.ped || !heightOverlap(b,o)) continue;
      // Even a two-arm road can have a U-turn that sweeps the bus lane.
      const r=o.ref;
      if (r?.decision?.tt==='uturn' && r.mode==='turn' && r.jn===L.node &&
          distanceAtMost(o.x-n.x,o.z-n.z,R+o.len)) return true;
      if(n.edges.length>=3 && approachingSide(b,o,n,R,d,left,green)){
        if((o.speed||0)<.25 && !(o.acc>.1) && !sideRisk(this,b,L,o)){
          // Preserve stopping distance for a possible launch, without
          // driving down to walking speed for a stationary, clear body.
          b._watchSide=L;continue;
        }
        return true;
      }
    }
    return false;
  }
  // ---------------- 斑马线：人车互让 ----------------
  _cwState(key) {
    let st = this.cwSt.get(key);
    if (!st) { st = { peds: [], blockT: 0, last: -1e9, hold: 0, pedUntil: 0, want: -1e9, wantOff: 0 }; this.cwSt.set(key, st); }
    return st;
  }
  /** 点 (x,z) 在路段 e 横断面上的横向坐标（与行人过街的 off 同一坐标） */
  _latOn(e, x, z) { const A = this.city.nodes[e.a]; return (x - A.x) * -e.dir.z + (z - A.z) * e.dir.x; }
  /**
   * 斑马线 key 上是否有行人会挡住从横向位置 lat 通过的车 a（dist = 车头到斑马线的距离）。
   * 只让“正在车前”和“在我通过之前就会走到我这条车道”的行人；已经走过去的、还在路另一半的不用等。
   */
  _cwHit(key, e, lat, a, dist) {
    if (!((this.cwOcc.get(key) || 0) > 0)) return false;
    const st = this.cwSt.get(key), hwV = (a.wid || 2) * 0.5;
    const tPass = (Math.max(0, dist) + (a.len || 4.5) + 1.5) / Math.max(a.v, 2.5);
    if (st) for (const p of st.peds) {
      const vp = Math.max(0.8, Math.abs(p.offV || 0)), d = (lat - p.off) * (p.offV < 0 ? -1 : 1);   // >0：还没走到；<0：已经走过
      if (d < -(hwV + 0.8)) continue;
      if (d < hwV + 1.2) return true;
      if ((d - hwV - 0.6) / vp < tPass + 0.8) return true;
    }
    const pl = this.player;
    if (this._playerCw === key && pl && Math.abs(lat - this._latOn(e, pl.x, pl.z)) < hwV + 3.5) return true;
    return false;
  }
  // 转弯中车头已过进口停止线，此时 nextLine 可能早已是下一个路口。
  // 仅对本次经过的、平面上确有行人的出口横道做预判。取出弯车道及长车
  // 转向时的前角扫过位置，不能拿尚在进口的车头朝向做直线外推。
  _busExitWalk(b, g, first, limit) {
    if (!this.cwOcc.size && !this._walkIntent?.size) return Infinity;
    const hl = b.len * .5, hw = b.wid * .5, reach = clamp(10 + b.v + b.v * b.v / (3.6*(b._adhesion||1)), 30, 85);
    for (let i = first; i < g.lines.length; i++) {
      const L = g.lines[i];
      if (L.s - b.s > reach + hl + 3) break;
      if (L.tt !== 'right' && L.tt !== 'left' && L.tt !== 'uturn') continue;
      const at = L.sExit - 3 - hl, d = at - b.s;
      if (d < -.25 || d > reach) continue;
      const key = L.node + ':' + L.edgeOut;
      const ready = this._walkIntent?.has(key);
      if (!ready && !this.cwOcc.get(key)) continue;
      const e = this.city.edges[L.edgeOut];
      if (!e || e.gradeSep || e.ramp || e.roundaboutRole==='ring' || !heightOverlap(b, {y:0})) continue;
      const exit = this._busXZ(b, L.sExit, true);
      const c = this._busXZ(b, at, true);
      const r = this._busXZ(b, at - (b.artic ? 1.5 : hl), true);
      const f = this._busXZ(b, at + (b.artic ? 5 : b.len * .2), true);
      const h = Math.atan2(f.x - r.x, f.z - r.z), sx = Math.sin(h), sz = Math.cos(h);
      const fx = e.dir.x * L.dirOut, fz = e.dir.z * L.dirOut;
      // 沿出口路轴投影前角。如果车头外摆比名义里程先到，停车点同步前移。
      const forward = hl * Math.abs(sx * fx + sz * fz) + hw * Math.abs(sx * fz - sz * fx);
      const room = (exit.x - c.x) * fx + (exit.z - c.z) * fz - 3 - forward;
      const gap = Math.max(0, d + Math.min(0, room));
      if (!(gap < limit)) continue;
      const target = this._latOn(e, exit.x, exit.z);
      const nose = this._latOn(e, c.x + sx * hl, c.z + sz * hl);
      const active = this.cwOcc.get(key) && (this._cwHit(key,e,target,b,d) || this._cwHit(key,e,nose,b,d) ||
        this.cwSt.get(key)?.peds.some(p=>approachingWalker(p,target,b.wid,b.v,d,b.len) ||
          approachingWalker(p,nose,b.wid,b.v,d,b.len)));
      if (!active && !ready) continue;
      if (active && b.v < 1 && gap < 4) this._cwBlocked(key);
      // Clearance for a walking body, plus the turning front corner.
      return Math.max(0,gap-.65);
    }
    return Infinity;
  }
  /** 车辆在斑马线前被行人挡住：累计时间。无信号路口上被挡太久就轮到车走（行人暂不再下场），之后再保证行人一段时间 */
  _cwBlocked(key) {
    const st = this._cwState(key), t = this.time;
    if (t === st.last) return;
    const gap = t - st.last;
    st.blockT = gap < 1.0 ? st.blockT + gap : 0;
    st.last = t;
    if (st.blockT > 7 && t > st.pedUntil && st.hold < t) { st.hold = t + 14; st.pedUntil = st.hold + 12; st.blockT = 0; }
  }
  /** 非机动车在车道内缓慢改变横向位置 */
  _bikeDrift(a, dt) {
    const bw = a.e.bikeW; if (!bw) return;
    const half = Math.max(0, bw / 2 - 0.4);
    a.slotCd -= dt;
    if (a.slotCd <= 0) { a.slotT = (rnd() * 2 - 1) * half; a.slotCd = 6 + rnd() * 12; }
    a.slotT = clamp(a.slotT, -half, half);
    // A stopped rider cannot sidestep into someone while waiting. Keep the
    // desired slot, but roll to it only with actual forward movement.
    const rate=.3*clamp((a.v-.18)/.72,0,1);
    const target=this.time<a._besideTurnUntil ? Math.max(a.slotT,Math.min(.12,half)) : a.slotT;
    let step=clamp(target-a.slot,-rate*dt,rate*dt);
    if(Math.abs(step)>1e-5){
      const list=this.hash.query(a.x,a.z,4+Math.min(2,a.v*.25),this._bikeSlideObs??=[]);
      for(const o of list){
        const r=o.ref;
        if(!r||r===a||!r.bike||r.mode!=='lane'||r.e!==a.e||r.dir!==a.dir||!heightOverlap(a,o))continue;
        const offset=(r.slot??0)-a.slot;
        if(offset*step<=0)continue;
        const span=(a.len+r.len)*.5+.16+Math.abs(a.v-r.v)*Math.min(.32,dt+.07);
        if(Math.abs(r.s-a.s)>span)continue;
        const lateral=Math.max(0,Math.abs(offset)-(a.wid+r.wid)*.5-.06);
        if(lateral<Math.abs(step))step=Math.sign(step)*lateral;
      }
    }
    a.slot += step;
    a.latExtra = a.e.laneWidth / 2 + bw / 2 + a.slot;
  }
  /** 路口附近是否有横向/对向移动车辆 */
  /** 红灯右转：入口/出口斑马线没有行人，横向进口道与路口内没有会冲突的来车 */
  _rightRedClear(a, node, incoming=a.e, outgoing=a.decision?.edge, bus=false) {
    if (this.signals?.nodes?.get(node)?.pedOnlyB) return false; // 专用行人相位，所有机动车均停
    const n = this.city.nodes[node]; if (!n || !incoming || !outgoing) return false;
    if ((this.cwOcc.get(node + ':' + incoming.id) || 0) > 0 || (this.cwOcc.get(node + ':' + outgoing.id) || 0) > 0) return false;
    for (const p of this.peds) if (heightOverlap(a, p) && p.mode === 'waitCross' && p.node === node &&
        !separateWalk(this,a,node,p.e)) return false;
    const pj = this.player && !this.player.ped && heightOverlap(a, this.player) ? this._playerLane() : null;
    if (pj && (pj.inJunction === node || (pj.node === node && pj.e !== incoming && pj.d < 50 && Math.abs(this.player.speed || 0) > 1.5))) return false;
    // 圆红灯右转仍须礼让。对另一进口的稳定绿灯，仅豁免车身扫掠互不相交的车。
    const compatible=r=>{
      const line=r.type==='bus' && r.geo?.lines?.[this._firstBusLine(r,r.geo)];
      const edge=line?.edge ?? r.e?.id, turn=line?.tt ?? r.decision?.tt;
      if (edge==null || !turn || this.signals.rawState(node,edge,turn)?.color!=='green') return false;
      return separateRight(this,a,r,node) || (!bus && turn==='right' && this._signalSplit(a,r,node));
    };
    const list = this._junctionVehicles(n,75);
    for (const o of list) {
      if (!heightOverlap(a, o)) continue;
      const r = o.ref; if (!r || r === a || o.kind === 'ped' || o.kind === 'player') continue;
      if (r.mode === 'turn') { if (r.jn === node && !(r.decision && r.decision.tt === 'right' && r.e === incoming) && !compatible(r)) return false; continue; }
      if (o.kind === 'bus') {
        // 驶来的公交（以前被漏掉：公交没有 mode 字段，右转车会直接拐到公交面前）
        if (r.state !== 'drive' || (r.v || 0) < 1.5) continue;
        if (r.roadNode === node && !compatible(r)) return false;
        if (r._nl && r._nl.node === node && r._nl.edge !== incoming.id && r._nl.d < Math.max(45, r.v * 4.5) && !compatible(r)) return false;
        continue;
      }
      if (r.mode !== 'lane' || !r.e || r.e === incoming) continue;
      if (this.endNode(r.e, r.dir) !== node) continue;
      const dO = this.city.usableLength(r.e) - r.s;
      if (dO < 45 && (r.v || 0) > 1.5 && !compatible(r)) return false;
    }
    return true;
  }
  _crossBusy(a, node) {
    const n = this.city.nodes[node]; if (!n) return true;
    const list = this.hash.query(n.x, n.z, this.city.nodeRadius(n) + 35, this._tmp, true);
    for (const o of list) {
      if (!heightOverlap(a, o)) continue;
      if (o.ref === a || o.kind === 'ped' || o.kind === 'player') continue;
      if (o.ref && o.ref.bike) continue;
      if ((o.speed || 0) < 0.5 && !(o.ref && o.ref.mode === 'turn')) continue;
      if (Math.abs(Math.cos(o.h - a.h)) < 0.8) return true;
    }
    return false;
  }
  /**
   * 公交信号优先（严格版）：只在满足全部条件时，把当前绿灯一次性延长几秒。
   * 条件：绿灯还剩不多、公交 200m 内能在延长后通过、没有行人在过街/候过街、
   * 横向进口道没有在排队或已被放行的车（也就是延长不会让任何人多等或被卡住）、同一路口每周期只触发一次。
   * 返回实际延长的秒数（0 表示不触发）。
   */
  _tspTry(bus, L, dLine, v) {
    const sg = this.signals; if (!sg || !sg.extendGreen || !sg.nodes) return 0;
    if (sg.hasPriorityControl?.(L.node) ?? sg.tramLocks?.has(L.node)) return 0;
    const info = sg.nodes.get(L.node); if (!info) return 0;
    if (dLine > 200 || dLine < 8) return 0;
    const st = sg.rawState(L.node, L.edge,L.tt); if (!st || st.color !== 'green') return 0;
    const ts = Math.max(0.5, sg.timeScale || 1);
    const remainReal = st.remain / ts;
    const vEff = Math.max(v, 6);
    const tArrive = (dLine + bus.len * 0.5) / vEff;
    // 触发窗口：现在的绿灯到不了，但延长 <=12s 就能到
    if (tArrive <= remainReal + 0.3) return 0;
    const need = tArrive - remainReal + 1.5;
    if (need > 12) return 0;
    const recent=this._priorityLog??=new Map();
    if(this.time-(recent.get(L.node)??-Infinity)<40 || bus._interval!=null&&bus._interval<25)return 0;
    const queue=this.roadControl?.snapshot(L.node)?.waiting;
    if(queue?.some(q=>q.waitAge>8)||this.cwOcc?.get(L.node+':'+L.edge))return 0;
    const bonus=sg.extendGreen(L.node,L.edge,need*ts,12*ts);
    if(bonus>0){recent.set(L.node,this.time);bus._priority={node:L.node,seconds:bonus/ts,at:this.time};}
    return bonus;
  }
  /**
   * 玩家驾驶的公交接近路口时的信号优先入口。传入玩家车辆状态和前方信号停止线，
   * 条件同 _tspTry（距离 200m 内、绿灯不够、行人/横向车流都不受影响）。返回实际延长秒数。
   */
  playerBusPriority(player, node, edgeId, dLine) {
    if (this.settings.busPriority === false) return 0;
    if (!player || player.speed < 3) return 0;
    return this._tspTry({ len: player.len || 12, h: player.h }, { node, edge: edgeId }, dLine, player.speed);
  }
  /** 无信号路口让行：支路让主路，同级让右方来车，左转让对向直行；按到达时间判断 */
  _giveWay(a, node, distLine) {
    const n = this.city.nodes[node]; if (!n) return false;
    const list = this._junctionVehicles(n,75);
    const mine = roadRank(a.e.cls), tA = Math.max(0, distLine) / Math.max(a.v, 2);
    const tt = a.decision.tt;
    const fx = Math.sin(a.h), fz = Math.cos(a.h), rx = -fz, rz = fx;
    for (const o of list) {
      if (!heightOverlap(a, o)) continue;
      const r = o.ref;
      if (!r || r === a || o.kind === 'ped' || o.kind === 'bike') continue;
      // 对方所在进口道 eO、行驶方向 dirO、到停止线的距离 dO；玩家和公交同样参与让行判断
      let dO, eO, dirO, inJ = false, leftO = false;
      const vO = o.speed || 0;
      if (o.kind === 'player') {
        const pj = r.ped ? null : this._playerLane(); if (!pj) continue;
        if (pj.inJunction === node) { dO = 0; inJ = true; }
        else if (pj.inJunction == null && pj.node === node) { dO = pj.d - 0.3; if (vO < 0.5 && dO > 4) continue; }
        else continue;
        eO = pj.e; dirO = pj.dir; leftO = r.indicator === 'left';
      } else if (o.kind === 'bus') {
        if (r.state !== 'drive') continue;
        if (r.roadNode === node) { dO = 0; inJ = true; eO = this.city.edges[r.roadEdge]; dirO = r.roadDir || 1; }
        else if (r._nl && r._nl.node === node) { dO = r._nl.d; eO = this.city.edges[r._nl.edge]; dirO = eO.b === node ? 1 : -1; }
        else continue;
      } else if (r.mode === 'turn') { if (r.jn !== node) continue; dO = 0; inJ = true; eO = r.e; dirO = r.dir; leftO = !!(r.decision && r.decision.tt === 'left'); }
      else if (r.mode === 'lane' && r.e) {
        if (this.endNode(r.e, r.dir) !== node) continue;
        dO = this.city.usableLength(r.e) - r.s - r.len * 0.5 - 0.3; eO = r.e; dirO = r.dir; leftO = !!(r.decision && r.decision.tt === 'left');
      } else continue;
      if (!eO || dO < -2 || dO > Math.max(55, vO * 4.5)) continue;
      const rankO = roadRank(eO.cls);
      const tO = Math.max(0, dO) / Math.max(vO, 2);
      if (eO === a.e) {
        // 同一条路上的对向车：左转让直行
        if (dirO !== a.dir && tt === 'left' && !leftO && tO < tA + 3) return true;
        continue;
      }
      const ch = Math.cos(o.h - a.h);
      if (ch > 0.7 && tt === 'straight') continue;
      if (tt==='right' && rankO>=mine && tO<tA+3 && separateRight(this,a,r,node)) continue;
      if (rankO > mine && tO < tA + 3 && !this._differentWindow(a,r,node)) return true;                  // 支路让主路
      if (rankO === mine && tO < tA + 1.2) {
        const lat = (o.x - a.x) * rx + (o.z - a.z) * rz;
        if (lat > 0 && (inJ || vO > 0.5 || dO < distLine) && !this._differentWindow(a,r,node)) return true;     // 右方来车先行
      }
    }
    return false;
  }
  _updateLaneAgent(a, dt, ctx) {
    updateDriver(a,dt,this._weather);
    const observed = inspectBegin(this,a,dt);
    const city = this.city, e = a.e, U = city.usableLength(e);
    const v0 = Math.min(e.speedLimit/3.6,this._v0(a, e)*(a._attention||1)*(a._experiment?.pace??1));
    a.ignoreCross = 0;
    if (!a.lc) a.overtake = null;
    if (a.cutT > 0) a.cutT -= dt;
    if (a.ghost > 0) a.ghost -= dt;
    const stoppingHere=a.hireStop&&a.hireStop.edge===e.id&&a.hireStop.dir===a.dir&&
      a.hireStop.s>=a.s-.25&&a.lane===a.hireStop.lane&&!a.lc;
    if (!stoppingHere&&!a.decision && (!a.deadEnd||this.time>=(a._retryDead??0)) && U - a.s < (isMotorway(e) ? 260 : a.driver ? 108 + a.v * 3 + a.driver.lane * 18 : 90)) { this._decide(a); if(a.deadEnd)a._retryDead=this.time+3; }
    if (a.deadEnd && U - a.s < a.len / 2 + 1) {
      this._rcRelease(a);
      a.v = 0; a.s = Math.min(a.s, U - a.len / 2 - 0.1);
      if(observed){ inspectLimit(observed,'dead-end',0);inspectEnd(observed,this,a,{posted:e.speedLimit/3.6}); }
      return;
    }
    this._considerBorrow(a,U);
    const rampPlan = isMotorway(e) && !e.ramp && !a.bike ? prepareMotorwayEntry(this, a, U, dt) : null;
    if (!rampPlan && a.decision && U - a.s < 30 && !a.lc && !this._laneOK(a, a.decision.tt)) this._fixDecision(a);
    if (a.bike) this._bikeDrift(a, dt);
    // 1) 跟车
    const look = a.driver ? followLook(a.v, a.P) : Math.max(35, a.v * 4.5);
    const lead = this.probe(a, a.x, a.z, a.h, look, a.wid, a.len);
    let targetGap = Infinity, observedTarget;
    let acc = idm(a.v, v0, lead.gap, a.v - lead.v, a.P);
    if (a.driver) {
      // Where opposed signal corridors interleave, do not treat a leader's
      // small brake impulse as a useful long-horizon cue. Real-gap IDM,
      // queue matching, turn/crosswalk occupancy and red clamps still apply.
      let crossing=false;
      if(lead.obj && a.v>5.5 && lead.v>2){
        const end=a.decision?.node ?? this.endNode(e,a.dir);
        crossing=this._ordinaryCross(end)||(a.s<20 && this._ordinaryCross(this.endNode(e,-a.dir)));
      }
      acc = followCommand(a,acc,lead,v0,dt,this.time,crossing);
    }
    if (observed && lead.obj) inspectLimit(observed,'following',acc);
    // 双车道同转时，让追上长车的小车在入弯前拉开纵向距离，避免切入车头。
    if (!a.bike && a.decision && ['right','left'].includes(a.decision.tt) && e.lanes>1 && U-a.s<68) {
      const cap=this._parallelTurn(a,U-a.s);
      if(cap<acc){acc=cap;if(observed)inspectLimit(observed,'turn-spacing',acc);}
    }
    // 为绕行留出前进距离；打灯阶段也要平稳减速，不能先把车头贴到障碍上。
    if (a.lc?.phase === 'signal' && a.overtake && lead.obj?.ref === a.overtake && lead.v < .6)
      acc = Math.min(acc, -a.v);
    if (a.lc && a.lc.phase === 'move') {
      const lc = a.lc, roadH = a.h + (a.hOff || 0);
      const off = (lc.target - a.lanePos) * e.laneWidth;
      let l2 = this.probe(a, a.x, a.z, roadH, look, a.wid, a.len, off);
      // 刹停会令打灯时的空当失效。用道路方向而不是偏转的车头重查，避免贴身后车落入盲区。
      // 车身完整留在原车道时可平滑撤销；已经跨线则保持横向位置，不倒打方向也不压停纵向车流。
      if (a.v < .25) lc.interrupted = true;
      const margin = e.laneWidth / 2 - a.wid / 2 - Math.abs(Math.sin(a.hOff || 0)) * a.len / 2 - .15;
      const inside = Math.abs(a.lanePos - lc.from) * e.laneWidth < margin;
      lc.holdSide = false;
      const nearSignal=!lc.mandatory && U-a.s<75 && (this._ordinaryCross(a.decision?.node)||this._shortSignalReach(a.decision?.node));
      if (!lc.returning && (lc.interrupted||nearSignal) && !inside && Math.abs(off) > margin) {
        const rear = this.probe(a, a.x, a.z, roadH, 45, a.wid, a.len, off, true);
        lc.holdSide = rear.gap < .65 + Math.max(0, rear.v - a.v) * .8 ||
          l2.gap < .65 + Math.max(0, a.v - l2.v) * .8;
      }
      if (!lc.returning && inside && ((a.v < 1 && l2.gap < a.P.s0 + 1 && l2.v < 1) ||
          ((lc.interrupted||nearSignal) && !this._lcSafe(a, lc.target, false, roadH)))) {
        lc.target = lc.from; lc.from = a.lanePos; lc.t = 0; lc.dur = 1.2; lc.returning = true; lc.passRun = 0;
        a.overtake = null;
        l2 = this.probe(a, a.x, a.z, roadH, look, a.wid, a.len, (lc.target - a.lanePos) * e.laneWidth);
      }
      if (lc.passRun && a.overtake && !lc.holdSide) {
        // 低速绕行仍按实际纵向、横向空隙让行，不能直接屏蔽停车对象。
        if (lead.obj?.ref === a.overtake && lead.v < .6 && lead.gap > .9 && a.v < 2.5) {
          const crawl = Math.min(1.6, .72 * (lead.gap - .8));
          acc = Math.min(1.2, (crawl - a.v) * 1.5);
        } else if (lc.t / lc.dur < .82) acc = Math.min(acc, (1.8 - a.v) * 1.5);
      }
      targetGap = l2.gap;
      const beforeTarget=acc;
      acc = Math.min(acc, idm(a.v, v0, l2.gap, a.v - l2.v, a.P));
      if(observed){observedTarget=l2; observed.targetBinds=acc<beforeTarget;if(acc<beforeTarget)inspectLimit(observed,'lane-follow',acc);}
    }
    // Meter the approach to a short link while waiting for a lawful
    // opening. Keep enough run for the indicator and lateral transition.
    // A failed merge still takes a legal detour after a bounded wait.
    const link=a.decision;
    if(link?.linkLane!=null && link.linkLane!==a.lane && a.lc?.phase!=='move'){
      link.alignSince??=this.time;
      const metres=U-a.s-a.len*.5-.3;
      if(this.time-link.alignSince<10 && metres>20){
        const run=(a.driver?.laneTime??2.5)+(a.driver?.signalTime??1.5)+1.2;
        const pace=Math.max(2.5,Math.min((metres-5)/run,(metres-20)*.24));
        acc=Math.min(acc,(pace-a.v)*.85);
      }
    }
    // Right-turn weaving begins upstream; a comfortable pace leaves enough
    // longitudinal distance for indication and a real safe gap in 50m.
    const share=this._borrowPlan(a);
    if(share && a.lanePos < share.lane-.05){
      const metres=U-a.s-(share.start-a.len*.5);
      const cap=Math.sqrt(9*9+2*1.55*Math.max(0,metres));
      acc=Math.min(acc,(cap-a.v)*.9);
    }
    // 2) 停止线
    const distLine = U - a.s - a.len * 0.5 - 0.3;
    a._slowJ = false; a._yieldPed = false; a._pedCreep = false; a._softYield = false; a._mLead = null;
    let ds = a.deadEnd ? distLine : this._junctionStop(a, distLine, ctx);
    const rcNode = a.decision && a.decision.node;
    const prepare = a.driver && signalStart(a, this.time, rcNode, e.id, distLine,
      a.deadEnd ? null : a._startColor, a._phase?.countdownKnown === false ? 0 : a._redTime, lead);
    let holdLine = ds !== Infinity && distLine >= 0 && !!city.nodes[rcNode]?.roundaboutId;
    // 仅前排头车、距离停止线近且未被行人阻拦时才申请无信号路口冲突预约。
    // 线前提前释放必须同时恢复停止约束；车头已过线则进入 committed 区，禁止提前释放。
    // 变道中的车须在当前轨迹和目标车道上都是真正的头车，否则会带着跨道堵塞反复占权。
    const frontOfQueue = Math.min(lead.gap, targetGap) > distLine + 1.5;
    if (a.decision && !a.deadEnd && !e.gradeSep && !e.ramp && !e.roundaboutRole && rcNode != null && !a.bike) {
      const near = distLine < clamp(6 + a.v * 1.2, 8, 18);
      if (distLine <= 0 && a._rcNode === rcNode && this.roadControl.isGranted(rcNode, a.id)) {
        // 只有已获准的车才算进入路口，等待中不能靠制动余速绕过预约。
      } else if (frontOfQueue && distLine >= 0 && distLine < Math.max(20, a.v * a.v / 4 + 6) &&
                 (city.nodes[rcNode].edges.length >= 3 || this._linkedExit(a.decision.edge,a.decision.dir)) &&
                 this._exitBlocked(a, a.decision.edge, a.decision.dir, this._outLane(a, a.decision))) {
        if (a._rcNode != null) this._rcRelease(a);
        holdLine = true;
      } else if (near && frontOfQueue && !a._yieldPed) {
        const stalledHolding = a._rcNode === rcNode && a._rcGrantT != null && a.v < 0.3 && (this.time - a._rcGrantT) > 3;
        if (stalledHolding) {
          // 让等待队列有真实通行窗口，不能在下一帧用累计等待时长立刻抢回尚未使用的路权。
          a._rcRetryAt = this.time + 1.5;
          this._rcRelease(a); holdLine = true;
        } else if (this.time < a._rcRetryAt) {
          holdLine = true;
        } else {
          const permit = this._rcRequest(a, rcNode, distLine);
          if (!permit.granted) holdLine = true;
        }
      } else if (distLine >= 0) {
        if (a._rcNode != null) { this._rcRelease(a); ds = Math.min(ds, distLine); }
        if (near && targetGap <= distLine + 1.5) holdLine = true;
      }
    } else if (a._rcNode != null && distLine > 0) {
      this._rcRelease(a); ds = Math.min(ds, distLine);
    }
    // Only compute the long vehicle's braking preview at a live transit node.
    // This includes the nose constraint even if the following probe, rather
    // than a controller request, kept this vehicle behind a queue this tick.
    let transitBlocker = null;
    if (rcNode != null && distLine >= 0 && distLine < 95 && !a.bike && !e.gradeSep &&
        !e.ramp && !e.roundaboutRole && this.roadControl.hasTransit(rcNode)) {
      transitBlocker = this.roadControl.approachBlocker(rcNode, a.id, this._rcPlan(a, rcNode));
      if (transitBlocker != null) {
        holdLine = true;
        const brake = a.P.b * (a._adhesion || 1);
        const cap = plannedStop(a.v, distLine - .8, a.acc || 0, brake, a.P, a.driver?.coast ?? .2);
        if (observed) inspectLimit(observed, 'bus-reservation', cap, { id: transitBlocker, kind: 'bus' });
        acc = Math.min(acc, cap);
      }
    }
    if(!holdLine&&frontOfQueue&&this._shortArcHoldCar(a,distLine)){
      if(a._rcNode!=null)this._rcRelease(a);
      holdLine=true;
    }
    if (a.decision && distLine>=0 && distLine<Math.max(18,a.v*a.v/4+6) &&
        !this._skewPermit(a,distLine,!holdLine && ds===Infinity && frontOfQueue && !a._yieldPed,dt)) holdLine=true;
    if (holdLine) {
      ds = Math.min(ds, distLine);
      const brake = a.v * a.v / (2 * Math.max(0.25, distLine - 0.6));
      if (brake > a.P.b) acc = Math.min(acc, -brake);
    }
    const beforeLine=observed?acc:null;
    if (ds !== Infinity) {
      if (a.driver && a._redTime > 0) {
        // 提前松刹车只改变最后几十厘米的停车余量，末帧仍受红灯硬限位。
        const creep = prepare && !holdLine && !this.cwOcc.get(rcNode + ':' + e.id);
        acc = driveCap(a,acc,Math.min(approachRed(a.v, ds, a._redTime, a, a.P.b*(a._adhesion||1), .75),
          plannedStop(a.v, ds - (creep ? .36 : .75), a.acc || 0, a.P.b*(a._adhesion||1), a.P, a.driver.coast),
          creep ? .48 : Infinity),'red-approach',ds);
      } else acc = Math.min(acc, stopAccel(a.v, ds, a.P.b));
    }
    if(observed) {
      observed.line={node:rcNode,distance:distLine};observed.light=distLine<=140?this.signals?.rawState?.(rcNode,e.id,a.decision?.tt)?.color??null:null;
      if(acc<beforeLine-1e-7) inspectLimit(observed,a._yieldPed?'crosswalk':a._redTime>0?'red':holdLine?'yield':a.prevColor==='yellow'?'yellow':'cross-yield',acc);
    }
    // 2b) 防御性让行：路口里已经有车（或玩家）要横过我的行驶轨迹时，在冲突区前停下等它走完
    if (a.decision && !a.deadEnd && !e.gradeSep && !e.ramp && !e.roundaboutRole) {
      let py = this._pathYield(a, distLine, a.decision.node);
      if (py !== Infinity) {
        a._yAt = this.time;
        // 冲突点在路口里面：停在停止线后等，不开进去堵路口（信号路口的左转车照常进到路口中间等对向）
        if (py > distLine && distLine > -1 && !(a.decision.tt === 'left' && this.signals && this.signals.isSignalized && this.signals.isSignalized(a.decision.node))) py = Math.max(0, distLine);
        acc = Math.min(acc, (a.v * a.v) / (2 * Math.max(0.3, py)) > 4.5 ? -7.5 : stopAccel(a.v, py, Math.max(2.0, a.P.b)));
      }
      if (a._plGap < Infinity) acc = Math.min(acc, idm(a.v, v0, a._plGap, a.v - a._plV, a.P));
      if (a._squeeze) acc = Math.min(acc, (2.5 - a.v) * 1.2);
      // 掉头/右转/无灯路口左转：按车速与舒适制动距离提前预检横向和对向来车，不再等到 9 m 内才触发急刹
      const dc = a.decision, tt = dc.tt;
      const preLook = clamp(12 + (a.v * a.v) / Math.max(3, 2 * a.P.b), 12, 34);
      if (distLine < preLook && tt !== 'straight' && dc._pts && dc._lane === a.lane && !(tt === 'left' && this.signals && this.signals.isSignalized && this.signals.isSignalized(dc.node))) {
        let pre=dc._preview;
        if(!pre||pre.pts!==dc._pts||pre.cum!==dc._cum){
          const pts=dc._pts;
          pre=dc._preview={pts,cum:dc._cum,samples:[],
            heading:Math.atan2(pts[1].x-pts[0].x,pts[1].z-pts[0].z)};
        }
        const yd=this._turnYield(a,dc._cum[dc._cum.length-1],pre,-(U-a.s));
        if (yd !== null) {
          a.yieldT = (a.yieldT || 0) + dt;
          a._yAt = this.time;
          acc = Math.min(acc, stopAccel(a.v, Math.max(0, distLine), Math.max(2.0, a.P.b)));
        } else a.yieldT = Math.max(0, (a.yieldT || 0) - dt * 0.5);
      }
    }
    if(observed && a._yAt===this.time) inspectLimit(observed,'cross-yield',acc);
    if (a._slowJ) {const lim=(4-a.v)*.8;if(observed)inspectLimit(observed,'slow-junction',lim);acc=Math.min(acc,lim);}
    if (a._softYield) acc = Math.min(acc, clamp((Math.max(2.5, Math.sqrt(2 * 1.8 * Math.max(0, distLine - 3))) - a.v) * 0.8, -3, 2));
    if (a._pedCreep) acc = Math.min(acc, (3.6 - a.v) * 1.25);
    if (a._mLead) acc = Math.min(acc, idm(a.v, v0, a._mLead.gap, a.v - a._mLead.v, a.P));   // 合流：跟在先到合流点的车后面
    const ringV = a.decision && distLine < Math.max(40, a.v*a.v/3+10) ? this._ringCarV(a,a.decision,ctx) : null;
    const beforeCurve=observed?acc:null;
    if (ringV != null) {
      if(observed)inspectCap(observed,ringV,'ring-speed');
      acc = Math.min(acc, (ringV-a.v)*1.6);
    } else if (a.decision && a.decision.tt !== 'straight' && distLine < Math.max(40,a.v*a.v/(2*Math.max(1,a.P.b)) + a.v*1.25+4)) {
      const tt=a.decision.tt, ref=this._ordinaryTurnSpeed(a,a.decision,ctx);
      if(ref!=null || distLine<40) {
        const vt=ref??(tt==='uturn'?3:tt==='left'?6.5:5);
        if(observed)inspectCap(observed,vt,'turn-speed');
        // This is a braking envelope, not an acceleration command. On a clear
        // approach that is already slower, let the normal driver reach the turn.
        if(ref==null) acc=Math.min(acc,((vt*vt)-a.v*a.v)/(2*Math.max(3,distLine)));
        else { const room=Math.max(1,distLine-a.v*.4);
        acc=Math.min(acc,(Math.sqrt(vt*vt+2*Math.max(1,a.P.b*.82)*room)-a.v)*1.4); }
      }
    }
    if(observed && acc<beforeCurve-1e-7) inspectLimit(observed,observed.capReason||'turn-speed',acc);
    // 3) 对玩家的反应
    this._playerReact(a, lead, dt, ctx, ds);
    // 提前给邻道预留空当与迫近碰撞分开。只打灯不触发急刹。
    const courtesy=mergeLimit(a,this.time); if(observed)inspectLimit(observed,"courtesy",courtesy);
    acc = Math.min(acc, courtesy);
    if (this._playerSignalYield(a) === 2) acc = Math.min(acc, a.v > .3 ? -5.8 : -1.5);
    if (a.panic > 0) { if(observed)inspectLimit(observed,"emergency",-6);a.panic -= dt; acc = Math.min(acc, -6); }
    acc = clamp(acc - 9.81 * Math.sin(a.pitch || 0), -8*(a._adhesion||1), a.P.a * (a.v < 8 ? 1.8 : 1.2));
    if (rampPlan && rampPlan.acc < acc) {
      if (observed) inspectLimit(observed, 'route-turn', rampPlan.acc);
      acc = rampPlan.acc;
    }
    // 已停稳等人时不再用普通停止线控制器向前补齐最后几十厘米。
    if (a._yieldPed && a.v < .1 && distLine < 3.5) acc = Math.min(acc, 0);
    // Approach the booked kerb along the current lane. Only the correct
    // outside lane can be a stop. Never force a merge to make a deadline.
    const kerb=a.hireStop;
    const nearKerb=kerb&&e.id===kerb.edge&&a.dir===kerb.dir&&a.s<=kerb.s+.25;
    const room=nearKerb&&a.lane===kerb.lane&&!a.lc?Math.max(0,kerb.s-a.s):Infinity;
    if(room<90){
      // Feed the deceleration of the speed profile forward. Purely reactive
      // tracking left ~1 m/s at the last centimetre and hit the hard clamp.
      const comfort=1.65*(a._adhesion||1);
      const remain=Math.max(0,room-.35);
      const target=Math.min(11,Math.sqrt(2*comfort*remain),remain*.95);
      const ff=target>=11?0:Math.min(comfort,target*.95);
      acc=Math.min(acc,clamp((target-a.v)*2.2-ff,-6,2));
    }
    const priorStart=acc;
    if (a._lightWait) acc = holdForStart(a, this.time, acc, ds === Infinity && mergeLimit(a, this.time) === Infinity && !a._pedCreep &&
      !a._yieldPed && (!lead.obj || lead.gap > 5) && this.time - (a._yAt ?? -Infinity) > .25);
    // 加速度变化率限制；紧急制动(<-4.5)或恐慌时放行
    if(observed&&acc<priorStart)inspectLimit(observed,'start-reaction',acc);
    const humanTarget=acc,humanV=a.v;
    if (a.P.jUp && a.panic <= 0) {
      const prev = a.v < 0.15 ? Math.max(0, a.acc || 0) : (a.acc || 0);
      const dn = acc < -4.5 ? 40 : a.P.jDn;
      const release=a.driver && lead.obj && lead.gap<18 && lead.gap>a.P.s0*.83 && a.v<6.5 &&
        lead.v>.25 && (lead.v>a.v+.12 || lead.gap>a.P.s0+Math.max(1,a.v*a.P.T*.6));
      const up=a.P.jUp*(release?1+1.85*clamp((lead.gap-a.P.s0+.4)/2,0,1):a.driver?1:lead.gap<18?3:1);
      acc = a.driver ? takeUp(a,dt,acc,up,dn) : prev + clamp(acc - prev, -dn * dt, up * dt);
    }
    const solid=Math.min(a.bike?bikeStop(this,a):Infinity,this._adjacentTurnBody(a,distLine,dt),this._leftPocket(a,distLine,ctx),this._occupiedSkew(a,distLine),this._stoppedTransitLimit(a,distLine,dt));
    if(solid!==Infinity) acc=Math.min(acc,stopAccel(a.v,solid,Math.max(2,a.P.b)));
    a.acc = acc;
    if(room<90){
      const dd=Math.max(0,room-.18);
      // Lock out downhill creep at a stop and keep the final braking reserve.
      if(a.v>.02&&dd<Math.max(1,a.v*a.v/3.7))acc=Math.min(acc,Math.max(-6,-a.v*a.v/(2*Math.max(.035,dd))));
      if(room<.49&&a.v<.14)acc=Math.min(acc,-.7);
    }
    if (holdLine && distLine >= 0 && (a._rcBlocked?.length || transitBlocker != null)) {
      // A denied follower must not re-accelerate into the last few centimetres
      // while its leader is clearing. Keep braking room after jerk smoothing.
      const roomToStop = Math.max(.04, distLine - .45);
      if (a.v < .5 && distLine < 1.1) acc = Math.min(acc, -.75);
      if (a.v * a.v > 2 * a.P.b * roomToStop)
        acc = Math.min(acc, Math.max(-8 * (a._adhesion || 1), -a.v * a.v / (2 * roomToStop)));
    }
    if (rampPlan) acc = Math.min(acc, rampPlan.brake);
    const available = Math.min(room, solid, rampPlan?.room ?? Infinity);
    let resolved = Math.min(dt > 0 ? available / dt : Infinity, Math.max(0, a.v + acc * dt));
    if (dt > 0 && distLine < 3 && this._transitNodes?.has(rcNode)) {
      const safe = transitTravel(this, a, resolved * dt);
      if (safe < resolved * dt) {
        resolved = safe / dt;
        if (observed) inspectLimit(observed, 'solid-body', (resolved - a.v) / dt);
      }
    }
    if ((available < Infinity || resolved < a.v + acc * dt || transitBlocker != null) && dt > 0) a.acc = (resolved - a.v) / dt;
    a.v=resolved;
    // 远处车辆每两帧更新一次，积分最后一步不能越过仍未获准的停止线。
    if ((holdLine || a._redTime > 0 || ds!==Infinity&&(a._yieldPed||a._phase?.color==='yellow')) && distLine >= 0 && dt > 0) a.v = Math.min(a.v, Math.max(0, distLine - 0.05) / dt);
    if(a._humanInspect)endCommand(a,humanTarget,humanV,dt);
    if(observed){
      if(solid!==Infinity)inspectLimit(observed,'solid-body',a.acc);
      const dp=a.decision, pp=dp?._lane===a.lane && !a.lc ? dp._pts : null;
      inspectEnd(observed,this,a,{command:humanTarget,maxA:a.P.a*(humanV<8?1.8:1.2),maxBrake:8*(a._adhesion||1),desired:v0,posted:e.speedLimit/3.6,lead,targetLead:observedTarget,
        path:inspectPath(pp||[]),pathType:pp?'turn-preview':null,blink:carSignal(a,U),hard:a._yieldPed?'crosswalk':a._redTime>0?'red':holdLine?'yield':solid<Infinity?'solid-body':null});
    }
    detectLine(this,a,rcNode!=null?rcNode+':'+e.id:null,distLine-a.v*dt,a._phase?.color,a._rightRed);
    a.s += a.v * dt;
    if(a.hire&&!a.lc&&(a.latExtra||room<19)){
      const goal=room<19?Math.max(0,Math.min(.54,(e.laneWidth-a.wid)*.5-.22)):0;
      const step=Math.max(0,a.v*dt)*.048;
      if(step>0){
        const shift=clamp(goal-a.latExtra,-step,step);
        if(!shift||(!this.hash.query(a.x,a.z,7,this._tmp).some(o=>o.ref!==a&&heightOverlap(o,a)&&
          Math.abs((o.x-a.x)*Math.cos(a.h)-(o.z-a.z)*Math.sin(a.h)-shift*-1)<(a.wid+(o.wid||.5))*.5+.32&&
          Math.abs((o.x-a.x)*Math.sin(a.h)+(o.z-a.z)*Math.cos(a.h))<(a.len+(o.len||.5))*.5+.75)))a.latExtra+=shift;
      }
    }
    if (a._rcPendingExit) this._rcAdvanceExit(a, a.v * dt);
    // 4) 变道
    this._laneChange(a, dt, U, ctx, rampPlan);
    if (a.v < 0.3) a.waitT += dt; else a.waitT = 0;
    // 5) 进入路口
    if (a.s >= U) {
      if (!a.decision) this._decide(a);
      if (!a.decision || (this._exitTurn(a, a.decision.edge) && !motorwayEntryAllowed(this, a))) {
        a.s = U - 0.01; a.v = 0; return;
      }
      const d0 = a.decision;
      const carry = a.lc && d0.tt === 'straight' && isMotorway(e) && !e.ramp && isMotorway(d0.edge) && !d0.edge.ramp && d0.edge.lanes === e.lanes && this._laneOK(a, d0.tt)
        ? { lc: a.lc, pos: a.lanePos } : null;
      // 保留入弯瞬间的实际小数车道位置 inPos，使 turnCurve 起点与上一帧完全连续，避免四舍五入造成半车宽横跳
      const inPos = a.lanePos;
      if (a.lc) { a.lane = Math.round(a.lanePos); a.lc = null; if (!carry) a.overtake = null; }
      if (!this._laneOK(a, a.decision.tt)) this._fixDecision(a);
      const d = a.decision;
      const outLane = this._outLane(a, d);
      a.lcCarry = carry && d === d0 ? carry : null;
      const startLane = a.lcCarry ? carry.pos : inPos;
      let pts = a.lcCarry ? city.turnCurve(d.node, e, a.dir, carry.pos, d.edge, d.dir, carry.pos) : carTurnCurve(city,d.node, e, a.dir, startLane, d.edge, d.dir, outLane,a);
      if (!pts || pts.length < 2) { const p0 = city.laneCenter(e, a.dir, startLane, U), p1 = city.laneCenter(d.edge, d.dir, outLane, 0); pts = [p0, p1]; }
      a.pts = pts; a.cum = polyLen(pts); a.ts = Math.max(0, a.s - U); a.pi = 0;
      a.hOff = 0; // 进入路口曲线后清除直路变道偏航，避免出弯时残留跳变
      a.mode = 'turn'; a.outLane = outLane; a.latExtraOut = a.bike ? this._bikeExitOffset(a,d.edge) : 0;
      a.jn = d.node;
      // 车头过线到车心入弯之间可能临时改道，实际曲线必须与预约完全一致。
      if (a._rcBooking && (!bookedTurnMatches(a._rcBooking.plan, a, startLane) ||
          !this.roadControl.isGranted(a.jn, a.id))) a._rcBooking = null;
      let occ = this.junctionOcc.get(d.node); if (!occ) this.junctionOcc.set(d.node, occ = new Set()); occ.add(a);
    }
  }

  /**
   * 转弯车在路口内对直行车（对向/横向）的 TTC 让行。
   * 沿本车剩余轨迹取采样点，比较对方与本车到达该点的时间，时间差小于安全窗口就让；返回制动加速度或 null。
   */
  _turnYield(a,L,pre=null,previewS=pre?.ts){
    const d=a.decision,n=this.city.nodes[d.node];if(!n)return null;
    const list=this._junctionVehicles(n,30);
    const tt=d.tt,skew=a._skewNode===d.node;
    const pts=pre?pre.pts:a.pts,cum=pre?pre.cum:a.cum,ts=pre?previewS:a.ts,pi=pre?0:(a.pi||0);
    const hIn=pre?.heading??(pts.length>1?Math.atan2(pts[1].x-pts[0].x,pts[1].z-pts[0].z):a.h);
    let worst=null,wr=null;
    const fixed=Math.max(0,ts)===0&&pre?.samples;
    const samples=fixed||this._turnSamples;
    let used=fixed?samples.length:0;
    for (const o of list) {
      const r = o.ref;
      if (r === a || o.kind === 'ped' || (o.speed || 0) < 1) continue;
      if(r?.type==='car' && r.mode==='lane' && r.decision?.node===d.node && this._ordinaryCross(d.node)){
        if((tt==='left'||tt==='uturn') && r.decision.tt==='straight' && this._crossCommitted(a,r,d.node)) continue;
        const light=this.signals.rawState(d.node,r.e.id,r.decision?.tt),gap=this.city.usableLength(r.e)-r.s-r.len/2-.3;
        if(light?.color==='red' && light.remain/Math.max(.5,this.signals.timeScale||1)>3.5 && !r._ranRed && r.decision.tt!=='right' &&
            r._redTime>0 && gap>Math.max(.6,r.v*.35+r.v*r.v/6))continue;
      }
      // A stopped/approaching entry is not crossing the ring: it yields outside
      // the merge. Never infer that priority from a player's unverified intent.
      if (n.roundaboutId && r?.e?.roundaboutRole === 'approach' && r.mode === 'lane' &&
          r.decision?.node === d.node && this.city.usableLength(r.e)-r.s >= r.len*.5+.3) continue;
      if (r && r.mode === 'turn' && r.jn === d.node) continue;      // 已在路口内的车由“路径占用”让行处理（_pathYield）
      if(skew&&this._skewUncommitted(a,r,d.node))continue;
      const ch = Math.cos(o.h - hIn);
      const oncoming = ch < -0.6, cross = Math.abs(ch) < 0.6;
      if (tt === 'right' && !cross && !(o.kind==='bike'&&ch>.6)) continue;                        // 右转只关心横向车
      if (tt !== 'right' && !oncoming && !cross) continue;
      if (r && r.mode === 'lane' && r.decision && r.decision.tt === 'left' && oncoming) continue; // 对向左转车不对撞，互相会车
      if (!heightOverlap(a, o) || (tt==='right' && separateRight(this,a,r,d.node)) || this._signalSplit(a,r,d.node) || this._differentWindow(a,r,d.node)) continue;
      const fx = Math.sin(o.h), fz = Math.cos(o.h);
      // 同一转弯、同一帧，所有来车共用等间距样点。这里只读 x/z，不需求航向和坡度。
      for (let sd = Math.max(0, ts), k = 0; sd <= L; sd += 2.5, k += 2) {
        if (k === used) {
          const i = segmentOf(cum, sd, pi), t = clamp((sd - cum[i]) / (cum[i + 1] - cum[i] || 1e-6), 0, 1);
          const p = pts[i], q = pts[i + 1];
          samples[k] = p.x + (q.x - p.x) * t; samples[k + 1] = p.z + (q.z - p.z) * t;
          used += 2;
        }
        const dx = samples[k] - o.x, dz = samples[k + 1] - o.z;
        const along = dx * fx + dz * fz, lat = dx * -fz + dz * fx;
        if (Math.abs(lat) > (a.wid + o.wid) * 0.5 + 0.8) continue;
        if (along < -o.len * 0.5) continue;
        const tO = Math.max(0, along) / Math.max(1, o.speed), tMe = (sd - ts) / Math.max(2, a.v);
        const win = tt === 'left' || tt === 'uturn' ? 3.0 : 2.0;
        if (tO < tMe + win) {
          // 对方明显先到也必须让；原下限 tO > tMe-1.2 会在本车慢/停时漏掉最先到达的车，
          // 让转弯车先进入冲突区再停在对方轨迹上。已越过冲突点的来车由上面的 along 检查排除。
          // 本车已越过冲突点附近很远就不再让
          const dist = sd - ts - a.len * 0.5;
          const acc = dist > 0.5 ? stopAccel(a.v, Math.max(0.1, dist - 1.5), a.P.b) : (a.v > 0.3 ? -2.5 : 0);
          if (a.v > 0.3 && dist < a.v * a.v / 7) break;             // 对这辆车已来不及刹停：不为它停在路中间
          if (worst === null || acc < worst) { worst = acc; wr = r; }
          break;
        }
      }
    }
    if (worst !== null && wr && wr.id !== undefined) { a._yTo = wr.id; a._yToT = this.time; }
    return worst;
  }
  _updateTurnAgent(a, dt, ctx) {
    updateDriver(a,dt,this._weather);
    const observed=inspectBegin(this,a,dt);
    const L = a.cum[a.cum.length - 1];
    a.ignoreCross = 1;
    a.stuck = a.v < 0.3 ? (a.stuck || 0) + dt : 0;
    // 不再用 ghost 穿模解除冲突，冲突由统一预约与路径让行协调；仅清理残留 ghost
    if (a.ghost > 0) a.ghost = 0;
    const d = a.decision;
    const lead = this.probe(a, a.x, a.z, a.h, Math.max(20, a.v * 3), a.wid, a.len);
    const vt = this._ringCarV(a,d,ctx) ?? this._ordinaryTurnSpeed(a,d,ctx) ?? (d.tt === 'straight' ? this._v0(a, d.edge) : d.tt === 'uturn' ? 3 : d.tt === 'left' ? 6.5 : 5);
    let acc = idm(a.v, vt, lead.gap, a.v - lead.v, a.P);
    if (a.driver) acc = followCommand(a,acc,lead,vt,dt,this.time);
    if(observed){ inspectCap(observed,vt,d.edge.roundaboutRole||a.e.roundaboutRole?'ring-speed':'turn-speed');
      inspectLimit(observed,lead.obj?'following':observed.capReason,acc);observed.line={node:d.node,distance:-a.ts}; }
    let occupiedWalkGap = Infinity;
    // 出口斑马线有人：在斑马线前（路口内）等待，行人通过后再走
    if ((this.cwOcc.get(d.node + ':' + d.edge.id) || 0) > 0) {
      const kx = d.node + ':' + d.edge.id, dCw = (L - 3.5) - a.ts - a.len * 0.5, ex = a.pts[a.pts.length - 1];
      // 只等会走到我这条出口车道的行人（已经走过去的、还在路另一半的不等）
      if (dCw > -1.5 && this._cwHit(kx, d.edge, this._latOn(d.edge, ex.x, ex.z), a, dCw)) {
        a.pedWaitT = (a.pedWaitT || 0) + (a.v < 0.5 ? dt : 0);
        if (a.v < 1) this._cwBlocked(kx);
        occupiedWalkGap=Math.max(0,dCw);
        acc = Math.min(acc, dCw > 0.3 ? stopAccel(a.v, dCw, a.P.b) : (a.v > 0.2 ? -3 : 0));
      }
    }
    // 路口内持续做 TTC 让行：左转让对向直行，转弯车让横向直行车（有实际冲突时不因 18s 超时强闯）
    {
      const yd = this._turnYield(a, L);
      if (yd !== null) { a.yieldT = (a.yieldT || 0) + dt; acc = Math.min(acc, yd); a._yAt = this.time; }
      else a.yieldT = Math.max(0, (a.yieldT || 0) - dt * 0.5);
    }
    // 路口内防御性让行：别的车/玩家已经先一步横在轨迹上，就停下等，不硬挤过去
    if (!d.edge.gradeSep && !a.e.gradeSep && !a.e.roundaboutRole && !d.edge.roundaboutRole) {
      const py = this._pathYield(a, 0, a.jn);
      if (py !== Infinity) {
        a._yAt = this.time;
        acc = Math.min(acc, (a.v * a.v) / (2 * Math.max(0.3, py)) > 4.5 ? -7.5 : stopAccel(a.v, py, Math.max(2.0, a.P.b)));
      }
      if (a._plGap < Infinity) acc = Math.min(acc, idm(a.v, vt, a._plGap, a.v - a._plV, a.P));
      if (a._squeeze) acc = Math.min(acc, (2.5 - a.v) * 1.2);
    }
    // 已进入路口不为相邻转向灯停车，仅防御真实切入。
    if (this._playerSignalYield(a) === 2) acc = Math.min(acc, a.v > .3 ? -3.4 : -.8);
    this._playerReact(a, lead, dt, ctx, Infinity);
    if (a.panic > 0) { if(observed)inspectLimit(observed,"emergency",-6);a.panic -= dt; acc = Math.min(acc, -6); }
    const solid=Math.min(a.bike?bikeStop(this,a):Infinity,this._adjacentTurnBody(a,0,dt),this._leftPocket(a,0,ctx),this._occupiedSkew(a,0),this._stoppedTransitLimit(a,0,dt));
    if(solid!==Infinity) acc=Math.min(acc,stopAccel(a.v,solid,Math.max(2,a.P.b)));
    const humanV=a.v,humanTarget=clamp(acc-9.81*Math.sin(a.pitch||0),-8*(a._adhesion||1),a.P.a);
    // A mapped turn's actual safety-brake command is never delayed.
    const clear=a.driver && humanTarget>.1 && !(lead.obj&&lead.gap<a.P.s0+a.v*.6) && solid===Infinity && occupiedWalkGap===Infinity && a.v<7;
    a.acc=a.driver&&humanTarget>(a.acc||0)?Math.min(humanTarget,takeUp(a,dt,humanTarget,a.P.jUp*(clear?1.8:1),a.P.jDn)):humanTarget;
    let resolved=Math.min(dt>0?solid/dt:Infinity,Math.max(0,a.v+a.acc*dt));
    if (dt > 0 && this._transitNodes?.has(a.jn)) {
      const safe = transitTravel(this, a, resolved * dt);
      if (safe < resolved * dt) {
        resolved = safe / dt;
        a.acc = (resolved - a.v) / dt;
        if (observed) inspectLimit(observed, 'solid-body', a.acc);
      }
    }
    if(solid<Infinity && dt>0) a.acc=(resolved-a.v)/dt;
    a.v=resolved;
    if (occupiedWalkGap < Infinity && dt > 0) a.v=Math.min(a.v,Math.max(0,occupiedWalkGap-.05)/dt);
    if(a._humanInspect)endCommand(a,humanTarget,humanV,dt);
    if(observed){
      if(solid!==Infinity)inspectLimit(observed,'solid-body',a.acc);
      if(occupiedWalkGap<Infinity)observed.reason='crosswalk';
      else if((this.time-(a._yAt??-Infinity))<.001 && a.acc<0 && solid===Infinity)inspectLimit(observed,'cross-yield',a.acc);
      inspectEnd(observed,this,a,{command:humanTarget,maxA:a.P.a,maxBrake:8*(a._adhesion||1),desired:vt,posted:d.edge.speedLimit/3.6,lead,
        path:inspectPath(a.pts,a.pi),pathType:'active-turn',blink:carSignal(a,0),hard:occupiedWalkGap<Infinity?'crosswalk':solid<Infinity?'solid-body':null});
    }
    a.ts += a.v * dt;
    if (a._rcBooking) { a._rcBooking.verified=true; a._rcBooking.travel = Math.min(a.ts, L); }
    if (a._rcPendingExit) this._rcAdvanceExit(a, a.v * dt);
    if (a.ts >= L) {
      if (a._rcNode != null) this._rcRelease(a, a.ts - L);
      this.junctionOcc.get(a.jn)?.delete(a); a.jn = null;
      a.e = d.edge; a.dir = d.dir; a.lane = a.outLane; a.lanePos = a.lane;
      if(a._busLaneDrain!==a.e || a.lane< a.e.lanes-1)a._busLaneDrain=undefined;
      if (a.lcCarry) { a.lanePos = a.lcCarry.pos; a.lc = a.lcCarry.lc; a.lcCarry = null; }
      a.s = a.ts - L; a.mode = 'lane'; a.decision = null; a.prevColor = null; a._ranRed = false; a.yieldT = 0;
      a.latExtra = a.latExtraOut || 0;
      if (a.route.length && a.route[0].edge === d.edge.id) a.route.shift();
      a.lcCd = Math.max(a.lcCd, 2);
    }
  }

  // ---------------- MOBIL 式受约束变道 ----------------
  _laneChange(a, dt, U, ctx, rampPlan = null) {
    const e = a.e;
    // 变道结束后车头平滑回正
    if (a.hOff && !(a.lc && a.lc.phase === 'move')) { a.hOff *= Math.max(0, 1 - dt * 5); if (Math.abs(a.hOff) < 2e-3) a.hOff = 0; }
    if (a.lc) {
      const lc = a.lc;
      // A fresh obstruction can enter from a driveway AFTER we commit. While
      // entirely within our old lane we can still abandon; don't reverse a
      // body already across the stripe. Normal rear headway is NOT a hazard.
      if(lc.phase==='move'&&!lc.returning&&this.time>=(lc.nextMirror??0)){
        lc.nextMirror=this.time+.16;
        const inside=Math.abs(a.lanePos-lc.from)*e.laneWidth <
          (e.laneWidth-a.wid)*.5-Math.abs(Math.sin(a.hOff||0))*a.len*.5-.15;
        if(inside){
          const road=a.h+(a.hOff||0),off=(lc.target-a.lanePos)*e.laneWidth;
          const f=this.probe(a,a.x,a.z,road,25,a.wid,a.len,off);
          const r=this.probe(a,a.x,a.z,road,32,a.wid,a.len,off,true);
          const m=mirrorWindow(a,this.time,lc.target,f,r,1);
          if((m.predFront!==null&&m.predFront<.65)||(m.predRear!==null&&m.predRear<.65)){
            const back=lc.from; lc.from=a.lanePos; lc.target=back; lc.t=0; lc.dur=1.2;
            lc.returning=true;lc.holdSide=false;lc.passRun=0;a.overtake=null;
            gapDecision(m,'abort','occupied-after-commit');
          }else gapDecision(m,'commit','clear');
        }
      }
      // 真正停住（v < 0.25）时暂停横移，不再用 0.08 下限导致停车原地平移
      if (lc.phase !== 'move') lc.t += dt;
      else if (lc.returning && a.lanePos === lc.target) lc.t = lc.dur;
      else if (!lc.holdSide && a.v >= .25) lc.t += dt * (lc.passRun ? a.v * lc.dur / lc.passRun :
        Math.min(1, a.v / (rampPlan?.progressSpeed ?? 3.5)));
      if (lc.phase === 'signal') {
        if (lc.t >= (a.driver?.signalTime ?? 1.5)) {
          // 排队中的走走停停不能让变道计划延伸到停止线内。低速时横移进度按 v/3.5 积分。
          const dur = comfortableDuration(this,a,lc,U,clamp((a.driver?.laneTime ?? 2.5) + a.v * .075, 2.5, 4.4));
          if(lc.borrow&&U-a.s>lc.borrow.start-a.len*.5-.3)return;
          if(lc.borrow){
            const rem=U-a.s,off=(lc.borrow.lane-a.lanePos)*e.laneWidth;
            const lead=this.probe(a,a.x,a.z,a.h+(a.hOff||0),rem+8,a.wid,a.len,off);
            if(lead.obj&&(lead.gap<rem-5)&&(lead.obj.kind==='bus'||lead.v<4)){
              a.decision.borrowOuter=false;a.lc=null;a.lcCd=1;return;
            }
          }
          const guide=lc.borrow?.guide??0;
          if ((!isMotorway(e) || e.ramp) && U - a.s - a.len / 2 - .3 < guide+Math.max(3.5,a.v,lc.borrow?9:0) * dur + 3) {
            a.lc = null; a.overtake = null; a.lcCd = 2;
            return;
          }
          // 再次确认安全
          if (!this._lcSafe(a, lc.target)) {
            lc.recheckAt=this.time+.28;
            if (lc.t > 5) { gapDecision(a._laneMirror,'abort',a._laneMirror.reason); a.lc = null; a.overtake = null; a.lcCd=2; }
            return;
          }
          if(this.time<(lc.recheckAt??-Infinity)){gapDecision(a._laneMirror,'wait','confirm-clear');return;}
          gapDecision(a._laneMirror,'commit','clear');
          lc.phase = 'move'; lc.t = 0; lc.from = a.lanePos;
          lc.dur = dur;
          // 原地不能横移；只为同向静止障碍规划一条随实驶距离推进的低速绕行轨迹。
          // 车头太近就继续等，绝不屏蔽障碍、行人或目标车道上的前后车。
          if (a.overtake && a.v < 2.5) {
            const front = this.probe(a, a.x, a.z, a.h, 14, a.wid, a.len);
            if (front.obj?.ref === a.overtake && front.v < .6 && Math.cos(front.obj.h - a.h) > .995) {
              if (front.gap < Math.max(4.3, a.len * .82)) { a.lc = null; a.overtake = null; a.lcCd = 2; return; }
              lc.passRun = clamp((front.gap - .9) * 1.22, Math.max(5, a.len), dur * 3.5);
            }
          }
        }
        return;
      }
      const k = clamp(lc.t / (lc.dur || 3), 0, 1);
      const prev = a.lanePos;
      a.lanePos = lc.from + (lc.target - lc.from) * (k * k * k * (k * (6 * k - 15) + 10));   // 五次平滑：横向加速度也连续
      // 向外(lane 增大)= 右移：latV > 0 表示向右
      lc.latV = (a.lanePos - prev) * e.laneWidth / Math.max(1e-3, dt);
      const hT = clamp(Math.atan2(lc.latV, Math.max(a.v, 2.5)), -0.2, 0.2);
      a.hOff = (a.hOff || 0) + (hT - (a.hOff || 0)) * Math.min(1, dt * 7);
      if (Math.abs(a.lanePos - lc.target) < 0.5 && Math.round(a.lanePos) === lc.target) a.lane = lc.target;
      if (k >= 1) {
        a.lane = lc.target; a.lanePos = a.lane; a.lc = null; a.overtake = null;
        if(a._busLaneDrain===e&&a.lane<e.lanes-1)a._busLaneDrain=undefined;
        if (lc.returning) { a.lcCd = 4; return; }
        a.lcCd = a.P.cool * (0.6 + rnd() * 0.8);
        if(this._rightBorrow(a) && a.lane<e.lanes-1)a.lcCd=Math.min(a.lcCd,1);
        this.stats.laneChanges++; this._markCutIn(a);
      }
      return;
    }
    if (rampPlan?.stay) return;
    a.lcCd -= dt;
    if (a.bike || e.lanes < 2 || (a.lcCd > 0 && !rampPlan?.prepare)) return;
    // 停站公交可低速绕行，但不能在停止线旁反复尝试绕过正常排队的车辆。
    const leadCur = this.probe(a, a.x, a.z, a.h, 22, a.wid, a.len);
    const blockedStopped = !!(leadCur.obj && leadCur.gap < 11 && leadCur.v < 0.6 && a.v < 2.5);
    // 高架主线：路段之间无平交口，变道可跨节点延续，不受“临近路口不变道”限制
    const mwMain = isMotorway(e) && !e.ramp;
    if (blockedStopped) { if (U - a.s < (mwMain ? 6 : 20)) return; }
    else if (!rampPlan?.prepare && ((!mwMain && U - a.s < 30 + a.v * 1.5) || a.s < 8 || a.v < 2)) return;
    const m = this.maxLane(e, a);
    const look = Math.max(40, a.v * 5);
    const cur = this.probe(a, a.x, a.z, a.h, look, a.wid, a.len);
    const bikeAhead = !!(cur.obj && cur.obj.kind === 'bike' && cur.gap < 30 && cur.v < a.v - 0.6);
    // Both marked entry lanes feed the same single circulating lane. Overtaking
    // a vehicle queued for that very merge gains no independent downstream path.
    // Keep legal approach lanes; still leave room to pass a parked vehicle or bike.
    const ahead=cur.obj?.ref, d=a.decision;
    if (e.roundaboutRole==='approach' && d?.edge?.roundaboutRole==='ring' &&
        d.edge.lanes===1 && this._laneOK(a,d.tt) && ahead?.e===e && !ahead.bike &&
        ahead.dir===a.dir && ahead.decision?.edge===d.edge && ahead.decision.node===d.node)
      return;
    // A legal lane already has the intended turn: do not cross a second queue
    // late on the approach just to reach the preferred lane of the same turn.
    if (U-a.s<=70 && d && this.signals?.nodes?.get(d.node)?.rePaired &&
        a.lane<=m && this._laneOK(a,d.tt) && !bikeAhead && ahead?.e===e &&
        ahead?.type==='car' && ahead.dir===a.dir && ahead.decision?.node===d.node) return;
    const slowAhead = !!(cur.obj && cur.obj.kind !== 'bike' && cur.obj.kind !== 'ped' && cur.gap < 24 && cur.v < Math.max(3, a.v * 0.55) && cur.v < a.v - 1);
    // 玩家在附近时不主动变道（避免加塞）；但被停站公交堵住、或前方慢速电动车挡路时允许绕行
    const nearPlayer = this._playerNear(a, 24, 5.5);
    // 强制：为转向提前进入正确车道
    let want = null, mandatory = false;
    const berth=a.hireStop;
    if(berth&&berth.edge===e.id&&berth.dir===a.dir&&a.s<berth.s+1){
      if(a.lane===m||berth.s-a.s<Math.max(15,a.v*2.2))return;
      want=a.lane+1;mandatory=true;
    }else if (a.decision) {
      const dl = this._desiredLane(a, a.decision.tt);
      if (dl !== a.lane) { want = a.lane + Math.sign(dl - a.lane); mandatory = true; }
    }
    if (want === null && mwMain && a.lane < m && (rampPlan?.prepare || this._exitSoon(a, U))) { want = a.lane + 1; mandatory = true; }
    if (a.lane > m) { want = a.lane - 1; mandatory = true; }  // 误入公交道
    if (want === null) {
      if(a.decision?.linkLane===a.lane && !bikeAhead)return;
      if (nearPlayer && !blockedStopped && !bikeAhead && !(a.driver?.lane > .63 && slowAhead && !this._playerNear(a, 14, 4))) { a.lcCd = 1.2 + rnd(); return; }
      // 激励判定：仅当前车明显?
      if (cur.gap > look * 0.8 && !bikeAhead && !slowAhead && !a._mLead) {
        // 高架靠右行驶：前方畅通且右侧车道同样空闲时回到外侧，把内侧留给超车；
        // 三车道及以上时最外侧车道留给进出匝道的车辆和货车，小客车回到中间车道即可
        if (!mwMain || a.lane >= m || (a.lane + 1 >= m && e.lanes > 2 && a.kind !== 'truck' && a.kind !== 'van')) return;
        const offR = e.laneWidth, nr = this.probe(a, a.x, a.z, a.h, look, a.wid, a.len, offR);
        if (nr.gap < look * 0.9 || !this._lcSafe(a, a.lane + 1)) { a.lcCd = 2 + rnd() * 2; return; }
        a.lc = { target: a.lane + 1, phase: 'signal', started:this.time, t: 0, from: a.lanePos, latV: 0, mandatory: false };
        return;
      }
      const v0 = this._v0(a, e);
      let aCur = idm(a.v, v0, cur.gap, a.v - cur.v, a.P);
      if (a._mLead) aCur = Math.min(aCur, idm(a.v, v0, a._mLead.gap, a.v - a._mLead.v, a.P));   // 前方有车汇入：向内侧让出外侧车道也算收益
      let bestGain = (bikeAhead || slowAhead) ? 0.02 : a.P.th, best = null;
      for (const t of [a.lane - 1, a.lane + 1]) {
        if (t < 0 || t > m) continue;
        if(this._rightBorrow(a)&&t===e.lanes-1)continue;
        // Once two marked turn lanes both lead to this movement, do not weave
        // from one queue to the other across the final approach of a skew signal.
        // Mandatory changes to reach a legal lane are handled before this loop.
        if(U-a.s<60 && this.signals?.nodes?.get(a.decision?.node)?.rePaired &&
            (a.decision.tt==='left' || a.decision.tt==='right') &&
            canLaneTurn(this._approach(e,a.dir),a.lane,a.decision.tt,{busLanePeak:this.busLanePeak,busOK:!!a.busOK})) continue;
        // 进口道上可选的超车不能丢掉原定转向。
        if (!mwMain && a.decision && U-a.s < 110 && !canLaneTurn(this._approach(e,a.dir), t, a.decision.tt,
            {busLanePeak:this.busLanePeak,busOK:!!a.busOK})) continue;
        if (mwMain && t === 0 && e.lanes >= 3 && a.kind === 'truck') continue;   // 货车不进最内侧车道
        const off = (t - a.lane) * e.laneWidth;
        const nl = this.probe(a, a.x, a.z, a.h, look, a.wid, a.len, off);
        const aNew = idm(a.v, v0, nl.gap, a.v - nl.v, a.P);
        const nb = this.probe(a, a.x, a.z, a.h, 30, a.wid, a.len, off, true);
        let follDec = 0;
        if (nb.obj && nb.gap < 30) {
          const fv=nb.v, P=nb.obj.ref?.P??PERS.normal, desired=Math.max(1,fv+1);
          // Extra braking caused by inserting ego, not braking already necessary.
          const oldGap=nl.obj?nb.gap+a.len+nl.gap:Infinity;
          const before=idm(fv,desired,oldGap,nl.obj?fv-nl.v:0,P), after=idm(fv,desired,nb.gap,fv-a.v,P);
          follDec=Math.max(0,Math.max(-8,before)-Math.max(-8,after));
        }
        const gain = aNew - aCur - a.P.p * follDec + (t > a.lane ? 0.05 : 0); // 靠右略优
        if (gain > bestGain) { bestGain = gain; best = t; }
      }
      if (best === null) { a.lcCd = 1 + rnd(); return; }
      want = best;
    }
    const sh=this._borrowPlan(a),borrow=sh&&want===sh.lane?sh:null;
    // Never ask a bus to surrender priority in order to borrow its lane.
    if (!this._lcSafe(a, want, mandatory&&!borrow)) { a.lcCd = mandatory ? 0.5 : 1.5; return; }
    a.lc = { borrow, target: want, phase: 'signal', started:this.time, t: 0, from: a.lanePos, latV: 0, mandatory };
    // 空间哈希的包装对象逐帧重建，只有 ref 才能稳定指向同一辆车。
    a.overtake = blockedStopped && leadCur.obj.kind !== 'player' && leadCur.obj.kind !== 'bike' &&
      leadCur.obj.kind !== 'ped' ? leadCur.obj.ref : null;
    if (!mandatory && (blockedStopped || bikeAhead || slowAhead)) {
      this._honk(a, ctx, blockedStopped ? 'blocked' : bikeAhead ? 'bike' : 'overtake', false);
    }
  }
  _lcSafe(a, t, ask = false, h = a.h + (a.hOff||0)) {
    const off = (t - a.lanePos) * a.e.laneWidth;
    // At a paused, already-approved manoeuvre the body makes no sideways
    // progress. Recheck the near-term slot every tick, not the whole moving
    // lane-change duration while stopped. The original hard gaps still apply.
    const paused=a.lc?.phase==='move' && a.lc.interrupted && a.v<1.5;
    const horizon=paused ? 1 : Math.min(2.4,(a.driver?.laneTime??2.7)*.8);
    const f = this.probe(a, a.x, a.z, h, Math.max(25,a.v*horizon+8), a.wid, a.len, off);
    const b = this.probe(a, a.x, a.z, h, Math.max(45,(a.e.speedLimit||50)/3.6*horizon+10), a.wid, a.len, off, true);
    const m=mirrorWindow(a,this.time,t,f,b,horizon);
    const s0 = a.pers === 'aggressive' ? 3 : 5;
    if(f.gap < s0 + Math.max(0,a.v-f.v)*1.5) return gapDecision(m,'wait','front-gap');
    if(m.predFront!==null && m.predFront<Math.min(s0,2.7))return gapDecision(m,'wait','front-closing');
    if (b.obj) {
      const fv = b.v, g = Math.max(0.1, b.gap);
      const PN = PERS.normal, ss = PN.s0 + Math.max(0, fv * PN.T + (fv * (fv - a.v)) / (2 * Math.sqrt(PN.a * PN.b)));
      const bReq = PN.a * (ss / g) ** 2;
      const bSafe = a.pers === 'aggressive' ? 3.6 : 3.0;
      m.rearBrake=bReq;
      if (g < 3 || ((bReq > bSafe || m.predRear<2.7) &&
          !(ask && bReq<bSafe*2 && canOpenGap(b.obj.ref,g,a.v)))) return gapDecision(m,'wait',g<3?'rear-gap':m.predRear<2.7?'rear-closing':'rear-brake');
    }
    const other=mergingContender(this,a,t);
    if(other!=null){m.contender=other;return gapDecision(m,'wait','other-targets-slot');}
    // 对玩家额外礼让：目标车道后方有来车时绝不并线
    const pl = this.player;
    if (pl && !pl.noHash && heightOverlap(a, pl)) {
      const fx = Math.sin(h), fz = Math.cos(h), rx = -fz, rz = fx;
      const dx = pl.x - a.x, dz = pl.z - a.z;
      const sameDir = Math.cos(pl.h - h) > 0.3;
      if (sameDir) {
        const along = dx * fx + dz * fz, lat = dx * rx + dz * rz - off;
        if (Math.abs(lat) < (a.wid + (pl.wid || 2.55)) * 0.5 + 1.6) {
          const pv = Math.abs(pl.speed || 0);
          if (along >= 0 && along < 16 + Math.max(0, pv - a.v) * 2.0) return gapDecision(m,'wait','player-gap');
          if (along < 0 && -along < 20 + Math.max(0, pv - a.v) * 3.2) return gapDecision(m,'wait','player-gap');
        }
      }
    }
    return true;
  }
  /** 玩家是否在车身纵向 ±range、横向 ±lat 范围内 */
  _playerNear(a, range = 45, latMax = 8) {
    const pl = this.player; if (!pl || pl.ped || pl.noHash || !heightOverlap(a, pl)) return false;
    const fx = Math.sin(a.h), fz = Math.cos(a.h), rx = -fz, rz = fx;
    const dx = pl.x - a.x, dz = pl.z - a.z;
    return Math.abs(dx * fx + dz * fz) < range && Math.abs(dx * rx + dz * rz) < latMax;
  }
  /** 记录“在玩家面前并线”的加塞行为，用于碰撞定责 */
  _markCutIn(a) {
    const pl = this.player; if (!pl || !heightOverlap(a, pl)) return;
    const fx = Math.sin(a.h), fz = Math.cos(a.h), rx = -fz, rz = fx;
    const dx = pl.x - a.x, dz = pl.z - a.z;
    const along = dx * fx + dz * fz, lat = dx * rx + dz * rz;
    if (along < 0 && along > -32 && Math.abs(lat) < 5) a.cutT = 5;
  }
  /** 碰撞定责：对方加塞/追尾/横穿时不算玩家责任 */
  isAiFault(obb, pl) {
    const r = obb && obb.ref;
    if (!r || r === pl || r.kind === 'player' || r.kind === 'ped' || r.kind === 'bike') return false;
    if (obb.kind==='bike'||r.bike) return false;
    const fx = Math.sin(pl.h), fz = Math.cos(pl.h);
    const along = (r.x - pl.x) * fx + (r.z - pl.z) * fz;
    const vp = Math.abs(pl.speed || 0), va = r.speed ?? r.v ?? 0;
    const dx=r.x-pl.x,dz=r.z-pl.z,lat=-dx*fz+dz*fx,parallel=Math.cos(r.h-pl.h);
    const inward=lat*Math.sin(r.h-pl.h)>0 && va>.35;
    if((r.cutT>0||r.lc?.phase==='move'||Math.abs(r._latV||0)>.15)&&
        along>-3&&along<14&&Math.abs(lat)>.35&&inward)return true;
    if(r._ranRed&&!r._rightRed&&r.mode==='turn'&&Math.abs(parallel)<.8)return true;
    return parallel>.85&&along< -1&&Math.abs(lat)<((pl.wid||2.5)+(r.wid||2))*.4&&va*parallel>vp+.5;
  }

  /** 独立避碰：玩家车身即将切进本车包络，返回 2；正常预让由 merge_courtesy 计算。 */
  _playerSignalYield(a) {
    const pl = this.player;
    // 仅玩家驾驶车辆才触发并线让行；行人仍由斑马线及行人探测独立处理。
    if (!pl || pl.noHash || pl.ped) return 0;
    const halfLen = ((pl.len || 12) + (a.len || 4.5)) * 0.5;
    const bound = Math.max(42, halfLen * 0.65) + 10;  // 纵向最大范围 + 9.5 m 横向范围
    if (Math.abs(pl.x - a.x) > bound || Math.abs(pl.z - a.z) > bound || !heightOverlap(a, pl)) return 0;
    const road = a.h + (a.hOff || a._yawOff || 0);
    const ch = Math.cos((pl.h || 0) - road);
    if (ch < 0.3) return 0;
    const fx = Math.sin(road), fz = Math.cos(road), rx = -fz, rz = fx;
    const dx = pl.x - a.x, dz = pl.z - a.z;
    const along = dx * fx + dz * fz, lat = dx * rx + dz * rz;
    const halfWid = ((pl.wid || 2.55) + (a.wid || 1.8)) * 0.5;
    const clearAlong = along - halfLen; // >0 表示玩家车尾在 AI 车头前
    // 玩家在 AI 后方超过半车长就不必让
    if (along < -halfLen * 0.65 || along > 42) return 0;
    const sinRel = Math.sin((pl.h || 0) - road), speed = pl.speed || 0;
    const lateral = Math.sign(lat) * (sinRel * speed - (pl.lateralVel || 0) * ch);
    if (along <= 0 || lateral < .2 || Math.abs(lat) < .25) return 0;
    const sideGap = Math.abs(lat) - halfWid - Math.abs(sinRel) * (pl.len || 12) * .5;
    const closing = Math.max(0, a.v - speed * ch - (pl.lateralVel || 0) * sinRel);
    // 速度差很大且车头已转向本车道，留足建立制动力的时间，不能等到两车贴边才避让。
    const imminent = closing > 2 && Math.abs(sinRel) > .05 && Math.abs(lat) < halfWid + 1.5;
    return (imminent || sideGap < Math.min(1.4, lateral * .95 + .15)) && clearAlong < 1.5 + closing * 1.8 ? 2 : 0;
  }

  /** 玩家实按喇叭：只提醒已在过街的人或绿灯前车，不催公交关门。 */
  onPlayerHorn(pl) {
    if (!pl) return;
    this._alertCrossingOnHorn(pl);
    this.promptGreenStart?.(pl, true);
  }

  // 鸣笛只改变听见的行人走路节奏，不改路权、过街判定或占用计数。
  _alertCrossingOnHorn(source) {
    const {x,z} = source;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
    const h = source.h || 0, fx = Math.sin(h), fz = Math.cos(h);
    const front = (source.len || source.length || 4.5) * .5;
    const hear = this._hornPedScratch || (this._hornPedScratch = []);
    let alerted = 0;
    for (const o of this.hash.query(x,z,32,hear)) {
      const p = o.ref;
      if (o.kind !== 'ped' || p?.mode !== 'cross' || !p.e?.dir || !p.k ||
          p.e.gradeSep || p.e.ramp || isMotorway(p.e) ||
          this.city.nodes[p.node]?.signal || this.signals?.isSignalized?.(p.node) ||
          this.signals?.pedState?.(p.node,p.e.id) || Math.abs((source.y || 0)-(p.y || 0)) > 1.1) continue;
      if (Math.abs(fx*p.e.dir.x + fz*p.e.dir.z) < .76) continue;
      const dx = p.x-x, dz = p.z-z, ahead = dx*fx + dz*fz - front;
      const side = Math.abs(dz*fx - dx*fz);
      if (ahead < -.75 || ahead > 20 || side > 11 || distanceAbove(dx,dz,28) ||
          Math.abs(this._latOn(p.e,x,z)) > this._pedSide(p.e) ||
          this.time < (p._heardHornAt ?? -Infinity) + 4) continue;
      const variation = Number.isFinite(p.seed) ? (p.seed % 17)/16 : .5;
      p._heardHornAt = this.time;
      p._hornCrossing = p.k;
      p._hornHurryUntil = this.time + 2.3 + .7*variation;
      p._hornHurryScale = 1.98 + .2*variation;
      alerted++;
    }
    return alerted;
  }

  // 后车的短促提醒只能缩短紧邻前车的绿灯反应时间，且一次绿灯只响应一次。
  // 实时重查灯色、直接前车和车道；不跨车、跨层或隔着路口催车，不写入速度或路权。
  promptGreenStart(source, isPlayer = false) {
    if (!source || source.ped || source.bike || !Number.isFinite(source.x + source.z)) return false;
    const h = source.h ?? source.yaw ?? 0;
    // 玩家按键回调携带最新坐标，但哈希中的自己可能还是上一帧的对象。
    const self = isPlayer ? this.player || source : source;
    const lead = this.probe(self, source.x, source.z, h, 27, source.wid || source.width || 2, source.len || source.length || 4.7);
    const o = lead.obj, a = o?.ref, q = a?._lightWait;
    if (!q?.head || q.greenAt == null || q.clearSince == null || q.prompted ||
        this.time - q.clearSince < .35 || this.time - q.lastClear > .22 ||
        q.readyAt <= this.time + q.noticedIn || a.v > .05 || lead.gap < -.1 || lead.gap > 11 ||
        (a.type === 'bus' && a.state !== 'drive') || Math.cos(h - o.h) < .94 ||
        Math.abs((o.z - source.z) * Math.sin(h) - (o.x - source.x) * Math.cos(h)) > 1.65) return false;
    const sg = this.signals;
    const live = sg?.rawState ? sg.rawState(q.node, q.edge,a.decision?.tt??a._nl?.tt) : sg?.getState?.(q.node, q.edge);
    if (live?.color !== 'green' || live.remain/Math.max(.5,this.signals?.timeScale||1) < .5 || this.cwOcc.get(q.node + ':' + q.edge)) return false;
    q.readyAt = this.time + q.noticedIn;
    q.prompted = true;
    return true;
  }

  // ---------------- 对玩家及慢速障碍的反应 ----------------
  _playerReact(a, lead, dt, ctx, ds) {
    a.honkCd -= dt;
    if (a.flash > 0) a.flash -= dt;
    const obj = lead.obj;
    const pl = obj && obj.kind === 'player' ? obj : null;
    if (!obj) { a.blockT = 0; a._lastPlayerGap = Infinity; a._slowT = 0; a._pedWarningT = 0; return; }
    if (obj.kind === 'ped') {
      const p = obj.ref;
      const waiting = a.driver?.horn >= .66 && a.v < .4 && lead.gap > .3 && lead.gap < 9 &&
        p?.mode === 'cross' && p.k && !this.signals?.isSignalized?.(p.node);
      if (waiting && this.time > (a._pedWarningAt ?? -Infinity) + 5) {
        a._pedWarningT = (a._pedWarningT || 0) + dt;
        if (a._pedWarningT > a.driver.patience) {
          this._honk(a, ctx, 'crosswalk', false);
          a._pedWarningAt = this.time; a._pedWarningT = 0;
        }
      } else a._pedWarningT = 0;
      a.blockT = 0; a._lastPlayerGap = Infinity; a._slowT = 0; return;
    }
    if (a._pedWarningT) a._pedWarningT = 0;
    if (obj.kind === 'bus' && obj.ref?.state !== 'drive') { a.blockT = 0; a._lastPlayerGap = Infinity; a._slowT = 0; return; }
    if (pl) {
      // 加塞：玩家突然出现在近距离前方且在接?
      if (a._lastPlayerGap === Infinity && lead.gap < Math.max(4, a.v * 0.9) && a.v - lead.v > 1.5) {
        a.panic = 0.7; this._honk(a, ctx, 'cutin', true);
      }
      a._lastPlayerGap = lead.gap;
      // 挡道/绿灯不走
      if (lead.gap < 12 && lead.v < 0.5 && ds === Infinity) a.blockT += dt; else a.blockT = 0;
      if (a.blockT > a.P.honk) { this._honk(a, ctx, 'blocked', true); a.blockT = a.pers === 'calm' ? -6 : -2.5; }
      return;
    }
    a._lastPlayerGap = Infinity;
    const first = obj.ref?._lightWait;
    if (first?.head && first.clearSince != null && !first.prompted && a.driver && a.v < .5 &&
        lead.gap < 11 && lead.v < .05 && ds === Infinity && this.time - first.clearSince >= a.driver.hornDelay) {
      this._honk(a, ctx, 'greenStart');
    }
    // 被慢车/电动车压着走：先短促鸣笛提醒，再交给变道逻辑找空档绕行
    const bike = obj.kind === 'bike';
    const vLimit = bike ? a.v - 0.8 : Math.max(3, a.v * 0.75);
    const closing = a.v - lead.v;
    const slow = lead.gap < (bike ? 28 : 22) && lead.v < vLimit && closing > (bike ? 0.8 : 1.5) && a.v > 2;
    if (slow && !(ds !== Infinity && ds < 18)) {
      a._slowT = (a._slowT || 0) + dt * (bike ? 1.5 : 1);
      const wait = a.driver ? a.driver.hornDelay * (bike ? .78 : 1) : bike ? 1.1 : 1.8;
      if (a._slowT > wait) { this._honk(a, ctx, bike ? 'bike' : 'slow', false); a._slowT = 0; }
    } else if (a._slowT > 0) a._slowT = Math.max(0, a._slowT - dt * 0.8);
  }
  _honk(a, ctx, reason, atPlayer = false) {
    if (a.bike || a.honkCd > 0) return;
    const D = a.driver;
    // 危险加塞仍允许警示；日常提醒不针对正常等灯、候车和站台上下客。
    if (D && !atPlayer && (D.horn < .2 || (reason === 'overtake' && D.horn < .66) ||
        (reason === 'blocked' && D.horn < .44) || a._redTime > 0 || a._waitingSignal)) return;
    if (reason === 'greenStart' && !this.promptGreenStart(a)) return;
    a.honkCd = D ? D.hornCool : (a.pers === 'aggressive' ? 8 : 18) * (0.8 + rnd() * 0.5); a.flash = 1.2;
    this.stats.honks++;
    const pl = ctx && ctx.player;
    if (reason === 'crosswalk') this._alertCrossingOnHorn(a);
    try { ctx && ctx.audio && ctx.audio.hornAt && ctx.audio.hornAt(a.x, a.z, pl ? { x: pl.x, z: pl.z } : null, D?.hornSound,a.typeKey); } catch (e) { /* ignore */ }
    ctx && ctx.onEvent && ctx.onEvent({ type: 'honk', reason, x: a.x, z: a.z, id: a.id, personality: a.pers, driverStyle:a.driverStyle, atPlayer });
  }

  // ---------------- AI 公交 ----------------
  _routeGeo(lineId, rev) {
    const k = lineId * 2 + (rev ? 1 : 0);
    let g = this.geoCache.get(k);
    if (!g) {
      const line = this.city.lines[lineId];
      const rg = this.city.routeGeometry(line, rev);
      g=this._makeRouteGeo(rg, line.loop);
      this.geoCache.set(k,g);
    }
    return g;
  }
  _makeRouteGeo(rg, loop) {
      const pts=rg.points,cum=[];
      if(loop&&rg.length>0)cum._period=rg.length;
      const lines=[],rampSeamSegments=new Set();
      for(let i=0;i<pts.length;i++){
        cum.push(pts[i].s);
        if(!i||pts[i].node===undefined||pts[i-1].node!==undefined)continue;
        // 记下这个路口的转向、出口路段：左转/掉头前公交要提前并到最内侧车道
        let j = i; while (j < pts.length - 1 && pts[j].node !== undefined) j++;
        const a0 = pts[Math.max(0, i - 2)], a1 = pts[i - 1], b0 = pts[j], b1 = pts[j + 1] ?? (loop ? pts[1] : b0);
        const dh = wrapA(Math.atan2(b1.x - b0.x, b1.z - b0.z) - Math.atan2(a1.x - a0.x, a1.z - a0.z));
        const eIn = this.city.edges[a1.edge], eOut = this.city.edges[b0.edge];
        // 很短的平面道路/匝道接缝可能把两条路的高差挤到不足半个轴距内。
        // 只标记本线路实际驶经的接缝，旁边有匝道并不代表公交走了匝道。
        if (eIn && eOut && !!eIn.ramp !== !!eOut.ramp && b0.s - a1.s < 3)
          for (let k = i - 1; k < j; k++) rampSeamSegments.add(k);
        lines.push({ closing: !!loop && j === pts.length - 1, s: a1.s, node: pts[i].node, edge: a1.edge, sExit: b0.s, edgeOut: b0.edge, dirIn: a1.dirSign, dirOut: b0.dirSign,
          tt: Math.abs(dh) > 2.4 ? 'uturn' : dh > 0.6 ? 'left' : dh < -0.6 ? 'right' : 'straight',
          offIn: eIn && !eIn.roundaboutRole && !eIn.gradeSep ? -(eIn.lanes - 1) * eIn.laneWidth : 0,
          offOut: Math.abs(dh) <= 2.4 && eOut && !eOut.roundaboutRole && !eOut.gradeSep ? -(eOut.lanes - 1) * eOut.laneWidth : 0 });   // 掉头转弯半径大，直接掉进外侧车道
      }
      return { pts, cum, stopAt: rg.stopAt, length: rg.length, lines, loop, rampSeamSegments };
  }
  // ===== 第10轮：公交按时刻表在玩家周围生成 =====
  // 以前全城固定 30 辆车分给 85 条线，一条线平均不到 1 辆，站台上等一小时也见不到车。
  // 现在每条线每个方向按发车间隔有一张虚拟时刻表（班次 k 在时刻 t 的里程 = (t - k·间隔)·营运速度），
  // 只把落在玩家周围的班次变成真车，开远了回收；同一班次用 tripKey 记住，不会重复生成。
  _initBuses() {
    const city = this.city;
    this._busPlan = []; this._tripSeen = new Map(); this._busClock = 900 + rnd() * 900; this._dispT = 0; this._dispInit = false;
    if (!city.lines || !city.lines.length) return;
    for (const line of city.lines) for (const rev of busDirections(line)) {
      // 试点双向错开发车，不消耗旧路网之后的随机序列。
      const phase = line.pilotExpress ? (rev ? 0.75 : 0.25) : rnd();
      this._busPlan.push({ line, rev, g: null, bb: null, phase });
    }
  }
  /** 实际发车间隔（现实秒）：线路间隔按游戏时钟算（时间流速最多按 4 倍折算），高峰加密、夜间放疏，最短 40 s */
  busHeadway(line, tod = 12, rev = false) {
    return plannedBusHeadway(line, tod, this.settings.timeScale, rev);
  }
  _lineBBox(line, rev) {
    const ids = (rev ? line.stopsBack : line.stops) || line.stops || [];
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const id of ids) { const st = this.city.stops[id]; if (!st) continue; if (st.x < x0) x0 = st.x; if (st.x > x1) x1 = st.x; if (st.z < z0) z0 = st.z; if (st.z > z1) z1 = st.z; }
    return [x0 - 300, z0 - 300, x1 + 300, z1 + 300];
  }
  _spotBusy(x, z, r, except = null) {
    for (const b of this.buses) if (b!==except && Math.abs(b.x - x) < r && Math.abs(b.z - z) < r) return true;
    for (const a of this.cars) if (Math.abs(a.x - x) < r * 0.6 && Math.abs(a.z - z) < r * 0.6) return true;
    const pl = this.player; if (pl && Math.abs(pl.x - x) < r * 2 && Math.abs(pl.z - z) < r * 2) return true;
    return false;
  }
  _removeBus(b, i = this.buses.indexOf(b)) {
    if (i < 0) return;
    clearBusReservations(this, b);
    const P = this._paxSys;
    if (P) { try { if (b.curStop != null && !P.routed) { P.busDoors(b, false); P.busDepart(b); } P.unregisterBus && P.unregisterBus(b,this._ops?.clock?.value); } catch (e) { /* ignore */ } }
    this._releaseCall(b);
    if (b.mesh) { this._releaseBusMesh(b); }
    this._drivers.release(b);
    this.buses.splice(i, 1); b.dead = true;
    if (this._opsLive?.get(b.fleetId) === b) this._opsLive.delete(b.fleetId);
    releaseYardLead(this,b);
    if (b.tripKey && b.state !== 'layover') this._tripSeen.delete(b.tripKey);
  }
  // 第 11 轮：完整模型按“车型”回收（换涂装即可给别的线路用），远处的车只用共享几何体的外壳。
  // 以前按“车型 + 线路”回收，几乎每来一辆车都要现建一个 118 个子网格的模型，画面会卡一下。
  _busMeshKey(b) { return 'busfull_' + b.typeKey; }
  _releaseBusMesh(b) {
    const m = b.mesh; b.mesh = null; if (!m) return;
    if (m.userData.shell) { if (m.parent) m.parent.remove(m); return; }
    const key = this._busMeshKey(b), pool = this.meshPool.get(key);
    if (pool && pool.length >= 3) { if (m.parent) m.parent.remove(m); this.V.disposeObject3D && this.V.disposeObject3D(m); }   // 每种车型最多留 3 个备用
    else this._release(key, m);
  }
  _busShell(b) {
    if (!this.V.createBusShell) return null;
    const m = this.V.createBusShell(b.typeKey, { color: b.fleetColor || b.line.color, wrapId: b.wrapId, lineName: b.line.name });
    if (m) { this.scene.add(m); this.stats.busShells = (this.stats.busShells || 0) + 1; }
    return m;
  }
  /** 取一辆完整模型：先从回收池拿并换涂装；池空时 allowBuild 才现建（每 0.6 s 最多建一辆，贴脸的车除外） */
  _busFull(b, allowBuild = true, urgent = true) {
    const pool = this.meshPool.get(this._busMeshKey(b)); let m = pool && pool.length ? pool.pop() : null;
    if (!m) {
      if (!allowBuild) return null;
      const budget = this._frameBuildBudget;
      if (!urgent && budget && !budget.remaining('vehicle', 5)) return null;
      const start = budget ? performance.now() : 0;
      m = this.V.createBusMesh(b.typeKey, { color: b.fleetColor || b.line.color, lineName: b.line.name, wrapId: b.wrapId });
      if(budget)budget.charge('vehicle',performance.now()-start);
      this._busBuildT = this.time; this.stats.busBuilds = (this.stats.busBuilds || 0) + 1;
    } else if (m.userData.setLivery) m.userData.setLivery(b.fleetColor || b.line.color, b.wrapId);
    if (!m.parent) this.scene.add(m);
    m.visible = true;
    const ud = m.userData;
    ud.setDisplay && ud.setDisplay(this._busDisplay(b));
    if(ud.setRoadDetail)ud.setRoadDetail(0);else ud.setFar?.(false);
    ud.setDriver?.(b.driverOnboard!==false); ud.setFleetId?.(b.fleetId);
    b._dispKey = b.rev + ":" + (b._displayVersion||0); b._lk = -1;
    return m;
  }
  /** 载入时把各车型各建一辆放进回收池（同时烘好外壳），运行中就基本不用再现建模型 */
  prewarmBuses() {
    if (!this.scene || !this.V.createBusMesh || this._busWarm) return;
    this._busWarm = true;
    const types = Object.keys(this.V.BUS_TYPES || { b12: 1 });
    for (const k of types) {
      try { const m = this.V.createBusMesh(k, { color: '#3a7bd5', lineName: '' }); m.visible = false; this.scene.add(m); this._release('busfull_' + k, m); } catch (e) { console.warn('[bus prewarm]', k, e); }
    }
  }
  // 快15回程可能恰好在四车道左转前装载。静止出生在最外道时，剩余十余米无法并完三道。
  // 仅为虚拟时刻表中途装载的试点车预选合法车道；避碰和视距检查必须使用同一实际落点。
  _pilotSpawnPoint(p, s, q) {
    const g = p.g, len = this.V.BUS_TYPES?.e10?.length || 10.5;
    const turn = g.lines.find(l => l.s >= s);
    if (!turn || turn.tt !== 'left' || turn.offIn >= -1 || turn.s - s > 100 ||
        g.pts[q.i]?.edge !== turn.edge || g.stopAt.some(a => a.s > s && a.s < turn.s)) return q;
    const pose = { geo: g, s, len, pi: q.i, laneOffset: turn.offIn, laneStep: turn.offIn };
    this._placeBus(pose);
    return pose;
  }
  _dispatchBuses(dt, pl, tod) {
    if (this._ops) return this._opsDispatch(dt,pl,tod);
    if (!this._busPlan) return;
    this._busClock += dt; this._dispT -= dt;
    if (this._dispT > 0) return;
    this._dispT = 1.2;
    const first = !this._dispInit; this._dispInit = true;
    const maxB = this.settings.maxBuses ?? 36;
    const RIN = this.settings.busRadius ?? 520, ROUT = RIN + 240, V = 6.3, t = this._busClock;
    for (let i = this.buses.length - 1; i >= 0; i--) {
      const b = this.buses[i];
      const rider = this._paxSys?.player;
      if (b.ride || b.called || rider?.bus === b || rider?.boarding === b || rider?.alighting?.bus === b) continue;
      const d = Math.hypot(b.x - pl.x, b.z - pl.z);
      if (d > ROUT || (b.state === 'layover' && d > 160 && b.dwell > 6)) this._removeBus(b, i);   // 开远了，或到终点且玩家不在跟前：这一班结束
    }
    if (this.buses.length >= maxB) return;
    const cand = [], mine = this.playerRoute;
    for (const p of this._busPlan) {
      const bb = p.bb || (p.bb = this._lineBBox(p.line, p.rev));
      if (pl.x < bb[0] - RIN || pl.x > bb[2] + RIN || pl.z < bb[1] - RIN || pl.z > bb[3] + RIN) continue;
      const g = p.g || (p.g = this._routeGeo(p.line.id, p.rev)); if (g.pts.length < 2 || g.length < 80) continue;
      const hw = this.busHeadway(p.line, tod, p.rev), gap = hw * V, f = t / hw + p.phase, k0 = Math.floor(f);
      const own = mine && mine.lineId === p.line.id && !!mine.rev === !!p.rev;
      // 修复轮 1（S 类：运营时间）：不在运营时段的线路不发车（夜班线白天不跑、高峰线平峰不跑）；已经在路上的车跑完这一趟。
      // 玩家仍能自由试驾；试点快15的常规 AI 班次严格按高峰时段发出。
      if ((p.line.pilotExpress || mine?.lineId !== p.line.id) && !lineInService(p.line, tod)) continue;
      for (let j = 0, s = (f - k0) * gap; s < g.length - 30; j++, s += gap) {
        if (s < 3) continue;
        const key = p.line.id + (p.rev ? 'r' : 'f') + (k0 - j);
        if (this._tripSeen.has(key)) continue;
        const point = polyAt(g.pts, g.cum, s, 0);
        const q = p.line.pilotExpress ? this._pilotSpawnPoint(p, s, point) : point;
        const d = Math.hypot(q.x - pl.x, q.z - pl.z);
        if (d > RIN) continue;
        // 不在玩家眼前凭空出现。修复轮 2（S29）：以前一律 300 m，而公交模型在 450 m 内就显示，
        // 前方 300–450 m 的车是直接冒出来的。现在落在前方视野里的生成点必须在显示距离之外。
        if (first ? d < 45 : d < (this._inView(q.x, q.z, pl) ? this.busShowDist() + 20 : 300)) continue;
        if (own && d < gap * 0.45) { this._tripSeen.set(key, t); continue; }   // 玩家开的就是这一班
        cand.push({ p, s, key, d, q });
      }
    }
    cand.sort((a, b) => a.d - b.d);
    // 在新华路等密集区，同一环线可能同时出现四五次。只有候选挤满车池时，才按方向
    // 先补缺班，再按距离补重复车。已在场的车不动，没放下的班次不标已发，可在下一轮重试。
    const crowded = this.buses.length + cand.length >= maxB;
    const keyOf = v => v.line.id * 2 + Number(v.rev);
    const present = crowded ? new Set(this.buses.map(keyOf)) : null;
    const later = [];
    const spawn = c => {
      if (this._spotBusy(c.q.x, c.q.z, 18)) return false;
      const b = this._addBus(c.p.line, c.p.rev, c.s, c.q.laneOffset || 0);
      b.tripKey = c.key; this._tripSeen.set(c.key, t);
      return true;
    };
    for (const c of cand) {
      if (this.buses.length >= maxB) break;
      if (present?.has(keyOf(c.p))) { later.push(c); continue; }
      if (spawn(c)) present?.add(keyOf(c.p));
    }
    // 仅让重复班次给玩家留一个候车加班车的位置；新方向可以用满最后一个位置。
    if (later.length) {
      const reserve = maxB >= 8 && !this.buses.some(b => b.called || b.ride) ? 1 : 0;
      for (const c of later) {
        if (this.buses.length >= maxB - reserve) break;
        spawn(c);
      }
    }
    if (this._tripSeen.size > 800) for (const [k, t0] of this._tripSeen) if (t - t0 > 3000) this._tripSeen.delete(k);
  }
  // One record per scheduled vehicle suffices offscreen. Only nearby records
  // get full road physics; the same fleet identity is used across LOD levels.
  get busServiceNow() { return this._ops?.timeOfDay() ?? Math.round((this._tod ?? 12)*3600); }
  getBusTimetable(lineId, rev = false) {
    return this._ops?.getTable(lineId,rev) || busTimetable(this.city.lines[lineId],rev);
  }
  getDepotSnapshot(id) {
    return this._opsSnapshots?.get(id) || {buses:[],drivers:[]};
  }
  _opsSetGeo(b,g,s=0,keepPose=false) {
    clearBusReservations(this, b);
    const old=keepPose?{x:b.x,z:b.z,y:b.y||0,h:b.h,pitch:b.pitch||0}:null;
    b._roadSeam=null;
    b.geo=g; b.s=s; b.pi=0; b.stopIdx=0; b.curStop=null; b.state='drive';
    b._jc=null; b._pass=null; b._lcWait=0; b._passHold=false; b._yawOff=0; b._latV=0;
    b._skipChecked=null; b._skip=false; b.laneTarget=0; b.laneOffset=0; b.laneStep=0;
    b._departure=null; b.departT=0; b.doorT=0; b._displayVersion=(b._displayVersion||0)+1;
    b._poleLatch=null;
    this._placeBus(b);
    if (old) {
      const x=old.x-b.x, z=old.z-b.z, y=old.y-b.y, h=wrapA(old.h-b.h), pitch=old.pitch-b.pitch;
      if (Math.abs(x)+Math.abs(z)+Math.abs(y)+Math.abs(h)+Math.abs(pitch)>1e-5) {
        // Preserve the actual first frame, then resolve berth/lane offsets
        // and steering angle only while moving down the new road.
        b._roadSeam={s,x,z,y,h,pitch,dist:Math.max(2,Math.hypot(x,z)*5,Math.abs(h)*16)};
        Object.assign(b,old);
      }
    }
  }
  _opsGeometry(p) {
    if (p.g) return p.g;
    const g=this._routeGeo(p.line.id,p.rev);
    if (!g.loop || !g.stopAt.length) return p.g=g;
    // A scheduled circular service runs one complete lap back to its first
    // stop; no physics reset at the geometric seam, then park or deadhead.
    const first=g.stopAt[0], pts=g.pts.slice();
    // The visible berth may be a metre or two forward of the duplicate
    // first stop. Keep enough of the road past it so a required door stop
    // cannot fall beyond the end of the polyline.
    const stop=this.city.stops[first.stopId], edge=this.city.edges[stop?.edge];
    const pad=edge?Math.max(0,Math.min(12,this.city.usableLength(edge)-stop.s-1)):0;
    const tailS=first.s+pad, length=g.length+tailS;
    for (const v of g.pts) {
      if (v.s === 0) continue; // 上一圈末点已经是下一圈起点
      if (v.s>tailS) break;
      pts.push({...v,s:g.length+v.s});
    }
    const tail=polyAt(g.pts,g.cum,tailS,0), last=pts.at(-1);
    if (length>last.s) pts.push({...g.pts[tail.i],...tail,s:length});
    return p.g={ pts,cum:pts.map(v=>v.s), length,
      stopAt:[...g.stopAt,{...first,s:g.length+first.s}],
      lines:[...g.lines,...g.lines.filter(l=>l.s<first.s).map(l=>({...l,s:l.s+g.length,sExit:l.sExit+g.length}))], loop:false };
  }
  // Loading only. Plan geometry is static, but trip suitability, occupancy,
  // clocks and admission order must still be decided in _opsDispatch.
  // Build only for nearby, currently operating plans. A different location,
  // cutoff, changed timetable or incomplete scan just falls back to demand.
  *openingRoutes(pl) {
    const o=this._ops;
    if(!o || o.clock.value==null || this._dispInit || !pl || this.settings.maxBuses===0)return;
    const x=pl.x,z=pl.z,radius=this.settings.busRadius??520,outer=radius+240,t=o.now;
    const roads=this._openingRoads=new Map();
    let yardBudget=5;
    for(const p of o.plans){
      const bb=p.bb??=this._lineBBox(p.line,p.rev);
      const d=p.sites?.find(q=>Math.abs(x-q.x)<outer&&Math.abs(z-q.z)<outer);
      if(!d && !(x>bb[0]-radius && x<bb[2]+radius && z>bb[1]-radius && z<bb[3]+radius))continue;
      const pairs=[];
      if(d && !p.outBySite.has(d.id) && yardBudget-->0)pairs.push([d.gate,this._opsStart(p)]);
      let service=false;
      o.current(p,trip=>{
        if(!trip.vehicle || t<trip.rollout)return;
        if(t<trip.departure){
          const from=trip.hasPrior?p.prior?.get(trip.index)?.plan.end:trip.depot.gate;
          pairs.push([from,this._opsStart(p)]);
        }else if(t<trip.serviceEnd)service=true;
        else if(!trip.next)pairs.push([p.line.loop?p.start:p.end,trip.depot.gate]);
      });
      if(service && !p.g)this._opsGeometry(p);
      yield;
      for(const [from,to] of pairs){
        if(!from || !to || roads.size>=32)continue;
        const key=roadKey(from,to);
        if(roads.has(key)||this._opsRoadCache?.has(key))continue;
        const route=busDeadheadGeometry(this.city,from,to);
        // Don't touch the ordered live cache. Its key rounds position, so
        // speculative hits also require the original endpoints and chainage.
        roads.set(key,{from,to,s0:from.s,s1:to.s,g:route?this._makeRouteGeo(route,false):null});
        yield;
      }
    }
  }
  _opsRoad(from,to) {
    if (!from || !to) return null;
    const key=roadKey(from,to);
    this._opsRoadCache ||= new Map();
    if (this._opsRoadCache.has(key)) return this._opsRoadCache.get(key);
    const prepared=this._openingRoads?.get(key);
    let g;
    if(prepared && prepared.from===from && prepared.to===to && prepared.s0===from.s && prepared.s1===to.s){
      g=prepared.g;
      this._openingRoads.delete(key);
    }else{
      const route=busDeadheadGeometry(this.city,from,to);
      g=route ? this._makeRouteGeo(route,false) : null;
    }
    if (this._opsRoadCache.size>=(IS_MOBILE?100:210)) this._opsRoadCache.delete(this._opsRoadCache.keys().next().value);
    this._opsRoadCache.set(key,g);
    return g;
  }
  // 大场站一次调度会访问上百条不同的空驶路线，已超过手机的 100 条完整
  // 轨迹预算。用单独的有界索引保存虚拟班次所需的几何，避免按同一顺序
  // 访问时每轮把下一条需要的路淘汰。动态回场起点不进这个索引。
  _opsProjection(from,to) {
    if (!from || !to) return null;
    const key=roadKey(from,to), cache=this._opsProjections ||= new Map();
    const found=cache.get(key);
    if (found!==undefined) return found;
    const g=this._opsRoad(from,to);
    let trace=null, bytes=0;
    if (g) {
      const n=g.pts.length, xz=new Float64Array(n*3), cum=xz.subarray(0,n);
      for (let i=0;i<n;i++) { cum[i]=g.cum[i]; xz[n+i]=g.pts[i].x; xz[2*n+i]=g.pts[i].z; }
      trace={from,to,length:g.length,xz,cum};
      bytes=xz.byteLength;
    }
    if (bytes>PROJECTION_LIMIT) return trace;
    this._projectionBytes ??= 0;
    while (cache.size && (cache.size>=512 || this._projectionBytes+bytes>PROJECTION_LIMIT)) {
      const oldest=cache.keys().next().value;
      this._projectionBytes-=cache.get(oldest)?.xz.byteLength || 0;
      cache.delete(oldest);
    }
    cache.set(key,trace); this._projectionBytes+=bytes;
    return trace;
  }
  _opsSnap(b,trip,road,s,phase,keepPose=false) {
    this._opsSetGeo(b,road,s,keepPose);
    b.opsTrip=trip; b.opsPhase=phase; b.inService=phase==='service'; b.driverOnboard=true;
    b.rev=trip.plan.rev;
    b.stopIdx=road.stopAt.findIndex(st=>st.s>=b.s+.3);
    if (b.stopIdx<0) b.stopIdx=road.stopAt.length;
  }
  _entryHeading(gate,access,pos,len,wid,target) {
    // The front steers into the driveway while its rear is still in the
    // curb lane. Bound the rear corner by this lane until the centre has
    // actually moved far enough off the road. Never swing into a neighbour.
    const across=(pos.z-gate.z)*access.fx-(pos.x-gate.x)*access.fz;
    const maxTurn=Math.asin(clamp((across+access.lane-wid/2-.15)/(len/2),0,1));
    const turn=Math.min(maxTurn,access.holdYaw);
    return gate.h+clamp(wrapA(target-gate.h),-turn,turn);
  }
  _opsYard(b,trip,bay,returning=false,start=0,keepPose=false) {
    const d=trip.depot;
    const points=bay ? (returning ? (bay.ingress || [bay, ...(bay.exit || [d.entry,d.gate])].slice().reverse()) :
      [bay,...(bay.exit || [d.entry,d.gate])]) : returning ? [d.gate,d.entry] : [d.entry,d.gate];
    const route=points.filter(Boolean);
    if (route.length<2) return false;
    clearBusReservations(this, b);
    b.opsTrip=trip; b.opsPhase=returning?'yard-in':'yard-out'; b.inService=false; b.driverOnboard=true;
    const steering=berthSteering(route,bay,returning,b.len);
    const length=yardPathLength(route);
    // Incoming vehicles clear the public lane and wait on the paved
    // entrance apron before sharing the yard spine with pull-outs.
    const access=depotAccess(this.city,d,b,route,length,returning);
    const apron=access.apron ?? 0;
    start=returning?Math.min(apron,start):Math.min(1,start);
    const queueOrder=this._nextYardOrder=(this._nextYardOrder||0)+1;
    const spec=this.V.BUS_TYPES?.[b.typeKey];
    b._yard={queueOrder,steering,points:route,s:start,length,bay,returning,apron,access,owns:false,committed:false,
      wheelbase:spec?.wheelbase || Math.min(6,b.len*.5),wheelSteer:b._steer || 0};
    b.blinkL=b.blinkR=false;
    if (!returning) b._yard.boardS=boardingYardProgress(d,b._yard,b.len);
    else b.depotBoarding=null;
    const q=yardPathPose(route,start);
    if (returning) q.h=this._entryHeading(d.gate,access,q,b.len,b.wid,q.h);
    const pose=keepPose?{}:{...q,h:start<.01 && bay&&!returning ? bay.h : q.h};
    Object.assign(b,{...pose,v:0,state:'drive',doorT:0,curStop:null,acc:0,pitch:0,_roadSeam:null});
    b._displayVersion=(b._displayVersion||0)+1;
    return true;
  }
  _opsStart(p) {
    // 所有进场、掉头、近距激活和正式停靠共用同一停车点，不移动城市站点本身。
    return p.zoneStart || (p.zoneStart = zoneOrigin(this.city, p.start, p.line.id));
  }
  _opsReady(b, trip, ctx, keepPose=false) {
    const g=this._opsGeometry(trip.plan), first=g.stopAt[0];
    if (!first) { b._opsDone=true; return; }
    this._opsSnap(b,trip,g,first.s + (this._opsStart(trip.plan).offset || 0),'service',keepPose);
    b.stopIdx=0; b.state='dwell'; b.curStop=first.stopId;
    b.v=0; b.acc=0; b.doorT=0; b.dwell=0; b._startDeparture=trip.departure;
    b._paVisit=(b._paVisit||0)+1;
    ctx?.passengers?.busArrive?.(b,first.stopId,b.lineId);
  }
  _opsPreservePassenger(b) {
    const r=this._paxSys?.player;
    return r?.bus===b || r?.boarding===b || r?.alighting?.bus===b;
  }
  _terminalRoadPose(b, fallback) {
    const mark=this.city.stops[b.geo.stopAt.at(-1)?.stopId] || fallback;
    const p=b.geo.pts[b.pi], dir=b.roadDir ?? p?.dirSign, e=this.city.edges[b.roadEdge ?? p?.edge];
    if (!e || !dir || p?.node != null) return mark;
    // Queued buses stop upstream of the platform marker. Start from the
    // actual vehicle position, not the nominal stop or the far-side platform.
    const origin=this.city.laneCenter(e,dir,e.lanes-1,0);
    return {edge:e.id,dirSign:dir,s:clamp(((b.x-origin.x)*e.dir.x+(b.z-origin.z)*e.dir.z)*dir,0,this.city.usableLength(e))};
  }
  _opsBeginReturn(b,ctx) {
    const trip=b.opsTrip, p=trip.plan, gate=trip.depot.gate;
    // An unusually early arrival can afford a complete yard visit. Let
    // operations convert that planned direct pair to independent depot legs.
    if (trip.next) this._ops.deferLinkedTripViaDepot?.(trip,this._ops.now);
    const last=this._terminalRoadPose(b,p.line.loop?p.start:p.end), next=trip.next;
    if (next) {
      const connector=this._opsRoad(last,this._opsStart(next.plan));
      if (connector) {
        b._startDeparture=null; b._opsLeadKey=trip.key;
        this._opsFinished.set(trip.key,this._ops.now);
        if (connector.length>.015) this._opsSnap(b,next,connector,0,'turnaround',true);
        else this._opsReady(b,next,ctx,true);
        return;
      }
      // No legal connector: a different vehicle will handle following
      // assignments rather than inventing an instantaneous 180° turn.
      b._missedLink=true;
    }
    const back=this._opsRoad(last,gate);
    if (!back) { b.opsPhase='blocked-return'; b.inService=false; b._displayVersion++; return; }
    this._opsSnap(b,trip,back,0,'deadhead-in',true);
  }
  _beginLegacyTurn(b,ctx,active) {
    const from=this._terminalRoadPose(b);
    const rider=ctx?.passengers?.player?.bus===b;
    if (active && b.line.stopsBack?.length && !(b.ride && rider)) {
      const rev=!b.rev, g=this._routeGeo(b.lineId,rev), first=g.stopAt[0];
      const stop=this.city.stops[first?.stopId];
      if (stop) {
        const origin=zoneOrigin(this.city,stop,b.lineId), road=this._opsRoad(from,origin);
        if (road) {
          b._legacyTurn={g,rev,s:first.s+(origin.offset||0)};
          b.inService=false;
          this._opsSetGeo(b,road,0,true);
          return;
        }
      }
    }
    const ops=this._ops, home=b._assignedFleetVehicle?.depot, p=ops?.byKey.get(b.lineId*2+Number(b.rev));
    if (p && from) {
      // Trial returns have no following public trip. Score legal routes all
      // the way to the physical unloading berth, not just to the gate.
      let choice;
      if (b.ride) choice=chooseRideReturn(this,b,from);
      else {
        const distance=d=>Math.hypot(d.gate.x-b.x,d.gate.z-b.z);
        const yards=ops.depots.slice().sort((a,c)=>a===home?-1:c===home?1:distance(a)-distance(c));
        for (const depot of yards) {
          if (!depot.storage && depot!==home) continue;
          const road=this._opsRoad(from,depot.gate);
          if (road) { choice={depot,road}; break; }
        }
      }
      if (choice) {
        const {depot,road}=choice;
        const vehicle=b._assignedFleetVehicle || {fleetId:b.fleetId||b.id,typeKey:b.typeKey,wrapId:b.wrapId,depot};
        const trip={key:'manual-return:'+b.id,vehicle,depot,plan:p,home:p,next:null};
        if (b.ride) {
          b._rideYardReturn=true;
          trip.guestBay=choice.bay;
          trip.returnEstimate=choice.total;
        }
        this._opsSnap(b,trip,road,0,'deadhead-in',true);
        return;
      }
    }
    b.inService=false; b.v=0; b.acc=0;
    if (rider) this._opsOpenDrop(b,ctx,'terminal-dropoff');
    else b._terminalIdle=true;
  }
  _finishLegacyTurn(b,ctx) {
    const turn=b._legacyTurn, first=turn.g.stopAt[0];
    b._legacyTurn=null; b.rev=turn.rev; b.inService=true;
    this._opsSetGeo(b,turn.g,turn.s,true);
    b.state='dwell'; b.dwell=0; b.v=0; b.acc=0; b.curStop=first.stopId;
    b._paVisit=(b._paVisit||0)+1;
    ctx?.passengers?.busArrive?.(b,first.stopId,b.lineId);
  }
  // End the passenger's session only at a stationary, open door. An
  // unavailable connection uses the same handoff at the final public stop.
  _opsOpenDrop(b, ctx, phase='yard-dropoff') {
    b.opsPhase=phase; b.inService=false; b.state='layover';
    b.v=0; b.acc=0; b.doorT=0; b.dwell=0; b.curStop=null;
    b._displayVersion=(b._displayVersion||0)+1;
    ctx?.passengers?.busTerminalAlight?.(b);
  }
  _opsDropTick(b, dt, ctx) {
    const P=ctx?.passengers;
    b.v=0; b.acc=0;
    if (this._opsPreservePassenger(b)) {
      b.dwell+=dt;
      if (b.doorT<1) {
        b.doorT=Math.min(1,b.doorT+dt/1.8);
        if (b.doorT===1) P?.busDoors(b,true);
      }
      return;
    }
    b.doorT=Math.max(0,b.doorT-dt/1.8);
    if (b.doorT>0) return;
    P?.busDoors(b,false);
    b.driverOnboard=false;
    if (b._rideYardReturn && b._yardParkedBay) {
      b.opsPhase='reserve';
      b.blinkL=b.blinkR=false;
      b._displayVersion=(b._displayVersion||0)+1;
    }
    b._opsDone=true;
  }
  _depotApronBusy(b) {
    const trip=b.opsTrip, depot=trip.depot;
    const bay=trip.guestBay || depot.bays?.[this._ops.bayFor(trip)] || depot.storage;
    const remaining=b.geo.length-b.s;
    return this.buses.some(v=>{
      if (v===b || v.opsTrip?.depot!==depot) return false;
      // The first returning bus can wait entirely off the public road.
      if (v._yard?.returning && v._yard.s < v._yard.apron + v.len*.7) return true;
      if (bay?.index<0 && v._yardParkedBay===bay) return true;
      // Reserve the last approach to the leading return; do not let its
      // follower pass the road hold point before the leader reaches the apron.
      if (v.opsPhase!=='deadhead-in') return false;
      const d=v.geo.length-v.s;
      return d < v.len/2 + 20 && (d < remaining-.1 || Math.abs(d-remaining)<=.1 && v.id<b.id);
    });
  }
  _opsAdvance(b, dt, ctx) {
    if (b._opsDone) return;
    if (b.opsPhase==='yard-dropoff' || b.opsPhase==='terminal-dropoff') return this._opsDropTick(b,dt,ctx);
    const trip=b.opsTrip, p=trip.plan, d=trip.depot;
    const yard=b._yard;
    if (yard && b.opsPhase.startsWith('yard-')) {
      yard.obstacleHold=false;
      const boarding = b.depotBoarding;
      if (boarding) {
        b.v=0; b.acc=0; boarding.t+=dt;
        const pax=ctx?.passengers, P=pax?.player;
        if (!boarding.closing) {
          b.doorT=Math.min(1,b.doorT+dt*1.6);
          if (b.doorT>=1) pax?.busDoors?.(b,[true]);
          const boardingPlayer=P?.boarding===b || P?.alighting?.bus===b;
          if (boarding.t >= boarding.minimum && !boardingPlayer && !pax?.depotBoardingBusy?.(b) ||
              boarding.t>=15 && !boardingPlayer || boarding.t>=24) {
            boarding.closing=true;
            pax?.endDepotBoarding?.(b);
            b._displayVersion++;
          }
        } else {
          b.doorT=Math.max(0,b.doorT-dt*1.6);
          if (b.doorT===0) {
            b.depotBoarding=null; yard.boardDone=true; b.state='drive';
          }
        }
        return;
      }
      const remaining=yard.length-yard.s, gate=d.gate;
      const clear=permitYardMove(this,b);
      if (clear<=yard.s && remaining>.01) { b.v=0; return; }
      // 车身仍顺着路缘时先让同侧直行的骑行者通过。只看车头下一帧会漏掉
      // 已经并排、即将驶入车头扫掠范围的车，此时再急停会截断非机动车道。
      if (yard.returning && yard.s===0 && yard.access.curb>yard.access.lane) {
        const {fx,fz,lane,curb}=yard.access, half=b.len*.5;
        const riders=this.hash.query(gate.x,gate.z,half+35,this._depotObs);
        for (const o of riders) {
          if (o.kind!=='bike' || !heightOverlap(b,o)) continue;
          const dx=o.x-gate.x, dz=o.z-gate.z, right=dz*fx-dx*fz;
          if (right+o.wid*.5<lane || right-o.wid*.5>curb) continue;
          const ahead=dx*fx+dz*fz, speed=o.speed*Math.cos(o.h-gate.h);
          if (speed>.3 && ahead-o.len*.5<half+1 && ahead+o.len*.5+speed*3.5>-half) {
            b.v=0; return;
          }
        }
      }
      const yieldAt=yard.access.stop;
      if (!yard.returning && !yard.committed && yard.s>=yieldAt-.06) {
        const traffic=this.hash.query(gate.x,gate.z,128,this._depotObs);
        yard.committed=!drivewayIsBlocked(b,yard,gate,traffic);
      }
      const steer=yard.steering;
      let limit=Math.min(clear,!yard.returning&&!yard.committed ? yieldAt : yard.length);
      if (steer?.reverse && !steer.shifted) {
        if (yard.s<steer.shift-.01) limit=Math.min(limit,steer.shift);
        else {
          steer.dwell=(steer.dwell||0)+dt;
          if (steer.dwell<.65) {
            // 停稳换挡时反打方向，不在切入 R 挡的第一帧突然翻转前轮。
            const turn=wrapA(steeringAt(steer,steer.shift+.4)-b.h);
            const cap=b._wheelMaxSteer??.63;
            const goal=clamp(Math.atan2(turn*yard.wheelbase,.4),-cap,cap);
            yard.wheelSteer+=clamp(goal-yard.wheelSteer,-dt*1.35,dt*1.35);
            b.v=0; return;
          }
          steer.shifted=true;
        }
      }
      // Only halt the actual pull-out if it drives past the segregated
      // platform. No stops on the public road and no stop on an ingress.
      const boardS=yard.boardS;
      const mayBoard=ctx?.depotBoarding && ctx.passengers?.beginDepotBoarding &&
        !yard.returning && !yard.boardDone && boardS!=null && boardS>=yard.s-.001 &&
        ctx.player && distanceBelow(ctx.player.x-d.boarding.x,ctx.player.z-d.boarding.z,85);
      if (mayBoard) limit=Math.min(limit,boardS);
      const poseAt = s => {
        const pos=yardPathPose(yard.points,s);
        // Keep the berth, articulation preview and driveway heading rule.
        let lead=3;
        if (b.len>12.1 && yard.owns) {
          const left=yard.length-s;
          if (yard.returning || left>29) lead=.4;
          else if (left<13) lead=-1.3;
        }
        const ahead=yardPathPose(yard.points,Math.min(yard.length,s+lead));
        pos.h=yard.returning && !yard.owns
          ? this._entryHeading(gate,yard.access,pos,b.len,b.wid,ahead.h)
          : steeringAt(steer,s) ?? pos.targetH ?? ahead.targetH ?? ahead.h;
        return pos;
      };
      // The apron/road gate below already has its own physical scan. Inside
      // the yard, the permit serializes scheduled buses only. Someone
      // walking across the spine or parked unexpectedly must still be seen.
      const interior=yard.owns && (yard.returning || remaining>=22);
      let unexpected=null;
      if (interior) {
        const room=Math.min(limit-yard.s,6 + b.v*b.v/2.7);
        if (room>0) {
          const obs=this.hash.query(b.x,b.z,room+b.len*.5+10,this._depotObs);
          unexpected=obs.filter(o=>o.ref!==b && o.ref?.opsTrip?.depot!==d && heightOverlap(b,o));
          const available=yardObstacleRoom(b,room,ds=>poseAt(yard.s+ds),unexpected);
          if (available<Infinity) {
            yard.obstacleHold=true;
            limit=Math.min(limit,yard.s+available);
          }
        }
      }
      const hold=limit<yard.length;
      const toLimit=Math.max(0,limit-yard.s);
      const speedCap=hold?Math.sqrt(toLimit*2.8):Infinity;
      b.v=Math.min(yard.returning&&remaining<25?1.65:3.6,(b.v||0)+dt*1.5,
        Math.max(.7,Math.sqrt(Math.max(0,remaining)*2.2)),speedCap);
      const next=Math.min(limit,yard.s+b.v*dt);
      const pos=poseAt(next);
      const nextH=b.h+clamp(wrapA(pos.h-b.h),-dt*1.25,dt*1.25);
      if (unexpected?.length && yardObstacleAt(b,{...pos,h:nextH},unexpected,dt)) {
        yard.obstacleHold=true; b.v=0; return;
      }
      // An unexpected arrival (a player, new pedestrian or a car changing
      // lanes) cannot turn a previously free gap into a collision. Check the
      // exact next box around the gate, not the entire district every frame.
      if ((yard.returning&&!yard.owns) || (!yard.returning && remaining<22)) {
        const obs=this.hash.query(pos.x,pos.z,b.len/2+13,this._depotObs);
        const pose={...pos,h:nextH};
        if (obs.some(o=>o.ref!==b && heightOverlap(b,o) && accessBodiesOverlap(pose,b.len,b.wid,o))) { b.v=0; return; }
      }
      // 场内 s 始终递增，v 也始终非负。只有换入倒挡后轮胎才反转；
      // 在接受位姿后按实际路程滚动，等车、让行、同一物理帧重复绘制均不空转。
      const travel=next-yard.s, sign=steer?.shifted?-1:1;
      if (travel>1e-7) {
        b.roll+=sign*travel;
        const cap=b._wheelMaxSteer??.63;
        const goal=clamp(Math.atan2((b.h-nextH)*sign*yard.wheelbase,travel),-cap,cap);
        yard.wheelSteer+=clamp(goal-yard.wheelSteer,-dt*.85,dt*.85);
      }
      yard.s=next;
      b.h=nextH;
      b.x=pos.x; b.z=pos.z; b.y=pos.y; b.roadEdge=undefined; b.roadNode=undefined;
      if (mayBoard && Math.abs(yard.s-boardS)<.035 && limit>=boardS-.001 && Math.cos(b.h-d.boarding.h)>.985) {
        b.v=0; b.state='dwell'; b.doorT=0;
        const playerWaiting=atDepotPlatform(d.boarding,ctx.player);
        b.depotBoarding={site:d,t:0,minimum:playerWaiting?9:6,closing:false};
        b._displayVersion++;
        ctx.passengers.beginDepotBoarding(b,p.start.id,d.boarding);
        return;
      } else if (mayBoard && Math.abs(yard.s-boardS)<.003 && limit>=boardS-.001) yard.boardDone=true;
      if (yard.s<yard.length-.01) return;
      b._yard=null;
      releaseYardLead(this,b);
      if (yard.returning) {
        b._yardParkedBay=yard.bay;
        if (this._opsPreservePassenger(b)) this._opsOpenDrop(b,ctx);
        else { b.driverOnboard=false; b.v=0; b._opsDone=true; }

      } else {
        const road=this._opsRoad(gate,this._opsStart(p));
        if (road?.length>.015) this._opsSnap(b,trip,road,0,'deadhead-out',true);
        else if (road) this._opsReady(b,trip,ctx,true);
        else { b.opsPhase='blocked-out'; b.v=0; }
      }
      return;
    }
    if (b.opsPhase.startsWith('blocked-')) {
      if (b.opsPhase==='blocked-return' && this._opsPreservePassenger(b)) this._opsOpenDrop(b,ctx,'terminal-dropoff');
      return;
    }
    if (b.opsPhase==='service' && b.state==='layover') {
      b.v=0; b.dwell+=dt;
      // In logic-only/light client scenes no passenger system is present to
      // release prefilled riders. A missing subsystem must not turn terminals
      // into a permanent obstacle for the next real bus.
      if (!ctx?.passengers && !this._opsPreservePassenger(b)) b.passengers.length=0;
      const p=ctx?.passengers?.player;
      if (b.dwell>4 && !b.passengers.some(r=>!r.player) && p?.boarding!==b && p?.alighting?.bus!==b) this._opsBeginReturn(b,ctx);
      return;
    }
    if (b.inService===false && b.geo.length-b.s<.015 && b.v<.05) {
      if (b.opsPhase==='deadhead-out' || b.opsPhase==='turnaround') {
        this._opsReady(b,trip,ctx,true);
      } else {
        if (this._depotApronBusy(b)) { b.v=0; return; }
        const bay=b._rideYardReturn ? rideBerth(this,b,d) : d.bays?.[this._ops.bayFor(trip)] || d.storage;
        if (b._rideYardReturn) {
          if (!bay) { b.v=0; return; }
          trip.guestBay=bay;
        }
        if (!this._opsYard(b,trip,bay,true,0,true)) { b.opsPhase='blocked-return'; b.v=0; }
      }
      return;
    }
    this._updateBus(b,dt,ctx);
  }
  _opsSuitVirtual(trip, pl, first) {
    const o=this._ops, t=o.now, p=trip.plan, d=trip.depot;
    if (!trip.vehicle || t<trip.rollout || this._opsFinished.has(trip.key)) return null;
    const busy=this._opsLive.get(trip.vehicle.fleetId);
    // Do not silently swap drivers/vehicles when the previous duty is late.
    // If both cycles were observed, the delayed one must begin in the yard;
    // it cannot materialize at the first stop at its old projected time.
    this._opsLate ||= new OpsHistory(historySeen);
    if (busy) {
      if (busy.opsTrip?.key!==trip.key && busy.opsTrip?.next?.key!==trip.key && !trip.hasPrior &&
          !this._opsLate.has(trip.key)) this._opsLate.set(trip.key,{seen:t});
      return null;
    }
    const late=this._opsLate.get(trip.key);
    if (late && !trip.hasPrior) {
      late.delay ??= Math.max(0,t-trip.rollout)+(trip.walkTime??0)*o.scale;
      if (late.delay>Math.min(1200,(trip.serviceEnd-trip.departure)*.6)) return null;
      const shifted={...trip,plannedDeparture:trip.departure,lateBy:late.delay};
      for (const field of ['walkStart','rollout','ready','departure','serviceEnd','parked']) {
        if (Number.isFinite(shifted[field])) shifted[field]+=late.delay;
      }
      const parked=this._opsActualParked?.get(trip.vehicle.fleetId);
      if (parked) parked.trip=shifted;
      if (t<shifted.rollout) return null;
      trip=shifted;
    }
    const dist = (q) => q ? Math.hypot(q.x-pl.x,q.z-pl.z) : Infinity;
    const radius=this.settings.busRadius??520, nearDepot=dist(d)<radius+200;
    const allow=(q,minimum=0)=>dist(q)<radius && dist(q)>=minimum;
    const snap={trip};
    if (t<trip.departure) {
      if (trip.hasPrior) {
        if (t<trip.rollout) return null;
        const prev=trip.plan.prior?.get(trip.index)?.plan;
        const road=this._opsProjection(prev?.end,this._opsStart(p));
        if (!road) return null;
        const age=(t-trip.rollout)/(trip.circulation??CIRCULATION);
        const s=Math.min(road.length,age*FLEET_CRUISE);
        if (s>=road.length-1) {
          if (!allow(this._opsStart(p))) return null;
          Object.assign(snap,{mode:'ready',point:this._opsStart(p)});
        } else {
          const point=projectionAt(road,s); if (!allow(point)) return null;
          Object.assign(snap,{mode:'turnaround',road,s,point});
        }
      } else {
        const age=(t-trip.rollout)/o.scale;
        const road=this._opsProjection(d.gate,this._opsStart(p));
        const yardTime=trip.yardTime??YARD_ALLOWANCE;
        if (age<yardTime && nearDepot) {
          const bay=d.bays?.[this._ops.bayFor(trip)] || d.storage;
          const points=[bay,...(bay?.exit || [d.entry,d.gate])].filter(Boolean);
          // Match the first physical pull-out pose. A late materialisation
          // must still leave its own bay, never appear midway down the aisle.
          const s=age<1.2?0:1;
          const point=yardPathPose(points,s);
          if (!s && bay) point.h=bay.h;
          Object.assign(snap,{mode:'yard',bay,s,point});
        } else if (road && t<trip.ready) {
          const s=clamp((t-trip.rollout-yardTime*o.scale)/Math.max(1,trip.ready-trip.rollout-yardTime*o.scale),0,1)*road.length;
          const point=projectionAt(road,s);
          if (!allow(point)) return null;
          Object.assign(snap,{mode:'deadhead-out',road,s,point});
        } else if (allow(this._opsStart(p))) Object.assign(snap,{mode:'ready',point:this._opsStart(p)});
        else return null;
      }
    } else if (t<trip.serviceEnd) {
      const g=this._opsGeometry(p);
      if (g.pts.length<2 || g.length<25) return null;
      const base=trip.localStart ?? ((g.stopAt[0]?.s||0) + (this._opsStart(p).offset || 0)), end=g.stopAt.at(-1)?.s||g.length;
      const last=this._opsContinuity.get(trip.key);
      const stage=(t-trip.departure)/Math.max(1,trip.serviceEnd-trip.departure);
      // Integrate the actual physical clock. Today's scale cannot reinterpret
      // an interval that started before a rate or underground mode change.
      const elapsed=last?.mode==='service' ? (Number.isFinite(last.elapsed)
        ? Math.max(0,o.clock.elapsed-last.elapsed) : (t-last.t)/o.scale) : null;
      const s=elapsed==null ? base+stage*(end-base) : Math.min(end,last.s+elapsed*FLEET_CRUISE);
      const point=polyAt(g.pts,g.cum,s,0);
      if (!allow(point)) return null;
      const mine=this.playerRoute;
      if (mine?.lineId===p.line.id && !!mine.rev===p.rev && dist(point)<90) return null;
      Object.assign(snap,{mode:s<=base+.5 && trip.localStart==null?'ready':'service',road:g,s,point});
    } else {
      if (trip.next) return null; // the paired return is represented by its own public slot
      const road=this._opsProjection(p.line.loop?p.start:p.end,d.gate);
      if (!road) return null;
      // Use the same road allowance as the dispatch board; only an
      // off-camera projection is interpolated. Live buses retain full AI.
      const age=(t-trip.serviceEnd)/(trip.circulation??CIRCULATION), travel=trip.back??road.length/FLEET_CRUISE;
      const s=road.length*age/Math.max(.01,travel);
      if (s>=road.length) {
        if (!nearDepot || age-travel>=(trip.returnYardTime??34)) return null;
        // The return lane and the dispatch exit are on opposite sides of the
        // gate. Check the very pose that _opsYard can actually materialise,
        // not the departure drive or a point beyond the shared aisle.
        const bay=d.bays?.[this._ops.bayFor(trip)] || d.storage;
        if (!bay?.ingress?.length) return null;
        const type=this.V.BUS_TYPES?.[trip.vehicle.typeKey], len=type?.length||12, wid=type?.width||2.55;
        const access=depotAccess(this.city,d,{len,wid},bay.ingress,yardPathLength(bay.ingress),true);
        const reach=Math.min(access.apron,Math.max(0,age-travel)*2.8);
        const point=yardPathPose(bay.ingress,reach);
        point.h=this._entryHeading(d.gate,access,point,len,wid,point.h);
        Object.assign(snap,{mode:'yard-in',bay,s:reach,point,len,wid});
      } else {
        const point=projectionAt(road,s); if (!allow(point)) return null;
        Object.assign(snap,{mode:'deadhead-in',road,s,point});
      }
    }
    if (!snap.point) return null;
    snap.d=dist(snap.point);
    if (snap.mode!=='yard' && snap.mode!=='ready' &&
        (first ? snap.d<40 : snap.d < (this._inView(snap.point.x,snap.point.z,pl) ? this.busShowDist()+20 : 230))) return null;
    return snap;
  }
  _opsDispatch(dt,pl,tod) {
    const o=this._ops;
    o.scale=Math.min(4,Math.max(1,this.settings.timeScale||4));
    const now=o.clock.step(dt,tod,o.scale,this.settings.timeMode==='fixed');
    this._busClock=now;
    this._dispT-=dt;
    if (this._dispT>0) return;
    this._dispT=.7;
    const first=!this._dispInit; this._dispInit=true;
    const maxB=this.settings.maxBuses??36, radius=this.settings.busRadius??520, outer=radius+240;
    for (let i=this.buses.length-1;i>=0;i--) {
      const b=this.buses[i];
      if ((b.ride && !b._opsDone) || (b.called&&!b.opsTrip&&!b._opsDone) || this._opsPreservePassenger(b)) continue;
      if (b._opsDone && (b._rideYardReturn || !b.opsTrip)) {
        // The player is still standing beside this spare. Keep the same
        // parked body and its fleet reservation until the model is out of view.
        if (b._rideYardReturn && b._yardParkedBay && distanceAtMost(b.x-pl.x,b.z-pl.z,this.busShowDist()+60)) continue;
        this._removeBus(b,i); continue;
      }
      const d=Math.hypot(b.x-pl.x,b.z-pl.z);
      if (b._opsDone) {
        if (b.fleetId && b._yardParkedBay?.index>=0 &&
            o.bayFor(b.opsTrip)===b._yardParkedBay.index) {
          this._opsActualParked ||= new OpsHistory(historyTime);
          this._opsActualParked.set(b.fleetId,{t:now,depotId:b.opsTrip.depot.id});
        }
        this._opsFinished.set(b.opsTrip.key,now);
        if (b._opsLeadKey) this._opsFinished.set(b._opsLeadKey,now);
        if (b._missedLink && b.opsTrip.next) this._opsFinished.set(b.opsTrip.next.key,now);
        this._removeBus(b,i);
      } else if (d>outer || (!b.opsTrip && b.state==='layover' && d>160 && b.dwell>6)) {
        if (b.opsTrip) this._opsContinuity.set(b.opsTrip.key,{s:b.s,t:now,elapsed:o.clock.elapsed,mode:b.opsPhase});
        this._removeBus(b,i);
      }
    }
    if (maxB<=0) return;
    const candidates=[];
    for (const [key,trip] of this._opsExtras||[]) {
      if (this._opsFinished.has(key) || trip.parked<now && !this._opsLive.has(trip.vehicle.fleetId)) { this._opsExtras.delete(key); continue; }
      const candidate=this._opsSuitVirtual(trip,pl,first);
      if (candidate) candidates.push(candidate);
    }
    let routeBudget=first?5:3;
    let nearAnyYard=false;
    for (const p of o.plans) {
      const bb=p.bb || (p.bb=this._lineBBox(p.line,p.rev));
      const nearLine=pl.x>bb[0]-radius && pl.x<bb[2]+radius && pl.z>bb[1]-radius && pl.z<bb[3]+radius;
      const d=p.sites?.find(q=>Math.abs(pl.x-q.x)<outer&&Math.abs(pl.z-q.z)<outer);
      const nearYard=!!d;
      if (!nearLine && !nearYard) continue;
      if (nearYard) {
        nearAnyYard=true;
        if (!p.outBySite.has(d.id) && routeBudget-->0) {
          const dead=this._opsRoad(d.gate,this._opsStart(p));
          if (dead) o.noteDeadheadTime(p,d.id,Math.max(20,dead.length/7.1+Math.min(60,dead.lines.length*3.2)));
        }
      }
      o.current(p,trip=>{
        const c=this._opsSuitVirtual(trip,pl,first);
        if (c) {
          // 只给进入候选池的班次独立副本，真实车辆的临时改派不能改写只读班表。
          c.trip={...c.trip,next:c.trip.next && {...c.trip.next}};
          candidates.push(c);
        }
      },true);
    }
    // Depot exits and first-stop boarding get a reserved priority. Near
    // road traffic is still capped; parked vehicles have no physics agents.
    const pri = v => v.mode==='yard'||v.mode==='ready'?0:1;
    candidates.sort((a,b)=>pri(a)-pri(b)||a.d-b.d);
    for (const c of candidates) {
      const urgent=pri(c)===0;
      const cap=nearAnyYard&&!urgent?Math.max(2,maxB-4):maxB;
      if (this.buses.length>=cap) {
        if (!urgent) continue;
        let farthest=null, max=this.busShowDist()+60;
        for (const b of this.buses) {
          if (b.ride||b.called||b._yard||this._opsPreservePassenger(b)||b.inService===false) continue;
          const d=Math.hypot(b.x-pl.x,b.z-pl.z);
          if (d>max) { max=d; farthest=b; }
        }
        if (!farthest) continue;
        if (farthest.opsTrip) this._opsContinuity.set(farthest.opsTrip.key,{s:farthest.s,t:now,elapsed:o.clock.elapsed,mode:farthest.opsPhase});
        this._removeBus(farthest);
      }
      const {trip}=c, p=trip.plan, v=trip.vehicle;
      if (c.bay && this.buses.some(b=>b._yard?.bay===c.bay||b._yardParkedBay===c.bay)) continue;
      if (this._opsLive.has(v.fleetId) || this._spotBusy(c.point.x,c.point.z,13) && c.mode!=='yard') continue;
      if (c.mode==='yard') {
        // A radius-only check would also block independent neighbouring
        // stalls. Verify the real body, including same-frame admissions.
        const type=this.V.BUS_TYPES?.[v.typeKey], len=type?.length||12, wid=type?.width||2.55;
        const obs=this.hash.query(c.point.x,c.point.z,len/2+13,this._depotObs);
        if (obs.some(o=>heightOverlap(c.point,o) && accessBodiesOverlap(c.point,len,wid,o)) ||
            this.buses.some(q=>Math.abs(q.x-c.point.x)<21 && Math.abs(q.z-c.point.z)<21 &&
              heightOverlap(c.point,q) && accessBodiesOverlap(c.point,len,wid,q))) continue;
      }
      if (c.mode==='yard-in') {
        // Never fill a gap reserved by a bus already arriving on the road.
        // This also accounts for materialisations earlier in this same tick.
        if (this.buses.some(b=>b.opsTrip?.depot===trip.depot &&
           (b._yard?.returning && b._yard.s<b._yard.apron+b.len*.7 ||
            b.opsPhase==='deadhead-in' && b.geo.length-b.s<b.len/2+20))) continue;
        const obs=this.hash.query(c.point.x,c.point.z,c.len/2+13,this._depotObs);
        if (obs.some(o=>heightOverlap(c.point,o) && accessBodiesOverlap(c.point,c.len,c.wid,o))) continue;
      }
      const road=c.road?.xz ? this._opsRoad(c.road.from,c.road.to) : c.road;
      if (c.road && !road) continue;
      const b=this._addBus(p.line,p.rev,c.mode==='service'?c.s:0,0,v.typeKey,'auto',trip.driverStyle,v,trip.driverId);
      Object.assign(b,{driverId:trip.driverId,driverName:trip.driverName,shiftLabel:trip.shiftLabel});
      this._opsLive.set(b.fleetId,b);
      this._opsActualParked?.delete(b.fleetId);
      if(trip.calledStopId!=null) { b.called=true; b.calledStopId=trip.calledStopId; }
      if (c.mode==='yard' || c.mode==='yard-in') this._opsYard(b,trip,c.bay,c.mode==='yard-in',c.s);
      else if (c.mode==='ready') this._opsReady(b,trip,{passengers:this._paxSys});
      else this._opsSnap(b,trip,road,c.s,c.mode);
    }
    for (const depot of o.depots) {
      if (Math.abs(depot.x-pl.x)>outer || Math.abs(depot.z-pl.z)>outer) { this._opsSnapshots.delete(depot.id); continue; }
      const view=o.depotOccupancy(depot.id,this._opsLive,this._opsFinished,this._opsExtras,this._opsActualParked);
      this._opsSnapshots.set(depot.id,view);
    }
    pruneOpsHistory(this._opsFinished,now,BUS_DAY*.5,historyValue);
    if (o.overrides.size && (!this._opsNearTime || now-this._opsNearTime>90)) {
      const keep=new Set();
      for (const p of o.plans) o.current(p,trip=>keep.add(trip.key),true);
      for (const k of o.overrides.keys()) if (!keep.has(k) && !this.buses.some(b=>b.opsTrip?.key===k)) o.releaseOverride(k);
      this._opsNearTime=now;
    }
    pruneOpsHistory(this._opsContinuity,now,BUS_DAY*.5,historyTime);
    pruneOpsHistory(this._opsLate,now,BUS_DAY*.5,historySeen);
    pruneOpsHistory(this._opsActualParked,now,BUS_DAY,historyTime);
  }
  /** 供“模拟乘坐”使用的专用公交：按司机效率调整加减速、目标车速和转弯速度 */
  addRideBus(lineId, efficiency = 'auto', busType = null, rev = false, styleOverrides = null) {
    const line = this.city.lines.find(l => l.id === lineId) || this.city.lines[0];
    // 仅供模拟乘坐指定本线允许的车型，不影响街上的随机配车。
    const allowed=this.V.busRideTypesForLine?.(line)??this.V.busFleetForLine?.(line);
    const preset = allowed?.includes(busType) ? busType : null;
    const reverse=!!rev && hasBusReverse(line);
    const plan=this._ops?.byKey.get(line.id*2+Number(reverse));
    const roster=plan?.vehicles.find(v=>v.reserve&&!v.compactPilot&&!v.compactSecondary&&(!preset||v.typeKey===preset)&&!this._opsLive.has(v.fleetId));
    const b = this._addBus(line,reverse,2,0,preset||roster?.typeKey,efficiency,styleOverrides,roster);
    if (roster) this._opsLive.set(roster.fleetId,b);
    b.ride = true; b.efficiency = efficiency;
    b.laneOffset = 0; b.laneTarget = 0; b.laneCooldown = 0; b.laneChangeT = 0;
    const lineSkip = line.type === 'express' || line.type === 'bridge' ? .1 : 0;
    // 仅无乘客系统的独立演示沿用跳站概率；真实乘坐按候车与按铃请求决定。
    b.skipChance = line.type === 'brt' ? 0 : .05 + b.driver.pace * .25 + lineSkip;
    const first = b.geo.stopAt[0];
    if (first) {
      b.s = Math.min(b.geo.length - 2, first.s + 4);
      b.stopIdx = 1;
      this._placeBus(b);
    }
    return b;
  }
  // 玩家手动呼叫采用区间加班车。只在本站上游的空闲车道接入，始发站直接进入候客状态。
  // 保留备用车身份、司机、到站要求和返场计划，普通场站调度仍从车库发车。
  _localRelief(trip, ahead, now) {
    const p=trip.plan, g=this._opsGeometry(p), v=trip.vehicle;
    const index=g.stopAt.findIndex(a=>a.stopId===trip.calledStopId);
    if (index<0 || index===g.stopAt.length-1) return null;
    const start=g.stopAt[0].s+(this._opsStart(p).offset||0), target=g.stopAt[index].s;
    const spec=this.V.BUS_TYPES?.[v.typeKey], len=spec?.length||12, wid=spec?.width||2.55;
    const clear=q=>{
      const dx=Math.sin(q.h), dz=Math.cos(q.h);
      const blocked=(a,pad=0)=>{
        if (!a || !heightOverlap(a,q)) return false;
        const x=a.x-q.x, z=a.z-q.z, r=Math.hypot(a.len||.6,a.wid||.6)/2;
        return Math.abs(dx*x+dz*z)<len/2+r+pad && Math.abs(dz*x-dx*z)<wid/2+r+.25;
      };
      return !blocked(this.player) && !this.buses.some(a=>blocked(a,4)) &&
        !this.cars.some(a=>blocked(a,3)) && !this.bikes.some(a=>blocked(a,2)) &&
        !this.peds.some(a=>blocked(a)) && !this.extraObstacles.some(a=>blocked(a));
    };
    let s=null;
    if (!index) {
      if (clear(polyAt(g.pts,g.cum,start))) s=start;
    } else {
      const prev=g.stopAt[index-1].s;
      for (const gap of [ahead, ahead+24, ahead-24, ahead+48, 60, 42, 30]) {
        const pos=Math.max(prev+15,target-gap);
        if (pos>target-25) continue;
        const q=polyAt(g.pts,g.cum,pos);
        if (g.pts[q.i].node==null && clear(q)) { s=pos; break; }
      }
    }
    if (s==null) return null;
    const shift=now-trip.departure;
    for(const k of ['walkStart','rollout','ready','departure','serviceEnd','parked']) trip[k]+=shift;
    trip.localStart=s;
    const b=this._addBus(p.line,p.rev,s,0,v.typeKey,'auto',trip.driverStyle,v,trip.driverId);
    Object.assign(b,{driverId:trip.driverId,driverName:trip.driverName,shiftLabel:trip.shiftLabel,
      called:true,calledStopId:trip.calledStopId});
    this._opsLive.set(v.fleetId,b);
    this._opsActualParked?.delete(v.fleetId);
    this._opsExtras.set(trip.key,trip);
    if (index) this._opsSnap(b,trip,g,s,'service');
    else this._opsReady(b,trip,{passengers:this._paxSys});
    return b;
  }
  callBus(lineId, stopId, ahead = 420, tod = this._tod ?? this.settings.timeOfDay ?? 12, local = false) {
    const line = this.city.lines.find(l => l.id === lineId);
    if (!line || !lineInService(line, tod)) return null;
    if (this._ops && (this.settings.maxBuses??36)>0) {
      this._opsExtras ||= new Map();
      if (this._opsExtras.size>=6) return null;
      for (const rev of busDirections(line)) {
        const p=this._ops.byKey.get(lineId*2+Number(rev));
        if (!p) continue;
        const seq=rev?line.stopsBack:line.stops;
        if (!seq?.includes(stopId) || (!line.loop && seq.at(-1)===stopId)) continue;
        const reserved=new Set(Array.from(this._opsExtras.values(),v=>v.vehicle.fleetId));
        const spare=this._ops.reserveFor({home:p},this._opsLive,null,reserved);
        if (!spare) continue;
        const now=this._ops.clock.value ?? (tod%24)*3600, scale=this._ops.scale;
        const depot=spare.depot, road=this._opsRoad(depot.gate,this._opsStart(p));
        const inbound=this._opsRoad(p.line.loop?p.start:p.end,depot.gate);
        if (!road || !inbound) continue;
        const out=p.outBySite.get(depot.id)??Math.max(20,road.length/7.1+Math.min(60,road.lines.length*3.2));
        const back=p.backBySite.get(depot.id)??Math.max(20,inbound.length/7.1+Math.min(60,inbound.lines.length*3.2));
        const returnYardTime=spare.returnYardTime??55;
        const yardTime=spare.yardTime??YARD_ALLOWANCE, walkTime=spare.walkTime??115;
        const rollout=now+walkTime*scale, departure=rollout+(out+yardTime+18)*scale;
        const trip={key:'extra-'+(this._opsExtraSequence=(this._opsExtraSequence||0)+1),
          vehicle:spare,home:p,depot,yardTime,walkTime,plan:p,rollout,walkStart:now,departure,ready:departure-18*scale,
          serviceEnd:departure+p.run*CIRCULATION,back,returnYardTime,parked:departure+(p.run+back+returnYardTime)*CIRCULATION,
          next:null,hasPrior:false,calledStopId:stopId};
        Object.assign(trip,this._ops.reliefFor?.(spare,Math.floor(now/BUS_DAY)));
        if (local) return this._localRelief(trip,ahead,now);
        this._opsExtras.set(trip.key,trip);
        return {queued:true,departure,lineId,rev,fleetId:spare.fleetId};
      }
      return null;
    }
    this._called = (this._called || []).filter(b => b.called && this.buses.includes(b));
    if (this._called.length >= 6) return null;
    for (const rev of busDirections(line)) {
      const g = this._routeGeo(lineId, rev), i = g.stopAt.findIndex(a => a.stopId === stopId);
      if (i < 0 || (!g.loop && i === g.stopAt.length - 1)) continue; // 到达终点的方向只下客
      let s = g.stopAt[i].s - ahead; if (s < 2) s = g.loop ? s + g.length : 2;
      this._addBus(line, rev, Math.min(s, g.length - 5));
      const b = this.buses[this.buses.length - 1];
      const k = g.stopAt.findIndex(a => a.s >= b.s);
      b.stopIdx = k < 0 ? g.stopAt.length : k;
      this._placeBus(b); b.called = true; b.calledStopId = stopId; this._called.push(b);
      return b;
    }
    return null;
  }
  // 只释放加开名额，让车辆继续营运；车上有人时不移除或重置车辆。
  _releaseCall(b) {
    if (!b.called) return;
    b.called = false; b.calledStopId = null;
    const i = this._called?.indexOf(b) ?? -1;
    if (i >= 0) this._called.splice(i, 1);
  }
  _addBus(line, rev, s, initialOffset = 0, preset = null, efficiency = 'auto', styleOverrides = null, vehicle = null, crew = null) {
    const typeKey = preset || (this.V.busTypeForLine ? this.V.busTypeForLine(line, this._nid) : (line.type === 'community' ? 'b8' : 'b12'));
    const T = (this.V.BUS_TYPES && this.V.BUS_TYPES[typeKey]) || { length: 12, width: 2.55, maxPassengers: 80, doors: 2 };
    const b = new BusAgent({
      id: vehicle ? 'bus'+vehicle.fleetId : 'ai' + (this._nid++), fleetId:vehicle?.fleetId, fleetColor:vehicle?.color, driverOnboard:true, ai: true, type: 'bus', kind: 'bus', lineId: line.id, line, rev, typeKey,
      len: T.length, wid: T.width, capacity: T.maxPassengers || 80, doorCount: T.doors || 2,
      _wheelbase: T.wheelbase || T.length * .5,
      _rearArm: (T.wheelbase || T.length * .5) + (T.frontOverhang || 2.6) - (T.artic?.front || T.length) * .5,
      passengers: [], s, v: 0, acc: 0, x: 0, z: 0, h: 0, pi: 0,
      state: 'drive', dwell: 0, doorT: 0, stopIdx: 0, curStop: null, departT: 0,
      P: { ...PERS.calm, s0: 2.6, T: 1.3, a: 1.3, b: 1.9 }, mesh: null, roll: 0, blinkR: false, blinkL: false,
      speedFactor: 0.95, stopDecel: 1.5, turnV: 6.2, laneOffset: initialOffset, laneStep: initialOffset, _latV: 0,
      decision: null, honkCd: 0, flash: 0, blockT: 0, panic: 0, artic: T.artic || null, art: 0,
    });
    if (T.exactEnvelope) { b._bodyHeight = T.height; b.mass = T.mass; b._wheelMaxSteer = T.maxSteer; b._wheelSteerRate = T.steerRate; b._frontArm=T.length/2-T.frontOverhang; }
    // Separate the actual door geometry from the existing braking target.
    // LOD changes must not change a doorway while passengers are using it.
    const openings=localDoors(T);
    if (T.doorAt) b.doorLocalZ = T.doorAt.slice();
    b._assignedFleetVehicle=vehicle;
    b.wrapId = vehicle?.wrapId ?? fleetBusWrap(line,b.id,T);
    b.doorWorldPos = i => doorPoint(b,T,i,openings[i]??openings[0],b.art);
    const g = this._routeGeo(line.id, rev);
    b.geo = g; b.stopIdx = g.stopAt.findIndex(st => st.s > s + 1); if (b.stopIdx < 0) b.stopIdx = g.stopAt.length;
    // 在线路中途生成的运营公交预填充合理初始在车乘客，避免满城跑的公交车厢空空如也
    const rate = this.settings.passengerRate ?? 1;
    // 试点不能把随机预载当作新需求或分流；快15只搭载实际在站台选车登车的乘客。
    if (!this._paxSys?.routed && (!vehicle || s>0 && this._paxSys) && !line.pilotExpress && rate > 0 && g.stopAt.length > 2 && b.stopIdx > 0 && b.stopIdx < g.stopAt.length) {
      const ratio = 0.18 + rnd() * 0.45;
      const initN = Math.min(Math.floor(b.capacity * 0.7), Math.round(b.capacity * ratio * rate));
      for (let k = 0; k < initN; k++) {
        const destSlot = g.stopAt[b.stopIdx + Math.floor(rnd() * (g.stopAt.length - b.stopIdx))];
        b.passengers.push({ id: 'ip' + (this._nid++), dest: destSlot ? destSlot.stopId : null, lines: new Set([line.id]), state: 'onboard', bus: b.id, bellDone: false, seed: Math.floor(rnd() * 1e6) });
      }
    }
    b.maxSpeed = T.maxSpeed || 18;
    if(T.battery&&!T.fuel&&T.drive!=="hybrid"){b._pack=vehicle?._simPack??{capacity:T.battery,kwh:T.battery*.92,soc:.92,mass:T.mass||12500,trolley:!!T.trolley,wired:false};if(vehicle&&Object.isExtensible(vehicle))vehicle._simPack=b._pack;}
    if(T.trolley)b._poleGeometry={length:6.2,baseY:T.height+.09,baseZ:.8,baseHalf:.3};
    b.laneCooldown = 2 + rnd() * 4;
    b.laneTarget = 0; b.laneChangeT = 0; b._yawOff = 0;
    const vid=Number(vehicle?.fleetId)||0;
    const style=vehicle&&efficiency==='auto'&&!styleOverrides ? {
      pace:autoPace(1+((vid*7+Math.floor(vid/11))%10),vid),
      lane:1+((vid*13+Math.floor(vid/31))%10),
      horn:1+((vid*3+Math.floor(vid/19))%10),
    } : styleOverrides;
    this._drivers.take(b,efficiency,style);
    tuneBusDriver(b);
    assignHabits(b,styleOverrides?.habit,crew);
    this._placeBus(b);
    this.buses.push(b);
    return b;
  }
  _placeBus(b) {
    const scratch=this._busPlaceScratch??=[{},{},{},{},{},{}];
    const p = polyAt(b.geo.pts, b.geo.cum, b.s, b.pi,scratch[0]); b.pi = p.i;
    b.x = p.x; b.z = p.z; b.y = p.y; b.pitch = p.pitch; b.grade = p.grade; b.height = b._bodyHeight ?? 3.5;
    const road = b.geo.pts[p.i];
    b.roadEdge = road.edge; b.roadNode = road.node; b.roadDir = road.dirSign;
    // 车身朝向：取前后点连线，转弯更自然
    // 铰接车：车头朝向只看前节（整车中点往后 1.5 m 到往前 5 m）
    const rearS = b.s - (b._bodyHeight?b._rearArm:b.artic?1.5:b.len*.5), frontS = b.s + (b._frontArm??(b.artic?5:b.len*.2));
    const ramp= Math.abs(p.pitch) > .15 && b.geo.rampSeamSegments?.has(p.i);
    const q = polyPosition(b.geo.pts, b.geo.cum, rearS, Math.max(0, p.i - 3),scratch[1],ramp);
    const r = polyPosition(b.geo.pts, b.geo.cum, frontS, p.i,scratch[2],ramp);
    // 路线里程是三维弧长：重力分量 g·Δy/Δs。用水平弦长会在紧弯再次虚增坡度。
    // 仅纵向动力学取整车（铰接车前节）的支撑跨度。姿态、碰撞和车门仍读原始 pitch。
    b._rampDrivePitch = ramp
      ? Math.asin(clamp((r.y - q.y) / Math.max(.01, Math.min(frontS,b.geo.cum.at(-1)) - rearS), -1, 1)) : null;
    b.h = distanceAbove(r.x-q.x,r.z-q.z,.2) ? Math.atan2(r.x - q.x, r.z - q.z) : p.h;
    if (b._jc) {
      // 从内侧车道左转/掉头：路口里走内侧车道自己的转弯曲线（和社会车辆同一套曲线），不是把外侧曲线平移
      const c=this._busXZ(b,b.s,false,scratch[3],true),
        q2=this._busXZ(b,closurePosition(b,b._bodyHeight?-b._rearArm:-b.len*.5),false,scratch[4],true),
        r2=this._busXZ(b,closurePosition(b,b._frontArm??b.len*.2),false,scratch[5],true);
      b.x = c.x; b.z = c.z;
      b.h = distanceAbove(r2.x-q2.x,r2.z-q2.z,.2) ? Math.atan2(r2.x - q2.x, r2.z - q2.z) : c.h;
    } else if (b.laneOffset) {
      const h = b.geo.loop && b.s < b.len && road.node == null ? road.h : b.h;
      b.x += -Math.cos(h) * b.laneOffset;
      b.z += Math.sin(h) * b.laneOffset;
    }
    // 变道车头偏航做平滑处理；沿 _jc 内侧曲线转弯时曲线本身已含横向过渡，不再重复叠加 _latV
    const yawTarget = (!b._jc && b.v > 0.5) ? getLateralYaw(b._latV || 0, b.v) : 0;
    const yawK = (Math.sign(yawTarget) !== Math.sign(b._yawOff || 0)) ? 14 : 8;
    b._yawOff = (b._yawOff || 0) + (yawTarget - (b._yawOff || 0)) * Math.min(1, (this._dt || 0.05) * yawK);
    if (Math.abs(b._yawOff) < 1e-3 && yawTarget === 0) b._yawOff = 0;
    if (b._yawOff) b.h -= b._yawOff;
    const seam=b._roadSeam;
    if (seam) {
      const t=clamp((b.s-seam.s)/seam.dist,0,1), k=(1-t)**2*(1+2*t);
      b.x+=seam.x*k; b.z+=seam.z*k; b.y+=seam.y*k; b.h+=seam.h*k; b.pitch+=seam.pitch*k;
      if (t>=1) b._roadSeam=null;
    }
  }
  // 仅允许在原泊位刚起步时再停一次。先制动，完全停稳后才进入开门流程。
  canRecallBus(b) {
    const r = b._departure;
    return !!(r && b.state === 'drive' && b.stopIdx === r.idx + 1 && b.departT > 0 &&
      b.s >= r.s && b.s - r.s <= 4 && b.v <= 2.6 && b.passengers.length < b.capacity);
  }
  recallBus(b) {
    if (!this.canRecallBus(b)) return false;
    b.stopIdx = b._departure.idx;
    b._departure = null;
    b._recalling = true;
    b._skipChecked = null; b._skip = false;
    return true;
  }
  _vehicleSystems(b,dt) {
      if (b.artic && b._rideYardReturn && b._yardParkedBay) {
        b.art=0;
      } else if (b.artic && !b._yard) {
        // 铰接车后节：使用与车头一致的实际轨迹（含 _jc 内侧转弯曲线），并按 dt 平滑避免随帧率抽搐
        const a0=this._busXZ(b,closurePosition(b,-8.2),false,this._busArtA??={},true),
          a1=this._busXZ(b,closurePosition(b,-2.2),false,this._busArtB??={},true);
        let da = distanceAbove(a1.x-a0.x,a1.z-a0.z,.5) ? Math.atan2(a1.x - a0.x, a1.z - a0.z) - b.h : 0;
        while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
        const alpha = 1 - Math.exp(-dt * 10);
        b.art += (da - b.art) * alpha;
      }
    if(b._pack?.trolley){
      b._wireAge=Math.min(.2,(b._wireAge??.12)+dt);
      if(b.inService===false||b._yard||b._yardParkedBay){
        b._polesUp=false;b._poleLatch=null;b._wireContact=null;
      }else if(b._wireAge>=.1){
        const g = b.geo;
        const cfg = b._poleGeometry;
        const pose = { x: b.x, y: b.y || 0, z: b.z, h: b.h, pitch: -(b.pitch || 0), roll: 0, order: 'YXZ' };
        let contact;
        if (b._jc && b.s > b._jc.L.s && b.s < b._jc.L.sExit) {
          const span = Math.max(1, b._jc.L.sExit - b._jc.L.s);
          const localS = ((b.s - b._jc.L.s) / span) * b._jc.len;
          contact = solveTrolleyRouteContact(pose, { pts: b._jc.pts, cum: b._jc.cum }, localS, {
            stops: [], length: cfg.length, baseY: cfg.baseY, baseZ: cfg.baseZ, baseHalf: cfg.baseHalf,
            previousConnected: b._polesUp !== false, attachTolerance: 0.9, releaseTolerance: 1.5,
          });
        } else {
          contact = solveTrolleyRouteContact(pose, g, b.s, {
            stops: [], length: cfg.length, baseY: cfg.baseY, baseZ: cfg.baseZ, baseHalf: cfg.baseHalf,
            previousConnected: b._polesUp !== false, attachTolerance: 0.9, releaseTolerance: 1.5,
          });
        }
        contact = updateTrolleyLatch(b._poleLatch ||= {}, contact, b._wireAge);
        b._polesUp = !!contact;
        b._wireContact=contact;b._wireAge=0;
      }
      b._pack.wired=!!b._polesUp;
    }
    updateDriver(b,dt,this._weather);
  }
  _updateBus(b, dt, ctx) {
    const observed=inspectBegin(this,b,dt);
    if (b.opsPhase==='terminal-dropoff') {
      if(observed){inspectLimit(observed,'terminal-dropoff',0);inspectEnd(observed,this,b);}
      return this._opsDropTick(b,dt,ctx);
    }
    if (observed && b.state!=='drive') {
      inspectLimit(observed,b.state,0);inspectEnd(observed,this,b);
    }
    const g = b.geo, P = ctx && ctx.passengers;
    if (b.state !== 'drive') { b.honkCd -= dt; b._lightWait = null; }
    if (b.state === 'dwell') {
      b.v = 0; b.acc = 0;
      b.dwell += dt;
      const terminal=!g.loop && b.stopIdx===g.stopAt.length-1;
      if (b.doorT < 1) {
        b.doorT = Math.min(1, b.doorT + dt / 1.8);
        if (b.doorT >= 1 && P) {
          if (terminal) P.busTerminalAlight?.(b);
          P.busDoors(b, true);
          b._playerTerminalDwell=0;
        }
      } else if (terminal) b._playerTerminalDwell=(b._playerTerminalDwell||0)+dt;
      const player=P?.player;
      const done = !P || (P.busDwellDone ? P.busDwellDone(b) : b.dwell > 8);
      // Give a rider real time after the door is fully open, including
      // someone upstairs. Once evacuation starts, never close on a rider.
      const ready=terminal
        ? (!P || !b.passengers.some(r=>!r.player)) && b.dwell>3.2 &&
          (player?.bus!==b || (b._playerTerminalDwell||0)>=22)
        : done && b.dwell > 3.2;
      if (player?.boarding !== b && player?.alighting?.bus !== b && b.doorT >= 1 && (b._startDeparture == null || this._ops.now + this._ops.scale*1.8 >= b._startDeparture)
          && ready) b.state = 'closing';
      return;
    }
    if (b.state === 'closing') {
      b.doorT = Math.max(0, b.doorT - dt / 1.8);
      if (b.doorT<=0&&!this._busRearClear(b)){
        b._yieldT=(b._yieldT||0)+dt;b.blinkR=false;b.blinkL=!!b._pullOut;return;
      }
      if (b.doorT <= 0) {
        b._yieldT = 0; b._startDeparture=null;
        if (P) { P.busDoors(b, false); P.busDepart(b); }
        if (b.called && b.calledStopId === b.curStop) this._releaseCall(b);
        b._departure = !b._reopened && (g.loop || b.stopIdx < g.stopAt.length - 1)
          ? { s: b.s, idx: b.stopIdx, stopId: b.curStop } : null;
        b._reopened = false; b._skipChecked = null; b._skip = false;
        const deps=this._departures??=new Map(), key=[b.lineId,b.rev,b.curStop].join('/');
        const prev=deps.get(key);
        b._interval=prev&&prev.id!==b.id?this.time-prev.at:null;
        if(!b._reopened)deps.set(key,{at:this.time,id:b.id});
        b.state = 'drive'; b.departT = 3; b.curStop = null; b.stopIdx++;
        if (!g.loop && b.stopIdx>=g.stopAt.length) {
          b.state='layover'; b.dwell=0; b.v=0; b.acc=0;
        }
      }
      return;
    }
    if (b.state === 'layover') {
      this._releaseCall(b);
      b.dwell += dt; b.v = 0;
      // 收班前已出发的车可以跑完，但在停运时段不再折返发新班。
      const active = b.ride || (!b.line.pilotExpress && this.playerRoute?.lineId === b.lineId) || lineInService(b.line, ctx?.timeOfDay ?? this._tod);
      // A terminal pause only clears doors; a longer break belongs in the yard.
      if (!b._terminalIdle && b.dwell>4 && P?.player?.boarding!==b && P?.player?.alighting?.bus!==b) {
        this._beginLegacyTurn(b,ctx,active);
      }
      return;
    }
    const connecting=b.inService===false && (b.opsTrip || b._legacyTurn), endRemaining=g.length-b.s;
    if (b._legacyTurn && endRemaining<.015 && b.v<.05) { this._finishLegacyTurn(b,ctx); return; }
    // 行驶
    b.departT = Math.max(0, b.departT - dt);
    const v0 = Math.min(this._busV0(b)*(b._attention||1)*(b._experiment?.pace??1),this.city.edges[b.roadEdge]?.speedLimit/3.6||Infinity), D = b.driver;
    b._berth=null;
    const look = followLook(b.v, b.P), roadH = b.h + (b._yawOff || 0);
    const bend=g.lines[this._firstBusLine(b,g)];
    let lead = this.probe(b, b.x, b.z, roadH, look, b.wid, b.len, 0, false, bend);
    let targetLead = null;
    {
      // 正在并线：目标车道上的前车也算前车（否则会一头并进排队的车尾）
      const dLat = (b.laneStep || 0) - (b.laneOffset || 0);
      if (Math.abs(dLat) > 0.3) targetLead = this.probe(b, b.x, b.z, roadH, look, b.wid, b.len, dLat);
      // 弯道：直线探测会丢掉拐过弯的前车（丢了以后又突然在几米外出现），沿自己的行驶路线再探两段
      for (const D of [8, 20]) {
        const pa = this._busXZ(b, closurePosition(b,b.len * 0.5 + D), true, this._busAheadPose??={}, true);
        if (Math.abs(wrapA(pa.h - b.h)) < 0.07) continue;
        const l2 = this.probe(b, pa.x, pa.z, pa.h, Math.max(22, b.v * 3.5), b.wid, 0);
        if (l2.obj && l2.gap > -3 && D + l2.gap < lead.gap) lead = { gap: Math.max(0.2, D + l2.gap), v: l2.v, obj: l2.obj };
      }
    }
    // 沿弧长找已在弯后排队的前车，避免探针穿过内弯或在入口凭空设停车线。
    if(bend && bend.s-b.s<65 && bend.sExit>b.s && this._flowBend(bend)){
      const e=this.city.edges[bend.edgeOut], lane=clamp(e.lanes-1+Math.round(b.laneStep/e.laneWidth),0,e.lanes-1);
      const p=this.city.laneCenter(e,bend.dirOut,lane,0), U=this.city.usableLength(e);
      for(const o of this.hash.query(p.x,p.z,Math.min(U,55)+10,this._tailSeen??=[])){
        if(o.ref===b||o.kind==='ped'||!heightOverlap(p,o)||Math.cos(o.h-p.h)<.85)continue;
        const dx=o.x-p.x,dz=o.z-p.z,sn=Math.sin(p.h),cs=Math.cos(p.h),s=dx*sn+dz*cs;
        if(s<0||s>U||Math.abs(dz*sn-dx*cs)>(b.wid+o.wid)*.5+.12)continue;
        const gap=bend.sExit-b.s+s-(b.len+o.len)*.5;
        if(gap<lead.gap&&gap<look)lead={gap,v:Math.max(0,(o.speed||0)*Math.cos(o.h-p.h)),obj:o};
      }
    }
    let acc = idm(b.v, v0, lead.gap, b.v - lead.v, b.P);
    const sameLead = !!lead.obj && b._seenLeader === lead.obj.ref;
    acc = followCommand(b,acc,lead,v0,dt,this.time);
    if(acc>-.32 && lead.obj){
      const cue=queuePreview(this,b,lead,!!targetLead,roadH);
      if(cue<acc){
        if(observed)inspectLimit(observed,'queue-preview',cue);
        acc=driveCap(b,acc,cue,'queue-preview');
      }
    }else b._scanCar=null;
    const followAcc = acc;
    if(observed&&lead.obj)inspectLimit(observed,'following',acc);
    if(targetLead?.obj){
      const adj=Math.min(idm(b.v,v0,targetLead.gap,b.v-targetLead.v,b.P),anticipation(b.v,targetLead,b));
      if(observed){inspectLimit(observed,'lane-follow',adj);observed.targetBinds=adj<acc;}
      acc=Math.min(acc,adj);
    }
    // 信号与停止线：缓存当前路口索引，倒回、模拟乘坐定位或线路折返均可重新定位。
    const lineIndex = this._firstBusLine(b, g);
    let nextLine = null, sigLine = null, ringLine = null;
    for (let i = lineIndex; i < g.lines.length; i++) {
      const L = g.lines[i];
      const d = L.s - b.s - b.len * 0.5 - 0.3;
      if (d < -1) continue;
      if (d > 150) break;
      if (!nextLine) nextLine = { L, d };
      const edge = this.city.edges[L.edge];
      if (this.city.nodes[L.node]?.roundaboutId && edge.roundaboutRole === 'approach') {
        if (!ringLine) ringLine = { L, d };
        continue;
      }
      const st = this.signals && (this.signals.rawState ? this.signals.rawState(L.node, L.edge,L.tt) : this.signals.getState(L.node, L.edge));
      if ((st?.tram||st?.arrow||b._rightRedLine===L) && d<0) continue; // let a committed bus clear
      if (st) { sigLine = { L, d, st }; break; }
    }
    b._nl = nextLine ? { node: nextLine.L.node, edge: nextLine.L.edge, tt: nextLine.L.tt, d: nextLine.d } : null;
    if(nextLine && nextLine.d<52 && ['left','right'].includes(nextLine.L.tt)) {
      const cap=this._parallelTurn(b,nextLine.d+b.len*.5);
      if(cap<acc){acc=cap;if(observed)inspectLimit(observed,'turn-spacing',acc);}
    }
    if(observed){
      const L=sigLine||nextLine;
      observed.line=L&&{node:L.L.node,distance:L.d,downstream:!!sigLine&&nextLine?.L!==sigLine.L};observed.light=sigLine?.st?.color??null;observed.signal=sigLine?.st;
    }
    const prepare = signalStart(b, this.time, sigLine?.L.node, sigLine?.L.edge, sigLine?.d,
      sigLine?.st.color, sigLine?.st.countdownKnown === false ? 0 :
        (sigLine?.st.remain || 0) / Math.max(.5, this.signals?.timeScale || 1), lead);
    let stop = null;
    if (sigLine) {
      const d = sigLine.d, st = sigLine.st;
      if(st.overlap&&d>=0&&overlapCrosswalkHold(this,sigLine.L.node,sigLine.L.edge,sigLine.L.edgeOut))stop={d,kind:'crosswalk'};
      if (st.color === 'red') {
        const L=sigLine.L, e=this.city.edges[L.edge], out=this.city.edges[L.edgeOut];
        const permissive=!st.tram&&!st.arrow&&st.allowRedRight!==false&&L.tt==='right'&&d>=0&&d<4&&b.v<2.5&&!this.signals.tramLocks?.has(L.node)&&e&&out&&
          this._rightRedClear(b,L.node,e,out,true);
        if(permissive)b._rightRedLine=L;else{if(d>=0&&b._rightRedLine===L)b._rightRedLine=null;stop = { d, kind: 'red' };}
      }
      else if (st.color === 'yellow') {
        const need = (b.v * b.v) / (2 * Math.max(0.5, d - 1.2));
        const remaining=st.remain/Math.max(.5,this.signals.timeScale||1);
        if (d>=0&&need <= (d/Math.max(.1,b.v)>remaining?3.45:3.2)*(b._adhesion||1)) stop = { d, kind: 'yellow' };
        else acc = Math.min(acc, 0.2);
      } else if (st.color === 'green' && d > 6) {
        // 绿灯预判：本相位不够过线时先尝试公交信号优先，仍不够再按停车曲线提前收油
        const ts = Math.max(0.5, this.signals.timeScale || 1);
        if (b.inService!==false && this.settings.busPriority !== false && b.v > 3 && this._tspTry(b, sigLine.L, d, b.v) > 0) st.remain = this.signals.rawState(sigLine.L.node, sigLine.L.edge,sigLine.L.tt).remain;
        const beforeGreen=acc,tGreen = st.remain / ts;
        // 到停止线的时间：按继续加速到目标车速估算（刚起步的车不能按当前的低速去算，否则会在绿灯里自己放弃）
        const dd = Math.max(0, d - 1.2), aa = b.P.a * 0.8, vv = Math.max(b.v, 0.5), tAcc = Math.max(0, (v0 - vv) / aa), dAcc = vv * tAcc + 0.5 * aa * tAcc * tAcc;
        const tArrive = dAcc >= dd ? (-vv + Math.sqrt(vv * vv + 2 * aa * dd)) / aa : tAcc + (dd - dAcc) / v0;
        if (d < 120 && tArrive > tGreen + 0.3) {
          const vt = Math.sqrt(2 * Math.max(0.7, b.stopDecel || 1.2) * Math.max(0, d - 1.2));
          acc = Math.min(acc, (vt - b.v) * 0.8);
        }
        if (tGreen < 2.5 && b.v > 6) acc = Math.min(acc, 0.2);
        if(observed&&acc<beforeGreen)inspectLimit(observed,'phase-approach',acc);
      }
    }
    // 左转进内侧、掉头/右转进外侧；直行只检查实际前往的车道。绿灯也不能把长车塞进短队尾。
    if (nextLine && nextLine.d >= 0 && nextLine.d < Math.max(25, b.v * b.v / 2.8 + 8) && (!stop || nextLine.d < stop.d || prepare)) {
      const { L, d } = nextLine, edge = this.city.edges[L.edgeOut];
      if (edge && (this.city.nodes[L.node].edges.length >= 3 || this._linkedExit(edge,L.dirOut))) {
        const flowing=this._flowBend(L);
        const off = flowing ? b.laneStep : L.tt === 'straight' ? b.laneStep : L.tt === 'left' && L.offIn < -1 ? L.offOut : 0;
        const lane = clamp(Math.round(edge.lanes - 1 + (off || 0) / edge.laneWidth), 0, edge.lanes - 1);
        // 连续弯道可在弯内排队。真实交叉口和短弧扫掠保护仍须整车净空。
        if ((!flowing && this._exitBlocked(b, edge, L.dirOut, lane, !!this.city.nodes[L.node].roundaboutId)) ||
            this._busShortStorage(b,g,L,edge,d) || this._shortArcHoldBus(b,L,edge,d,lane)) stop = { d, kind: 'queue' };
      }
    }
    if(nextLine && (!stop || nextLine.d<stop.d)){
      const other=this._busHookGuard(b,nextLine.L,nextLine.d);
      if(other){
        stop={d:nextLine.d,kind:'outer-lane-cut-in'};
        // The selected actor collects only actual producing constraints.
        if(observed)observed.conflict={id:other.id,kind:other.kind,x:other.x,z:other.z};
      }
    }
    if(nextLine && nextLine.d>=0 && nextLine.d<(stop?.d??Infinity)){
      const {L,d}=nextLine,lock=this.signals?.tramLocks?.get(L.node);
      if(lock && !sigLine?.st.tram && railOccupied(lock,busEnvelope(this,b,L).boxes))
        stop={d,kind:'yield'};
    }
    const riderGap=busStop(this,b,g,lineIndex,observed);
    if(riderGap<(stop?.d??Infinity))stop={d:riderGap,kind:'bike-crossing'};
    if (ringLine && ringLine.d < 48) {
      const { L, d } = ringLine;
      if (this._roundaboutBusy(b, this.city.nodes[L.node], d) && (!stop || d < stop.d)) stop = { d, kind: 'yield' };
      else acc = Math.min(acc, ((5.5 ** 2) - b.v * b.v) / (2 * Math.max(4, d)));
    }
    if (nextLine && nextLine.d > 0 && nextLine.d < 40) {
      const kx = nextLine.L.node + ':' + nextLine.L.edge, ce = this.city.edges[nextLine.L.edge];
      if (this._walkIntent?.has(kx) || this._cwHit(kx, ce, this._latOn(ce, b.x, b.z), b, nextLine.d + 3)) {
        if (b.v < 1) this._cwBlocked(kx);
        if (!stop || nextLine.d < stop.d) stop = { d: nextLine.d, kind: 'crosswalk' };
      }
    }
    // Do not fill the public lane at the gate when the ingress apron is
    // occupied. A follower parked right on the lane attachment prevents the
    // pull-out from merging and keeps the first return locked behind it.
    if (b.opsPhase==='deadhead-in' && g.length-b.s < Math.max(70,b.v*b.v/2.2+30) && this._depotApronBusy(b)) {
      const d=returnGateHold(g,b.len,b.s)-b.s;
      if (d>=0 && (!stop || d<stop.d)) stop={d,kind:'depot-queue'};
    }
    // A receiving lane oscillating around 1.5 m/s is not yet clear.
    // Debounce only the release, never delay the first occupied observation.
    if (stop?.kind==='queue' && nextLine) {
      b._queueGate=nextLine.L; b._queueHold=this.time+.85;
    } else if (nextLine && b._queueGate===nextLine.L && this.time<b._queueHold &&
        nextLine.d>=0 && (!stop || nextLine.d<stop.d)) {
      stop={d:nextLine.d,kind:'queue'};
    }
    if (nextLine?.d <= 22 || b._busApproach) {
      stop = busAdmission(this, b, nextLine, stop, Math.min(lead.gap, targetLead?.gap ?? Infinity), dt,
        nextLine ? roadRank(this.city.edges[nextLine.L.edge].cls) : 0);
    }
    // Keep a small rolling speed at an uncertain mouth. A gap between
    // two crossing cars must not immediately release the full throttle.
    const grip=b._adhesion||1;
    if(nextLine && nextLine.d>=0 && nextLine.d<Math.min(100,24+b.v*1.5+b.v*b.v/(3.2*grip)) &&
        (!stop || nextLine.d<stop.d)) {
      const {L,d}=nextLine, green=sigLine?.L===L&&sigLine.st.color==='green';
      b._watchSide=null;
      if(this._busPreview(b,L,d,green)) {
        b._previewLine=L; b._previewUntil=this.time+.75;
      }
      if(b._watchSide===L){
        const cap=approachLimit(b.v,b.acc,d,grip,10.6*Math.sqrt(grip));
        if(observed&&cap<acc)inspectLimit(observed,'junction-preview',cap);
        acc=driveCap(b,acc,cap,'junction-preview');
      }
      if(b._previewLine===L && this.time<b._previewUntil) {
        // A stop-and-go turn needs a walking-speed final observation.
        const creep=green && d<2.5 ? .35+.34*Math.max(0,d) : 1.2;
        const cap=approachLimit(b.v,b.acc,d,grip,creep);
        if(observed && cap<acc)inspectLimit(observed,'junction-preview',cap);
        acc=driveCap(b,acc,cap,'junction-preview');
      }
    }
    const beforeStop=acc;
    if (stop) {
      const d = Math.max(0, stop.d);
      b._hardStop = true;
      const brake = Math.min(b.stopDecel || 1.2, 1.65)*(b._adhesion||1);
      if (stop.kind === 'red') {
        const remain = sigLine.st.remain / Math.max(.5, this.signals.timeScale || 1);
        acc = driveCap(b,acc,approachRed(b.v, d, remain, b, brake, 1.2),'red-approach',d);
      }
      const creep = prepare && stop.kind === 'red' && !this.cwOcc.get(sigLine.L.node + ':' + sigLine.L.edge);
      acc = driveCap(b,acc,Math.min(plannedStop(b.v, d - (creep ? .72 : 1.2), b.acc, brake, b.P, D.coast),
        creep ? .43 : Infinity),stop.kind+'-stop',d);
    } else if (nextLine && nextLine.d > 0 && nextLine.d < 55 && this._busCrossConflict(b, g, nextLine.L, nextLine.d, !!(sigLine && sigLine.L === nextLine.L && sigLine.st.color === 'green'))) {
      const d = Math.max(0, nextLine.d);
      // 持续冲突按距让行线的剩余制动距离收速。远处来车不再触发固定低速指令。
      const brake=clamp(b.stopDecel||1.2,.95,1.5)*(b._adhesion||1);
      const gap=d-1.2, room=Math.max(0,gap-b.v*(.5+.55*Math.max(0,b.acc)/b.P.jDn));
      const approach=(Math.sqrt(2*brake*room)-b.v)*.88;
      const yieldAcc=Math.min(plannedStop(b.v,gap,b.acc,brake,b.P,D.coast),approach);
      if(d<22 || yieldAcc<0) {
        stop={d,kind:'cross-yield'};
        b._hardStop=true;
      }
      acc=Math.min(acc,yieldAcc);
    }
    // 横向来车尚未清空时，只允许低速探头；不能从停止状态再次加速冲向让行线。
    if (stop?.kind === 'cross-yield' && stop.d < 22 && b.v < 2) {
      acc = Math.min(acc, .55, (1.5 - b.v) * 1.2);
    }
    // 先保留进口信号、跟车和横向让行约束，再取更近的出口横道停车点。
    const walkGap = this._busExitWalk(b, g, lineIndex, stop?.d ?? Infinity);
    if (walkGap < Infinity) {
      stop = { d: walkGap, kind: 'crosswalk' };
      b._hardStop = true;
      acc = Math.min(acc, plannedStop(b.v, walkGap - 1.2, b.acc,
        Math.min(b.stopDecel || 1.2, 1.65), b.P, D.coast));
    }
    const reserve=stop ? reserveBrake(b,stop.d,dt) : Infinity;
    if(reserve<acc) {
      acc=driveCap(b,acc,reserve,'brake-reserve',stop.d);
    }
    // 路口前左边车道有车要右转（要横穿公交道）：收油到能随时停住的车速，别全速从它右边冲过去
    if (nextLine && nextLine.d < 45 && nextLine.d > -4 && b.v > 6.5) {
      const fx = Math.sin(b.h), fz = Math.cos(b.h), nodeId = nextLine.L.node;
      for (const o of this.hash.query(b.x + fx * 22, b.z + fz * 22, 30, this._tmp)) {
        const r = o.ref;
        if (!r || r === b || !r.decision || r.decision.tt !== 'right' || r.bike || !r.e || r.e.id !== nextLine.L.edge || r.decision.node !== nodeId) continue;
        if (r.mode === 'lane' && (r.lane >= r.e.lanes - 1 || this.city.usableLength(r.e) - r.s > 28)) continue;
        const dx = o.x - b.x, dz = o.z - b.z, al = dx * fx + dz * fz, la = -dx * fz + dz * fx;
        if (al < b.len * 0.5 || al > 50 || Math.abs(la) > 9 || !heightOverlap(b, o)) continue;
        acc = Math.min(acc, (6.5 - b.v) * 0.8);
        break;
      }
    }
    // 防御性让行：前方轨迹上有已经进了路口的车或玩家要横穿时，停在冲突区前（不再用 14s 忽略强闯）
    {
      const H = clamp((b.v * b.v) / 3 + 10, 14, 50), Pp = this._op, hl = b.len * 0.5; Pp.length = 0;
      busSweep(this, b, Pp, H, hl, false);
      const vehicleGap = this._pathYieldP(b, Pp, H, nextLine && nextLine.d < H ? nextLine.L.node : b.roadNode);
      const py = Math.min(vehicleGap, this._bendCrossGap(b, bend, Pp, H));
      // 弯内近距离的同向前车可能偏出车头的直线探针，此时也不能补油蠕行。
      if (stop?.kind === 'cross-yield' && b.v < 1.6 && b._plGap < 1.2 && b._plV < .8)
        acc = Math.min(acc, -Math.max(.45, b.v * 2));
      if(observed && stop && acc<beforeStop-1e-5 && (acc<=0||stop.d<b.v*b.v/1.6+b.v*2+9))inspectLimit(observed,stop.kind,acc);
      if (py !== Infinity) {
        b._yAt = this.time; b._pyT = (b._pyT || 0) + dt;
        b._hardStop = true;
        if (b.v < 0.5 && py < 1.5) { b.v = 0; acc = Math.min(acc, 0); }
        else acc = Math.min(acc, (b.v * b.v) / (2 * Math.max(0.3, py)) > 2.6 ? -4.2 : busStopAccel(b.v, py, 1.6, 0.4));
        if(observed)inspectLimit(observed,'cross-yield',acc);
      } else b._pyT = 0;
    }
    const courtesy=mergeLimit(b,this.time);
    if(observed)inspectLimit(observed,'courtesy',courtesy);
    acc = Math.min(acc,courtesy);
    if (this._playerSignalYield(b) === 2) acc = Math.min(acc, b.v > .3 ? -3 : -.8);
    // 每帧先清零左右转向灯，由本帧决策显式置位，消除右转灯锁存不灭的问题
    b.blinkL = false; b.blinkR = false;
    // 进站（支持多车前后双泊位同时上下客；过站超限自动推站序，满员无人下自动跳站）
    const nx = upcomingBusSlot(b);
    if (nx) {
      const berth = this._stopBerths.get(nx.stopId)?.get(b.id);
      const targetS = berth ? berth.s : nx.s;
      const zoned = !!berth?.zoned;
      const d = targetS - b.s;
      const dCenter = nx.s - b.s;
      const station=this.city.stops?.[nx.stopId];
      const requested = P?.player?.bus === b && P.player.bellFor === nx.stopId;
      const waiting = P?.playerWaitsFor?.(nx.stopId, b.lineId) && b.passengers.length < b.capacity;
      const calledHere = b.called && b.calledStopId === nx.stopId;
      const lastStop = !g.loop && b.stopIdx === g.stopAt.length - 1;
      // At origins, terminals, BRT or a designated terminal hub, keep formal
      // service. Else the timetable describes which platforms are offered,
      // not a requirement to brake to zero at an empty platform.
      const scheduled = P ? b.stopIdx===0 || b._startDeparture!=null ||
        (b.line?.type==='brt'||station?.brt||station?.terminalHub!=null) && b.passengers.length<b.capacity
        : localService(b.line) && b.passengers.length<b.capacity;
      const required = scheduled || requested || calledHere || b._recalling || lastStop;
      if (!P && b.ride && dCenter < 120 && b._skipChecked !== nx.stopId) {
        b._skipChecked = nx.stopId;
        b._skip = b.stopIdx > 0 && b.stopIdx < g.stopAt.length - 1 && rnd() < (b.skipChance || 0);
      }
      if (P && b._skipChecked !== nx.stopId && dCenter < emptyStopDecisionDistance(b,v0)) {
        b._skipChecked = nx.stopId;
        b._skip = !required && !(P.shouldStopAt ? P.shouldStopAt(nx.stopId,b,b.lineId) :
          P.onboardStats(b,nx.stopId).wantStop || b.passengers.length<b.capacity && P.waitingAt(nx.stopId,b.lineId)>0) &&
          !P.emptyStopDemandUncertain?.(nx.stopId,b);
        b._emptyStopCheckAt=this.time+.35;
      }
      // Do not turn a freshly discovered demand into a hard brake. A genuine
      // earlier decision to stop remains locked, even if the queue empties.
      if (required) b._skip = false;
      else if (P && b._skip && b._skipChecked===nx.stopId &&
          (waiting || this.time >= (b._emptyStopCheckAt??-Infinity)) &&
          canAcceptEmptyStop(b,Math.min(d,dCenter))) {
        b._emptyStopCheckAt=this.time+.35;
        const demand=P.shouldStopAt ? P.shouldStopAt(nx.stopId,b,b.lineId) :
          P.onboardStats(b,nx.stopId).wantStop || b.passengers.length<b.capacity && P.waitingAt(nx.stopId,b.lineId)>0;
        if (waiting || demand || P.emptyStopDemandUncertain?.(nx.stopId,b)) b._skip=false;
      }
      const serve = !(b._skipChecked === nx.stopId && b._skip);
      if (P && !serve) {
        const target=emptyStopSpeed(this.city,station,v0,dCenter);
        if (Number.isFinite(target)) {
          const cap=(target-b.v)*.85;
          if(observed&&cap<acc){inspectCap(observed,target,'empty-stop');inspectLimit(observed,'empty-stop',cap);}
          acc=Math.min(acc,cap);
        }
      }
      if (serve) {
        // 如果已过站超过 12m 则放弃补停并推进下一站，避免无限保留已过目标
        const check=b._berth=berthCheck(b,nx,berth,this.city.stops?.[nx.stopId]);
        const returnRoom=Math.max(0,(check.offset-.32)/.28);
        if (dCenter < -12 && d< -12 && !lastStop) {
          const next=upcomingBusSlot(b,1);
          b._missedStop={id:nx.stopId,at:this.time,next:next?.stopId};
          if(requested)P.player.bellFor=next?.stopId??null;
          if(calledHere)this._releaseCall(b);
          b._recalling=false;
          P?.missedAlighters?.(b, nx.stopId, upcomingBusSlot(b, 1)?.stopId);
          b.stopIdx++; b._skip = false; b._skipChecked = null;
        } else {
          // 泊位是停车区间。正常制动目标提前 3 米，晚按铃时允许在越过标记后补停。
          const beforeBerth=acc;
          const restoring=!check.aligned&&check.offset>.4&&!berth?.hold;
          const movingBack=b.laneStep>b.laneOffset+.04||b._latV>.04;
          const headingRecovery=check.heading<=.935&&check.offset<=.48&&!check.hold&&d<=4&&d> -6;
          if(headingRecovery)acc=Math.min(acc,(1-b.v)*1.5);
          // 路口内不能并线。直行出口有时紧接前一个左转，车尾尚未离开时
          // _busLanePlan 仍要求保持原车道。此时若先扣除并线距离，会在
          // 允许打灯、探测邻道之前将车停死。只在本站就在当前出口、仍有
          // 合法靠站空间时低速清尾，保留前车、行人、信号及泊位排队限制。
          let clearingJunction=false;
          if(restoring&&d>12&&d-returnRoom<9){
            const via=g.lines[lineIndex],rear=b.s-b.len*.5;
            clearingJunction=!!(b._jc?.frozen&&b._jc.L.tt==='left'&&rear<b._jc.L.sExit);
            if(!clearingJunction&&via?.tt==='straight'&&b.s>=via.sExit&&rear<via.sExit&&
                b.roadEdge===via.edgeOut&&targetS<(g.lines[lineIndex+1]?.s??Infinity)){
              const exit=this.city.edges[via.edgeOut];
              const afterExit=d-(via.sExit-rear);
              clearingJunction=!!exit&&!exit.ramp&&!exit.gradeSep&&!exit.roundaboutRole&&
                exit.lanes>1&&afterExit>=returnRoom;
            }
          }
          if(clearingJunction)acc=Math.min(acc,(1.2-b.v)*1.25);
          const stopD=headingRecovery?d+6:clearingJunction?d-3:restoring?(movingBack?Math.max(0,Math.min(d+10,Math.max(d-3,returnRoom+1))):d-returnRoom-3):
            b._recalling?0:zoned?d:d-3;
          if(restoring&&d<returnRoom+9)acc=Math.min(acc,(1.45-b.v)*1.35);
          if(!headingRecovery && !restoring && !check.hold && !b._recalling && stopD<120 && acc>0){
            const glide=liftForStop(b,stopD,(b.stopDecel||1.2)*(b._adhesion||1));
            if(glide<acc){
              acc=driveCap(b,acc,glide,'berth-glide',stopD);
              if(observed)inspectLimit(observed,'berth-glide',glide);
            }
          }
          acc = driveCap(b,acc,plannedStop(b.v, stopD, b.acc, (b.stopDecel || 1.2)*(b._adhesion||1), b.P, D.coast),'berth',stopD);
          if(observed && acc<beforeBerth-1e-5 && (stopD<b.v*b.v/1.6+b.v*3+12 || acc<=0))inspectLimit(observed,check.hold?'berth-queue':restoring||headingRecovery?'berth-align':'bus-stop',acc);
          if (d < 60 && d > -8) b.blinkR = true;
          const inBerth=check.valid||b._recalling&&check.aligned&&Math.abs(dCenter)<12&&!berth?.hold;
          // Roll off the final few centimetres at a bounded rate instead
          // of snapping a moving bus to zero. Never release an existing brake.
          const finishSpeed=Math.min(.075,dt*(D.settle||.5));
          if(inBerth && b.v<.10 && b.v>finishSpeed)
            acc=Math.min(acc,-(D.settle||.5));
          if (inBerth && b.v <= finishSpeed) {
            // 只标记已对齐且合法泊位的低速收尾。诊断器仍记录实际速度变化。
            if (check.valid && check.aligned && !check.hold && b.v>0 && b.v<.10)
              b._berthZeroAt = this.time;
            if (b._humanInspect) {
              const q=b._humanDrive;
              q.desiredJerk=b.P.jDn;q.effectiveJerk=null;q.jerk=null;
              q.overrideReason=b._berthZeroAt===this.time?'berth-zero':'berth';
            }
            b._pullOut=check.offset>.25||!!this.city.stops?.[nx.stopId]?.bay;
            b._latV=0;b.blinkL=false;b._pass=null;b.laneStep=b.laneOffset;
            b._reopened = !!b._recalling; b._recalling = false; b._knocked = null;
            if (!b._reopened) b._paVisit = (b._paVisit || 0) + 1;
            if (b._busApproach) cancelApproach(this, b);
            b.state = 'dwell'; b.dwell = 0; b.doorT = 0; b.curStop = nx.stopId; b.v = 0; b.acc = 0; b.blinkR = false;
            if (P) P.busArrive(b, nx.stopId, b.lineId);
            if(observed){observed.reason='bus-stop';inspectEnd(observed,this,b,{station:nx,lead});}
            return;
          }
        }
      } else if (dCenter < -6) {
        P?.missedAlighters?.(b, nx.stopId, upcomingBusSlot(b, 1)?.stopId);
        b.stopIdx++; b._skip = false; b._skipChecked = null;
      }
    }
    const endApproach=connecting && endRemaining<85;
    const plan = this._busLanePlan(b, g, nx ? nx.s - b.s : connecting ? endRemaining : 999,
      endApproach || !!nx && !(b._skipChecked === nx.stopId && b._skip), lineIndex);
    if (endApproach && !plan.inJ && plan.goal===null) { plan.goal=0; plan.must=true; }
    b._waitingSignal = !!stop;
    // 超车意图从打灯保持到安全回位。不能因为刚离开外侧中心 0.5 米就被常规回外道计划抢走。
    const passing = b._pass && !plan.inJ && !plan.must;
    const planned = plan.goal !== null && !passing;
    if(!planned||plan.inJ){b._meetOffset=0;b._centering=false;}
    b._mergeStep = null;
    if(b._queueMerge && (!plan.needLane || plan.inJ || b._queueMerge.edge!==b.roadEdge ||
       b.laneStep>b._queueMerge.step+.1)) b._queueMerge=null;
    if (!plan.needLane || b.laneOffset - b._turnGapStep < .4) b._turnGapStep = null;
    if (!planned) {
      this._rideBusLane(b, lead, dt, g, ctx, nextLine, stop, v0);
      if (b._passHold) acc = Math.min(acc, (2.2 - b.v) * .8);
    } else {
      b._pass = null; b._passHold = false;
      this._busLaneMove(b, plan, lead, dt, g);
      if(plan.slotCoast!=null){acc=Math.min(acc,plan.slotCoast);
        if(observed && acc===plan.slotCoast)inspectLimit(observed,'slot-coast',acc); }
      const pl = this.player;
      // A rider camera (noHash) is already represented by its physical host bus.
      // Keep the real player vehicle and every real neighboring bus in the probes.
      if (pl && !pl.noHash && !pl.ped && (plan.inJ || (plan.d !== undefined && plan.d < 20)) && heightOverlap(b, pl)) {
        const fx = Math.sin(b.h), fz = Math.cos(b.h), dx = pl.x - b.x, dz = pl.z - b.z, al = dx * fx + dz * fz, la = Math.abs(-dx * fz + dz * fx);
        if (la < 6 && la > 1.2 && al > -4 && al < 30 && Math.cos(pl.h - b.h) > 0.4) acc = Math.min(acc, idm(b.v, v0, Math.max(0.3, al - ((pl.len || 12) + b.len) * 0.5 - 1), b.v - (pl.speed || 0), b.P));
      }
      // 在仍有足够前进距离处等空当。若已在安全并线，不要把停止线再当成一个红灯。
      if (plan.needLane && b.laneOffset > plan.goal + 1) {
        const run = (b.laneOffset - plan.goal) / .3 + 2 + (plan.shortWeave ? Math.min(5, b.len * .55) : 0);
        const merging = b.laneStep < b.laneOffset - 0.05;
        // An aborted left move may still have to roll straight a little to
        // return to its original lane center. Without that motion the zero
        // speed rule suspends lateral dynamics while the new left plan keeps
        // longitudinal speed at zero. This does not permit a lane change
        // into the queued lane or crossing the next line ahead of the signal.
        const restoreRoom = plan.recenterRoll != null ?
          1.15 + plan.recenterRoll / .29 + Math.abs(b.laneStep - plan.goal) / .53 : Infinity;
        const recenter = !merging && !stop && !b._pyT && nextLine &&
          nextLine.L.edge === b.roadEdge && (!sigLine || (sigLine.L === nextLine.L && sigLine.st.color === 'green')) &&
          nextLine.d > restoreRoom && (!lead.obj || lead.gap > 4) && (!targetLead?.obj || targetLead.gap > 4);
        if (recenter) {
          const crawl = Math.min(.9, Math.sqrt(1.6 * Math.max(0, nextLine.d - restoreRoom)));
          acc = Math.min(acc, (crawl - b.v) * 1.15);
        } else if (!merging && b._lcWait > 0) {
          acc = Math.min(acc, busStopAccel(b.v, plan.d - run - b.v * 0.6));
          if (b._lcWait >= 3 && b.v < .6 && plan.d < run + 8) {
            const width = this.city.edges[b.roadEdge]?.laneWidth || 3.5;
            b._turnGapStep = Math.max(plan.goal, b.laneOffset - width);
            if (plan.d < run + 1.25 && b.v < .2) acc = Math.min(acc, -.5);
          }
        } else if (plan.d < run + 5 + b.v * 1.5) {
          // 安全空当已确认：低速向前并线；仍服从前车、红灯、行人等更严的约束。
          const crawl = plan.tightDeparture ? .9 : plan.d < run || plan.shortWeave ? 1.8 :
            b._queueMerge && merging ? 4.3 : 3.5;
          acc = Math.min(acc, (crawl - b.v) * 1.2);
        }
      }
      if (plan.prepareShortLink && plan.d>=0 && b.laneOffset > plan.goal + .45) {
        const d=Math.max(0,plan.d-.3);
        // If the last lane is not safe yet, wait outside the upstream
        // junction. Normal signalling, pedestrian and gap checks remain intact.
        if (!stop || d<stop.d) stop={d,kind:'short-link-lane'};
        acc=Math.min(acc,busStopAccel(b.v,d,Math.min(b.stopDecel||1.2,1.65),.6));
        b._waitingSignal=!!stop;
      }
      // 快到路口还没并过去：收点油找空当
      if (plan.must && !plan.inJ && plan.d !== undefined && plan.d < 90 && plan.d > 25 && (b._lcWait || 0) > 0.5 && b.laneOffset > plan.goal + 1) acc = Math.min(acc, (Math.max(4.5, b.v - 1.5) - b.v) * 0.6);
      // 要进站了还在内侧车道回不来：同样收油等空当
      if (plan.back && plan.must && (b._lcWait || 0) > 0.5 && b.laneOffset < -1) acc = Math.min(acc, (Math.max(3.5, b.v - 1.5) - b.v) * 0.6);
    }
    if (b.departT > 0 && b._pullOut && !b.blinkR) b.blinkL = true;
    // 转弯限速与路口转向灯（所有 AI 公交通用，不只限 b.ride）
    const ahead = polyAt(g.pts, g.cum, b.s + 15, b.pi, this._busAheadPose??={},true);
    const dhS = wrapA(ahead.h - b.h);
    const dh = Math.abs(dhS);
    if (nextLine && nextLine.d < 45 && nextLine.d > -15) {
      if (nextLine.L.tt === 'left' || nextLine.L.tt === 'uturn') b.blinkL = true;
      else if (nextLine.L.tt === 'right') b.blinkR = true;
    } else if (!b._pass && dh > 0.16 && b.v > 1.5) {
      if (dhS > 0) b.blinkL = true; else b.blinkR = true;
    }
    resolveIndicators(b,nextLine?.L.tt,nextLine?.d,b._berth&&b._berth.d>-8&&b._berth.d<60);
    // 对真实转弯提前读路，路权/跟车/停站控制仍取所有约束中的最小值。
    // 预瞄范围随车速平方变化：到弯前完成常用制动，不改变直道巡航速度。
    const turnBrake = Math.min(1.16, b.stopDecel || 1.2)*Math.max(.55,b._adhesion||1);
    const turnLook = Math.max(36, b.v * b.v / (2 * turnBrake) + b.v * 2 + 22);
    let onMappedBend = false;
    for (let i = lineIndex; i < g.lines.length; i++) {
      const L = g.lines[i], distance = L.s - b.s;
      if (distance > turnLook) break;
      const eIn=this.city.edges[L.edge], eOut=this.city.edges[L.edgeOut];
      const ring = this.city.nodes[L.node]?.roundaboutId && eIn && eOut &&
        (eIn.roundaboutRole==='ring' || eOut.roundaboutRole==='ring');
      if ((!ring && L.tt === 'straight') || L.sExit + b.len * .38 < b.s) continue;
      const inner = b._jc?.L === L ? b._jc : null;
      const k = turnCurvature(g,L,inner);
      if (!ring && !(k > .001)) continue;
      if (distance < 22) onMappedBend = true;
      // 窄弯按横向加速度预算，舒缓长弯可高于传统统一转弯速度。
      const loadRatio=Math.min(1,b.passengers.length/Math.max(1,b.capacity));
      const openBend=!ring && (L.tt==='left'||L.tt==='right') && !eIn?.ramp && !eOut?.ramp && !eIn?.gradeSep && !eOut?.gradeSep;
      const allowance=openBend ? .24*(1-loadRatio)*clamp((.14-k)/.065,0,1)*surfaceGrip(ctx.weather,ctx.grip) : 0;
      const ref = b.turnV || 5.5, latBudget = (ref / 5.5) ** 2 * (1.45+allowance)*(1-.12*loadRatio);
      const oldCap=Math.max(2.15,Math.sqrt(latBudget/k));
      const ordinary=eIn && eOut && !eIn.ramp&&!eOut.ramp&&!eIn.gradeSep&&!eOut.gradeSep&&!eIn.roundaboutRole&&!eOut.roundaboutRole;
      const soft=ordinary?roadTurnTarget(L.tt,bendAngle(eIn,L.dirIn,eOut,L.dirOut),k,b.driver?.pace??.5,
        surfaceGrip(ctx.weather,ctx.grip),latBudget,Math.min(eIn.speedLimit,eOut.speedLimit)/3.6):null;
      let cap=ring ? ringTurnV(b,eIn,eOut,k,ctx?.weather ?? this._weather,ctx?.grip,true)
        : soft==null?oldCap:Math.min(oldCap,soft);
      // 普通弯尾随车身回正逐步释放本弯限速，下一弯和纵向安全约束仍独立取小。
      if(ordinary && openBend && !b.artic && b.s>L.s && b.s>=L.sExit-Math.min(4,b.len*.32)){
        const exitH=Math.atan2(eOut.dir.x*L.dirOut,eOut.dir.z*L.dirOut);
        const error=Math.abs(wrapA(exitH-b.h));
        const align=clamp((.26-error)/.21,0,1);
        const progress=clamp((b.s-L.sExit+Math.min(4,b.len*.32))/Math.min(4,b.len*.32),0,1);
        const release=align*progress*surfaceGrip(ctx.weather,ctx.grip)*(1-.35*loadRatio);
        cap+=Math.min(2.2,Math.max(0,Math.min(v0,eOut.speedLimit/3.6)-cap))*release;
      }
      const room = Math.max(0, distance - 2.5 - b.v * (1.13 + Math.max(0,b.acc) / (b.P.jDn || 2) * .6));
      const target = Math.sqrt(cap * cap + 2 * turnBrake * room);
      if(observed){const why=ring?'ring-speed':'turn-speed';inspectCap(observed,cap,why);
        if((target-b.v)*1.35<acc)inspectLimit(observed,why,(target-b.v)*1.35);}
      acc = Math.min(acc, (target - b.v) * 1.35);
    }
    // 无路口语义的连接段/环岛/道路折线仍保留原来的近端转向保护。
    if (!onMappedBend && dh > 0.3) acc = Math.min(acc, (((b.turnV || 5.5) ** 2) - b.v * b.v) / 30);
    this._playerReact(b, lead, dt, ctx, stop ? stop.d : Infinity);
    const emergency=b.panic>0;
    if (emergency) { if(observed)inspectLimit(observed,"emergency",-4.2); b.panic -= dt; acc = Math.min(acc, -4.2); }
    const load = Math.min(1, b.passengers.length / Math.max(1, b.capacity));
    const energy=b._pack;
    const powerless=!!(energy&&!energy.wired&&energy.soc<=0);
    const power=energy&&!energy.wired?(powerless?0:energy.soc<.08?.65:1)*(energy.trolley?.72:1):1;
    let maxA = power*b.P.a * (1 - .16 * load) * (1 - .17 * clamp(b.v / Math.max(1, v0), 0, 1));
    if (connecting) acc=Math.min(acc,(Math.sqrt(2*1.25*Math.max(0,endRemaining))-b.v)*1.9);
    // Normal brakes are unchanged. Only a quantified stopping shortfall
    // at an actual boundary may use the emergency range. Release progressively.
    const serviceBrake=4.2*grip;
    const panicBrake=reserve < -serviceBrake-1e-6;
    const maxBrake=Math.max(serviceBrake,-reserve,-b.acc-3.35*dt);
    const slopeForce = 9.81 * Math.sin(b._rampDrivePitch ?? (b.pitch || 0));
    // A depleted off-wire bus has no positive wheel work, not zero acceleration.
    // Preserve its momentum, gravity, rolling/aero resistance and all safety brakes.
    // Match the no-traction wheel-work terms used by the AI energy estimator.
    if(powerless) maxA=Math.max(-maxBrake,-slopeForce-.091-3.8*b.v*b.v/(energy.mass+65*b.passengers.length));
    let targetAcc = clamp(acc - slopeForce, -maxBrake, maxA);
    if (b._humanInspect && targetAcc===maxA && acc>maxA+1e-5) {
      const q=b._humanDrive;q._lowest=targetAcc;q.capReason='power-load-limit';
    }
    const priorStart=targetAcc;
    if (b._lightWait) targetAcc = holdForStart(b, this.time, targetAcc, !stop && mergeLimit(b, this.time) === Infinity &&
      (!lead.obj || lead.gap > 5) && (!targetLead?.obj || targetLead.gap > 5) && !b._hardStop && !b._lcWait);
    if(observed&&targetAcc<priorStart)inspectLimit(observed,'start-reaction',targetAcc);
    // 负加速度先卸到零，再按原牵引斜率起步。仍受前车、停车线及横道约束。
    const releasing=b.acc<-.15 && targetAcc>-.08 && !b._pyT && (!stop||stop.d>Math.max(12,b.v*b.v/2+5));
    const upJ = releasing ? Math.max(b.P.jUp,Math.min(3.35,-b.acc/dt)) : b.P.jUp;
    // 只有低速、同向、持续可见的普通队列有资格用常用斜率。
    // 假设前车立即静止，按当前加速度逐步建立制动力，仍须保留停车余量。
    let downJ = b.P.jDn, brakeReason = 'driver';
    if ((targetAcc < -.4 && !b._hardStop) || targetAcc < -2.4) {
      const o = lead.obj, r = o?.ref, closing = b.v-lead.v;
      const queue = sameLead && b.v < 4 && r?.type === 'car' && !r.bike && r.mode === 'lane' && !r.lc &&
        r.e?.id === b.roadEdge && Math.cos(o.h-b.h) > .98 && b.roadNode == null &&
        !targetLead && !b._hardStop && !b._pyT && !b._lcWait && !b._latV &&
        !emergency && !stop && !connecting && followAcc < -.4 && acc >= followAcc-1e-6;
      const brake = Math.min(maxBrake, 2.4), j = b.P.jDn;
      const ramp = Math.min(Math.max(0,(b.acc+brake)/j),
        (b.acc+Math.sqrt(b.acc*b.acc+2*j*b.v))/j);
      const u = Math.max(0,b.v+b.acc*ramp-.5*j*ramp*ramp);
      const room = Math.max(0,b.v*ramp+.5*b.acc*ramp*ramp-j*ramp**3/6)
        + u*u/(2*brake) + b.v*dt + Math.max(1.25,b.P.s0*.6);
      if (queue && lead.gap > room && (closing<=0 || lead.gap>closing*2)) {
        // 可见前车正大幅减速，按闭合速度逐步加快建压，避免只降斜率导致停车余量流失。
        const frontBrake = Math.max(0,-(o.acc||0));
        const urgency=clamp((frontBrake-1)/2,0,1)*clamp((closing+Math.min(lead.v,frontBrake*.1))/.6,0,1);
        downJ += Math.max(0,4.5-downJ)*urgency;
        brakeReason=urgency>0?'queue-braking':'queue-safe';
      } else if (targetAcc < -2.4) {
        downJ=7;
        brakeReason=emergency?'emergency':b._pyT?'cross-yield':stop?.kind||
          (b._hardStop?'hard-stop':queue?'short-stopping-room':'protected-brake');
      }
    } else if (b._hardStop && targetAcc < -1.9) {
      downJ=4.5; brakeReason='hard-stop';
    }
    if(panicBrake){downJ=12; brakeReason='brake-reserve';}
    if (b._humanInspect) {
      const q=b._humanDrive;
      q.desiredJerk=b.P.jDn; q.effectiveJerk=downJ; q.overrideReason=brakeReason;
    }
    b._hardStop = false;
    const humanV=b.v;
    b.acc = clamp(takeUp(b,dt,targetAcc,upJ,downJ, targetAcc>0 && !targetLead && !stop && queueReady(b,lead,sameLead)), -maxBrake, maxA);
    b.v = Math.max(0, b.v + b.acc * dt);
    // 严禁把预测转绿当成通行许可；异常急停仍按本帧实际灯色、行人、前车兜底。
    const wheelSpeed=b.v;
    if (stop && stop.d >= 0 && dt > 0) {
      b.v=Math.min(b.v,boundarySpeed(humanV,stop.d,dt,grip),Math.max(0,stop.d-.05)/dt);
    }
    if (dt > 0 && b.v > 0 && (b._busClaims || b.roadNode != null || b._busApproach?.granted)) {
      const safe = transitTravel(this, b, b.v * dt, closurePosition);
      if (safe < b.v * dt) {
        b.v = safe / dt;
        b.acc = (b.v - humanV) / dt;
        if (observed) inspectLimit(observed, 'solid-body', b.acc);
      }
    }
    if(observed) {
      observed.wheelSpeed=wheelSpeed;
      observed.safetyDeltaV=b.v-wheelSpeed;
      observed.emergencyRange=panicBrake;
    }
    if (b.v <= .01 && b.acc < 0) b.acc = 0;
    if(b._humanInspect)endCommand(b,targetAcc,humanV,dt);
    if(sigLine)detectLine(this,b,sigLine.L.node+':'+sigLine.L.edge,sigLine.d-b.v*dt,sigLine.st.color,b._rightRedLine===sigLine.L);
    const advanced = b.v > 0 ? closurePosition(b,b.v * dt) : b.s;
    b.s = b._jc?.L.closing && stop && stop.d >= 0 ? Math.min(advanced,b.s + Math.max(0,stop.d - .05)) : advanced;
    if (connecting) {
      if (b.s >= g.length) { b.s=g.length; b.v=0; b.acc=0; }
    } else if (g.loop && b.s>=g.length) {
      b.s-=g.length; b.pi=0; b.stopIdx=Math.max(0,b.stopIdx-g.stopAt.length);
    } else if (b.s>=g.length) {
      b.s=g.length; b.v=0; b.acc=0;
      // Final door service has priority over a route-geometry clamp. If
      // braking reached the endpoint this frame, normal dwell serves it on
      // the next tick; never jump to a layover with an owed terminal stop.
      if (!nx) { b.state='layover'; b.dwell=0; }
    }
    this._placeBus(b);
    if (b._busApproach || b._busClaims) advanceBusReservations(this, b);
    if(observed) {
      if(stop && observed.reason==='cruise')inspectLimit(observed,stop.kind,targetAcc);
      if(plan.needLane && (b._lcWait||0)>0 && observed.reason==='cruise' && targetAcc<=0)
        inspectLimit(observed,'lane-gap',targetAcc);
      if(stop?.kind==='bike-crossing' && observed.rider)observed.conflict=observed.rider;
      const actual=b._jc?.pts || g.pts, ix=b._jc?.pts ? 0 : b.pi;
      inspectEnd(observed,this,b,{command:targetAcc,maxA,maxBrake,desired:v0,posted:this.city.edges[b.roadEdge]?.speedLimit/3.6,
        lead,targetLead,plan,stop,station:nx,turn:plan.inJ&&g.lines[lineIndex]?.sExit>=b.s?g.lines[lineIndex].tt:nextLine?.L?.tt,path:inspectPath(actual,ix),
        pathType:b._jc?.pts?'selected-bus-arc':'scheduled-road-center',hard:stop?.kind});
    }
  }
  /** 出站前检查后方来车（需要的减速度过大则礼让） */
  // A vehicle turning right from an inner lane may first stay parallel
  // with a straight bus, then cut across its outer lane. A generic parallel
  // leader probe cannot see that cut early. Only a real, committed turn
  // gets this short protected interval; two uncommitted queues do not.
  // A long bus and an adjacent trajectory of the same approach can sweep
  // each other's lane on a narrow receiving bend. A committed vehicle keeps
  // its place; the other stops BEFORE the front bumper reaches the line.
  // Same-lane following, other approaches and already-entered cars are not
  // handed to this guard. No signal or ordinary destination is modified.
  _shortArcBodiesMeet(b,L,a){
    const d=a.decision;
    let t=a,travel=a.ts??0;
    if(a.mode!=='turn'){
      const lane=a.lanePos??a.lane;
      t=d._shortArcCurve;
      if(!t||t.lane!==lane){
        const pts=carTurnCurve(this.city,d.node,a.e,a.dir,lane,d.edge,d.dir,this._outLane(a,d),a);
        if(!pts||pts.length<2)return false;
        t=d._shortArcCurve={lane,pts,cum:polyLen(pts),pi:0};
      }
      travel=0;
    }
    const end=Math.min(t.cum.at(-1)+a.len*.45,travel+33);
    const start=Math.max(b.s,L.s-b.len*.55),finish=Math.min(b.geo.loop?Infinity:b.geo.length,L.sExit+b.len*.5+2);
    if(end<travel||finish<start)return false;
    const bus=this._shortArcBus??=[], body=this._shortArcPose??={};bus.length=0;
    for(let x=start;;x=Math.min(finish,x+.6)){
      const q=this._busXZ(b,x,true);
      const f=this._busXZ(b,x+b.len*.20,true),r=this._busXZ(b,x-(b.artic?1.5:b.len*.5),true);
      if(distanceAbove(f.x-r.x,f.z-r.z,.15))q.h=Math.atan2(f.x-r.x,f.z-r.z);
      q._gapSin=Math.sin(q.h);q._gapCos=Math.cos(q.h);
      bus.push(q);if(x>=finish)break;
    }
    let hit=false;body.len=a.len;body.wid=a.wid;
    for(let x=travel;!hit;x=Math.min(end,x+.52)){
      this._turnPos(t,x,body);
      for(const p of bus)if(bodyWithinGap(p,b.len,b.wid,body,.35,p._gapSin,p._gapCos)){hit=true;break;}
      if(x>=end)break;
    }
    bus.length=0;return hit;
  }
  _shortArcSeam(n,inEdge,idir,exit,edir){
    const nd=this.city.nodes[n];
    return nd?.edges.length===2&&!nd.signal&&!nd.grade&&inEdge&&!inEdge.busLane&&!exit.busLane&&
      bendAngle(inEdge,idir,exit,edir)>.66;
  }
  _shortArcHoldBus(b,L,e,d,lane){
    if(d<0||b.len<10||b.roadNode===L.node||!this._linkedExit(e,L.dirOut)||
      e.lanes<2||this.city.usableLength(e)>b.len*2+2||!this._shortArcSeam(L.node,this.city.edges[L.edge],L.dirIn,e,L.dirOut))return false;
    const occ=this.junctionOcc.get(L.node);if(!occ?.size)return false;
    for(const a of occ){
      if(a.type!=='car'||a.bike||a.mode!=='turn'||a.e?.id!==L.edge||a.dir!==L.dirIn||
          a.decision?.edge!==e||a.decision.dir!==L.dirOut||a.outLane===lane||!heightOverlap(b,a))continue;
      if(this._shortArcBodiesMeet(b,L,a))return true;
    }
    return false;
  }
  _shortArcHoldCar(a,distance){
    const d=a.decision;
    if(a.bike||a.lc||!d?.edge||distance<0||distance>Math.min(24,Math.max(11,a.v*a.v/3.2+5))||
        d.edge.lanes<2||!this._linkedExit(d.edge,d.dir)||this.city.usableLength(d.edge)>26||!this._shortArcSeam(d.node,a.e,a.dir,d.edge,d.dir))return false;
    const n=this.city.nodes[d.node],lane=this._outLane(a,d);
    const near=this.hash.query(n.x,n.z,this.city.nodeRadius(n)+25,this._shortArcNear??=[]);let hit=false;
    for(const o of near){
      const b=o.ref;
      if(o.kind!=='bus'||b._yard||b.len<10||b.state!=='drive'||!heightOverlap(a,b))continue;
      // Earlier yield only for a bus measurably moving and already close to
      // the line, not for a waiting bus, other signal phase or phantom plan.
      const approach=Math.min(6,b.v*.65+1.2);
      const closing=b.roadEdge===a.e.id&&b.roadDir===a.dir&&b.v>.95&&!b._waitingSignal&&
        b._nl?.node===d.node&&b._nl.d>=0&&b._nl.d<=approach&&distance>a.v*a.v/6+.24;
      if(b.roadNode!==d.node&&!(b._nl?.node===d.node&&b._nl.d<=0)&&!closing)continue;
      const L=b.geo.lines.find(x=>x.node===d.node&&x.edge===a.e.id&&x.dirIn===a.dir&&x.edgeOut===d.edge.id&&x.dirOut===d.dir&&
        x.s-b.len*.5-.4-(closing?approach:0)<=b.s&&x.sExit+b.len*.5+2>=b.s);
      if(!L)continue;
      const off=L.tt==='straight'?b.laneStep:L.tt==='left'&&L.offIn< -1?L.offOut:0;
      const bl=clamp(Math.round(d.edge.lanes-1+(off||0)/d.edge.laneWidth),0,d.edge.lanes-1);
      if(bl!==lane&&this._shortArcBodiesMeet(b,L,a)){hit=true;break;}
    }
    near.length=0;return hit;
  }

  /** Enter a tight receiving link only if the entire long bus can leave
   * the upstream turn with a normal forward gap. This is additional to
   * the standard lane-centre probe: the outer turn can temporarily sweep
   * another lane before settling. Never keep a bus already inside waiting
   * for a new slot. Geometry, not the next signal phase, controls the gate.
   */
  _busShortStorage(b,g,L,edge,d){
    if(d<0||!this._linkedExit(edge,L.dirOut)||this.city.usableLength(edge)>b.len*2+2||
      b.roadNode===L.node||!(L.sExit>L.s)||edge.lanes<2||this.city.nodes[L.node]?.roundaboutId)return false;
    const U=this.city.usableLength(edge),freeAt=L.sExit+b.len*.5+REAR_CLEARANCE;
    if(freeAt<=b.s||freeAt>L.sExit+U)return false;
    const loc=this._busXZ(b,L.sExit,true), near=this.hash.query(loc.x,loc.z,U+14,this._busStorageSeen??=[]);
    let blocked=false, actors=this._busStorageActors??=[];actors.length=0;
    for(const o of near){
      const r=o.ref;
      if(!r||r===b||r.bike||o.kind==='ped'||!heightOverlap(b,o)||o.speed>1.5)continue;
      const inQueue=r.mode==='lane'&&r.e===edge&&r.dir===L.dirOut&&r.s>=0;
      const atExit=r.mode==='turn'&&r.e===edge&&r.dir===L.dirOut&&r.jn!==L.node&&r.ts<Math.max(2,r.len*.5);
      const aheadBus=o.kind==='bus'&&r.roadEdge===edge.id&&r.roadDir===L.dirOut;
      if(inQueue||atExit||aheadBus)actors.push(o);
    }
    if(actors.length){
      // Include departure overhang and ordinary longitudinal buffer, not
      // extra lateral width that would pretend side-by-side lanes conflict.
      const buf=Math.min(3,Math.max(1.6,b.P?.s0??2.6));
      const begin=Math.max(b.s,L.s-b.len*.25),end=Math.min(g.loop?Infinity:g.length,freeAt+Math.min(buf,U*.2));
      for(let s=begin;!blocked;s=Math.min(end,s+.8)){
        const p=this._busXZ(b,s,true);
        const f=this._busXZ(b,s+b.len*.20,true),r=this._busXZ(b,s-(b.artic?1.5:b.len*.5),true);
        if(distanceAbove(f.x-r.x,f.z-r.z,.15))p.h=Math.atan2(f.x-r.x,f.z-r.z);
        const sn=Math.sin(p.h),cs=Math.cos(p.h);
        for(const o of actors) if(bodyWithinGap(p,b.len+2*buf,b.wid,o,.10,sn,cs)){blocked=true;break;}
        if(s>=end)break;
      }
    }
    actors.length=0;near.length=0;
    return blocked;
  }

  _parallelTurn(a,d) {
    const bus=a.kind==='bus', turn=bus?a._nl:a.decision, e=bus?this.city.edges[a.roadEdge]:a.e;
    if(!turn||!e||e.lanes<2||e.gradeSep||e.roundaboutRole||a.v<1||d<1||bus&&a.roadNode!=null)return Infinity;
    let cap=Infinity;
    for(const o of this.hash.query(a.x,a.z,42,this._turnPeers??=[])){
      const r=o.ref;
      if(!r||r===a||!heightOverlap(a,o)||Math.cos(o.h-a.h)<.96||o.speed<1)continue;
      if(bus ? (r.mode!=='lane'||r.e!==e||r.bike||r.decision?.node!==turn.node||r.decision.tt!==turn.tt)
             : (o.kind!=='bus'||r.roadEdge!==e.id||r._nl?.node!==turn.node||r._nl.tt!==turn.tt))continue;
      const x=o.x-a.x,z=o.z-a.z,h=a.h+(bus?a._yawOff||0:a.hOff||0);
      const along=x*Math.sin(h)+z*Math.cos(h),side=Math.abs(x*Math.cos(h)-z*Math.sin(h));
      if(side<e.laneWidth*.60||side>e.laneWidth*1.42)continue;
      // 同一对车用一致的先后判据。并排时公交先过，已明显领先的小车保持先行。
      if(bus ? along<=3 : along< -3)continue;
      const desired=.5*(o.len+a.len)+2.4+Math.min(4,o.speed*.6);
      const time=clamp((d-3)/Math.max(a.v,4),1.25,5);
      const dv=o.speed-a.v+(along-desired)/time;
      if(dv<1)cap=Math.min(cap,clamp(dv*1.55/time,-2.05,1));
    }
    return cap;
  }
  _busHookGuard(b, L, d) {
    const e=this.city.edges[L.edge];
    if (L.tt!=='straight' || b.roadEdge!==L.edge || !e||e.lanes<2||
        d<0||d>Math.min(42,Math.max(21,b.v*b.v/3.15+7))||
        e.gradeSep||e.ramp||e.roundaboutRole || !this.signals?.isSignalized?.(L.node))return null;
    const occ=this.junctionOcc.get(L.node);
    if(!occ?.size)return null;
    const targetLane=e.lanes-1+(b.laneOffset||0)/e.laneWidth;
    const car=this._hookProbeCar??={},poses=this._hookBusSweep??=[];
    poses.length=0;
    for(const a of occ){
      if(a.type!=='car'||a.bike||a.mode!=='turn'||a.e!==e||a.dir!==L.dirIn||
         a.decision?.tt!=='right'||!a.cum||!a.pts||a.lane>=targetLane-.5||
         !heightOverlap(b,a))continue;
      const end=a.cum[a.cum.length-1], top=Math.min(end+a.len*.3,a.ts+22);
      const start=L.s-b.len*.48;
      // Check marked trajectories with real whole-body dimensions. We only
      // let a bus wait BEFORE the line; a stationary vehicle already inside
      // is never ejected or permitted to cross a blocking solid rectangle.
      const endBus=Math.min(L.sExit+1,start+22+b.len*.25);
      const nC=Math.max(1,Math.ceil((top-a.ts)/.95)),nB=Math.max(1,Math.ceil((endBus-start)/1.35));
      for(let i=0;i<=nC;i++){
        this._turnPos(a,a.ts+(top-a.ts)*i/nC,car);
        for(let j=0;j<=nB;j++){
          const at=start+(endBus-start)*j/nB;
          const q=poses[j]??(poses[j]=this._busXZ(b,at,false));
          car.len=a.len;car.wid=a.wid;
          if(accessBodiesOverlap(q,b.len,b.wid,car,.22))return a;
        }
      }
    }
    return null;
  }

  _busRearClear(b) {
    const r = this.probe(b, b.x, b.z, b.h, 45, b.wid, b.len, 0, true);
    if (!r.obj || r.obj.kind === 'ped') return true;
    const ov = r.obj.speed || 0; if (ov < 1.5) return true;
    return !(r.gap < 6 + ov * 2.5);
  }
  /**
   * 公交进路口前是否要给横向/对向来车让行。
   * 绿灯时横向车有红灯，不用管（以前只要路口附近有横向的车在动——包括正在减速停红灯的——公交就降到 3 m/s，一个绿灯经常过不去）；
   * 绿灯左转仍要让对向直行。无灯路口只让“会比我先到、或已经刹不住”的车，低等级道路上还能停住的车由它让公交。
   */
  _busCrossConflict(b, g, L, dLine, green = false) {
    const node = this.city.nodes[L.node];
    if (!node) return false;
    if(this._flowBend(L))return false;
    const leftTurn = L.tt === 'left' || L.tt === 'uturn';
    if (green && !leftTurn) return false;
    const nodeR = this.city.nodeRadius(node);
    const myRank = roadRank(this.city.edges[L.edge].cls), tMe = Math.max(0, dLine) / Math.max(b.v, 3);
    const list = this.hash.query(node.x, node.z, nodeR + 26, this._tmp, true);
    for (const o of list) {
      if (!heightOverlap(b, o)) continue;
      const sp = o.speed || 0;
      if (o.ref === b || o.kind === 'ped' || sp < 1.2) continue;
      const ch = Math.cos(o.h - b.h);
      const cross = Math.abs(ch) < 0.6;
      const oncoming = leftTurn && ch < -0.6;
      if (!oncoming && (!cross || green)) continue;
      const dx = o.x - node.x, dz = o.z - node.z, dist = Math.hypot(dx, dz);
      if (dist > nodeR + 22) continue;
      const vx = Math.sin(o.h), vz = Math.cos(o.h);
      if (vx * -dx + vz * -dz <= 0.5) continue;                 // 正在离开路口
      const r = o.ref, toLine = dist - nodeR;                    // 对方离进路口还有多远
      if (!green && b._busApproach?.granted && yieldingToBus(this, b, L, r)) continue;
      // 只排除完整包络互不相交的对向右转；直行、未知意图、同道合流和变道都照常让。
      if (green && oncoming && r?.decision?.tt === 'right' && r.e && r.decision.edge &&
          (r.mode === 'lane' || (r.mode === 'turn' && r.jn === L.node)) && r.lane === this.maxLane(r.e, r) &&
          independentRightTurn(this.city, b, L, r, r.mode === 'turn' ? r.outLane : this._outLane(r, r.decision))) continue;
      if (L.tt==='right' && separateRight(this,b,r,L.node)) continue;
      if (r && r.mode === 'lane' && toLine > 0) {
        if (oncoming && r.decision && r.decision.tt === 'left') continue;                         // 对向也是左转：互不相交
        const canStop = toLine > (sp * sp) / 5 + 1;
        if (!oncoming && canStop && r.e && roadRank(r.e.cls) < myRank) continue;                        // 支路来车能停住：它让公交
        if (canStop && toLine / sp > tMe + 4) continue;                                             // 明显比我晚到
      }
      return true;
    }
    return false;
  }
  /**
   * 公交横向位置规划：b.laneOffset 是相对线路几何（最外侧车道中心）的横向偏移，负 = 向左。
   * 左转/掉头前提前并到最内侧车道，在路口里沿内侧弧线转到出口路的内侧车道，之后回到外侧车道；进站前一定回到外侧。
   * 每次只并一条车道，先检查前后间隙；没有空当时预留并线距离，直行路口内保持车道。
   * 返回 { goal, must }；goal === null 表示没有规划（交给 _rideBusLane 的超车逻辑）。
   */
  /**
   * 公交在线路里程 s 处的车道中心位置（含横向偏移；在“从内侧车道左转”的路口里走内侧转弯曲线）。
   * predict=true 用于轨迹占用/让行预判：路口前按并线目标车道、出路口后按出口车道算。
   */
  _busXZ(b, s, predict = false, out, planar = false) {
    const g = b.geo, jc = b._jc;
    let off = b.laneOffset || 0;
    if (jc) {
      const L = jc.L, span = Math.max(1, L.sExit - L.s);
      // 车心已跨圈，后轴仍在原内侧弧线上。不要把车尾提前切回外侧路线。
      if (g.loop && L.closing && b.s < b.len && s < 0) s += g.length;
      const kb = g.loop && L.closing && b.s < b.len ? 1 : clamp((b.s - L.s) / span, 0, 1), res = predict ? 0 : off - (jc.offStart + (jc.offEnd - jc.offStart) * kb);
      if (s > L.s && s < L.sExit) {
        const q = polyAt(jc.pts, jc.cum, ((s - L.s) / span) * jc.len, 0, out, planar);
        if (res) { q.x -= Math.cos(q.h) * res; q.z += Math.sin(q.h) * res; }
        return q;
      }
      if (predict) off = s >= L.sExit ? jc.offEnd : (b.s > L.s ? jc.offStart : b.laneStep || 0);
      else if (b.s > L.s && b.s < L.sExit) off = (s <= L.s ? jc.offStart : jc.offEnd) + res;
    } else if (predict) off = b.laneStep || 0;
    if(predict&&b._meetOffset&&(!jc||s<=jc.L.s))off+=b._meetOffset;
    const p = polyAt(g.pts, g.cum, s, b.pi || 0, out, planar);
    if (off) {
      // 闭合弧线的端点由真实车道法向定义。平滑后的车身切线不能用来横移端点。
      let h = p.h;
      if (jc?.L.closing) {
        const L = jc.L, after = s >= L.sExit || (g.loop && b.s < b.len);
        const e = this.city.edges[after ? L.edgeOut : L.edge], dir = after ? L.dirOut : L.dirIn;
        if (g.pts[p.i].edge === e.id || s === L.sExit) h = Math.atan2(e.dir.x * dir, e.dir.z * dir);
      }
      p.x -= Math.cos(h) * off; p.z += Math.sin(h) * off;
    }
    return p;
  }
  /** 公交在路口 L 左转/掉头时用的内侧转弯曲线（按进路口时所在车道取）；还在最外侧车道则返回 null（沿线路原曲线转） */
  _busJC(b, L, frozen) {
    const c = b._jc;
    if (c && c.L === L && ((frozen && c.frozen) || (!frozen && c.step === b.laneStep))) return c;
    const eIn = this.city.edges[L.edge], eOut = this.city.edges[L.edgeOut];
    if (!eIn || !eOut) return (b._jc = null);
    const laneIn = clamp(Math.round(eIn.lanes - 1 + (frozen ? b.laneOffset : b.laneStep || 0) / eIn.laneWidth), 0, eIn.lanes - 1);
    if (laneIn >= eIn.lanes - 1) return (b._jc = null);
    const laneOut = L.tt === 'uturn' ? eOut.lanes - 1 : Math.min(laneIn, eOut.lanes - 1);
    const pts = this.city.turnCurve(L.node, eIn, L.dirIn, laneIn, eOut, L.dirOut, laneOut);
    if (!pts || pts.length < 2) return (b._jc = null);
    const cum = polyLen(pts);
    return (b._jc = { L, step: b.laneStep, frozen: !!frozen, pts, cum, len: cum[cum.length - 1], offStart: -(eIn.lanes - 1 - laneIn) * eIn.laneWidth, offEnd: -(eOut.lanes - 1 - laneOut) * eOut.laneWidth });
  }
  _firstBusLine(b, g) {
    const back = b.s - b.len * .5;
    let i = b._lineGeo === g ? b._lineIndex : 0;
    if (i && g.lines[i - 1].sExit > back) i = 0;
    while (i < g.lines.length && g.lines[i].sExit <= back) i++;
    b._lineGeo = g; b._lineIndex = i;
    return i;
  }
  // 同断面无信号二臂弯道没有横向入口，仍可能有掉头、横道和真实占道。
  _flowBend(L){
    if(!L||!['left','right'].includes(L.tt)||L.edge===L.edgeOut)return false;
    const n=this.city.nodes[L.node],e=this.city.edges[L.edge];
    return !!(e&&n?.edges?.length===2&&!n.signal&&!n.roundaboutId&&!n.grade&&
      !this.signals?.nodes?.has(L.node)&&this._approach(e,L.dirIn)?.continuation===L.edgeOut);
  }
  // 横道表以外的弯中横穿也要提前让行。路径从车头开始，每 2 米一个点。
  // 检查行人短时线段到路径的最近距离，停车点再预留半个采样间隔。
  _bendCrossGap(b, L, path, horizon) {
    if (!L || b.s + b.len * .5 < L.s || b.s >= L.sExit || !this._flowBend(L)) return Infinity;
    let best = Infinity;
    const limit = Math.min(horizon, L.sExit - b.s);
    for (const o of this.hash.query(b.x, b.z, limit + b.len * .5 + 12, this._tmp)) {
      if (o.kind !== 'ped' || o.ref?.mode !== 'cross' || !heightOverlap(b, o)) continue;
      const vx = o.speed * Math.sin(o.h), vz = o.speed * Math.cos(o.h);
      const vv = vx * vx + vz * vz, radius = b.wid * .5 + Math.hypot(o.len, o.wid) * .5 + .8;
      for (let i = 0; i < path.length && path[i+2] <= limit; i += 5) {
        const dx = path[i] - o.x, dz = path[i+1] - o.z;
        const t = vv > .001 ? clamp((dx * vx + dz * vz) / vv, 0, 2.5) : 0;
        if (distanceAtMost(dx-t*vx,dz-t*vz,radius)) {
          best = Math.min(best, Math.max(0, path[i+2] - 1));
          break;
        }
      }
    }
    return best;
  }
  // 无横向入口的连续弯里，车头切线可能指向出口人行道。
  // 仅接受沿出口人行道行走的普通行人。等候、过街、玩家和骑行者均走原逻辑。
  _clearBendWalk(b, o, L) {
    const p = o.ref, e = p?.e;
    if (p?.mode !== 'walk' || p.directed || !e || e.id !== L.edgeOut || Math.abs(p.du) !== 1 ||
        b.artic || b._jc || b._roadSeam || b.laneOffset || b.laneStep || b._latV || b._yawOff ||
        b._meetOffset || b.s < L.s || b.s >= L.sExit || !this._flowBend(L)) return false;
    // 朝下游走且接近下一处路口时，保留原有反应，防止即将转入横道。
    if (p.du === L.dirOut) {
      const left = p.du > 0 ? e.length - p.u : p.u;
      if (!(left > this.city.nodeRadius(p.du > 0 ? e.b : e.a) + 12)) return false;
    }
    const A = this.city.nodes[e.a], nx = -e.dir.z, nz = e.dir.x;
    const side = (o.x - A.x) * nx + (o.z - A.z) * nz;
    if (!(Math.abs(side) > this.city.edgeHalfWidth(e) + .5 &&
          Math.abs(Math.sin(p.h) * nx + Math.cos(p.h) * nz) < .02)) return false;

    // 用 _placeBus 同一条前后弦，整车投影须始终在行人行走直线的同一侧。
    // 检查至车尾离开弯道。行人外接圆、原横向容差和采样余量一并扣除。
    const g = b.geo, half = b.len * .5, end = L.sExit + half;
    if (end - b.s > 48 || this.city.usableLength(e) < b.len || (!g.loop && end + b.len * .2 > g.length)) return false;
    const margin = Math.hypot(o.len, o.wid) * .5 + .9 + .15 + 1;
    for (let s = b.s; ; s = Math.min(s + .5, end)) {
      const c = polyAt(g.pts, g.cum, s, b.pi || 0);
      const r = polyAt(g.pts, g.cum, s - half, Math.max(0, c.i - 3));
      const f = polyAt(g.pts, g.cum, s + b.len * .2, c.i);
      const dx = f.x - r.x, dz = f.z - r.z, chord = Math.hypot(dx, dz);
      if (!(chord > b.len * .5)) return false;
      const support = (half * Math.abs(dx * nx + dz * nz) + b.wid * .5 * Math.abs(dx * nz - dz * nx)) / chord;
      const distance = ((o.x - c.x) * nx + (o.z - c.z) * nz) * Math.sign(side);
      if (!(distance > support + margin)) return false;
      if (s === end) return true;
    }
  }
  _bendGoal(b,L,after,d){
    const e=this.city.edges[L.edge],out=this.city.edges[L.edgeOut],last=e.lanes-1;
    const current=clamp(last+Math.round((b.laneStep||0)/e.laneWidth),0,last);
    const old=b._bendChoice;
    if(old?.line===L && (d<Math.max(22,b.v*3.4)||this.time-old.at<1.2))return old.goal;
    if(d<Math.max(22,b.v*3.4))return (current-last)*e.laneWidth;
    const U=this.city.usableLength(out),short=after&&after.edge===L.edgeOut&&U<85;
    let best=Infinity,choice=current;
    const costs=[];
    for(let i=0;i<=last;i++){
      const p=this.city.laneCenter(out,L.dirOut,i,0);
      const dx=out.dir.x*L.dirOut,dz=out.dir.z*L.dirOut;
      let delay=0;
      for(const o of this.hash.query(p.x,p.z,Math.min(U,75)+12,this._bendTraffic??=[])){
        const r=o.ref;
        if(!r||r===b||r.bike||o.kind==='ped'||!heightOverlap(p,o)||Math.cos(o.h-p.h)<.85)continue;
        const x=o.x-p.x,z=o.z-p.z,along=dx*x+dz*z;
        if(along<0||along>Math.min(75,U)||Math.abs(z*dx-x*dz)>out.laneWidth*.53)continue;
        delay+=Math.max(0,1-(o.speed||0)/6)*(3+(o.len||4)*.45);
      }
      const turns=short?this._approach(out,L.dirOut)?.lanes?.[i]?.turns:null;
      const nextPenalty=short&&turns&&!turns.includes(after.tt)?16:0;
      const bias=short&&after.tt==='right'?(last-i)*6:short&&after.tt==='left'?i*6:0;
      const cost=delay+nextPenalty+bias+Math.abs(i-current)*2+(i===old?.lane&&old.line===L?-3:0);
      costs.push(Math.round(delay*10)/10);
      if(cost<best){best=cost;choice=i;}
    }
    const goal=(choice-last)*e.laneWidth;
    b._bendChoice={line:L,at:this.time,lane:choice,goal,costs};
    return goal;
  }
  _busLanePlan(b, g, dStop, serve, first = this._firstBusLine(b, g)) {
    if (g.loop && b._jc?.L.closing && b._jc.frozen && b.s < b.len * .5)
      return { goal: b._jc.offEnd, must: true, inJ: true };
    const front = b.s + b.len * 0.5;
    let cur = null, next = null, index = first;
    for (; index < g.lines.length; index++) {
      const L = g.lines[index];
      if (L.sExit <= b.s - b.len * 0.5) { if (b.s - L.sExit < 260) cur = L; continue; }
      if (L.s <= front) { cur = L; continue; }
      next = L; break;
    }
    const lefty = (L) => L && (L.tt === 'left' || L.tt === 'uturn') && L.offIn < -1;
    // 路口内：沿内侧弧线
    if (cur && front >= cur.s && b.s - b.len * 0.5 < cur.sExit) {
      // 没来得及回到外侧就到了右转路口：边转边收回外侧；直行则保持当前车道过路口
      if(this._flowBend(cur)&&b.laneOffset>-.5){b._jc=null;return {goal:0,must:true,inJ:true};}
      if (!lefty(cur)&&!this._flowBend(cur)) { b._jc = null; return cur.tt === 'right' ? { goal: 0, must: true, inJ: true } : { goal: 0, must: false, inJ: true, hold: true }; }
      const jc = this._busJC(b, cur, true);                     // 进路口时实际在哪条车道就从哪条车道转
      if (!jc) return { goal: 0, must: true, inJ: true };       // 没并过去：沿最外侧车道转（老行为）
      const k = clamp((b.s - cur.s) / Math.max(1, cur.sExit - cur.s), 0, 1);
      return { goal: jc.offStart + (jc.offEnd - jc.offStart) * k, must: true, inJ: true };
    }
    const stopSoon = serve && dStop < 85 && dStop >= -12 && (!next || b.s + dStop < next.s);
    // 连续直行口后立刻左转时，最后一段可能只有几十米。沿同断面提前逐道并线；
    // 不跨越待停靠站、匝道、环岛、车道增减或非直行路口，不提前套用下一处的转弯曲线。
    if (next?.tt === 'straight' && next.offIn < -1 && !stopSoon) {
      for (let i = index; i + 1 < g.lines.length; i++) {
        const via = g.lines[i], turn = g.lines[i + 1], d = turn.s - front;
        if (via.tt !== 'straight' || d > 360 || (serve && b.s + dStop < turn.s)) break;
        const from = this.city.edges[via.edge], to = this.city.edges[via.edgeOut];
        if (!from || !to || from.lanes !== to.lanes || from.laneWidth !== to.laneWidth ||
            via.edgeOut !== turn.edge || from.ramp || to.ramp || turn.offIn !== next.offIn) break;
        if(this._flowBend(turn)){
          const goal=this._bendGoal(b,turn,g.lines[i+2],d);
          b._jc=null;
          return {goal,must:true,d,back:goal>b.laneOffset+.3,tt:turn.tt};
        }
        if (!lefty(turn)) continue;
        if (turn.s - via.sExit < 70 + (to.lanes - 1) * 45) {
          b._jc = null;
          // A 12 m bus cannot cross into an occupied lane on a 15 m link.
          // For genuinely short same-width links, line up before the upstream
          // junction. Do not feed a bus into the pinch point first.
          // Two-lane approaches need a full bus length plus the longitudinal
          // run for the lane change. Stage upstream only if through movement
          // is legal there. Do not force a stop before a served platform.
          const gap=turn.s-via.sExit, lane=Math.round(from.lanes-1+turn.offIn/from.laneWidth);
          const upstream=to.lanes>=2 && gap<b.len+Math.abs(turn.offIn)/.30+2 &&
            via.s-front>0 && this._approach(from,via.dirIn)?.lanes?.[lane]?.turns.includes('straight');
          const shortLink = upstream || (to.lanes>=4 && turn.offIn <= -2*to.laneWidth && gap < Math.max(22, b.len + to.laneWidth*2));
          return { goal: turn.offIn, must: true, d: shortLink?via.s-front:d,
            needLane: true, tt: turn.tt, prepareShortLink: shortLink };
        }
        break;
      }
    }
    if(!stopSoon&&next&&next.s-front<175&&this._flowBend(next)){
      const d=next.s-front,goal=this._bendGoal(b,next,g.lines[index+1],d);
      if(d<70)this._busJC(b,next,false);else b._jc=null;
      return {goal,d,must:true,back:goal>b.laneOffset+.3,tt:next.tt};
    }
    if (lefty(next) && !stopSoon) {
      const d = next.s - front, lanes = Math.round(-next.offIn / 3.3);
      // 下一站在这个路口之前：先停站，出站后再并
      if (!stopSoon && d < clamp(70 + 45 * lanes + b.v * 5, 110, 240)) { if (d < 70) this._busJC(b, next, false); else b._jc = null; return { goal: next.offIn, must: true, d, needLane: true, tt: next.tt, directTurnEdge: next.edge }; }
    }
    // 刚左转完，在内侧车道：下一个路口还是左转且中间不停站就留在内侧，否则回外侧
    // 必须回到中心且横速归零后再交还自由变道，不能剩半米就带着偏航继续直行。
    if (b.laneOffset || b._latV || b.laneStep) {
      if (lefty(next) && !(serve && dStop > 0 && b.s + dStop < next.s) && next.s - front < 320) { if (next.s - front < 70) this._busJC(b, next, false); else b._jc = null; return { goal: next.offIn, must: true, d: next.s - front }; }
      b._jc = null;
      return { goal: 0, must: stopSoon || (!!next && next.tt === 'right' && next.s - front < 130), back: true };
    }
    b._jc = null;
    return { goal: null, must: false };
  }
  _busLaneMove(b, plan, lead, dt, g) {
    const p = g.pts[b.pi], e = p && this.city.edges[p.edge], lw = e ? e.laneWidth : 3.5;
    if (plan.inJ) {
      if (!plan.hold) {
        // 路口内横向调整必须跟车速挂钩，停住时不原地平移；用 stepLateral 保证加速度连续不抽搐
        const maxRate = b.v < 0.2 ? 0 : Math.min(2.2, Math.max(0.35, 0.45 * b.v));
        const res = stepLateral(b.laneOffset, plan.goal, b._latV || 0, dt, { maxRate, maxAccel: 2.0 });
        b.laneOffset = res.offset; b._latV = res.velocity; b.laneStep = b.laneOffset;
      } else { b._latV = 0; }
    } else {
      // 出口路比进口路窄/宽：把内侧车道的偏移夹到本路段范围内
      const minOff = e && !e.roundaboutRole && !e.gradeSep ? -(e.lanes - 1) * lw : 0;
      const goal = clamp(plan.goal, minOff, 0), h = b.h + (b._yawOff || 0);
      if (b.laneStep < minOff) b.laneStep = minOff;
      if (!goal && Math.abs(b.laneOffset) < .3 && Math.abs(b.laneStep) < .3) b.laneStep = 0;
      const settled = Math.abs(b.laneOffset - b.laneStep) < 0.06;
      // 必须并线时停车也可寻找空当；实际横移仍受 getLateralRate 限制，车停则不横移。
      if (settled && Math.abs(goal - b.laneOffset) > 0.3 && (b.v > 0.8 || plan.needLane || plan.back&&plan.must)) {
        const sgn = Math.sign(goal - b.laneOffset), step = Math.abs(goal - b.laneOffset) <= lw * 1.25 ? goal - b.laneOffset : sgn * lw;
        const tf = this.probe(b, b.x, b.z, h, 45, b.wid, b.len, step);
        const tb = this.probe(b, b.x, b.z, h, 45, b.wid, b.len, step, true);
        const frontClear = tf.gap > Math.max(6, b.v * 0.8 + Math.max(0, b.v - tf.v) * 2.5);
        const lane=Math.round((e?.lanes??1)-1+(b.laneOffset+step)/lw);
        const mirror=mirrorWindow(b,this.time,lane,tf,tb,1.9);
        const projected=(mirror.predFront===null||mirror.predFront>2.6)&&(mirror.predRear===null||mirror.predRear>2.6);
        const safe = projected && frontClear && (!tb.obj || tb.obj.kind === 'ped' || tb.gap > 5 + Math.max(0, tb.v - b.v) * 3.5);
        // Travelling level with the next-lane leader can consume the last useful
        // stretch of road. If that lane actually has a usable gap behind the
        // leader, ease off in our OWN lane. Never grant a lateral movement:
        // the usual front and rear probes still have to accept it independently.
        if (!frontClear && plan.needLane && plan.tt==='left' && !plan.prepareShortLink &&
            e?.id===b.roadEdge && e.lanes===2 && !e.gradeSep && !e.ramp && !e.roundaboutRole &&
            plan.directTurnEdge===e.id && b._nl?.edge===e.id && !this.signals?.isSignalized?.(b._nl.node) &&
            b.laneOffset>-.15 && step<-.8*lw && plan.d>Math.max(36, b.v*3.3) && plan.d<205 &&
            tf.obj?.ref?.e===e && !tf.obj.ref.bike && !tf.obj.ref.lc && tf.obj.ref.mode==='lane' &&
            Math.cos(tf.obj.h-h)>.99 && tf.v>5 && b.v>5 && Math.abs(tf.v-b.v)<3.4 &&
            tf.gap>-(b.len+tf.obj.len)*.5 && tf.gap<Math.max(6,b.v*.8) &&
            (!tb.obj || tb.gap>16+Math.max(0,tb.v-b.v)*5) && !b._waitingSignal){
          const ownRear=this.probe(b,b.x,b.z,h,24,b.wid,b.len,0,true);
          if(!ownRear.obj || ownRear.gap>4+Math.max(0,ownRear.v-b.v)*3)
            plan.slotCoast=clamp((tf.v-b.v-(Math.max(6,b.v*.8)+1-tf.gap)/2.8)*.68,-1.05,0);
        }
        if (frontClear) b._mergeStep = b.laneOffset + step;
        const mark=b._routeSignal;
        const same=mark && mark.road===e?.id && mark.lane===lane && this.time-mark.at<.3;
        const age=same?mark.age+dt:0;
        const signal=mark??(b._routeSignal={});
        signal.road=e?.id;signal.lane=lane;signal.at=this.time;signal.age=age;
        // In open approach space warn before moving. Near a short connector
        // keep the existing checked recovery and finite-storage guards authoritative.
        const alertTime=plan.d>Math.max(70,6*b.v+b.len)&&!plan.prepareShortLink ? (b.driver?.signalTime??1) : plan.back?.68:.35;
        if(step<0)b.blinkL=true; else b.blinkR=true;
        if (safe && age>=alertTime) {
          // A deliberately yielded gap is short-lived. Use the existing
          // short-weave envelope for the first checked step out of a queue.
          if (plan.needLane && plan.tt==='left' && b._turnGapStep!=null &&
              b._lcWait>=3 && b.v<.6 && e?.lanes>=3 && !e.ramp &&
              !e.gradeSep && !e.roundaboutRole && !plan.prepareShortLink &&
              goal<b.laneOffset+step-.5 && step<0) {
            b._queueMerge={edge:e.id,step:b.laneOffset+step};
          }
          b.laneStep = b.laneOffset + step; b._lcWait = 0;
          gapDecision(mirror,plan.back?'return':'commit','clear');
        } else if(safe) gapDecision(mirror,'wait','signal-preview');
        else { b._lcWait = (b._lcWait || 0) + dt;
          gapDecision(mirror,'wait',!frontClear?'front-gap':!projected?(mirror.predFront!==null&&mirror.predFront<=2.6?'front-closing':'rear-closing'):'rear-gap');
        }
      } else if (!settled) {
        // 用道路轴线及“目标中心减当前位置”测邻道。车头已偏转时直接按车头去测，
        // 近处会把自己原车道的队尾误判为目标车道障碍，触发来回摆动。
        const off = b.laneStep - b.laneOffset;
        const sf = this.probe(b, b.x, b.z, h, 15, b.wid, b.len, off);
        const sb = this.probe(b, b.x, b.z, h, 14, b.wid, b.len, off, true);
        if (sf.gap < 2 || sb.gap < 2) {
          b._lcWait = (b._lcWait || 0) + dt;
          b._latV = 0;
          if (Math.abs(off) > lw * .6) b.laneStep = Math.round(b.laneOffset / lw) * lw;
          return;
        }
        // Only a short, checked return to a marked lane after an interrupted
        // mandatory left move can use recovery roll; a new lane change cannot.
        if (plan.needLane && b._lcWait > 0 && e?.id === b.roadEdge &&
            !e.roundaboutRole && !e.gradeSep && !e.ramp && off > .06 && off < lw * .36 &&
            Math.abs(b.laneStep - Math.round(b.laneStep/lw)*lw) < .02) plan.recenterRoll = off;
      }
      let maxRate = b.v < .2 ? 0 : getLateralRate(b.v, lw, b.driver?.laneTime ?? 2.6);
      // 站台紧靠多车道左转口：低速斜向驶出，在每一道重新确认间隙。停住时横移仍为零。
      // 短接续路段逐道左并，下一道仍需重新观察。给本次并入留半车身的裕量，
      // 通过提前减速实现，不在最后一步越过停车线，不放宽任一前后车间隙。
      if (plan.needLane && b.laneStep > plan.goal + 1 && b.laneStep < -.5 &&
          e && e.lanes >= 4 && plan.goal < -2.5 * lw && !e.ramp && !e.gradeSep && !e.roundaboutRole &&
          this.city.usableLength(e) < 32 + (e.lanes - 1) * 20 && plan.d < (b.laneStep - plan.goal + lw) / .3 + 5) {
        plan.shortWeave = true;
      }
      // 离站后若按通常的短距斜率仍没有逐道打灯、回正和停车的余量，
      // 按离站点到入口的可用距离锁定慢速档，不能随最后几米的误差反复切档。
      const departed = b._departure;
      if (plan.prepareShortLink && departed && b.s >= departed.s &&
          plan.d + (b.s - departed.s) < Math.abs(goal) / .58 + 5) plan.tightDeparture = true;
      const berthReturn = plan.back && plan.must && b._berth && !b._berth.hold &&
        b.laneStep > b.laneOffset && b._berth.d < b._berth.offset / .3 + 9;
      // Only the already checked step can move. Keep the normal rate and
      // acceleration ceilings and do not spend lateral distance at rest.
      if (b.v >= .2 && (berthReturn || plan.needLane && (plan.shortWeave || plan.d < (b.laneOffset - plan.goal) / .3 + 4))) {
        const slope = berthReturn ? .68 : plan.tightDeparture ? .70 : .58;
        maxRate = Math.max(maxRate, Math.min(1.4, slope * b.v));
      }
      if(b._queueMerge && b._queueMerge.step===b.laneStep && b.v>=.2)
        maxRate=Math.max(maxRate,Math.min(1.4,.52*b.v));
      const adjust=goal===b.laneStep?this._meetingSpace(b,e):0;
      b._centering=!!adjust||!!((b._meetOffset||b._centering)&&goal===b.laneStep&&Math.abs(b.laneOffset-goal)>.01);
      b._meetOffset=adjust;
      if(b._centering)maxRate=Math.min(maxRate,Math.max(.28,Math.abs(b._latV||0)-2*dt));
      else maxRate=medianRate(b,e,b.laneOffset,b.laneStep,b._latV||0,dt,maxRate);
      const res = stepLateral(b.laneOffset, b.laneStep+adjust, b._latV || 0, dt, { maxRate, maxAccel: b._centering?.56:2.0 });
      b.laneOffset = res.offset; b._latV = res.velocity;
      if (b.v >= .2 && Math.abs(b.laneOffset) < .03 && b.laneStep === 0 && Math.abs(b._latV) < .05) { b.laneOffset = 0; b._latV = 0; }
    }
    b.laneTarget = 0;
    if (!b._centering && Math.abs(b._latV) > 0.05) { if (b._latV < 0) b.blinkL = true; else b.blinkR = true; }
    else if (plan.must && !plan.inJ && plan.goal < b.laneOffset - 0.3) b.blinkL = true;
    else if (plan.back && b.laneOffset < -0.3) b.blinkR = true;
  }
  // 右/左车道净距都按当前道路方向测量，含与本车并排的车辆。变道时不能再把绝对偏移加一次。
  _passGap(b, target, committed = false) {
    const h = b.h + (b._yawOff || 0), off = target - b.laneOffset;
    const f = this.probe(b, b.x, b.z, h, 58, b.wid, b.len, off);
    const r = this.probe(b, b.x, b.z, h, 54, b.wid, b.len, off, true);
    const head = b.driver.headway, closing = Math.max(0, b.v - f.v);
    const front = committed ? 3 + closing * 1.4 : Math.max(7, b.v * (head + .35) + closing * 2.4);
    const rear = committed ? 3 + Math.max(0, r.v - b.v) * 1.4 : Math.max(8, r.v * head + Math.max(0, r.v - b.v) * 2.6);
    const e=this.city.edges[b.roadEdge], lane=e?Math.round(e.lanes-1+target/e.laneWidth):null;
    const m=mirrorWindow(b,this.time,lane,f,r,committed?1.2:2.35);
    if(f.gap<=front||r.gap<=rear)return gapDecision(m,'wait',f.gap<=front?'front-gap':'rear-gap');
    if(m.predFront!==null&&m.predFront<2.8)return gapDecision(m,'wait','front-closing');
    if(m.predRear!==null&&m.predRear<2.8)return gapDecision(m,'wait','rear-closing');
    return gapDecision(m,committed?(target===0?'return':'commit'):'evaluate','clear',true);
  }

  // 打灯观察→向左并线→保持超车道→确认车尾已过→打灯回位。不以倒计时命令半途掉头。
  _rideBusLane(b, lead, dt, g, ctx, nextLine, stop, v0) {
    const D = b.driver;
    b.laneCooldown = Math.max(0, b.laneCooldown - dt);
    b._passHold = false;
    let m = b._pass;
    if (!m) {
      if (!lead.obj || lead.obj.kind === 'ped' || b.laneCooldown > 0 || stop || b.line?.trolley || b.v < 1 && !((b._stationary||0)>3&&lead.v<.4&&lead.gap>b.P.s0+6)) return;
      const e = this.city.edges[b.roadEdge];
      if (!e || e.lanes < 2 || e.ramp || e.gradeSep || e.roundaboutRole) return;
      const bike = lead.obj.kind === 'bike', lane = D.lane;
      const gain = v0 - lead.v, trigger = 23 + lane * 25 + b.v * .72;
      if (lead.gap > trigger || gain < (bike ? .9 : 3.4 - lane * 1.95) ||
          (b.v - lead.v < .45 && b.v>=1 && (lane < .37 || lead.gap > b.v * 2 + 9))) return;
      // 确保路口/站点前有足够距离回位，不在队尾、无净收益的慢行车流里横跳。
      const station = upcomingBusSlot(b);
      const future=g.lines?.[this._firstBusLine(b,g)];
      const clear = Math.min(station ? station.s - b.s : Infinity, nextLine?.d ?? (future?future.s-b.s-b.len*.5:Infinity));
      const passingTime = (lead.gap + b.len + lead.obj.len + 9) / Math.max(1, gain);
      const need = Math.max(72, (passingTime + D.laneTime + D.signalTime) * Math.min(v0, b.v + 2) + 14);
      if (clear < need) return;
      if (!this._passGap(b, -e.laneWidth)) { b.laneCooldown = .85 - .51 * lane; return; }
      m = b._pass = { phase:'signal', t:0, left:-e.laneWidth, rest:lead.gap + b.len + lead.obj.len, v:lead.v, leader:lead.obj.ref };
      // A stationary leader can leave just enough runway to clear its rear,
      // but not at the normal 0.3 m/m lane slope. Allocate a low-speed steering
      // envelope from true widths and remaining distance. Keep normal following,
      // door/stop guards and target-lane mirrors; never create forward movement.
      if(!bike&&lead.v<.45&&b.v<2.25){
        const side=(b.wid+lead.obj.wid)*.5+.55;
        const run=lead.gap-b.P.s0-b.v*D.signalTime-.4;
        if(run<=0||side/run>.49){
          // Starting this pass would leave a stationary bus straddling two lanes.
          b._pass=null; b.laneCooldown=2;
          if(b._laneMirror)gapDecision(b._laneMirror,'wait','insufficient-pass-run');
          return;
        }
        m.crawlSlope=clamp(side/run,.3,.49);
      }
      this._honk(b, ctx, bike ? 'bike' : 'overtake', false);
    }
    m.t += dt;
    const oldRest=m.rest;
    m.rest=observedPassRest(b,m,dt);
    // If the observed vehicle pulls away, staying in the passing lane forever
    // gains nothing. Return BEHIND it only after a sustained loss and a fresh gap.
    m.losing=m.rest>oldRest+.2*dt ? (m.losing||0)+dt : 0;
    if (m.phase === 'signal') {
      b.blinkL = true;
      if (m.t < D.signalTime) return;
      if (stop || !lead.obj || !this._passGap(b, m.left)) {
        b._pass = null; b.laneCooldown = 1.3; b.blinkL = false; return;
      }
      m.phase = 'out'; m.t = 0;
    }
    if (m.phase === 'passing') {
      if (m.t < .7) return;
      // 净距检查是最终依据；相对位移只用来防止超车刚开始就冲回仍然很慢的前车后方。
      const fallingBehind=m.losing>1.6 && m.rest>b.len+(m.leader?.len||4.7)+Math.max(9,b.v*.9);
      if (m.rest > -6 && !fallingBehind && !stop && (!nextLine || nextLine.d > 94)) return;
      if (!this._passGap(b, 0)) return;
      m.phase = 'returnSignal'; m.t = 0;
    }
    if (m.phase === 'returnSignal') {
      b.blinkR = true;
      if (m.t < D.signalTime) return;
      if (!this._passGap(b, 0)) { m.phase = 'passing'; m.t = 0; return; }
      m.phase = 'return'; m.t = 0;
    }
    let target = m.phase === 'out' ? m.left : 0;
    if (!this._passGap(b, target, true)) {
      // 真实冲突才允许放弃；已经跨过一半时先稳定车身并减速，不盲目甩回另一个车道。
      if (m.phase === 'out' && Math.abs(b.laneOffset) < .45 * -m.left && this._passGap(b, 0, true)) {
        m.phase = 'abort'; target = 0;
      } else {
        b._latV = 0; b._passHold = true;
        if (target < b.laneOffset) b.blinkL = true; else b.blinkR = true;
        return;
      }
    }
    b.laneStep = b.laneTarget = target;
    let maxRate = b.v < .2 ? 0 : getLateralRate(b.v, -m.left, D.laneTime);
    if(m.crawlSlope&&m.phase==='out'&&b.v>=.2)
      maxRate=Math.max(maxRate,Math.min(-m.left/D.laneTime,m.crawlSlope*b.v));
    const res = stepLateral(b.laneOffset, target, b._latV || 0, dt, { maxRate, maxAccel: m.crawlSlope ? .55 : 1.9 });
    b.laneOffset = res.offset; b._latV = res.velocity;
    if (target < 0) b.blinkL = true; else b.blinkR = true;
    if (Math.abs(b.laneOffset - target) > .025 || Math.abs(b._latV) > .06 || b.v < .2) return;
    b.laneOffset = target; b._latV = 0;
    if (m.phase === 'out') { m.phase = 'passing'; m.t = 0; }
    else { b._pass = null; b.laneCooldown = 14 - 7 * D.lane; }
  }
  _busV0(b) {
    const p = b.geo.pts[b.pi]; const e = p && this.city.edges[p.edge];
    let v = e ? (e.roundaboutRole==='ring' ? Math.min(e.speedLimit/3.6,RING_REFERENCE_V)
      : e.speedLimit/3.6) * (b.speedFactor ?? .9) : 11;
    if (this._weather === 'rain') v *= 0.88;
    if (this._weather === 'fog') v *= 0.82;
    if(b._interval!=null&&b._interval<30&&b.inService!==false)v*=.9+.1*b._interval/30;
    return Math.min(v, b.maxSpeed || 18);
  }
  /** 每帧为同一物理站台的接近/停靠公交（含玩家）分配前后泊位，允许多车同时进站。 */
  _berthEntry(b, nx, distance) {
    const st = this.city.stops[nx.stopId];
    const parked = b.state === 'dwell' || b.state === 'closing';
    const zoned = st?.lines?.length > 5;
    return { id: b.id, distance, parked, zoned, length: b.len || 12, stopS: nx.s,
      offset: zoned ? zoneBerth(this.city, st, b.lineId, b.doorLocalZ?.[0] ?? (b.len || 12) / 2 - 1.2) : 0 };
  }
  _updateStopBerths(pl) {
    const groups = new Map();
    const push = (stopId, item) => {
      let arr = groups.get(stopId);
      if (!arr) groups.set(stopId, arr = []);
      arr.push(item);
    };
    for (const b of this.buses) {
      if (b.state === 'layover') continue;
      const nx = upcomingBusSlot(b);
      if(b.state==='drive'&&b._skip&&b._skipChecked===nx?.stopId)continue;
      if (!nx) continue;
      const dist = nx.s - b.s;
      if (b.state === 'dwell' || b.state === 'closing' || (dist > -25 && dist < 105)) {
        push(nx.stopId, this._berthEntry(b, nx, dist));
      }
    }
    this._stopBerths.clear();
    for (const [stopId, entries] of groups) {
      // 以站台本身在各自线路上的里程差计算相对偏移，先到车优先靠向自己的分区，后车必须保留车身净距
      const assigned = assignStopBerths(entries, 0, { gap: 3.5, maxBerths: 3 });
      const byBus = new Map();
      for (const e of entries) {
        const a = assigned.get(e.id);
        if (a) byBus.set(e.id, { s: e.stopS + a.s, offset: a.s, berth: a.berth, queue: a.queue, hold: a.hold, zoned: e.zoned });
      }
      this._stopBerths.set(stopId, byBus);
    }
  }
  /** 供玩家 game.js 查询某站在当前 AI 公交排队时的推荐泊位偏移（米，<=0 表示后方泊位）。 */
  stopBerthOffsetFor(stopId, playerEntry) {
    if (stopId == null || !playerEntry) return 0;
    const entries = [];
    for (const b of this.buses) {
      if (b.state === 'layover') continue;
      const nx = upcomingBusSlot(b);
      if(b.state==='drive'&&b._skip&&b._skipChecked===nx?.stopId)continue;
      if (!nx || nx.stopId !== stopId) continue;
      const dist = nx.s - b.s;
      if (b.state === 'dwell' || b.state === 'closing' || (dist > -25 && dist < 95)) {
        entries.push(this._berthEntry(b, nx, dist));
      }
    }
    const st = this.city.stops[stopId];
    const offset = zoneBerth(this.city, st, playerEntry.lineId, playerEntry.front);
    if (!entries.length) return offset;
    entries.push({ id: playerEntry.id || 'player', distance: playerEntry.stopS - playerEntry.s, length: playerEntry.length || 12, offset });
    const assigned = assignStopBerths(entries, 0, { gap: 3.5, maxBerths: 3 });
    return assigned.get(playerEntry.id || 'player')?.s || 0;
  }
  /** 外部访问：AI 公交列表（供 passengers 系统使用） */
  getBuses() { return this.buses; }

  // ---------------- 行人 ----------------
  _pedSide(e) { return this.city.edgeHalfWidth(e) + (this.city.sidewalk || 6) * 0.45; }
  _pedPos(p) {
    const e = p.e, A = this.city.nodes[e.a];
    const off = this._pedSide(e) * p.sd + p.latOff;
    return { x: A.x + e.dir.x * p.u - e.dir.z * off, z: A.z + e.dir.z * p.u + e.dir.x * off };
  }
  // A walking corner has two endpoints on adjacent arms of the same block.
  // Use the same curb chord / outside miter / two-arm sweep as city_roads.
  // Called at an edge end only; walking the prepared polyline costs O(1)/step.
  _pedCorner(p, n, r) {
    const city=this.city, e=p.e, fromDir=-p.du, side=p.sd*fromDir;
    const fx=e.dir.x*fromDir, fz=e.dir.z*fromDir;
    let angle=Infinity, to, toDir, tx, tz;
    for (const id of n.edges) {
      if (id===e.id) continue;
      const other=city.edges[id];
      if (!other || other.removed) continue;
      const dir=other.a===n.id?1:-1, x=other.dir.x*dir, z=other.dir.z*dir;
      const da=((Math.atan2(fx*z-fz*x,fx*x+fz*z)*side)%TAU+TAU)%TAU;
      if (da<angle) { angle=da; to=other; toDir=dir; tx=x; tz=z; }
    }
    // Never bypass a disallowed arm to reach the one beyond it.
    const usable=q=>q && !isMotorway(q) && !q.closed && !q.outer && !q.bridge &&
      !q.elevated && !q.gradeSep && !q.ramp && !q.tunnel && !q.roundaboutRole &&
      !q.noPed && Math.max(Math.abs(q.y0||0),Math.abs(q.y1||0))<.5;
    if (!usable(e)||!usable(to)||n.outer||n.roundaboutId||angle<.04||
        to.length <= r+city.nodeRadius(to.a===n.id?to.b:to.a)+.1) return null;
    const w=city.edgeHalfWidth(e), w2=city.edgeHalfWidth(to), sw=e.sw||city.sidewalk||6, sw2=to.sw||city.sidewalk||6;
    const startWidth=this._pedSide(e)+p.sd*p.latOff, f=(startWidth-w)/sw;
    if (!(f>.01&&f<.99)) return null;
    const endWidth=w2+f*sw2, targetSide=-side*toDir;
    const start={x:n.x+fx*r-fz*side*startWidth,z:n.z+fz*r+fx*side*startWidth};
    const end={x:n.x+tx*r+tz*side*endWidth,z:n.z+tz*r-tx*side*endWidth};
    const pts=[start], two=n.edges.length===2&&!n.signal&&r>=1.5;
    let sweep=false;
    if (two) {
      const theta=Math.acos(clamp(-(fx*tx+fz*tz),-1,1));
      const kmax=theta<.02?1:Math.max(2,Math.min(14,Math.ceil(theta/(Math.PI/36))));
      const intermediate=[]; sweep=true;
      for (let k=0;k<=kmax;k++) {
        const t=k/kmax, u=1-t, dx=2*r*(tx*t-fx*u), dz=2*r*(tz*t-fz*u);
        const l=Math.hypot(dx,dz), curvatureNumerator=Math.abs(dx*2*r*(fz+tz)-dz*2*r*(fx+tx));
        if (!l || (curvatureNumerator>1e-9 && l*l*l/curvatureNumerator < (w+sw)*u+(w2+sw2)*t+.8)) { sweep=false; break; }
        if(k&&k<kmax) {
          const off=side*(startWidth*u+endWidth*t);
          intermediate.push({x:n.x+r*(fx*u*u+tx*t*t)+dz*off/l,z:n.z+r*(fz*u*u+tz*t*t)-dx*off/l});
        }
      }
      if(sweep)pts.push(...intermediate);
    }
    if(!sweep && angle>Math.PI+.06) {
      const den=fx*tz-fz*tx;
      if(Math.abs(den)<1e-4)return null;
      const miter=(a,b)=>{
        const x0=-fz*side*a,z0=fx*side*a,x1=tz*side*b,z1=-tx*side*b;
        const k=((x1-x0)*tz-(z1-z0)*tx)/den;
        return {x:x0+k*fx,z:z0+k*fz};
      };
      const inner=miter(w,w2),outer=miter(w+sw,w2+sw2);
      if(Math.max(Math.hypot(inner.x,inner.z),Math.hypot(outer.x,outer.z))>r*2.6)return null;
      pts.push({x:n.x+inner.x+(outer.x-inner.x)*f,z:n.z+inner.z+(outer.z-inner.z)*f});
    }
    pts.push(end);
    return {pts,idx:0,e:to,du:toDir,sd:targetSide,u:toDir>0?r:to.length-r,latOff:targetSide*(endWidth-this._pedSide(to))};
  }
  _advancePedCorner(p,dt) {
    const c=p._corner, x0=p.x,z0=p.z;
    let remaining=p.vw*dt, walked=0;
    while(c.idx<c.pts.length){
      const a=c.pts[c.idx],dx=a.x-p.x,dz=a.z-p.z,len=Math.hypot(dx,dz);
      if(len>remaining+1e-10){p.x+=dx*remaining/len;p.z+=dz*remaining/len;walked+=remaining;break;}
      p.x=a.x;p.z=a.z;walked+=len;remaining=Math.max(0,remaining-len);c.idx++;
    }
    if(c.idx===c.pts.length){
      p.e=c.e;p.du=c.du;p.sd=c.sd;p.u=c.u;p.latOff=c.latOff;p.mode='walk';p._corner=null;p._cornerTurnOut=true;
    }
    p.v=dt>0?walked/dt:0; p.phase+=walked*3.2;
    if(walked>1e-7){const h=Math.atan2(p.x-x0,p.z-z0);p.h+=clamp(wrapA(h-p.h),-5*dt,5*dt);}
  }
  // 乘客自行走到横道端点，过街时沿用同一套礼让、信号与行人占用逻辑。
  passengerAtCrosswalk(p, route, speed) {
    return { id: p.id, x: p.x, y: 0, z: p.z, h: p.h, e: this.city.edges[route.cw.edge],
      node: route.cw.node, sd: route.sd, u: route.u, du: 0, mode: 'waitCross', directed: true,
      v: 0, vw: speed, latOff: 0, phase: 0, wait: 0, life: Infinity };
  }
  stepPassengerCrosswalk(p, dt) {
    if (p.mode === 'waitCross' || p.mode === 'cross') this._updatePed(p, dt);
  }
  _spawnPed(px, pz, rMin, rMax) {
    const o = this._pickEdgeNear(px, pz, rMin, rMax, true);
    if (!o) return false;
    const a = o.e,
      r = {
        id: 'p' + this._nid++,
        type: 'ped',
        e: a,
        sd: rnd() < 0.5 ? 1 : -1,
        u:
          this.city.nodeRadius(a.a) +
          rnd() * (a.length - this.city.nodeRadius(a.a) - this.city.nodeRadius(a.b)),
        du: rnd() < 0.5 ? 1 : -1,
        mode: 'walk',
        vw: 1.1 + rnd() * 0.5,
        latOff: (rnd() - 0.5) * 2,
        phase: rnd() * TAU,
        seed: Math.floor(rnd() * 1e6),
        umb: rnd() < 0.85,
        wait: 0,
        life: 200 + rnd() * 400,
        _corner:undefined,_cornerTurnOut:undefined,_ambientZebra:undefined,
        node:undefined,cs:undefined,cw:undefined,k:undefined,pauseT:undefined,
        _hornCrossing:undefined,_hornHurryUntil:undefined,_hornHurryScale:undefined,
        off:undefined,offV:undefined,
        x: 0,
        z: 0,
        h: 0,
        v: 0,
      };
    if (o.focused) {
      r.u = o.dir > 0 ? this.city.nodeRadius(a.a) + o.s : a.length - this.city.nodeRadius(a.b) - o.s;
      const l = this.city.nodes[a.a],
        c = this._hot;
      r.sd = (c.z - l.z) * a.dir.x - (c.x - l.x) * a.dir.z > 0 ? 1 : -1;
      const h = (c.x - l.x) * a.dir.x + (c.z - l.z) * a.dir.z - r.u,
        d = c.zone === 'school' ? this._tod < 12 : this._tod < 16;
      if (rnd() < 0.72) {
        r.du = (h < 0 ? -1 : 1) * (d ? 1 : -1);
      }
    }
    Object.assign(r, this._pedPos(r));
    this.peds.push(r);
    return true;
  }
  _updatePed(p, dt, ctx) {
    const city = this.city, e = p.e;
    p.life -= dt;
    if(p.mode==='corner'){this._advancePedCorner(p,dt);return;}
    if (p.mode === 'walk') {
      const endNode=p.du>0?e.b:e.a, n=city.nodes[endNode], r=city.nodeRadius(endNode);
      const cwU=p.du>0?e.length-(r-3):r-3, walkEnd=p.du>0?e.length-r:r;
      p.v=p.vw;
      const next=p.u+p.du*p.v*dt;
      if(p._ambientZebra!==endNode && (next-walkEnd)*p.du>=0){
        // The sidewalk ends at r; the marked crosswalk lies a further 3m in.
        // An already inside actor (e.g. restored) walks back, never snaps back.
        const hasCw=(n.edges.length>=3||n.signal)&&!n.outer&&!n.roundaboutId&&!(n.y>.5)&&!e.closed;
        if(hasCw&&rnd()<.55)p._ambientZebra=endNode;
        else {
          const c=this._pedCorner(p,n,r);
          if(c){
            p.mode='corner';p._corner=c;this._advancePedCorner(p,dt);return;
          }
          // No connected paved sidewalk here: stay on the current side.
          p.du=-p.du;
          p.u+=p.du*p.v*dt;
        }
      } else p.u=next;
      if(p._ambientZebra===endNode){
        p.u=next;
        if((p.u-cwU)*p.du>=0){p.u=cwU;p.mode='waitCross';p.node=endNode;p.wait=0;p._ambientZebra=null;}
      }
    } else if (p.mode === 'waitCross') {
      p.v = 0; p.wait += dt;
      const ps = this.signals && this.signals.pedState ? this.signals.pedState(p.node, e.id) : null;
      const key = p.node + ':' + e.id;
      let go;
      if (ps) go = ps.walk && ps.remain / Math.max(.5,this.signals.timeScale||1) > 3;
      else {
        const st = this._cwState(key);
        if (st.hold > this.time) go = false;            // 车辆放行时段：行人在路边等，让排队的车先走
        else {
          // 无信号：来车到达行人位置的时间要够；等久了标准放宽，同时通知来车让行
          const near = this.hash.query(p.x, p.z, 50, this._tmp);
          let ttcMin = Infinity;
          for (const o of near) {
            if (o.kind === 'ped' || !heightOverlap(p, o)) continue;
            const sp = o.speed || 0; if (sp < 0.8) continue;
            const fx = Math.sin(o.h), fz = Math.cos(o.h), dx = p.x - o.x, dz = p.z - o.z;
            const along = dx * fx + dz * fz; if (along < -o.len) continue;
            if (Math.abs(dx * -fz + dz * fx) > 7) continue;
            ttcMin = Math.min(ttcMin, Math.max(0, along) / sp);
          }
          go = ttcMin > 3.2 || (p.wait > 10 && ttcMin > 2.2);
          if (!go && p.wait > 3) { st.want = this.time; st.wantOff = this._pedSide(e) * p.sd; }
        }
      }
      if (go) {
        p.mode = 'cross'; p.cs = 0; p.cw = this._pedSide(e) * 2; p.k = key; p.pauseT = 0;
        p._hornCrossing = null;
        p.off = this._pedSide(e) * p.sd + (p.latOff || 0); p.offV = -p.sd * p.vw;
        this.cwOcc.set(p.k, (this.cwOcc.get(p.k) || 0) + 1); this._cwState(p.k).peds.push(p);
      }
    } else if (p.mode === 'cross') {
      // 过街走快一点；信号快结束、或有车在等、或已轮到车辆放行时小跑
      const ps = this.signals && this.signals.pedState ? this.signals.pedState(p.node, e.id) : null;
      const st = this._cwState(p.k);
      const hurry = (ps && !ps.walk) || this.time - st.last < 1.5 || st.hold > this.time;
      const horn = !ps && p._hornCrossing === p.k && this.time < p._hornHurryUntil;
      const walkScale = Math.max(hurry ? 1.9 : 1.4, horn ? p._hornHurryScale : 0);
      p.v = Math.min(3.2, p.vw * walkScale);
      // 行人也让车：正要走进一辆已经刹不住的来车前面时，先在车道线上停一下，等它过去
      if (p.pauseT < 6) {
        const near = this.hash.query(p.x, p.z, 16, this._tmp);
        const A0 = city.nodes[e.a], mvx = -e.dir.z * -p.sd, mvz = e.dir.x * -p.sd;       // 行人前进方向
        for (const o of near) {
          if (o.kind === 'ped' || o.kind === 'player' || !heightOverlap(p, o)) continue;
          const sp = o.speed || 0; if (sp < 0.5) continue;
          const fx = Math.sin(o.h), fz = Math.cos(o.h), dx = p.x - o.x, dz = p.z - o.z;
          const along = dx * fx + dz * fz, lat = dx * -fz + dz * fx, hl = (o.len || 4) * 0.5, hw = (o.wid || 2) * 0.5;
          if (sp < 2) {
            // 慢慢挪动的车（正在转弯/蠕行）：别从侧面撞上去，等它挪过去
            if (along > -hl - 0.5 && along < hl + 1.2 && Math.abs(lat) < hw + 1.0 && Math.abs(lat) > hw - 0.2 && (mvx * -fz + mvz * fx) * (lat > 0 ? -1 : 1) > 0.3) { p.v = 0; p.pauseT += dt * 0.5; break; }
            continue;
          }
          if (along < -hl || along > hl + sp * 1.5 + 1) continue;                // 车已经过去 / 还远
          if (Math.abs(lat) < hw + 0.25 || Math.abs(lat) > hw + 1.6) continue;   // 已经在车正前方（由车刹车）/ 离车的行驶带还远
          const toward = (mvx * -fz + mvz * fx) * (lat > 0 ? -1 : 1);            // >0：正朝车的行驶带走
          if (toward < 0.3) continue;
          if (along - hl > (sp * sp) / 6 + 1.5) continue;                        // 车还来得及停：车让人
          p.v = 0; p.pauseT += dt; break;
        }
      }
      p.offV = -p.sd * Math.max(p.v, 0.8);
      p.cs += p.v * dt;
      const k = clamp(p.cs / p.cw, 0, 1);
      if (k >= 1) {
        this.cwOcc.set(p.k, Math.max(0, (this.cwOcc.get(p.k) || 1) - 1));
        const L = st.peds, ix = L.indexOf(p); if (ix >= 0) { L[ix] = L[L.length - 1]; L.pop(); }
        p.sd = -p.sd; p.du = -p.du; p.mode = 'walk'; // keep the lateral walking track through both curb endpoints
      } else {
        const A = city.nodes[e.a], off = this._pedSide(e) * p.sd * (1 - 2 * k) + (p.latOff || 0);
        p.off = off;
        const nx = A.x + e.dir.x * p.u - e.dir.z * off, nz = A.z + e.dir.z * p.u + e.dir.x * off;
        if (p.v > 0.05) p.h = Math.atan2(nx - p.x, nz - p.z);
        p.x = nx; p.z = nz;
        p.phase += p.v * dt * 3.2;
        return;
      }
    }
    const q = this._pedPos(p);
    if (p.v > .05 && (q.x!==p.x || q.z!==p.z)) {
      const goal=Math.atan2(q.x-p.x,q.z-p.z);
      if(p._cornerTurnOut){const d=wrapA(goal-p.h);p.h+=clamp(d,-5*dt,5*dt);if(Math.abs(d)<=5*dt)p._cornerTurnOut=false;}
      else p.h=goal;
    }
    p.x = q.x; p.z = q.z;
    p.phase += p.v * dt * 3.2;
  }
  _killPed(i) {
    const p = this.peds[i];
    if (p.mode === 'cross') {
      this.cwOcc.set(p.k, Math.max(0, (this.cwOcc.get(p.k) || 1) - 1));
      const st = this.cwSt.get(p.k); if (st) { const ix = st.peds.indexOf(p); if (ix >= 0) { st.peds[ix] = st.peds[st.peds.length - 1]; st.peds.pop(); } }
    }
    this.peds[i] = this.peds[this.peds.length - 1]; this.peds.pop();
  }

  // ---------------- 主循环 ----------------
  update(dt, ctx = {}) {
    dt = Math.min(dt, 0.1);
    this.time += dt;
    const pl = ctx.player || { x: 0, z: 0, h: 0, speed: 0, len: 12, wid: 2.55 };
    this.player = pl;
    if(this.trams){
      for(let j=this.extraObstacles.length-1;j>=0;j--)if(this.extraObstacles[j]?.tram)this.extraObstacles.splice(j,1);
      this.trams.tick(dt,pl,ctx.timeOfDay??12);
    }
    this._weather = ctx.weather || 'clear'; this._tod = ctx.timeOfDay ?? 12;
    const tod = ctx.timeOfDay ?? 12;
    const peak=(tod >= 7 && tod < 9) || (tod >= 17 && tod < 19);
    if (this.busLanePeak===false && peak) {
      for (const a of this.cars) {
        if(a.busOK)continue;
        if(a.mode==='turn'){
          const d=a.decision;
          if(busLaneRestriction(d?.edge,d?.dir)==='peak'&&a.outLane===d.edge.lanes-1)a._busLaneDrain=d.edge;
        } else if(busLaneRestriction(a.e,a.dir)==='peak' &&
            (a.lanePos>a.e.lanes-1.5||a.lc?.target===a.e.lanes-1))a._busLaneDrain=a.e;
      }
    }
    this.busLanePeak=peak;
    const S = this.settings;
    const night = tod < 6 || tod > 18.5 || this._weather === 'fog' || this._weather === 'rain';
    const R = S.trafficRadius ?? this.radius;
    const tf = this.timeFactor(tod);
    const mf = this.mobileFactor || 1;
    const flow = ctx.passengers?.flow;
    if (this._hotRefresh == null || (this._hotRefresh -= dt) <= 0) {
      this._hotRefresh = .85;
      this._hot = flow?.opts?.scale === 0 ? null : flow?.events?.nearby(pl.x, pl.z, Math.min(680, R));
    }
    const strength = this._hot?.strength || 0;
    const maxCars = (this.hireCount||0)+Math.round((1 + strength * (this._hot?.zone==='mall' ? .36 : .19)) * (S.maxCars ?? 160) * this.density * tf * mf);
    const maxBikes = Math.round(Math.max(S.maxBikes ?? 40, (S.maxCars ?? 160) * 0.34) * this.density * tf * (this._weather === 'rain' ? 0.4 : 1) * mf);
    const maxPeds = Math.round((1 + strength * (this._hot?.zone==='school' ? .62 : .36)) * (S.maxPeds ?? 120) * tf * (this._weather === 'rain' ? 0.6 : 1) * mf);

    // 跟车和路口预订看规划航向；乘客、碰撞框和模型看实驶姿态。两者共用同一个车心。
    const bodies = this._movingBodies || (this._movingBodies = []);
    for (const a of bodies) {
      const p = a._pose;
      if (!p) continue;
      if (a.h === p.heading && a.x === p.endX && a.z === p.endZ) {
        a.h = p.aim;
        if (p.bus) a._yawOff = p.offset; else a.hOff = p.offset;
      } else a._pose = null;
    }
    bodies.length = 0;
    // 1) 空间哈希
    this._trackPlayer(pl, dt);
    this._rebuildHash(pl);
    // 2) 生成/回收：以玩家为中心的环带，首帧一次性生成
    const first = !this._warm; this._warm = true;
    const rMin = first ? 30 : strength ? Math.min(130, R * .55) : R * 0.55;
    for (let i = this.cars.length - 1; i >= 0; i--) if (!this.cars[i].hire&&distanceAbove(this.cars[i].x-pl.x,this.cars[i].z-pl.z,R*1.15)) this._despawn(this.cars, i);
    for (let i = this.bikes.length - 1; i >= 0; i--) if (distanceAbove(this.bikes[i].x-pl.x,this.bikes[i].z-pl.z,R*1.0)) this._despawn(this.bikes, i);
    for (let i = this.peds.length - 1; i >= 0; i--) { const p = this.peds[i]; const dx=p.x-pl.x,dz=p.z-pl.z; if ((p.life < 0 && p.mode === 'walk' && distanceAbove(dx,dz,80) && !this._inView(p.x, p.z, pl)) || distanceAbove(dx,dz,R*.7)) this._killPed(i); }
    this._spawnFirst = first;
    this._spawnPool = null;
    let budget = first ? 400 : 10;
    while (this.cars.length < maxCars && budget-- > 0) this._spawnCar(pl.x, pl.z, rMin, R);
    budget = first ? 100 : 5;
    while (this.bikes.length < maxBikes && budget-- > 0) this._spawnBike(pl.x, pl.z, first ? 20 : R * 0.4, R * 0.85);
    budget = first ? 200 : 5;
    while (this.peds.length < maxPeds && budget-- > 0) this._spawnPed(pl.x, pl.z, first ? 10 : strength ? Math.min(72, R * .4) : R * 0.4, R * 0.65);
    this._spawnPool = null;
    if (this.cars.length > maxCars + 10) this._despawnFarthest(this.cars, pl);

    // 3) 逻辑：远处直行累计实际步长，靠近路口或进入并线后恢复逐帧运行。
    this.roadControl.advance(dt);
    this.roadControl.beginStep();observeRightOverlap(this);
    if(this.settings.adaptiveSignals===true)sampleDemand(this);
    this._frame = (this._frame || 0) + 1;
    const updAgent = (a, d) => {
      const x = a.x, y = a.y, z = a.z, h = a.h, before = a.lanePos;
      if (a.mode === 'lane') this._updateLaneAgent(a, d, ctx); else this._updateTurnAgent(a, d, ctx);
      this._place(a);
      if(a._skewNode!=null && a.mode==='lane'){
        const active=this._skewHolders?.get(a._skewNode)?.get(a.id);
        this._trackSignalNose(a,active,a._skewNode);
        if(!active || (a.e!==active.e || a.dir!==active.dir) &&
            (!(a.e===active.out && a.dir===active.od) || a.s>=a.len*.5+2))this._skewForget(a);
      }
      trackBody(bodies, a, x, y, z, h, d, false, before);
    };
    for (const list of [this.cars, this.bikes]) for (const a of list) {
      const far = a.mode==='lane'&&!a.lc&&!a.decision&&!a.panic&&a.v<16&&distanceAbove(a.x-pl.x,a.z-pl.z,220);
      if (far) { a._pendingDT=(a._pendingDT||0)+dt;
        if ((a.id + this._frame) % 2 === 0){updAgent(a,a._pendingDT);a._pendingDT=0;}
        else if (a._pose) trackBody(bodies, a, a.x, a.y, a.z, a.h, 0, false, a.lanePos); }
      else {updAgent(a,dt+(a._pendingDT||0));a._pendingDT=0;}
    }
    this._paxSys = ctx.passengers || null; this._dt = dt;
    this._paxSys?.setWalkingTraffic?.(this);
    this._dispatchBuses(dt, pl, tod);
    if(this._openingRoads)this._openingRoads=null;
    // Dispatch or the standalone passenger clock advances exactly once.
    // Timestamp every physical door before allowing CityFlow to drain.
    const pax=this._paxSys;
    if(this._tramStart!=null){
      const clock=pax?.localClock??(this._railClock??=new BusServiceClock());
      clock.value=this._tramStart;
      this._tramStart=null;
    }
    const now=this._ops?.clock.value??pax?.sampleClock?.(this,dt,tod)??
      (this.trams?(this._railClock??=new BusServiceClock()).step(dt,tod,S.timeScale,S.timeMode==='fixed'):undefined);
    this.trams?.syncSchedule(now,this._ops?.scale??S.timeScale??4);
    if(pax?.syncOperations)pax.syncOperations(this,dt,tod,now);
    else this.trams?.passengers?.flow.advanceTo(now);
    this._updateStopBerths(pl);
    for (const b of this.buses) {
      const x = b.x, y = b.y, z = b.z, h = b.h, before = b.laneOffset, yard = b._yard || b._yardParkedBay;
      const yObs=b._yard||b._yardParkedBay||b.opsPhase==='yard-dropoff'?inspectBegin(this,b,dt):null;
      if (b.opsTrip) this._opsAdvance(b,dt,ctx);
      else this._updateBus(b,dt,ctx);
      this._vehicleSystems(b,dt);
      if(yObs){
        const motion=b._yard;
        yObs.reason=b.state==='dwell'?'dwell':b.opsPhase==='yard-dropoff'?'yard-dropoff':
          motion?.obstacleHold?'yard-obstacle':((b.v||0)>.05?'yard-travel':'yard-hold');
        const pts=motion?.points||yard?.points||[];
        let j=0;while(j+1<pts.length&&pts[j+1].s<motion?.s)j++;
        inspectEnd(yObs,this,b,{path:inspectPath(pts,j),pathType:pts.length?'yard-path':null});
      }
      if (!yard && !b._yard && !b._yardParkedBay) trackBody(bodies, b, x, y, z, h, dt, true, before);
      else { b._pose = null; b._steer = 0; }
    }
    this.roadControl.endStep();
    for (const p of this.peds) this._updatePed(p, dt, ctx);

    for (const a of bodies) resolveBody(this, a);
    if(this._driverWatches?.size){for(const w of this._driverWatches.values()) inspectSettle(this,w);}
    else if(this._driverWatch) inspectSettle(this);
    // 4) 渲染同步
    if(this._collectVisuals){
      this._visualDt+=dt;
      this._lastVisual=ctx; this._visualNight=night;
    }else this._render(pl,night,ctx);
    this.stats.cars = this.cars.length; this.stats.bikes = this.bikes.length; this.stats.peds = this.peds.length; this.stats.buses = this.buses.length;
  }
  _despawnFarthest(list, pl) {
    let bi = -1, bd = -1;
    list.forEach((a, i) => { if(a.hire)return;const d = Math.hypot(a.x - pl.x, a.z - pl.z); if (d > bd) { bd = d; bi = i; } });
    if (bi >= 0 && bd > 120) this._despawn(list, bi);
  }
  _rebuildHash(pl) {
    const H = this.hash; H.clear(pl?.x, pl?.z);
    const obs = this.obstacles; obs.length = 0;
    const add = (ref, kind, len, wid, speed) => {
      const o=obstaclePose(ref,kind,len,wid,speed,ref.pitch||0,ref.height,ref.acc);
      H.add(o); obs.push(o);
    };
    for (const a of this.cars) add(a, a.kind, a.len, a.wid, a.v);
    for (const a of this.bikes) add(a, 'bike', a.len, a.wid, a.v);
    const standing=this._stoppedTransit??=new Map();standing.clear();
    const moving = this._transitNodes ??= new Set(); moving.clear();
    for(const b of this.buses){
      add(b,'bus',b.len,b.wid,b.v);
      if (b.roadNode != null && !b._yard) moving.add(b.roadNode);
      if (b._busClaims) for (const q of b._busClaims) moving.add(q.L.node);
      if(b.roadNode!=null&&b.v<=1.05&&!b._yard&&this._crossLaneStoppedBody(b)){
        let lane=standing.get(b.roadNode);
        if(!lane)standing.set(b.roadNode,lane=[]);
        lane.push(b);
      }
    }
    // Only a pedestrian at this exact crossing with a live walk phase can
    // reserve its approach. Rebuild every tick so no stale intent can block it.
    const intent=this._walkIntent??=new Set(); intent.clear();
    for (const p of this.peds) {
      add(p, 'ped', .5, .5, p.v);
      if (p.mode==='waitCross' && p.e && heightOverlap(p,{y:0})) {
        const phase=this.signals?.pedState?.(p.node,p.e.id);
        if (phase?.walk && phase.remain/Math.max(.5,this.signals.timeScale||1)>3)
          intent.add(p.node+':'+p.e.id);
      }
    }
    if (this._paxSys?.accessWalkers) for (const { crossing: p } of this._paxSys.accessWalkers) {
      if (p?.mode === 'cross') add(p, 'ped', .5, .5, p.v);
    }
    // 额外障碍（游览模式：玩家停放的车辆等），{x,z,h,len,wid,speed?,kind}
    for (const o of this.extraObstacles) { const q=obstaclePose(o,o.kind||'car',o.len,o.wid,o.speed||0,o.pitch||0,o.height); H.add(q); obs.push(q); }
    if (pl?.bodyParts && !pl.noHash) {
      for (const b of pl.bodyParts) H.add({...b,speed:Math.abs(pl.speed||0),kind:'player',ref:pl});
    } else if (pl && !pl.noHash) { const o=obstaclePose(pl,'player',pl.len||12,pl.wid||2.55,Math.abs(pl.speed||0),pl.pitch||0,pl.height); H.add(o); }
    prepareMergeCourtesy(this, pl);
  }
  /** 供碰撞/违章判定使用的障碍列表 */
  getObstacles() {
    for (const o of this.obstacles) { const r = o.ref; o.x = r.x; o.y = r.y || 0; o.pitch = r.pitch || 0; o.z = r.z; o.h = r.h; o.speed = r.v ?? r.speed ?? 0; }
    return this.obstacles;
  }
  /** 游览模式：玩家步行进入/离开斑马线（key = `${node}:${edge}`，null 表示不在斑马线上） */
  setPlayerCrosswalk(key) {
    if (key === this._playerCw) return;
    if (this._playerCw) this.cwOcc.set(this._playerCw, Math.max(0, (this.cwOcc.get(this._playerCw) || 1) - 1));
    this._playerCw = key || null;
    if (key) this.cwOcc.set(key, (this.cwOcc.get(key) || 0) + 1);
  }
  /** 便捷：某半径内障碍 */
  obstaclesNear(x, z, r) { return this.hash.query(x, z, r, []).filter(o => o.kind !== 'player'); }

  // Vehicle transforms, passenger batches and LED displays need to be
  // synchronized once per presented image, even after six physics steps.
  beginVisualFrame(budget){
    this._frameBuildBudget=budget;
    this._collectVisuals=true;
    this._visualDt=0; this._lastVisual=null;
  }
  finishVisualFrame(){
    this._collectVisuals=false;
    const ctx=this._lastVisual;
    this._lastVisual=null;
    try { if(ctx)this._render(this.player,this._visualNight,ctx,this._visualDt); }
    finally { this._frameBuildBudget=null; }
  }
  _render(pl, night, ctx, displayDt=this._dt) {
    if (!this.scene) return;
    const date = this.screenCalendar.date(this._tod, this.settings.timeMode !== 'fixed');
    const view = this.vehView(), busView = this.busShowDist();
    const animD = 120, rain = this._weather === 'rain';
    // 只平滑旁车细微角度修正。跨越 ±π、突然换车或大转弯不会插错方向。
    const blend = Math.exp(-Math.max(0, displayDt ?? .016) / .047);
    const shownHeading = (a, locked = false) => {
      const delta = (a._shownHeading ?? a.h) - a.h;
      const correction = !locked && Math.abs(delta) < .064 ? delta * blend : 0;
      return a._shownHeading = a.h + correction;
    };
    const syncV = (a) => {
      const m = a.mesh; if (!m) return;
      const d = Math.hypot(a.x - pl.x, a.z - pl.z);
      m.visible = d < view;
      if (!m.visible) return;
      m.position.set(a.x, a.y || 0, a.z); m.rotation.order = 'YXZ'; m.rotation.set(-(a.pitch || 0), shownHeading(a), 0);
      const far = a._shownFar = d > (a._shownFar ? 37 : 43); m.userData.setFar && m.userData.setFar(far);
      if (!far && d < animD) {                                         // 远处不更新车轮/灯光动画
        const ud = m.userData;
        if(ud.rider)ud.setWheels?.(a._steer||0,a.roll,a,displayDt);
        else ud.setWheels?.(a._steer||0,a.roll);
        const indicator=carSignal(a,this.city.usableLength(a.e)),turnL=indicator==='left';
        const turnR=indicator==='right';
        const st = { head: night, brake: (a.acc || 0) < -0.8 || a.v < 0.2, turnL: !!turnL, turnR: !!turnR, headBeam: a.flash > 0 && Math.floor(a.flash * 6) % 2 === 0 };
        const k = (st.head ? 1 : 0) | (st.brake ? 2 : 0) | (st.turnL ? 4 : 0) | (st.turnR ? 8 : 0) | (st.headBeam ? 16 : 0);
        if (k !== a._lk) { ud.setLights && ud.setLights(st); a._lk = k; }
        else if ((st.turnL || st.turnR) && ud.updateLights) ud.updateLights();
        if (a.bike && ud.rider && ud.rider.userData.setUmbrella && a._umb !== rain && a.kind === 'bicycle') { a._umb = rain; }
      }
    };
    for (const a of this.cars) syncV(a);
    for (const a of this.bikes) syncV(a);
    // 公交按距离加载/回收模型
    const lodD = (this.gfx && this.gfx.busLod) || 45;
    const boost=!!this.gfx?.mobileBoost;
    const close=lodD>=60 ? 20 : lodD>=45 ? 16 : 13;
    const ridden=this._paxSys?.player?.bus;
    // Full models already in the pool can be used immediately. When the
    // pool is empty, prioritize the closest pending cabin, without sorting
    // the simulation array. One construction per 0.18 s except boarding.
    let first=null,priority=Infinity;
    if(boost && this.time-(this._busBuildT??-1)>=.18){
      for(const b of this.buses){
        if(b.mesh&&!b.mesh.userData.shell || this.meshPool.get(this._busMeshKey(b))?.length)continue;
        const dist=Math.hypot(b.x-pl.x,b.z-pl.z);
        if(dist<lodD+5&&dist<priority){first=b;priority=dist;}
      }
    }
    if(this._frameBuildBudget?.priority==='vehicle' || !first) this._frameBuildBudget?.remaining('vehicle',5,false);
    for (const b of this.buses) {
      const d = Math.hypot(b.x - pl.x, b.z - pl.z);
      const must=b===ridden || b.ride && d<25 || d<9;
      const allow=!boost || must || first===b;
      if (d < busView && !b.mesh && this.V.createBusMesh) {
        b.mesh = boost ?
          ((d<lodD+5 || must ? this._busFull(b,allow) : null) || this._busShell(b) || this._busFull(b,true)) :
          ((d > lodD + 20 ? this._busShell(b) : null) || this._busFull(b, true));
        const ud = b.mesh.userData;
        if (ud.doorLocal && ud.doorLocal.length) b.doorLocalZ = ud.doorLocal.map(v => v.z);
      } else if (b.mesh && d > busView + 60) { this._releaseBusMesh(b); continue; }
      if (!b.mesh) continue;
      // 外壳 ↔ 完整模型：靠近到细节距离才换成完整模型（从回收池取），走远了换回外壳
      if (b.mesh.userData.shell) {
        if (d < lodD + (boost?5:12) || must) {
          // Never defer a vehicle already in its detailed range, occupied,
          // near, doors moving, dwelling, or a desktop view. Only speculate
          // beyond the existing detail distance, using an already-built shell.
          const urgent = !boost || must || d<=lodD+(b._roadDetail===1?4:0) ||
            b.doorT>0 || b.state==='dwell' || b.state==='closing';
          const full = this._busFull(b, boost ? allow : d < 30 || this.time - (this._busBuildT ?? -9) > 0.6, urgent);
          if (full) { this._releaseBusMesh(b); b.mesh = full; if (full.userData.doorLocal) b.doorLocalZ = full.userData.doorLocal.map(v => v.z); b._poleLat = null; }
        }
      } else if (d > lodD + 50) {
        const sh = this._busShell(b);
        if (sh) { this._releaseBusMesh(b); b.mesh = sh; }
      }
      const m = b.mesh, ud = m.userData;
      m.position.set(b.x, b.y || 0, b.z); m.rotation.order = 'YXZ'; m.rotation.set(-(b.pitch || 0), shownHeading(b, b===ridden || b.ride), 0);
      if(ud.setArticulation && !b._yard)ud.setArticulation(b.art||0);
      if (ud.hasPoles && b.inService===false) { ud.setPolePoses?.(null,false); ud.setPoles?.(0,false); }
      else if (ud.hasPoles) {
        const contact=b._wireContact;
        if (ud.setPolePoses) ud.setPolePoses(contact?.poles ?? null, b._polesUp);
        else ud.setPoles(contact?.legacyLat ?? 0, b._polesUp);
      }
      if(ud.shell)continue;
      // Door movement, trolley poles and the passenger's own vehicle take
      // precedence. Hysteresis prevents repeated changes in a slow queue.
      let level=d>lodD?2:0;
      if(boost && ud.setRoadDetail){
        const near=must || d<close+(b._roadDetail===0?3:0) ||
          (d<=lodD && (b.doorT>.001 || ud.hasPoles || b.state==='dwell' && d<close+8));
        level=near?0:d<=lodD+(b._roadDetail===1?4:0)?1:2;
        ud.setRoadDetail(level);
        b._roadDetail=level;
      } else ud.setFar?.(level===2);
      if (level===2)continue;
      if (!level && ud.setPassengers) ud.setPassengers(b.passengers.length - (b.cabinLeaving || 0), b.lineId * 29 + (parseInt(String(b.id).replace(/\D/g, ''), 10) || 1), b);
      if (!boost && d > 45) continue;
      const key=b.rev+':'+(b._displayVersion||0);
      if (b._dispKey !== key) { ud.setDisplay?.(this._busDisplay(b)); ud.setDriver?.(b.driverOnboard!==false); b._dispKey = key; }
      // 仅完整模型近处刷新车厢。驾驶版和乘坐版共用画面，按真实行进方向取站序。
      if (!level && ud.updateCabin && d < 24) {
        const stops = b.geo.stopAt;
        if (b._lcdRouteGeo !== b.geo) {
          b._lcdRouteGeo = b.geo;
          b._lcdRouteStops = stops.map(a => this.city.stops[a.stopId]?.name || '');
        }
        const nx = upcomingBusSlot(b), last = !b.line.loop && b.stopIdx >= stops.length - 1;
        const cur = b.curStop != null ? this.city.stops[b.curStop]?.name : '';
        const mode = b.opsPhase === 'yard-dropoff' ? 'dropoff' : b.opsPhase === 'terminal-dropoff' ? 'terminal'
          : b.inService === false ? 'off' : b.state === 'layover' ? 'terminal'
          : b.state === 'dwell' ? (last ? 'terminal' : 'dwell') : b.state === 'closing' ? 'doors'
          : (nx && nx.s - b.s < 90 ? (last ? 'terminal' : 'arrive') : 'run');
        const rider = this._paxSys?.player;
        ud.updateCabin({ line: b.line.name, color: b.line.color, dest: this._busDest(b), loop: !!b.line.loop,
          next: nx ? this.city.stops[nx.stopId]?.name || '' : '',
          cur: cur || (mode === 'terminal' ? b._lcdRouteStops.at(-1) || '' : ''), mode,
          bell: !!nx && rider?.bus === b && rider.bellFor === nx.stopId,
          routeStops: b._lcdRouteStops, routeIndex: b.geo.loop && stops.length ? b.stopIdx % stops.length : b.stopIdx,
          date, tod: this._tod, weather: this._weather, load: b.passengers.length / Math.max(1, b.capacity),
          doorsOpen: b.doorT > .5 }, displayDt || .016, d < 12);
      } else if (!ud.updateCabin) ud.setInnerDisplay?.(b.inService===false?'非营运':busInteriorText(this.city, b, this._paxSys?.player));
      if(!level) ud.setWheels && ud.setWheels(b._yard ? b._yard.wheelSteer || 0 : b._yardParkedBay ? 0 : b._steer || 0, b.roll);
      if (ud.setDoor) for (let i = 0; i < b.doorCount; i++) ud.setDoor(i, b.depotBoarding && i>0 ? 0 : b.doorT);
      ud.stopBell?.update(b.doorT < .01 && this._paxSys?.bellStopOf?.(b) != null, displayDt || .016);
      const reverse = b.opsPhase === 'yard-in' && !!b._yard?.steering?.shifted;
      const st = { head: night, brake: b.acc < -0.6 || b.v < 0.2 || (reverse && b._yard.length-b._yard.s<1.25), turnL: b.blinkL, turnR: b.blinkR, interior: night, hazard: false, spot: false, reverse };
      const k = (st.head ? 1 : 0) | (st.brake ? 2 : 0) | (st.turnL ? 4 : 0) | (st.turnR ? 8 : 0) | (st.interior ? 16 : 0) | (reverse ? 32 : 0);
      if (k !== b._lk) { ud.setLights && ud.setLights(st); b._lk = k; }
      else if ((st.turnL || st.turnR) && ud.updateLights) ud.updateLights();
      ud.setRearStatus && ud.setRearStatus(b.blinkL ? 'left' : b.blinkR ? 'right' : null, st.brake);
      ud.updateDisplays && ud.updateDisplays(displayDt || 0.016);
    }
    // 行人 LOD
    const L = this.pedLOD; L.begin();
    const records=this._pedVisualRecords??=[];
    for(let i=0;i<this.peds.length;i++){
      const p=this.peds[i],r=records[i]??(records[i]={});
      r.id=p.id;r.x=p.x;r.z=p.z;r.h=p.h;r.moving=p.v>.05;
      r.phase=p.phase;r.run=p.v>2;r.umbrella=rain&&p.umb;r.seed=p.seed;
      L.add(r);
    }
    records.length=this.peds.length;
    L.end(pl.x, pl.z);
  }
  _busDisplay(b) {
    if (b.inService===false) {
      if (b.opsTrip && (b.opsPhase==='yard-out' || b.opsPhase==='deadhead-out'))
        return depotDisplay(b.line,b.opsTrip,!!b.depotBoarding && !b.depotBoarding.closing);
      return {off:true};
    }
    const stops = b.geo?.stopAt || [];
    const first = stops.length ? this.city.stops[stops[0].stopId] : null;
    const last = stops.length ? this.city.stops[stops[stops.length - 1].stopId] : null;
    return { lineName: b.line.name, origin: first?.name || '始发站', destination: loopDirection(b.line, b.rev) || last?.name || '终点站', loop: !!b.line.loop };
  }
  _busDest(b) {
    if (b.line.loop) return loopDirection(b.line, b.rev);
    const stops = b.geo?.stopAt || [];
    const last = stops.length ? this.city.stops[stops[stops.length - 1].stopId] : null;
    if (last) return last.name;
    const ids = b.rev ? b.line.stopsBack : b.line.stops;
    const fallback = ids && ids.length ? this.city.stops[ids[ids.length - 1]] : null;
    return fallback?.name || '';
  }
  dispose() {
    for (const b of this.buses) clearBusReservations(this, b);
    // 释放车辆网格（逐车合并的远景 LOD、车内 LED 画布纹理等）；共享缓存的几何体/材质保留
    for (const a of [...this.cars, ...this.bikes, ...this.buses]) if (a.mesh) V.disposeObject3D(a.mesh);
    for (const [, pool] of this.meshPool) for (const m of pool) V.disposeObject3D(m);
    this.meshPool.clear?.();
    this.trams?.dispose();this.pedLOD.dispose();
  }
}
