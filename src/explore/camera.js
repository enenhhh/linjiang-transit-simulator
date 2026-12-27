// 游览模式相机：第三人称肩后跟随（与建筑碰撞时拉近）、第一人称、车辆追尾/引擎盖/驾驶位、车内乘客视角；
// 切换模式时在 0.5 s 内从上一帧位姿平滑过渡，避免瞬移感
import * as THREE from 'three';
import { vehiclePoint } from '../road_vehicle.js';
import { clamp, lerp, wrapA } from './util.js';

const _o = new THREE.PerspectiveCamera();   // 用相机做 lookAt（相机朝 -z）
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();

export class ExploreCamera {
  constructor(camera, wq) {
    this.cam = camera; this.wq = wq;
    this.yaw = 0; this.pitch = 0.22; this.dist = 3.6; this.minDist = 1.4; this.maxDist = 9;
    this.fpPitch = 0;              // 第一人称俯仰（正 = 抬头）
    this.lookYaw = 0; this.lookPitch = 0; // 车内 / 驾驶位的回看
    this.fov = 62;
    this._blendT = 1; this._blendDur = 0.5;
    this._fromPos = new THREE.Vector3(); this._fromQ = new THREE.Quaternion(); this._fromFov = 62;
    this._curDist = this.dist;
    this.shake = 0;
  }
  /** 开始从当前位姿过渡到下一种相机 */
  blend(dur = 0.5) {
    this._fromPos.copy(this.cam.position); this._fromQ.copy(this.cam.quaternion); this._fromFov = this.cam.fov;
    this._blendT = 0; this._blendDur = dur;
  }
  orbit(dx, dy) { this.yaw -= dx; this.pitch = clamp(this.pitch + dy, -0.35, 1.25); this.fpPitch = clamp(this.fpPitch - dy, -1.2, 1.2); }
  zoom(k) { this.dist = clamp(this.dist * k, this.minDist, this.maxDist); }

