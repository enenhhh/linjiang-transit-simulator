import { cullInstances } from '../visible_geometry.js';
// 共享单车停放点：公交站旁、地铁出入口旁、主要信号路口转角（确定性随机生成）
// 只为玩家 300 m 内的停放点生成实例（InstancedMesh，一种颜色一次 draw call）
import * as THREE from 'three';
import { stopExtent } from '../stop_zones.js';
import { shareBikeInstGeometry } from '../vehicles.js';
import { mulberry32, fromLocal } from './util.js';

const COLORS = [0xf2b705, 0x1e88e5];     // 黄色 / 蓝色两个品牌
const NEAR = 300;

export class ShareBikeDocks {
  constructor(scene, city, wq) {
    this.scene = scene; this.city = city; this.wq = wq;
    this.docks = []; this.strays = [];
    this._generate();
    this._grid = new Map();
    for (const d of this.docks) { const k = this._key(d.x, d.z); if (!this._grid.has(k)) this._grid.set(k, []); this._grid.get(k).push(d); }
    this._lastX = Infinity; this._lastZ = Infinity; this._dirty = true;
    if (scene) this._initRender();
  }
  _key(x, z) { return Math.floor(x / 100) * 100003 + Math.floor(z / 100); }
  _ok(x, z) {
    const s = this.wq.surface(x, z);
    if (s.kind !== 'walk' && s.kind !== 'ground') return false;
    const p = this.wq.pushOutLots(x, z, 1.2);
    if (p.hit) return false;
    if (this.wq.inWater(x, z, 3) || this.wq.inLandmark(x, z, 2)) return false;
    if (this.wq.crosswalkAt(x, z, 3)) return false;
    for (const d of this.docks) if (Math.abs(d.x - x) < 25 && Math.abs(d.z - z) < 25) return false;
    return true;
  }
  _add(x, z, h, src, rnd) {
    if (!this._ok(x, z)) return false;
    const cap = 6 + Math.floor(rnd() * 7);
    const n = Math.max(1, Math.floor(cap * (0.3 + rnd() * 0.65)));
    this.docks.push({ id: this.docks.length, x, z, h, cap, n, src, color: rnd() < 0.62 ? 0 : 1, seed: Math.floor(rnd() * 1e6) });
    return true;
  }
  _generate() {
    const city = this.city, rnd = mulberry32((city.seed || 1) ^ 0xb1c7c1e);
    // 1) 公交站：留出整个候车区及半排单车的净空，人行道外侧
    for (const st of city.stops) {
      if (!st.lines || !st.lines.length || rnd() > 0.55) continue;
      const e = city.edges[st.edge]; const sw = this.wq.swOf(e);
      if (sw < 3.5) continue;
      const lat = Math.min(1.8, sw - 3.6);
      const p = fromLocal(st.x, st.z, st.h, 13 + (st.brt ? 9 : stopExtent(st)), lat);
      this._add(p.x, p.z, st.h, 'stop', rnd);
    }
    // 2) 地铁出入口：出入口两侧 7 m 处择一
    for (const S of (city.metro && city.metro.stations) || []) {
      S.entrances.forEach((en, i) => {
        if (i > 1 && rnd() < 0.5) return;
        for (const side of rnd() < 0.5 ? [1, -1] : [-1, 1]) {
          const p = fromLocal(en.x, en.z, en.h, 0, side * 7);
          if (this._add(p.x, p.z, en.h, 'metro', rnd)) break;
        }
      });
    }
    // 3) 信号路口转角
    for (const n of city.nodes) {
      if (!n.signal || rnd() > 0.4) continue;
      const e = city.edges[n.edges[Math.floor(rnd() * n.edges.length)]]; if (!e) continue;
      const sw = this.wq.swOf(e); if (sw < 3.5) continue;
      const ds = e.a === n.id ? 1 : -1, h = Math.atan2(e.dir.x * ds, e.dir.z * ds);
      const R = city.nodeRadius(n);
      const side = rnd() < 0.5 ? 1 : -1;
      const p = fromLocal(n.x, n.z, h, R + 7, side * (city.edgeHalfWidth(e) + sw * 0.72));
      this._add(p.x, p.z, h, 'junction', rnd);
    }
  }

