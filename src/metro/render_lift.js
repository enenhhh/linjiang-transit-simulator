// 井道与标识进车站静态批次；一站共用轿厢、层门、厢门实例，只有位置或开度变化才上传矩阵。
import * as THREE from 'three';
import { MB, col, frameOf, fbox, rectPoly, FONT } from './render_util.js';
import { LIFT, liftTitle } from './lift.js';

const navy = col('#163452'), trim = col('#425669'), ink = col('#172938'), steel = col('#b7c2c8');
const light = col('#f3fbff'), cyan = col('#41d3e8'), blue = col('#177fc0'), yellow = col('#f6c359');
const white = [1, 1, 1];

function drawLift(g, w, h, title, up) {
  g.fillStyle = '#103b68'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#126cb5'; g.fillRect(0, 0, h, h);
  // 轮椅图标用矢量绘制，离线与精简字体环境下也能辨认。
  g.fillStyle = g.strokeStyle = '#fff'; g.lineCap = g.lineJoin = 'round'; g.lineWidth = 6;
  g.beginPath(); g.arc(38, 17, 7.5, 0, 2 * Math.PI); g.fill();
  g.beginPath(); g.arc(37, 55, 20, .4, 4.3); g.stroke();
  g.beginPath(); g.moveTo(38, 30); g.lineTo(41, 49); g.lineTo(59, 49); g.lineTo(68, 69); g.lineTo(75, 66);
  g.moveTo(40, 37); g.lineTo(54, 37); g.stroke();
  g.font = '700 39px ' + FONT; g.textBaseline = 'middle'; g.textAlign = 'left';
  g.fillText('无障碍电梯', h + 15, h * .49, 194);
  g.fillStyle = '#87eefb'; g.font = '700 28px ' + FONT; g.textAlign = 'right';
  g.fillText((up ? '↑ ' : '↓ ') + title, w - 13, h * .49, 156);
  g.fillRect(h, h - 4, w - h, 4);
}

function plate(B, v, h, y, uv) {
  const F = frameOf(v.from.x, v.from.z, h);
  fbox(B.misc, F, 1.045, 1.12, -1.075, 1.075, y + 2.17, y + 2.62, navy);
  const P = (x, z) => F.W(1.129, -x, y + z);
  B.sign.quad(P(-1.04, 2.20), P(1.04, 2.20), P(1.04, 2.59), P(-1.04, 2.59), white, F.F, 1,
    [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]);
}

