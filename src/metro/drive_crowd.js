// 驾驶模式站台客流：当前停站站台上的候车/上下车乘客（全部为一个 InstancedMesh，1 次 draw call）。
// 人数按 ops 的候车人数与上下车剩余量缩放（最多 90 人可见）；候车乘客排在屏蔽门两侧，开门后先下后上：
// 下车乘客从车门走出、离开站台；上车乘客走向车门进入车厢。
import * as THREE from 'three';
import { sharedTrainGeos } from './render_train.js';
import { metroMats } from './render.js';
import { toLayers } from './render_util.js';

const MAXN = 90;
let seed = 7; const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

export class PlatformCrowd {
  constructor(scene, ops) {
    this.ops = ops; this.LA = ops.layout;
    const sh = sharedTrainGeos(), mats = metroMats();
    this.mesh = new THREE.InstancedMesh(sh.paxStand, mats.pax, MAXN); this.mesh.count = 0; this.mesh.frustumCulled = false;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAXN * 3).fill(1), 3);
    toLayers(this.mesh); scene.add(this.mesh);
    this.agents = []; this.key = null; this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1); this._c = new THREE.Color(); this._e = new THREE.Euler();
  }
  _setup(t, st) {
    const P = this.LA.platformOf(t.lineId, st.stationId, st.track); if (!P) { this.P = null; return; }
    const T = this.LA.lines.get(t.lineId).tracks[st.track];
    this.P = P; this.agents = [];
    // 屏蔽门处的站台内法线（指向站台内侧）与切向
    this.doors = P.psd.map(q => { const c = T.pointAtD(q.d); let nx = q.x - c.x, nz = q.z - c.z; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; return { x: q.x, y: q.y, z: q.z, nx, nz, tx: -nz, tz: nx, used: 0 }; });
    const wait=this.ops.platformWaiting(st.stationId,t.lineId,st.track);
    const n=Math.min(MAXN-10,wait); this._alightSpawned=false;
    for (let i = 0; i < n; i++) this._spawnWait();
    this.boardStart = null; this.alightDone = false;
  }
  _spawnWait() {
    const D = this.doors[Math.floor(R() * this.doors.length)], row = D.used++, side = row % 2 ? 1 : -1, k = Math.floor(row / 2);
    const lat = side * (0.55 + R() * 0.25), back = 0.6 + k * 0.55 + R() * 0.2;
    this.agents.push({ kind: 'wait', door: D, x: D.x + D.nx * back + D.tx * lat, z: D.z + D.nz * back + D.tz * lat, y: D.y, h: Math.atan2(-D.nx, -D.nz) + (R() - 0.5) * 0.6, sp: 1.1 + R() * 0.4, col: this._col(), ph: R() * 6 });
  }
  _col() { return [R(), 0.25 + R() * 0.35, 0.28 + R() * 0.38]; }
  update(dt, t) {
    if (!t) return;
    const st = t.path.stops[t.stopIdx];
    const near = st && (t.state !== 'run' || st.d - t.d < 420) && Math.abs(st.d - t.d) < 420;
    const key = near ? `${st.stationId}:${st.track}:${t.dir}:${t.stopIdx}:${t.path.meta.lineId}` : null;
    if (key !== this.key) { this.key = key; if (near) this._setup(t, st); else { this.P = null; this.agents = []; } }
    if (!this.P) { this.mesh.count = 0; return; }
    const open=!!t.flowExchange && t.doors.anyOpen && t.state!=='run';
    if(!open && !this._alightSpawned) {
      const goal=Math.min(MAXN-10,this.ops.platformWaiting(st.stationId,t.lineId,st.track));
      while(this.agents.length<goal)this._spawnWait();
      if(this.agents.length>goal)this.agents.length=goal;
    }
    // 下车：开门后按 alightLeft 生成
    if (open && !this._alightSpawned) {
      this._alightSpawned=true; this._a0=t.flowExchange.alighted; this._b0=t.flowExchange.boarded;
      const left=this.ops.platformWaiting(st.stationId,t.lineId,st.track);
      const total=Math.min(MAXN-10,left+this._b0);
      while(this.agents.length<total)this._spawnWait();
      this._visibleBoard=Math.min(this.agents.length,Math.round(this.agents.length*this._b0/Math.max(1,left+this._b0)));
      const n = Math.min(MAXN - this.agents.length, this._a0);
      for (let i = 0; i < n; i++) {
        const D = this.doors[i % this.doors.length], lat = (R() - 0.5) * 0.9, dirT = R() < 0.5 ? -1 : 1;
        this.agents.push({ kind: 'alight', door: D, x: D.x - D.nx * 0.9 + D.tx * lat, z: D.z - D.nz * 0.9 + D.tz * lat, y: D.y, h: 0, delay: Math.floor(i / this.doors.length) * 1.1 + R() * 0.6, stage: 0, dirT, sp: 1.2 + R() * 0.3, col: this._col(), ph: R() * 6 });
      }
    }
    if (open && this._alightSpawned && this._b0<t.flowExchange.boarded) {
      const extra=t.flowExchange.boarded-this._b0;
      for(let i=0;i<extra && this.agents.length<MAXN-5;i++)this._spawnWait();
      this._b0=t.flowExchange.boarded; this._visibleBoard=Math.min(this.agents.length,this._visibleBoard+extra);
    }
    if (!open && t.state === 'run') this._alightSpawned = false;
    // 上车：随 boardLeft 下降，按比例让候车乘客走向车门
    if (open && t.alightLeft < 0.5) {
      const frac = this._b0 > 0.5 ? 1 - t.boardLeft / this._b0 : 1;
      const waiting = this.agents.filter(a => a.kind === 'wait'), total = waiting.length + this.agents.filter(a => a.kind === 'board' || a.kind === 'gone').length;
      const want = Math.round(frac * this._visibleBoard) - (total - waiting.length);
      waiting.sort((a, b) => Math.hypot(a.x - a.door.x, a.z - a.door.z) - Math.hypot(b.x - b.door.x, b.z - b.door.z));
      for (let i = 0; i < want && i < waiting.length; i++) { waiting[i].kind = 'board'; waiting[i].stage = 0; }
    }
    // 运动
    const keep = [];
    for (const a of this.agents) {
      const D = a.door;
      let tx = a.x, tz = a.z;
      if (a.kind === 'alight') {
        if (a.delay > 0) { a.delay -= dt; keep.push(a); continue; }
        if (a.stage === 0) { tx = D.x + D.nx * 3.2; tz = D.z + D.nz * 3.2; if (Math.hypot(tx - a.x, tz - a.z) < 0.3) { a.stage = 1; a.walk = 0; } }
        else { tx = a.x + D.tx * a.dirT * 2; tz = a.z + D.tz * a.dirT * 2; a.walk += a.sp * dt; if (a.walk > 16) continue; }
      } else if (a.kind === 'board') {
        if (a.stage === 0) { tx = D.x + D.nx * 0.3; tz = D.z + D.nz * 0.3; if (Math.hypot(tx - a.x, tz - a.z) < 0.25) a.stage = 1; }
        else { tx = D.x - D.nx * 1.6; tz = D.z - D.nz * 1.6; if (Math.hypot(tx - a.x, tz - a.z) < 0.3) { a.kind = 'gone'; continue; } }
      } else if (a.kind === 'gone') continue;
      const dx = tx - a.x, dz = tz - a.z, L = Math.hypot(dx, dz);
      if (L > 0.02 && a.kind !== 'wait') { const s = Math.min(L, a.sp * dt); a.x += dx / L * s; a.z += dz / L * s; a.h = Math.atan2(dx, dz); a.ph += dt * 9; }
      keep.push(a);
    }
    // “gone” 计入已上车人数（用于比例计算）
    this.agents = keep.concat(this.agents.filter(a => a.kind === 'gone'));
    let n = 0;
    for (const a of this.agents) {
      if (a.kind === 'gone' || n >= MAXN) continue;
      const bob = a.kind !== 'wait' && !(a.delay > 0) ? Math.abs(Math.sin(a.ph)) * 0.035 : 0;
      this._e.set(0, a.h, 0); this._q.setFromEuler(this._e); this._v.set(a.x, a.y + bob, a.z);
      this._m.compose(this._v, this._q, this._s); this.mesh.setMatrixAt(n, this._m);
      this.mesh.setColorAt(n, this._c.setHSL(a.col[0], a.col[1], a.col[2])); n++;
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.dispose(); }
}
