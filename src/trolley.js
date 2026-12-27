// 无轨电车架空线网：沿线路车道铺设两根连续接触线，并覆盖公交实际使用的内侧左转/掉头曲线。
// 500 m 一格分块，按相机距离显隐；trolleyLayout 为纯数据接口，Node 测试也可直接运行。
import * as THREE from 'three';
import { TROLLEY_WIRE_H } from './vehicles.js';
import { trolleyBoards } from './trolley_boards.js';
import { wireStops, wireShift, wirePath } from './wire_shift.js';

const CELL = 500, POLE_GAP = 38, WIRE_HALF = 0.3, POLE_H = TROLLEY_WIRE_H + 1.0;
const KERB_IN = 0.75;
const wrapA = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
function kerbOffset(city, e, lane) {
  if (!e) return 3.6;
  const lw = e.laneWidth || 3.5, lanes = e.lanes || 1;
  return lw * (lanes - 1 - Math.min(lanes - 1, lane ?? lanes - 1)) + lw / 2 + (e.oneway ? 0 : (e.bikeW || 0)) + KERB_IN;
}
function heading(a, b, fallback = 0) {
  return a && b && Math.hypot(b.x - a.x, b.z - a.z) > 1e-6 ? Math.atan2(b.x - a.x, b.z - a.z) : fallback;
}

/**
 * 为 AI 会驶入的最内侧车道补左转线；掉头按 traffic.js 的规则从内侧进、外侧出。
 * 返回 [{ node, type, points, laneIn, laneOut }]，points 带独立累计里程，可直接交给杆头采样。
 */
export function trolleyTurnPaths(city, P) {
  const out = [];
  if (!P || P.length < 3 || typeof city.turnCurve !== 'function') return out;
  for (let i = 1; i < P.length - 1; i++) {
    if (P[i].node == null || P[i - 1].node != null) continue;
    const node = P[i].node;
    let j = i; while (j < P.length - 1 && P[j].node != null) j++;
    const entry = P[i - 1], exit = P[j];
    if (!entry || !exit) continue;
    const hIn = heading(P[Math.max(0, i - 2)], entry, entry.h || 0);
    const hOut = heading(exit, P[Math.min(P.length - 1, j + 1)], exit.h || 0);
    const dh = wrapA(hOut - hIn), type = Math.abs(dh) > 2.4 ? 'uturn' : dh > 0.6 ? 'left' : dh < -0.6 ? 'right' : 'straight';
    if (type !== 'left' && type !== 'uturn') continue;
    const eIn = city.edges[entry.edge], eOut = city.edges[exit.edge];
    if (!eIn || !eOut || eIn.roundaboutRole || eIn.gradeSep || (eIn.lanes || 1) <= 1) continue;
    const laneIn = 0, laneOut = type === 'uturn' ? eOut.lanes - 1 : Math.min(0, eOut.lanes - 1);
    let curve;
    try { curve = city.turnCurve(node, eIn, entry.dirSign, laneIn, eOut, exit.dirSign, laneOut); } catch { continue; }
    if (!curve || curve.length < 2) continue;
    // 在路口前后各补一小段“从外侧切入内侧左转道 / 转弯后回到外侧车道”的平滑过渡段，
    // 这样在左转进口与出口上不会出现“左转线突然断在路口里，杆子还在右道”的视觉断层。
    const raw = [];
    if (typeof city.laneCenter === 'function' && typeof city.usableLength === 'function') {
      const uIn = city.usableLength(eIn);
      const lead = Math.min(45, Math.max(0, uIn - 4));
      if (lead > 10) {
        for (let k = 0; k < 4; k++) {
          const t = k / 4;
          const laneAt = (eIn.lanes - 1) * (1 - t) + laneIn * t;
          raw.push(city.laneCenter(eIn, entry.dirSign, laneAt, uIn - lead * (1 - t)));
        }
      }
    }
    raw.push(...curve);
    if (typeof city.laneCenter === 'function' && typeof city.usableLength === 'function' && laneOut !== eOut.lanes - 1) {
      const uOut = city.usableLength(eOut);
      const trail = Math.min(45, Math.max(0, uOut - 4));
      if (trail > 10) {
        for (let k = 1; k <= 4; k++) {
          const t = k / 4;
          const laneAt = laneOut * (1 - t) + (eOut.lanes - 1) * t;
          raw.push(city.laneCenter(eOut, exit.dirSign, laneAt, trail * t));
        }
      }
    }
    let s = 0;
    const points = raw.map((p, k) => {
      if (k) { const q = raw[k - 1]; s += Math.hypot(p.x - q.x, p.z - q.z, (p.y || 0) - (q.y || 0)); }
      return { ...p, s, node };
    });
    out.push({ node, type, points, laneIn, laneOut });
    i = j;
  }
  return out;
}