export function buildLiftShaft(B, v, atlas, targetName) {
  const F = frameOf(v.from.x, v.from.z, v.h), bottom = Math.min(v.from.y, v.to.y), top = Math.max(v.from.y, v.to.y);
  const a = LIFT.shaft, door = LIFT.door;
  const box = (u0, u1, v0, v1, y0, y1, color, emit) => fbox(B.misc, F, u0, u1, v0, v1, y0, y1, color, emit);
  // 井壁在层门处留洞；井内导轨和横梁使乘客能从观察窗看到升降。
  for (const side of [-1, 1]) {
    for (const u of [-1.055, 1.055]) box(u - .045, u + .045, side * 1.055 - .045, side * 1.055 + .045, bottom, top + 2.68, trim);
    B.glass.quad(F.W(-a, side * 1.068, bottom), F.W(a, side * 1.068, bottom), F.W(a, side * 1.068, top + 2.68), F.W(-a, side * 1.068, top + 2.68), white, F.R);
    box(-.045, .045, side * .993, side * 1.07, bottom, top + 2.68, steel);
    for (let y = bottom + 1; y < top + 2.5; y += 1.4) {
      box(-a, a, side * 1.035, side * 1.065, y, y + .05, trim);
      if (y > bottom + 2.6 && y < top - .1) box(side * 1.035, side * 1.068, -a, a, y, y + .08, trim);
    }
    const front = v.through ? side === 1 ? v.from.y : v.to.y : null;
    const panes = v.through ? (front === bottom ? [[bottom + 2.6, top + 2.68]] : [[bottom, top]]) :
      side < 0 ? [[bottom, top + 2.68]] : [[bottom + 2.6, top]];
    for (const [y0, y1] of panes) B.glass.quad(F.W(side * 1.065, -a, y0), F.W(side * 1.065, a, y0),
      F.W(side * 1.065, a, y1), F.W(side * 1.065, -a, y1), white, F.F);
  }
  box(-a, a, -a, a, bottom - .15, bottom - .10, ink);
  box(-a, a, -a, a, top + 2.62, top + 2.68, trim);
  for (const i of [0, 1]) {
    const y = i ? v.to.y : v.from.y, side = i && v.through ? -1 : 1, h = v.h + (side < 0 ? Math.PI : 0);
    const A = frameOf(v.from.x, v.from.z, h);
    const at = (u0, u1, v0, v1, y0, y1, color, emit) => fbox(B.misc, A, u0, u1, v0, v1, y + y0, y + y1, color, emit);
    for (const sd of [-1, 1]) {
      at(1.06, 1.10, sd * door, sd * 1.07, 0, 2.18, steel);
      at(1.10, 1.114, sd * door, sd * (door + .047), 0, 2.18, trim);
      at(1.114, 1.121, sd * .625, sd * .648, .1, 2.12, blue, 1);
      at(1.1, 1.112, sd * .65, sd * 1.06, 0, .12, trim);
    }
    at(1.0, 1.11, -1.06, 1.06, 2.12, 2.18, trim);
    at(.93, 1.14, -.56, .56, -.04, .006, steel);
    at(1.105, 1.14, -.92, -.72, .86, 1.39, trim);
    at(1.14, 1.155, -.90, -.74, 1.17, 1.35, ink);
    const up = y === bottom;
    const P = (x, dy) => A.W(1.158, x - .82, y + 1.26 + (up ? dy : -dy));
    B.misc.tri(P(-.058, -.04), P(.058, -.04), P(0, .045), cyan, A.F, 6);
    B.misc.tube(A.W(1.14, -.82, y + 1.02), A.W(1.156, -.82, y + 1.02), .055, 12, light, 6);
    B.tact.floor(rectPoly(A, 1.37, 1.70, -.61, .61), y + .009, white, true, 0, .38);
    const title = !i && targetName ? '往' + targetName : liftTitle(v, 1 - i);
    const key = title + ':' + up;
    const signs = atlas.liftSigns ||= new Map();
    if (!signs.has(key)) signs.set(key, atlas.add(480, 90, (g, w, h) => drawLift(g, w, h, title, up)));
    const uv = signs.get(key);
    plate(B, v, h, y, uv);
    for (const sd of [-1, 1]) plate(B, v, h + sd * Math.PI / 2, y, uv);
  }
}

function cabinGeo() {
  const b = new MB();
  b.box(0, -.045, 0, 1.93, .1, 1.93, trim);
  b.box(0, .006, 0, 1.84, .012, 1.84, col('#80949d'));
  b.box(0, 2.36, 0, 1.94, .14, 1.94, steel);
  b.box(0, 2.28, 0, 1.24, .03, 1.4, light, 6);
  for (const sd of [-1, 1]) {
    for (const end of [-1, 1]) {
      b.box(.91 * sd, 1.15, end * .89, .075, 2.3, .10, trim);
      b.box(.72 * sd, 1.12, end * .89, .34, 2.24, .055, steel);
      b.box(.74 * sd, 1.21, end * .85, .16, .53, .04, ink);
      for (const h of [1.09, 1.26, 1.37]) b.box(.74 * sd, h, end * .825, .08, .045, .015, h > 1.3 ? cyan : light, 1);
    }
    b.box(.924 * sd, .25, 0, .05, .50, 1.84, steel);
    b.box(.924 * sd, 2.16, 0, .05, .26, 1.84, steel);
    b.box(.924 * sd, 1.3, 0, .05, .06, 1.84, blue);
    b.box(.845 * sd, .91, 0, .043, .05, 1.64, trim);
    for (const end of [-1, 1]) b.box(.88 * sd, .91, .74 * end, .085, .042, .045, trim);
    b.box(0, 2.21, .89 * sd, 1.84, .18, .055, trim);
    b.box(0, 2.20, .85 * sd, .68, .028, .016, cyan, 6);
    b.box(0, .014, .832 * sd, 1.13, .005, .042, yellow);
  }
  return b;
}
function leafGeo() {
  const b = new MB(256), glass = new MB(64);
  b.box(0, .38, 0, .55, .76, .045, steel);
  b.box(0, 2.015, 0, .55, .21, .045, steel);
  b.box(0, .787, 0, .55, .055, .046, trim);
  b.box(0, 1.888, 0, .55, .045, .046, trim);
  for (const s of [-1, 1]) {
    b.box(.248 * s, 1.34, 0, .054, 1.05, .045, trim);
    b.box(.268 * s, .38, 0, .014, .76, .046, trim);
  }
  b.box(0, 1.08, 0, .44, .069, .019, blue);
  b.box(0, 1.13, 0, .44, .013, .018, cyan, 1);
  glass.quad([-.23, .8, 0], [.23, .8, 0], [.23, 1.88, 0], [-.23, 1.88, 0], white, [0, 0, 1]);
  return [b, glass];
}

