import * as THREE from 'three';
import { vehiclePoint } from './road_vehicle.js';

export const CAM_MODES = ['driver', 'cabin', 'upper', 'rear', 'follow', 'door', 'top'];   // upper：双层车的上层前排（只有双层车才会切到）
export const CAM_LABEL = { driver: '驾驶位', cabin: '车内', upper: '上层前排', rear: '倒车影像', follow: '车外跟随', door: '车门侧', top: '俯视' };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** 相机控制：驾驶位 / 车内 / 跟随（可拖动环视）/ 车门侧 / 俯视 */
export class CameraRig {
  constructor(camera) {
    this.cam = camera; this.mode = 'driver';
    this.pos = new THREE.Vector3(); this.look = new THREE.Vector3();
    this.yaw = 0; this._init = false;
    this._v = new THREE.Vector3(); this._t = new THREE.Vector3();
    // 自由观察
    this.lookYaw = 0; this.lookPitch = 0; this.zoom = 1;
    this.drag = null; this._dragMoved = 0; this._lastDragT = 0;
    this._el = null;
  }

  get inside() { return this.mode === 'driver' || this.mode === 'cabin' || this.mode === 'upper'; }

  next() {
    let i = CAM_MODES.indexOf(this.mode);
    do { i = (i + 1) % CAM_MODES.length; } while (CAM_MODES[i] === 'upper' && !this.upperOK);
    this.mode = CAM_MODES[i];
    this.lookYaw = 0; this.lookPitch = 0; this.zoom = 1;
    this._init = false; this.yaw = 0;
    return this.mode;
  }

  /**
   * 缩放一步：dir > 0 拉近，< 0 拉远。滚轮、键盘 +/-、双指捏合、手柄共用（修复轮 2 · D07）。
   * 车外跟随时 zoom 是距离倍率（越小越近），车内时是焦距倍率（越大越近）；以前滚轮在车内方向是反的。
   */
  zoomBy(dir, k = 0.08) {
    if (this.mode !== 'follow' && !this.inside) return false;
    const d = Math.sign(dir) || 0;
    this.zoom = clamp(this.zoom * (this.mode === 'follow' ? 1 - d * k : 1 + d * k), 0.55, 2.2);
    return true;
  }
  /** 环视：dx / dy 为像素等效量（向右拖为正）。鼠标 / 触屏拖动和手柄右摇杆共用 */
  lookBy(dx, dy) {
    this._lastDragT = performance.now();
    if (this.mode === 'door' || this.mode === 'top' || this.mode === 'rear') return;
    if (this.mode === 'follow') {
      // 向右拖 = 绕到车身右侧观察
      this.lookYaw = clamp(this.lookYaw + dx * 0.006, -Math.PI, Math.PI);
      this.lookPitch = clamp(this.lookPitch - dy * 0.004, -0.35, 0.9);
      this._init = true;
    } else {
      // 车内：向右拖 = 视线向右
      this.lookYaw = clamp(this.lookYaw - dx * 0.005, -2.3, 2.3);
      this.lookPitch = clamp(this.lookPitch - dy * 0.004, -0.55, 0.55);
    }
  }