/** 纯数据：各格子的线段和电杆。保留旧 cells[].wire 扁平 LineSegments 格式。 */
export function trolleyLayout(city) {
  const cells = new Map(), seen = new Set();
  const cell = (x, z) => { const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL); let c = cells.get(k); if (!c) cells.set(k, c = { k, cx: (Math.floor(x / CELL) + 0.5) * CELL, cz: (Math.floor(z / CELL) + 0.5) * CELL, wire: [], poles: [], boards: [] }); return c; };
  let wireM = 0, poleN = 0; const lines = [];

  const addPath = (P, WS, withPoles) => {
    if (!P || P.length < 2) return;
    // 首末端各外延 8 m，与杆头采样保持一致；总站前 45 m 发车时杆头仍有连续接触线可搭。
    const first = P[0], last = P[P.length - 1];
    const d0x = P[1].x - first.x, d0z = P[1].z - first.z, l0 = Math.hypot(d0x, d0z) || 1;
    const d1x = last.x - P[P.length - 2].x, d1z = last.z - P[P.length - 2].z, l1 = Math.hypot(d1x, d1z) || 1;
    const pre = { ...first, x: first.x - d0x / l0 * 8, z: first.z - d0z / l0 * 8, s: (first.s || 0) - 8 };
    const post = { ...last, x: last.x + d1x / l1 * 8, z: last.z + d1z / l1 * 8, s: (last.s || 0) + 8 };
    P = [pre, ...P, post];
    const V = wirePath(P, WS, { half: WIRE_HALF, height: TROLLEY_WIRE_H });
    let nextPole = 8;
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i], b = P[i + 1], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz); if (len < 0.05) continue;
      const key = Math.round((a.x + b.x) / 4) + ',' + Math.round((a.z + b.z) / 4) + ',' + (Math.round(Math.atan2(dx, dz) * 4) & 31);
      const dup = seen.has(key); seen.add(key);
      const nx = -dz / len, nz = dx / len;
      if (!dup) {
        const c = cell((a.x + b.x) / 2, (a.z + b.z) / 2), va = V[i], vb = V[i + 1];
        // 同一对顶点对象同时用于前后两段，折点接头在数值上完全重合。
        for (const side of ['right', 'left']) {
          const p = va[side], q = vb[side];
          c.wire.push(p.x, p.y, p.z, q.x, q.y, q.z);
        }
        wireM += len;
      }
      if (!withPoles) continue;
      // 电杆按里程等距，立在行驶方向右侧路边；路口范围内不立杆。
      while (nextPole <= b.s) {
        const atPole = nextPole;
        const t = Math.max(0, Math.min(1, (atPole - a.s) / (b.s - a.s || 1))), x = a.x + dx * t, z = a.z + dz * t, y = (a.y || 0) + ((b.y || 0) - (a.y || 0)) * t;
        nextPole += POLE_GAP;
        const nd = a.node != null ? city.nodes[a.node] : null;
        if (nd && nd.edges && nd.edges.length > 2 && Math.hypot(nd.x - x, nd.z - z) < 22) continue;
        const e = city.edges[a.edge]; if (e && e.gradeSep) continue;
        if (a.node != null) continue;
        const sh = wireShift(WS, atPole);
        const off = kerbOffset(city, e, a.lane) + (sh > 0.3 ? Math.min(sh, 2.2) + 0.9 : 0);
        const pk = Math.round(x / 6) + ',' + Math.round(z / 6); if (seen.has('p' + pk)) continue; seen.add('p' + pk);
        cell(x, z).poles.push({ x: x + nx * off, y, z: z + nz * off, h: Math.atan2(-nx, -nz), arm: off - sh + WIRE_HALF + 0.4, edge: a.edge });
        poleN++;
      }
    }
  };

  for (const L of city.lines) {
    if (!L.trolley) continue; lines.push(L.name);
    for (const rev of [false, true]) {
      const g = city.routeGeometry(L, rev), P = g.points; if (!P || P.length < 2) continue;
      // 接触线保持沿行驶车道平顺走向，不再在每个站点向路缘石外大幅弯折（进站停靠在最外侧车道中心，线车对齐更平顺）
      addPath(P, [], true);
      for (const b of trolleyBoards(g)) {
        const key = 'b' + Math.round(b.x * 2) + ',' + Math.round(b.z * 2) + ',' + Math.round(b.h * 3);
        if (seen.has(key)) continue;
        seen.add(key); cell(b.x, b.z).boards.push(b);
      }
      for (const turn of trolleyTurnPaths(city, P)) addPath(turn.points, [], false);
    }
  }
  return { cells: [...cells.values()], wireKm: wireM / 1000, poles: poleN, lines };
}