export function attachLifts(g, st, material, glassMaterial) {
  const specs = st.vertical.filter(v => v.type === 'elevator');
  if (!specs.length) return null;
  const [leaf, panel] = leafGeo(), box = new THREE.Box3();
  const frames = specs.map(v => {
    for (const q of [v.from, v.to]) box.expandByPoint(new THREE.Vector3(q.x, q.y + 1.2, q.z));
    return frameOf(v.from.x, v.from.z, v.h);
  });
  const sphere = box.getBoundingSphere(new THREE.Sphere()); sphere.radius += 2.5;
  const inst = (mb, mat, n, name) => {
    const mesh = new THREE.InstancedMesh(mb.build(), mat, n);
    mb.free();
    mesh.name = name; mesh.boundingSphere = sphere.clone();
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    g.add(mesh);
    return mesh;
  };
  const bodies = inst(cabinGeo(), material, specs.length, 'Lift cars');
  const leaves = inst(leaf, material, specs.length * 8, 'Lift doors');
  const glass = inst(panel, glassMaterial, specs.length * 8, 'Lift glass');
  const matrix = new THREE.Matrix4(), last = [];
  function sync(cars) {
    let dirty = false;
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i], F = frames[i], car = cars?.[i], y = car?.y ?? spec.from.y, door = car?.door || 0, floor = car?.floor || 0;
      if (last[i]?.y === y && last[i].door === door && last[i].floor === floor) continue;
      dirty = true;
      (last[i] ||= {}).y = y; last[i].door = door; last[i].floor = floor;
      matrix.makeRotationY(spec.h).setPosition(F.x, y, F.z);
      bodies.setMatrixAt(i, matrix);
      // 两层层门固定不动。只有平层对应的一对门与厢门联动，另一层保持锁闭。
      let j = i * 8;
      for (let k = 0; k < 4; k++) {
        const landing = k < 2, side = (k === 1 && spec.through) || k === 3 ? -1 : 1;
        const dy = landing ? (k ? spec.to.y : spec.from.y) : y;
        const open = (landing ? k === floor : side === (floor && spec.through ? -1 : 1)) ? door : 0;
        const u = side * (landing ? 1.024 : .944);
        for (const sd of [-1, 1]) {
          const v = sd * (.275 + .558 * open);
          matrix.setPosition(F.x + F.fx * u + F.rx * v, dy, F.z + F.fz * u + F.rz * v);
          leaves.setMatrixAt(j, matrix); glass.setMatrixAt(j++, matrix);
        }
      }
    }
    if (dirty) bodies.instanceMatrix.needsUpdate = leaves.instanceMatrix.needsUpdate = glass.instanceMatrix.needsUpdate = true;
  }
  sync(null);
  return { bodies, leaves, glass, sync };
}