  /** 拖动画面环视：鼠标/触屏均可，松手后行驶中缓慢回正；触屏双指捏合缩放 */
  bind(el) {
    if (!el || this._el) return;
    this._el = el;
    const pts = new Map(); let pinch = null;
    const span = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    const down = (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.isPrimary) { pts.clear(); pinch = null; }   // 新的一次触摸：清掉可能残留的指针记录
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (pts.size === 2) { pinch = { d: span(), zoom: this.zoom }; this.drag = null; return; }   // 第二根手指落下：改为捏合缩放
      if (this.drag || pts.size > 2) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this._dragMoved = 0; this._lastDragT = performance.now();
    };
    const move = (e) => {
      const q = pts.get(e.pointerId); if (q) { q.x = e.clientX; q.y = e.clientY; }
      if (pinch && pts.size >= 2) {
        const r = span() / pinch.d;                    // r > 1：两指张开 = 拉近
        if (this.mode === 'follow') this.zoom = clamp(pinch.zoom / r, 0.55, 2.2);
        else if (this.inside) this.zoom = clamp(pinch.zoom * r, 0.55, 2.2);
        this._lastDragT = performance.now(); e.preventDefault();
        return;
      }
      if (!this.drag || e.pointerId !== this.drag.id) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      this.drag.x = e.clientX; this.drag.y = e.clientY;
      this._dragMoved += Math.abs(dx) + Math.abs(dy);
      this.lookBy(dx, dy);
      if (Math.abs(dx) + Math.abs(dy) > 2) e.preventDefault();
    };
    const up = (e) => {
      pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
      if (!this.drag || e.pointerId !== this.drag.id) return;
      this.drag = null; this._lastDragT = performance.now();
    };
    const wheel = (e) => { if (this.zoomBy(-e.deltaY)) e.preventDefault(); };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    this._unbind = () => {
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel); this._el = null;
    };
  }

  dispose() { if (this._unbind) this._unbind(); }

  _autoCenter(dt, speed) {
    if (this.drag) return;
    const idle = performance.now() - this._lastDragT;
    if (idle < 1400 || Math.abs(speed) < 1.5) return;
    const k = Math.min(1, dt * (this.inside ? 1.6 : 1.1));
    this.lookYaw += (0 - this.lookYaw) * k;
    this.lookPitch += (0 - this.lookPitch) * k;
  }

  update(dt, bus, mesh, steer = 0) {
    const cam = this.cam, h = bus.h;
    const fx = Math.sin(h), fz = Math.cos(h), rx = -fz, rz = fx;
    const ud = mesh.userData;
    this._autoCenter(dt, bus.speed || 0);

    this.upperOK = !!(ud.type && ud.type.decks === 2);
    if (this.mode === 'upper' && !this.upperOK) this.mode = 'cabin';
    if (this.mode === 'driver' || this.mode === 'cabin' || this.mode === 'upper') {
      mesh.updateWorldMatrix(true,false); // Only the bus transform is needed to place the eye.
      let eye;
      if (this.mode === 'driver') eye = this._v.copy(ud.driverEye).applyMatrix4(mesh.matrixWorld);
      else if (this.mode === 'upper') {
        // 坐在上层最前排（右侧靠过道的那个座位），前面没有别的座椅挡着
        if (ud._upEye === undefined) { let b = null; for (const s of ud.seats || []) if (s.upper && s.x < 0 && s.x > -0.7 && (!b || s.z > b.z)) b = s; ud._upEye = b ? [b.x, b.y + 1.18, b.z + 0.12] : [-0.42, 3.57, (ud.length || 11.3) / 2 - 1.75]; }
        eye = this._v.set(ud._upEye[0], ud._upEye[1], ud._upEye[2]).applyMatrix4(mesh.matrixWorld);
      } else {
        const local = this._v.set(0.05, (ud.type && ud.type.decks === 2 ? 2.3 : (ud.height || 3.2)) - (ud.type && ud.type.decks === 2 ? 0.55 : 1.15), -1.6);
        eye = local.applyMatrix4(mesh.matrixWorld);
      }
      cam.position.copy(eye);
      cam.fov = (cam.aspect > 1.9 ? 66 : 58) - (this.zoom - 1) * 12;
      const yaw = h + this.lookYaw - (this.mode === 'driver' ? steer * 0.5 : 0);
      const pitch = (this.mode === 'driver' ? -0.08 : -0.03) + this.lookPitch + (bus.pitch || 0);
      const cp = Math.cos(pitch);
      this._t.set(eye.x + Math.sin(yaw) * cp * 20, eye.y + Math.sin(pitch) * 20, eye.z + Math.cos(yaw) * cp * 20);
      cam.lookAt(this._t);
    } else if (this.mode === 'rear') {
      const L = ud.length || 12, back = L / 2 + 1.1;
      const eye = vehiclePoint(bus, 0, 2.15, -back), target = vehiclePoint(bus, 0, 0.35, -back - 20);
      cam.position.set(eye.x, eye.y, eye.z);
      cam.fov = 66;
      cam.lookAt(target.x, target.y, target.z);
    } else if (this.mode === 'follow') {
      const first = !this._init;
      if (!this._init) { this.yaw = h; this._init = true; }
      let d = h - this.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      this.yaw += d * Math.min(1, dt * 2.2);
      const baseDist = ((ud.length || 12) * 1.25 + 4) * this.zoom;
      const yaw = this.yaw + this.lookYaw;
      const cp = Math.cos(this.lookPitch);
      const tx = bus.x - Math.sin(yaw) * baseDist * cp;
      const tz = bus.z - Math.cos(yaw) * baseDist * cp;
      const ty = (bus.y || 0) + 4.2 + baseDist * Math.sin(this.lookPitch) + 1.6;
      this._t.set(tx, Math.max((bus.y || 0) + 1.4, ty), tz);
      cam.position.lerp(this._t, first ? 1 : Math.min(1, (this.drag ? 22 : 6) * dt));
      cam.fov = 60 - (this.zoom - 1) * 8;
      cam.lookAt(bus.x + fx * 4, (bus.y || 0) + 2, bus.z + fz * 4);
    } else if (this.mode === 'door') {
      const L = ud.length || 12;
      cam.position.set(bus.x + rx * 5 + fx * (L * 0.5 + 2), (bus.y || 0) + 2.4, bus.z + rz * 5 + fz * (L * 0.5 + 2));
      cam.fov = 62;
      cam.lookAt(bus.x - fx * L * 0.3 + rx * 1.2, (bus.y || 0) + 1.4, bus.z - fz * L * 0.3 + rz * 1.2);
    } else {
      this._t.set(bus.x - fx * 6, (bus.y || 0) + 60, bus.z - fz * 6);
      cam.position.lerp(this._t, this._init ? Math.min(1, dt * 3) : 1); this._init = true;
      cam.fov = 55;
      cam.lookAt(bus.x + fx * 10, bus.y || 0, bus.z + fz * 10);
    }
    cam.updateProjectionMatrix();
  }
}