export function buildTrolleyWires(city) {
  const lay = trolleyLayout(city);
  const root = new THREE.Group(); root.name = 'trolleyWires';
  const wireMat = new THREE.LineBasicMaterial({ color: 0x23282c });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c646b, roughness: 0.6, metalness: 0.5 });
  const poleGeo = new THREE.CylinderGeometry(0.07, 0.11, POLE_H, 6).translate(0, POLE_H / 2, 0);
  const armGeo = new THREE.BoxGeometry(0.06, 0.06, 1).translate(0, TROLLEY_WIRE_H + 0.45, 0.5);
  const sv = new THREE.Vector3();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();
  const groups = [];
  const boardGeo = new THREE.BoxGeometry(1.86, .085, 1.45);
  const railGeo = new THREE.BoxGeometry(.065, .055, 1.54);
  const lineGeo = new THREE.BoxGeometry(.10, .018, 4.3);
  const stopGeo = new THREE.BoxGeometry(2.65, .018, .105);
  const boardMat = new THREE.MeshStandardMaterial({ color: 0x6f7273, roughness: .8, side: THREE.DoubleSide });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xffb731, emissive: 0x573704, emissiveIntensity: .4, roughness: .83 });
  for (const c of lay.cells) {
    const grp = new THREE.Group(); grp.userData.cx = c.cx; grp.userData.cz = c.cz;
    if (c.wire.length) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(c.wire, 3));
      grp.add(new THREE.LineSegments(geo, wireMat));
    }
    if (c.poles.length) {
      const pm = new THREE.InstancedMesh(poleGeo, poleMat, c.poles.length), am = new THREE.InstancedMesh(armGeo, poleMat, c.poles.length);
      c.poles.forEach((p, i) => { q.setFromAxisAngle(up, p.h); pos.set(p.x, p.y, p.z); m4.compose(pos, q, one); pm.setMatrixAt(i, m4); sv.set(1, 1, p.arm || 4); m4.compose(pos, q, sv); am.setMatrixAt(i, m4); });
      pm.castShadow = true; pm.computeBoundingSphere(); am.computeBoundingSphere();
      grp.add(pm, am);
    }
    if (c.boards.length) {
      const boards = new THREE.InstancedMesh(boardGeo, boardMat, c.boards.length);
      const guides = new THREE.InstancedMesh(railGeo, stripeMat, c.boards.length * 2);
      const rails = new THREE.InstancedMesh(lineGeo, stripeMat, c.boards.length * 2);
      const cross = new THREE.InstancedMesh(stopGeo, stripeMat, c.boards.length * 2);
      const place = (m,i,x,y,z) => { pos.set(x,y,z); m4.compose(pos,q,one); m.setMatrixAt(i,m4); };
      c.boards.forEach((b, i) => {
        q.setFromAxisAngle(up,b.h);
        const sn = Math.sin(b.h), co = Math.cos(b.h), w = b.wire;
        place(boards,i,w.x,w.y+.085,w.z);
        for (const [j,dir] of [-1,1].entries()) {
          place(guides,i*2+j,w.x+dir*.86*co,w.y+.027,w.z-dir*.86*sn);
          place(rails,i*2+j,b.x+dir*1.33*co,b.y+.034,b.z-dir*1.33*sn);
          place(cross,i*2+j,b.x+dir*2.15*sn,b.y+.034,b.z+dir*2.15*co);
        }
      });
      for (const m of [boards,guides,rails,cross]) { m.computeBoundingSphere(); grp.add(m); }
    }
    root.add(grp); groups.push(grp);
  }
  root.userData.stats = { wireKm: lay.wireKm, poles: lay.poles, boards: lay.cells.reduce((n,c)=>n+c.boards.length,0), cells: lay.cells.length, lines: lay.lines };
  root.userData.update = (x, z, far = 900) => { for (const g of groups) g.visible = Math.abs(g.userData.cx - x) < far + CELL / 2 && Math.abs(g.userData.cz - z) < far + CELL / 2; };
  return root;
}
