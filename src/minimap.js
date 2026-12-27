// 小地图 / 大地图绘制
import { metroNet } from './transit_plan.js';
import { StaticViewIndex } from './static_view_index.js';
const STYLE = {
  highway: ['#ff9800', 4.5], expressway: ['#ffd54f', 3.5], arterial: ['#f0f0f0', 3], secondary: ['#9aa3ad', 2], branch: ['#55606b', 1.2],
};

// 小地图在移动车头附近反复绘制。先排除整个不入镜的路径，避免每次把全城
// 地铁和河流投影到 Canvas；不裁断单条路径，保留圆角、虚线起点和拼接顺序。
const pathBoxes = new WeakMap();
function outside(pts, cx, cz, radius) {
  let b = pathBoxes.get(pts);
  if (!b) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const p of pts) {
      x0 = Math.min(x0, p.x); z0 = Math.min(z0, p.z);
      x1 = Math.max(x1, p.x); z1 = Math.max(z1, p.z);
    }
    pathBoxes.set(pts, b = { x0, z0, x1, z1 });
  }
  return b.x0 > cx + radius || b.x1 < cx - radius || b.z0 > cz + radius || b.z1 < cz - radius;
}
function within(s, cx, cz, r) {
  return Math.min(Math.abs(s.ax - cx), Math.abs(s.bx - cx)) <= r &&
    Math.min(Math.abs(s.az - cz), Math.abs(s.bz - cz)) <= r;
}

const pointBox=p=>[p.x,p.z,p.x,p.z];
const stopIndexes=new WeakMap();
export function nearMapStops(city,x,z,r){
  let record=stopIndexes.get(city);
  if(!record){
    // Geometry is the session's fixed city graph. Lines membership remains live.
    record={index:new StaticViewIndex(city.stops,pointBox)};
    stopIndexes.set(city,record);
  }
  const last=record.near;
  if(!last||Math.max(Math.abs(last.x-x),Math.abs(last.z-z))+r>=last.reach){
    const reach=r+240;
    record.near={x,z,reach,stops:record.index.rect(x-reach,z-reach,x+reach,z+reach)};
  }
  return record.near.stops.filter(st=>Math.abs(st.x-x)<r&&Math.abs(st.z-z)<r&&st.lines.length);
}

