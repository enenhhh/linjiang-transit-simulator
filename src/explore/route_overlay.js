// 导航路线的大世界显示：地面流动箭头带（步行/公交段）+ 关键点光柱与标签（进站口/换乘/出站口/目的地）
// 数据来自 TransitPhone._planRouteData(plan)：{ legs:[{points,color,dash,width}], navStops:[{x,z,label}] }
import * as THREE from 'three';

function chevronTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 64);
  g.fillStyle = '#fff';
  g.beginPath(); g.moveTo(8, 8); g.lineTo(40, 32); g.lineTo(8, 56); g.lineTo(22, 56); g.lineTo(54, 32); g.lineTo(22, 8); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function labelTex(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(10,20,30,.82)'; g.strokeStyle = 'rgba(41,211,255,.9)'; g.lineWidth = 3;
  g.beginPath(); g.roundRect(4, 6, 248, 52, 14); g.fill(); g.stroke();
  g.fillStyle = '#fff'; g.font = '700 28px "Noto Sans SC","Microsoft YaHei",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 33, 232);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class RouteOverlay {
  constructor(scene, groundY) {
    this.scene = scene; this.groundY = groundY;
    this.root = new THREE.Group(); this.root.visible = false; scene.add(this.root);
    this.tex = chevronTex();
    this.items = []; this.stops = []; this.key = null; this.done = false;
  }

  clear() {
    for (const o of this.items) { o.geometry?.dispose(); if (o.material?.map && o.material.map !== this.tex) o.material.map.dispose(); o.material?.dispose?.(); this.root.remove(o); }
    this.items = []; this.stops = []; this.key = null; this.done = false; this.root.visible = false;
  }

  /** key：用来判断是否同一个方案 */
  set(data, key) {
    this.clear(); this.key = key; this.keep = !!(data && data.keep);
    if (!data) return;
    for (const leg of data.legs || []) {
      const pts = leg.points; if (!pts || pts.length < 2) continue;
      const m = this._ribbon(pts, leg.color || '#29d3ff', leg.width || (leg.dash ? 1.5 : 2.4), !!leg.useY);
      if (m) { this.root.add(m); this.items.push(m); }
    }
    for (const s of data.navStops || []) this._beacon(s);
    this.root.visible = this.items.length > 0;
  }

  _ribbon(pts, color, width, useY = false) {
    // 按 6 m 重采样并贴地
    const S = [], step = 6; let carry = 0;
    // 点自带高度（行车路线：高架 / 匝道上要贴着桥面，不能落到桥下的地面）时沿用，否则查地面高度
    const hasY = useY && pts[0].y != null;
    S.push({ x: pts[0].x, z: pts[0].z, y: pts[0].y });
    for (let i = 1; i < pts.length; i++) {
      let ax = S[S.length - 1].x, az = S[S.length - 1].z, ay = S[S.length - 1].y; const bx = pts[i].x, bz = pts[i].z, by = pts[i].y;
      let d = Math.hypot(bx - ax, bz - az);
      while (d >= step) { const t = step / d; ax += (bx - ax) * t; az += (bz - az) * t; if (hasY) ay += (by - ay) * t; S.push({ x: ax, z: az, y: ay }); d = Math.hypot(bx - ax, bz - az); }
      if (d > 0.5 && i === pts.length - 1) S.push({ x: bx, z: bz, y: by });
    }
    void carry;
    if (S.length < 2) return null;
    const n = S.length, pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), idx = [];
    let cum = 0;
    for (let i = 0; i < n; i++) {
      const a = S[Math.max(0, i - 1)], b = S[Math.min(n - 1, i + 1)];
      let dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      if (i) cum += Math.hypot(S[i].x - S[i - 1].x, S[i].z - S[i - 1].z);
      const y = (hasY ? S[i].y : this.groundY(S[i].x, S[i].z)) + 0.28, hw = width / 2;
      pos.set([S[i].x - dz * hw, y, S[i].z + dx * hw, S[i].x + dz * hw, y, S[i].z - dx * hw], i * 6);
      uv.set([cum / (width * 1.6), 0, cum / (width * 1.6), 1], i * 4);
      if (i < n - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({ map: this.tex, color: new THREE.Color(color), transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const m = new THREE.Mesh(g, mat); m.renderOrder = 20; m.frustumCulled = false; return m;
  }

  _beacon(s) {
    const y = s.y != null ? s.y : this.groundY(s.x, s.z), last = s.label === '目的地' || !!s.last;
    const col = last ? 0xffc23a : 0x29d3ff;
    const g = new THREE.CylinderGeometry(0.7, 0.7, 60, 16, 1, true); g.translate(0, 30, 0);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.position.set(s.x, y, s.z); m.renderOrder = 21; m.frustumCulled = false;
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.2, 2.0, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    ring.position.set(s.x, y + 0.3, s.z); ring.renderOrder = 21;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex(s.label || ''), transparent: true, depthTest: false, sizeAttenuation: false }));
    sp.scale.set(0.2, 0.05, 1); sp.position.set(s.x, y + 9, s.z); sp.renderOrder = 30;
    for (const o of [m, ring, sp]) { this.root.add(o); this.items.push(o); }
    this.stops.push({ x: s.x, z: s.z, last });
  }

  update(dt, p) {
    if (!this.root.visible) return;
    this.tex.offset.x -= dt * 0.9;
    const L = this.stops[this.stops.length - 1];
    if (L && L.last && !this.keep && Math.hypot(L.x - p.x, L.z - p.z) < 18) { this.root.visible = false; this.done = true; }
  }

  dispose() { this.clear(); this.tex.dispose(); this.scene.remove(this.root); }
}