  /** 第三人称：pivot = 目标头部附近 + 右肩偏移；相机沿视线反方向后退 dist，被建筑挡住时拉近 */
  thirdPerson(dt, t, opt = {}) {
    const headY = opt.headY ?? 1.55, shoulder = opt.shoulder ?? 0.42;
    const dist = (opt.dist ?? this.dist);
    const cy = Math.cos(this.pitch), sy = Math.sin(this.pitch);
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), rx = -fz, rz = fx;
    const px = t.x + rx * shoulder, py = (t.y || 0) + headY, pz = t.z + rz * shoulder;
    let cx = px - fx * cy * dist, cyy = py + sy * dist, cz = pz - fz * cy * dist;
    // 先从角色中心射向肩部，再从肩部射向相机，取最近碰撞
    const tt = this.wq.rayLots(t.x, py, t.z, cx, cyy, cz);
    let want = dist * tt - (tt < 1 ? 0.35 : 0);
    want = Math.max(0.35, want);
    // 拉近要快、恢复要慢（避免抖动）
    this._curDist = want < this._curDist ? want : lerp(this._curDist, want, clamp(dt * 3, 0, 1));
    const d = this._curDist;
    cx = px - fx * cy * d; cyy = py + sy * d; cz = pz - fz * cy * d;
    // After applying shoulder offset and smoothing, test the actual final
    // segment as well. A player hugging a narrow reveal must not peek through.
    if(this.wq.publicHalls?.some(h=>Math.abs(t.x-h.x)<46 && Math.abs(t.z-h.z)<46)) {
      const hit=this.wq.rayLots(t.x,py,t.z,cx,cyy,cz);
      if(hit<1){
        const k=Math.max(0,hit-.04);
        cx=t.x+(cx-t.x)*k;cz=t.z+(cz-t.z)*k;cyy=py+(cyy-py)*k;
      }
    }
    const gy = this.wq.groundY(cx, cz, t.y || 0) + 0.25;
    if (cyy < gy) cyy = gy;
    this._apply(dt, cx, cyy, cz, px + fx * 2, py - 0.1 + sy * -0.6, pz + fz * 2, opt.fov ?? this.fov);
  }
  /** 第一人称：眼睛位置 + 相机朝向 yaw / fpPitch */
  firstPerson(dt, eye, opt = {}) {
    const cp = Math.cos(this.fpPitch), sp = Math.sin(this.fpPitch);
    const fx = Math.sin(this.yaw) * cp, fz = Math.cos(this.yaw) * cp;
    this._apply(dt, eye.x, eye.y, eye.z, eye.x + fx * 10, eye.y + sp * 10, eye.z + fz * 10, opt.fov ?? 70);
  }
  /** 车辆追尾：随车身朝向滞后跟随，速度越快越远、FOV 越大 */
  chase(dt, v, opt = {}) {
    const back = opt.back ?? 6.2, up = opt.up ?? 2.1;
    if (this._chaseYaw == null) this._chaseYaw = v.h;
    this._chaseYaw += wrapA(v.h + this.lookYaw - this._chaseYaw) * clamp(dt * (opt.stiff ?? 4), 0, 1);
    const sp = Math.abs(v.speed || 0);
    const k = clamp(sp / 25, 0, 1);
    const b = back + k * 1.6, fx = Math.sin(this._chaseYaw), fz = Math.cos(this._chaseYaw);
    let cx = v.x - fx * b, cz = v.z - fz * b, cy = (v.y || 0) + up + k * 0.3 - Math.sin(v.pitch || 0) * b;
    const tt = this.wq.rayLots(v.x, (v.y || 0) + 1.5, v.z, cx, cy, cz);
    if (tt < 1) { const d = Math.max(1.5, b * tt - 0.3); cx = v.x - fx * d; cz = v.z - fz * d; }
    this._apply(dt, cx, cy, cz, v.x + fx * 4, (v.y || 0) + 1.0 + Math.sin(v.pitch || 0) * 4, v.z + fz * 4, (opt.fov ?? 60) + k * 8);
  }
  /** 刚体固定点视角（引擎盖、驾驶位、公交车厢内）：local = 车身局部坐标（+x 左、+z 前） */
  mounted(dt, v, local, opt = {}) {
    const s = Math.sin(v.h), c = Math.cos(v.h);
    const point = vehiclePoint(v, local.x, local.y, local.z);
    const wx = point.x, wz = point.z, wy = point.y;
    const yaw = v.h + this.lookYaw, p = this.lookPitch + (opt.pitch || 0) + (v.pitch || 0);
    const cp = Math.cos(p);
    const tx = wx + Math.sin(yaw) * cp * 10, tz = wz + Math.cos(yaw) * cp * 10, ty = wy + Math.sin(p) * 10;
    this._apply(dt, wx, wy, wz, tx, ty, tz, opt.fov ?? 68, opt.roll || 0);
  }
  _apply(dt, x, y, z, tx, ty, tz, fov, roll = 0) {
    if (this.shake > 0) {
      // 惯性冲击沿视线衰减，不让画面逐帧随机左右跳。
      if (!this._pulsePeak || this.shake > this._pulseLast) this._pulsePeak = this.shake;
      const phase = 1 - this.shake / this._pulsePeak;
      const impulse = Math.sin(Math.PI * phase) * this.shake;
      const scale = .035 * impulse / Math.max(.1, Math.hypot(tx-x,tz-z));
      x += (tx-x)*scale; z += (tz-z)*scale; y -= impulse*.018;
      this._pulseLast = this.shake = Math.max(0, this.shake - dt * 1.8);
    }
    _o.position.set(x, y, z); _o.up.set(0, 1, 0); _o.lookAt(tx, ty, tz);
    if (roll) _o.rotateZ(roll);
    const cam = this.cam;
    if (this._blendT < 1) {
      this._blendT = Math.min(1, this._blendT + dt / this._blendDur);
      const k = this._blendT * this._blendT * (3 - 2 * this._blendT);
      cam.position.lerpVectors(this._fromPos, _o.position, k);
      _q.copy(this._fromQ).slerp(_o.quaternion, k); cam.quaternion.copy(_q);
      cam.fov = lerp(this._fromFov, fov, k);
    } else {
      cam.position.copy(_o.position); cam.quaternion.copy(_o.quaternion);
      cam.fov += (fov - cam.fov) * clamp(dt * 4, 0, 1);
    }
    cam.updateProjectionMatrix();
  }
  get blending() { return this._blendT < 1; }
  forwardYaw() { return this.yaw; }
}
export { _v as tmpVec };