export class Minimap {
  constructor(city) {
    this.city = city;
    this.segs = city.edges.map(e => {
      const A = city.nodes[e.a], B = city.nodes[e.b];
      return { ax: A.x, az: A.z, bx: B.x, bz: B.z, cls: e.cls, closed: e.closed, elevated: e.gradeSep, ramp: e.ramp };
    });
    this.order = ['branch', 'secondary', 'arterial', 'expressway', 'highway'];
    this.roads = new Map(this.order.map(cls => [cls, []]));
    for (const seg of this.segs) this.roads.get(seg.cls)?.push(seg);
    this._roadIndex=new StaticViewIndex(this.segs,s=>[Math.min(s.ax,s.bx),Math.min(s.az,s.bz),Math.max(s.ax,s.bx),Math.max(s.az,s.bz)]);
  }
  // 在原筛选条件外多取 480 m，缓存只覆盖当前位置附近。缩放或移动出缓存
  // 时重新取候选；每次仍按原坐标和半径复筛，每个级别内维持原始道路顺序。
  _roadsNear(cx, cz, r) {
    const prev = this._near;
    if (prev && Math.max(Math.abs(prev.cx - cx), Math.abs(prev.cz - cz)) + r < prev.reach) return prev.roads;
    const reach = r + 480;
    const roads = new Map(this.order.map(cls=>[cls,[]]));
    for(const s of this._roadIndex.rect(cx-reach,cz-reach,cx+reach,cz+reach))if(within(s,cx,cz,reach))roads.get(s.cls)?.push(s);
    this._near = { cx, cz, reach, roads };
    return roads;
  }
  _roadsRect(cx,cz,vw,vh){
    const a=cx-vw,b=cz-vh,c=cx+vw,d=cz+vh;
    // Whole-city mode: the original grouped scan is cheaper than
    // building new arrays when the grid cannot exclude most geometry.
    if(!this._roadIndex.worthRect(a,b,c,d))return this.roads;
    const last=this._lastBigRoads;
    if(last&&last.a===a&&last.b===b&&last.c===c&&last.d===d)return last.roads;
    const roads=new Map(this.order.map(cls=>[cls,[]]));
    for(const s of this._roadIndex.rect(a,b,c,d))roads.get(s.cls)?.push(s);
    this._lastBigRoads={a,b,c,d,roads};
    return roads;
  }
  /** opt: {player:{x,z,h}, route:[{x,z}], stops:[{x,z,next,done,name}], ai:[{x,z,bus}], big,
   *       metro?: true | {lines?:true, entrances?:true, alpha?:0.45}  —— 可选：淡显地铁线、出入口图标（不传时与原来一致）
   *       view?: {mode:'route'|'city'|'free', cx, cz, scale} —— 大地图的视图（修复轮 2 · U12）。route 框住本线路，city 全城，
   *              free 用 cx / cz / scale。每次绘制会把实际用的 cx / cz / scale 和缩放范围 min / max 写回去，界面据此做缩放和平移 } */
  draw(ctx, w, h, big, opt) {
    const p = opt.player;
    const B = this.city.bounds;
    let scale, cx, cz, rot;
    if (big) {
      const V = opt.view;
      const fit = Math.min(w / (B.maxX - B.minX), h / (B.maxZ - B.minZ)) * 0.95;
      scale = fit; cx = (B.minX + B.maxX) / 2; cz = (B.minZ + B.maxZ) / 2; rot = 0;
      if (V && V.mode === 'free' && V.scale > 0) { scale = V.scale; cx = V.cx; cz = V.cz; }
      else if (V && V.mode === 'route' && opt.route && opt.route.length > 1) {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const q of opt.route) { if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.z < z0) z0 = q.z; if (q.z > z1) z1 = q.z; }
        scale = Math.min(0.6, Math.min(w / (x1 - x0 + 400), h / (z1 - z0 + 400)) * 0.92); cx = (x0 + x1) / 2; cz = (z0 + z1) / 2;
      }
      if (V) { V.cx = cx; V.cz = cz; V.scale = scale; V.min = fit * 0.8; V.max = 1.5; }
    } else {
      const range = 260 + Math.min(1, Math.abs(p.speed || 0) / 20) * 200; // 米（半宽）
      scale = Math.min(w, h) / 2 / range; cx = p.x; cz = p.z; rot = p.h;
    }
    // 世界 → 屏幕：上方为车头（小地图旋转），大地图北(-z)朝上
    const cr = Math.cos(rot), sr = Math.sin(rot);
    const T = (x, z) => {
      let dx = x - cx, dz = z - cz;
      if (big) return [w / 2 + dx * scale, h / 2 + dz * scale];
      // 前进方向 (sin h, cos h) 映射到屏幕上方
      const f = dx * sr + dz * cr, r = -dx * cr + dz * sr; // r: 右侧(-cos,sin)
      return [w / 2 + r * scale, h / 2 - f * scale];
    };
    ctx.fillStyle = 'rgba(8,14,22,0.85)'; ctx.fillRect(0, 0, w, h);
    const radius = (Math.hypot(w, h) * .5 + 5) / scale;  // 随车旋转也不截断四角
    if (this.city.water) {
      ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(40,110,150,0.6)';
      for (const r of this.city.water.rivers) { if (!big && outside(r.pts, cx, cz, radius + r.half)) continue; ctx.lineWidth = Math.max(2, r.half * 2 * scale); ctx.beginPath(); r.pts.forEach((pt, i) => { if (i % 2) return; const q = T(pt.x, pt.z); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.stroke(); }
    }
    // 大地图放大后路也跟着画粗一些；标签按缩放级别抽稀（见下）
    const k = big ? Math.max(0.6, Math.min(2.4, 0.6 + (scale - 0.04) * 7)) : 1;
    const margin = (Math.max(w, h) / scale) * 0.75;
    const vw = w / 2 / scale + 60, vh = h / 2 / scale + 60;   // 大地图视口的半宽 / 半高（米）
    const roads = big ? this._roadsRect(cx,cz,vw,vh) : this._roadsNear(cx, cz, margin + 400);
    for (const cls of this.order) {
      const [col, lw] = STYLE[cls] || STYLE.branch;
      ctx.strokeStyle = col; ctx.lineWidth = Math.max(0.8, lw * k * (big ? 1 : Math.min(1.6, scale * 2.5))); ctx.lineCap = 'round';
      ctx.beginPath();
      for (const s of roads.get(cls)) {
        if (!big && !within(s, cx, cz, margin + 400)) continue;
        if (big && ((s.ax < cx - vw && s.bx < cx - vw) || (s.ax > cx + vw && s.bx > cx + vw) || (s.az < cz - vh && s.bz < cz - vh) || (s.az > cz + vh && s.bz > cz + vh))) continue;
        if (big && cls === 'branch' && scale < 0.03) continue;   // 全城视图下支路只有一团灰，不画
        const a = T(s.ax, s.az), b = T(s.bx, s.bz);
        ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke();
    }
    // 出入口是实际图节点；缩略图不把上下层投影相交处画成路口。
    if (big) {
      ctx.save(); ctx.font = '600 9px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'left';
      // 标签不互相压：每放一个就记下它占的矩形，后面的和已有的相交就不画（U12：以前全城的立交名叠成一团）
      const boxes = this._boxes = [];
      const place = this._place = (text, x, y, wd, hgt = 13) => {
        for (const b of boxes) if (x < b[2] && x + wd > b[0] && y < b[3] && y + hgt > b[1]) return false;
        boxes.push([x - 3, y - 2, x + wd + 3, y + hgt + 2]); return true;
      };
      // 本线路的站名优先于立交名：先给站名占位（下一站、首末站最先），画在后面“站点”那一步
      const SL = this._stopLabels = [];
      if (opt.stops) {
        const n = opt.stops.length, order = [];
        for (let i = 0; i < n; i++) if (opt.stops[i].next || i === 0 || i === n - 1) order.push(i);
        for (let i = 0; i < n; i++) if (!order.includes(i)) order.push(i);
        for (const i of order) {
          const st = opt.stops[i]; if (!st.name) continue;
          const q = T(st.x, st.z); if (q[0] < -40 || q[0] > w + 10 || q[1] < -10 || q[1] > h + 10) continue;
          const key = st.next || i === 0 || i === n - 1;
          ctx.font = `${key ? 700 : 500} 11px "Noto Sans SC Variable", "Microsoft YaHei", sans-serif`;
          const tw = ctx.measureText(st.name).width, ty = q[1] + 4;
          let tx = q[0] + 7;                                  // 右侧放不下就试左侧，都不行就不标（放大后自然出来）
          if (!place(st.name, tx, ty - 10, tw)) { tx = q[0] - 7 - tw; if (!place(st.name, tx, ty - 10, tw)) continue; }
          SL.push({ t: st.name, x: tx, y: ty, f: ctx.font, c: st.next ? '#ffcc80' : st.done ? '#8fa0b0' : '#e6edf3' });
        }
        ctx.font = '600 9px "Microsoft YaHei", sans-serif';
      }
      const ics = (this.city.interchanges || []).slice().sort((a, b) => (b.system ? 1 : 0) - (a.system ? 1 : 0));
      for (const I of ics) {
        if (Math.abs(I.x - cx) > vw || Math.abs(I.z - cz) > vh) continue;
        const q = T(I.x, I.z); ctx.fillStyle = '#ffd54f'; ctx.beginPath(); ctx.arc(q[0], q[1], I.system ? 3 : 2, 0, 7); ctx.fill();
        // 抽稀：缩得小的时候只标枢纽立交的名字
        if ((I.system || scale > 0.07) && place(I.name, q[0] + 5, q[1] - 14, ctx.measureText(I.name).width)) { ctx.fillStyle = '#e6edf3'; ctx.fillText(I.name, q[0] + 5, q[1] - 4); }
      }
      ctx.restore();
    }
    // 地铁（可选）
    if (opt.metro && this.city.metro) this._drawMetro(ctx, T, scale, big, cx, cz, radius, opt.metro === true ? {} : opt.metro);
    // 线路
    if (opt.route && opt.route.length) {
      ctx.strokeStyle = opt.color || '#29b6f6'; ctx.globalAlpha = 0.85; ctx.lineWidth = big ? 3 : 4; ctx.lineJoin = 'round';
      ctx.beginPath();
      const step = big && scale < 0.12 ? 3 : 1;
      for (let i = 0; i < opt.route.length; i += step) { const q = T(opt.route[i].x, opt.route[i].z); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }
      ctx.stroke(); ctx.globalAlpha = 1;
    }
    // AI 车
    if (opt.ai && !big) {
      for (const a of opt.ai) { const q = T(a.x, a.z); ctx.fillStyle = a.bus ? '#26c6da' : '#c0c8d0'; ctx.fillRect(q[0] - 1.5, q[1] - 1.5, 3, 3); }
    }
    // 站点
    if (opt.stops) {
      const n = opt.stops.length;
      for (let i = 0; i < n; i++) {
        const s = opt.stops[i], q = T(s.x, s.z);
        ctx.beginPath(); ctx.arc(q[0], q[1], s.next ? 5 : 3, 0, 7);
        ctx.fillStyle = s.next ? '#ff9100' : s.done ? '#607080' : '#fff'; ctx.fill();
        ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke();
      }
      if (big) {
        ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
        for (const L of this._stopLabels || []) {
          ctx.font = L.f; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(8,14,22,.85)'; ctx.strokeText(L.t, L.x, L.y);
          ctx.fillStyle = L.c; ctx.fillText(L.t, L.x, L.y);
        }
      }
    }
    // 玩家箭头（先画地铁出入口图标，避免盖住玩家）
    if (opt.metro && this.city.metro && (opt.metro === true || opt.metro.entrances !== false) && !big) this._drawEntrances(ctx, T, cx, cz, margin);
    const q = T(p.x, p.z), a = big ? p.h : 0;
    ctx.save(); ctx.translate(q[0], q[1]);
    // 大地图：世界方向 (sin h, cos h) -> 屏幕 (sin h, cos h)，箭头默认朝屏幕上(-y)
    ctx.rotate(big ? Math.PI - a : 0);
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7); ctx.closePath();
    ctx.fillStyle = '#00e5ff'; ctx.fill(); ctx.strokeStyle = '#002'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
  }

  _drawMetro(ctx, T, scale, big, cx, cz, radius, o) {
    const net = this._net || (this._net = metroNet(this.city)); if (!net || o.lines === false) return;
    ctx.save(); ctx.globalAlpha = o.alpha ?? 0.45; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.lineWidth = big ? 2 : 3;
    for (const L of net.lines) {
      ctx.strokeStyle = L.color;
      for (const sg of L.segs) {
        if (!big && outside(sg.pts, cx, cz, radius)) continue;
        ctx.setLineDash(sg.kind === 'elev' ? [6, 3] : sg.kind === 'open' ? [3, 3] : []);
        ctx.beginPath();
        let drawn = false;
        for (let i = 0; i < sg.pts.length; i++) {
          const p = sg.pts[i];
          const q = T(p.x, p.z);
          if (!drawn) { ctx.moveTo(q[0], q[1]); drawn = true; } else ctx.lineTo(q[0], q[1]);
        }
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    if (big) for (const S of net.stations) { const q = T(S.x, S.z); ctx.beginPath(); ctx.arc(q[0], q[1], S.transfer ? 3 : 2, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); }
    ctx.restore();
  }
  _drawEntrances(ctx, T, cx, cz, margin) {
    const net = this._net || (this._net = metroNet(this.city)); if (!net) return;
    ctx.save(); ctx.font = '700 8px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const index=this._entranceIndex ||= new StaticViewIndex(net.entrances,pointBox);
    const last=this._nearEntrances;
    if(!last||Math.max(Math.abs(last.x-cx),Math.abs(last.z-cz))+margin>=last.reach){
      const reach=margin+240;
      this._nearEntrances={x:cx,z:cz,reach,rows:index.rect(cx-reach,cz-reach,cx+reach,cz+reach)};
    }
    for (const e of this._nearEntrances.rows) {
      if (Math.abs(e.x - cx) > margin || Math.abs(e.z - cz) > margin) continue;
      const q = T(e.x, e.z);
      ctx.fillStyle = '#d32f2f'; ctx.beginPath(); ctx.arc(q[0], q[1], 5, 0, 7); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.fillText('M', q[0], q[1] + 0.5);
    }
    ctx.restore();
  }
}