  // ---------------- 查询 ----------------
  nearest(x, z, r = 3, y = 0) {
    if (Math.abs(y) > 1.1) return null;
    let best = null, bd = r;
    const gx = Math.floor(x / 100), gz = Math.floor(z / 100);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const d of this._grid.get((gx + i) * 100003 + gz + j) || []) {
      const dd = this._distToDock(d, x, z); if (dd < bd) { bd = dd; best = d; }
    }
    return best ? { dock: best, d: bd } : null;
  }
  /** 到停放区矩形（沿 h 方向长 cap*0.75 m、宽 2 m）的距离 */
  _distToDock(d, x, z) {
    const s = Math.sin(d.h), c = Math.cos(d.h), dx = x - d.x, dz = z - d.z;
    const f = dx * s + dz * c, r = -dx * c + dz * s, L = d.cap * 0.75 / 2 + 0.4;
    return Math.hypot(Math.max(0, Math.abs(f) - L), Math.max(0, Math.abs(r) - 1.0));
  }
  docksNear(x, z, r) {
    const out = [];
    const g0 = Math.floor((x - r) / 100), g1 = Math.floor((x + r) / 100), h0 = Math.floor((z - r) / 100), h1 = Math.floor((z + r) / 100);
    for (let i = g0; i <= g1; i++) for (let j = h0; j <= h1; j++) for (const d of this._grid.get(i * 100003 + j) || []) if (Math.hypot(d.x - x, d.z - z) < r) out.push(d);
    return out;
  }
  nearestStray(x, z, r = 2.2, y = 0) {
    let best = null, bd = r;
    for (const b of this.strays) { if (Math.abs((b.y || 0) - y) > 1.1) continue; const d = Math.hypot(b.x - x, b.z - z); if (d < bd) { bd = d; best = b; } }
    return best ? { stray: best, d: bd } : null;
  }
  /** 停放点里第 i 辆车的位置（取车/还车动画用） */
  slotPos(d, i) {
    const off = (i - (d.cap - 1) / 2) * 0.75;
    return fromLocal(d.x, d.z, d.h, off, 0);
  }
  take(d) { if (!d || d.n <= 0) return null; d.n--; this._dirty = true; return { pos: this.slotPos(d, d.n), color: COLORS[d.color] }; }
  put(d) { if (!d || d.n >= d.cap) return false; d.n++; this._dirty = true; return true; }
  addStray(x, z, h, color = COLORS[0], y = 0) { this.strays.push({ x, y, z, h, color }); this._dirty = true; }
  takeStray(b) { const i = this.strays.indexOf(b); if (i >= 0) { this.strays.splice(i, 1); this._dirty = true; return true; } return false; }

  // ---------------- 渲染 ----------------
  _initRender() {
    const MAX = 360;
    this.meshes = COLORS.map(col => {
      const m = new THREE.InstancedMesh(shareBikeInstGeometry(col), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 }), MAX);
      m.count = 0; m.frustumCulled = false; m.castShadow = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      cullInstances(m);
      this.scene.add(m); return m;
    });
    // 地面停放框：canvas 贴图（白框 + 自行车标志），略高于人行道顶面并用 polygonOffset 防止 Z 冲突
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 256, 64); g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 5; g.strokeRect(4, 4, 248, 56);
    g.fillStyle = 'rgba(255,255,255,0.85)'; g.font = '700 26px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('P  ⚲', 128, 33);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false, opacity: 0.85 });
    const pg = new THREE.PlaneGeometry(1, 1); pg.rotateX(-Math.PI / 2);
    this.frames = new THREE.InstancedMesh(pg, mat, 120);
    this.frames.count = 0; this.frames.frustumCulled = false; this.frames.renderOrder = 1;
    this.scene.add(this.frames);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._y = new THREE.Vector3(0, 1, 0);
  }
  update(px, pz) {
    if (!this.scene) return;
    if (!this._dirty && Math.hypot(px - this._lastX, pz - this._lastZ) < 25) return;
    this._dirty = false; this._lastX = px; this._lastZ = pz;
    const cnt = COLORS.map(() => 0), M = this._m;
    let fi = 0;
    const put = (ci, x, y, z, h) => {
      const mesh = this.meshes[ci]; if (cnt[ci] >= mesh.instanceMatrix.count) return;
      this._p.set(x, y, z); this._q.setFromAxisAngle(this._y, h); this._s.set(1, 1, 1);
      M.compose(this._p, this._q, this._s); mesh.setMatrixAt(cnt[ci]++, M);
    };
    this.visibleDocks = [];
    for (const d of this.docksNear(px, pz, NEAR)) {
      this.visibleDocks.push(d);
      const y = this.wq.groundY(d.x, d.z);
      d.y = y;
      if (fi < this.frames.instanceMatrix.count) {
        this._p.set(d.x, y + 0.012, d.z); this._q.setFromAxisAngle(this._y, d.h); this._s.set(2.0, 1, d.cap * 0.75 + 0.6);
        M.compose(this._p, this._q, this._s); this.frames.setMatrixAt(fi++, M);
      }
      const r = mulberry32(d.seed);
      for (let i = 0; i < d.n; i++) {
        const p = this.slotPos(d, i);
        put(d.color, p.x, y, p.z, d.h + Math.PI / 2 + (r() - 0.5) * 0.25);
      }
    }
    for (const b of this.strays) if (Math.hypot(b.x - px, b.z - pz) < NEAR) put(COLORS.indexOf(b.color) >= 0 ? COLORS.indexOf(b.color) : 0, b.x, this.wq.groundY(b.x, b.z, b.y || 0), b.z, b.h);
    this.meshes.forEach((m, i) => { m.count = cnt[i]; m.instanceMatrix.needsUpdate = true; });
    this.frames.count = fi; this.frames.instanceMatrix.needsUpdate = true;
  }
  dispose() {
    if (!this.scene) return;
    for (const m of this.meshes || []) { this.scene.remove(m); m.dispose?.(); m.material.dispose(); }
    if (this.frames) { this.scene.remove(this.frames); this.frames.dispose?.(); this.frames.geometry.dispose(); this.frames.material.map?.dispose(); this.frames.material.dispose(); }
  }
}
export { COLORS as BIKE_COLORS };
