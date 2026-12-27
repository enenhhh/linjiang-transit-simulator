// 入口与各类楼层室内几何。离开时释放独立材质、贴图和网格。
import { liftDoors } from './visit_lift_model.js';
import { SRGBColorSpace, MeshBasicMaterial, Mesh, Group, CanvasTexture, MeshLambertMaterial } from 'three';
import { GeoBuilder, hex } from '../city_geo.js';
import { floorPlan } from './visit_sites.js';

const PI = Math.PI;
const TAU = 2 * PI;
const colors = new Map();
const color = hexCode => (
  colors.has(hexCode) || colors.set(hexCode, hex('#' + hexCode)),
  colors.get(hexCode)
);
const INK = '173344';
const CONCRETE = 'd7d5c9';
const WHITE = 'f2e5cc';
const BRASS = 'cc9854';
const WARM = 'ffe5ad';
const TEAL = '257c78';
const WOOD = '945335';
const RED = '883c2e';
const DARK = '44302a';
const around = (geometry, radius, thickness, height, segments, tint, startAngle = 0, skipEnds = false) => {
  for (let i = 0; i < segments; i++) {
    if (skipEnds && (i === 0 || i === segments - 1)) continue;
    const start = startAngle + (i * TAU) / segments,
      end = start + TAU / segments;
    geometry.beam(
      [radius * Math.sin(start), height, radius * Math.cos(start)],
      [radius * Math.sin(end), height, radius * Math.cos(end)],
      thickness,
      color(tint)
    );
  }
};
function floorBuilder(plan) {
  const solid = new GeoBuilder(),
    light = new GeoBuilder(),
    labels = [],
    box = (x, y, z, width, height, depth, tint, yaw = 0, emissive = false) =>
      (emissive ? light : solid).box(x, y, z, width, height, depth, yaw, color(tint), { bottom: y > 1.48 }),
    cylinder = (x, y, z, baseRadius, height, tint, segments = 16, topRadius = baseRadius, emissive = false) =>
      (emissive ? light : solid).cyl(x, y, z, baseRadius, topRadius, height, segments, color(tint)),
    block = (x, z, width, depth, yaw = 0) =>
      plan?.blocks.push({ x: x, z: z, hw: width / 2, hd: depth / 2, c: Math.cos(yaw), s: Math.sin(yaw) }),
    sign = (x, y, z, width, height, text, yaw = 0, tint = INK) =>
      labels.push({ x: x, y: y, z: z, w: width, title: height, sub: text, a: yaw, color: tint });
  function l() {
    const f = new Group();
    function u(p, m) {
      const g = new Mesh(p.build(), m);
      g.receiveShadow = false;
      f.add(g);
    }
    if (solid.nv) {
      u(solid, new MeshLambertMaterial({ vertexColors: true, emissive: 1644053 }));
    }
    if (light.nv) {
      u(light, new MeshBasicMaterial({ vertexColors: true }));
    }
    if (labels.length && typeof document != 'undefined') {
      const p = document.createElement('canvas'),
        m = p.getContext('2d'),
        g = Math.ceil(labels.length / 2);
      p.width = 1024;
      p.height = g * 128;
      const A = new GeoBuilder();
      labels.forEach(({ x, y: M, z: b, w, title: title, sub: S, a: k, color: z }, V) => {
        const T = (V % 2) * 512,
          E = (V >> 1) * 128;
        m.fillStyle = '#' + z;
        m.fillRect(T, E, 512, 128);
        m.fillStyle = '#f7c778';
        m.fillRect(T + 18, E + 17, 5, 94);
        m.textAlign = 'center';
        m.fillStyle = '#fffbec';
        m.font = 'bold 47px sans-serif';
        m.fillText(title, T + 262, E + 65, 453);
        m.font = 'bold 23px sans-serif';
        m.fillStyle = '#f8d79e';
        m.fillText(S, T + 262, E + 104, 453);
        const _ = (w / 2) * Math.cos(k),
          C = (-w / 2) * Math.sin(k),
          I = w / 8,
          q = (T + 1) / 1024,
          B = (T + 511) / 1024,
          D = 1 - (E + 127) / p.height,
          R = 1 - (E + 1) / p.height;
        A.quad(
          [x - _, M - I, b - C],
          [x + _, M - I, b + C],
          [x + _, M + I, b + C],
          [x - _, M + I, b - C],
          [q, D],
          [B, D],
          [B, R],
          [q, R],
          [1, 1, 1],
          [Math.sin(k), 0, Math.cos(k)]
        );
      });
      const y = new CanvasTexture(p);
      y.colorSpace = SRGBColorSpace;
      u(A, new MeshBasicMaterial({ map: y }));
    }
    return f;
  }
  function c(f, u, p = 1) {
    block(f, u, 0.85 * p, 0.85 * p);
    cylinder(f, 0, u, 0.33 * p, 0.59 * p, CONCRETE, 10, 0.45 * p);
    cylinder(f, 0.59 * p, u, 0.4 * p, 0.02, DARK, 10);
    for (let m = 0; m < 9; m++) {
      const g = m * 2.4,
        A = (m % 3) * 0.15 + 0.31,
        y = 1 + (m % 4) * 0.22;
      solid.beam(
        [f, 0.57 * p, u],
        [f + p * A * Math.sin(g), y * p, u + p * A * Math.cos(g)],
        0.16 * p,
        color(['267460', '438261', '62974a'][m % 3])
      );
    }
  }
  function h(f, u, p = 0, m = TEAL) {
    const g = Math.sin(p),
      A = Math.cos(p),
      y = (x, M, b, w, v, S, k) => box(f + A * x + g * M, b, u - g * x + A * M, w, v, S, k, p);
    block(f, u, 2.85, 1.02, p);
    y(0, 0, 0.009, 3.05, 0.012, 1.28, '8b8175');
    y(0, 0, 0.06, 2.55, 0.23, 0.8, DARK);
    y(0, 0, 0.25, 2.82, 0.19, 1, m);
    for (let x = -1; x <= 1; x++) {
      y(0.82 * x, 0.08, 0.41, 0.79, 0.15, 0.74, m);
      y(0.82 * x, -0.36, 0.48, 0.8, 0.57, 0.2, m);
    }
    for (const x of [-1, 1]) {
      y(1.33 * x, 0, 0.34, 0.16, 0.44, 0.99, m);
      y(0.97 * x, -0.12, 0.58, 0.38, 0.34, 0.19, x < 0 ? WHITE : BRASS);
    }
  }
  function d(f, u, p = 0.66) {
    block(f, u, p * 1.8, p * 1.8);
    cylinder(f, 0.02, u, 0.31, 0.07, INK);
    cylinder(f, 0.08, u, 0.065, 0.61, BRASS);
    cylinder(f, 0.69, u, p, 0.08, WHITE, 18);
    for (const m of [-1, 1]) {
      cylinder(f + m * 0.24, 0.77, u, 0.13, 0.018, CONCRETE, 10);
      cylinder(f + m * 0.24, 0.79, u, 0.07, 0.13, 'fff9e2', 10, 0.09);
      cylinder(f + m * 0.24, 0.92, u, 0.077, 0.005, DARK, 10);
    }
  }
  return {
    g: solid,
    lit: light,
    box: box,
    cyl: cylinder,
    sign: sign,
    block: block,
    finish: l,
    couch: h,
    plant: c,
    table: d,
  };
}
export function disposeModel(root) {
  if (root) {
    root.removeFromParent();
    root.traverse(child => {
      if (child.isMesh) {
        child.geometry.dispose();
        child.material.map?.dispose();
        child.material.dispose();
      }
    });
  }
}
function orient(site, group, height = 0) {
  group.position.set(site.x, height, site.z);
  group.rotation.y = site.rot;
  return group;
}
export function entrance(site) {
  const { box, sign, finish } = floorBuilder(),
    front = site.front,
    width = site.wood ? 4.8 : 6.4,
    height = site.levels[0][1],
    r = site.wood ? RED : INK;
  if (site.tv || site.wood) {
    const h = site.wood ? 12 : 4,
      d = site.wood ? 5 : 2.2,
      f = site.wood ? 0.14 : 0.17;
    for (let u = 0; u < h; u++)
      box(0, f, 20 - ((u + 0.5) * d) / h, width, ((height - f) * (u + 1)) / h, d / h + 0.01, 'c4b9a4');
    box(0, 0, (20 - d + front) / 2, width, height, 20 - d - front + 0.03, 'cabb9f');
  }
  for (const h of [-1, 1]) {
    const d = h * (width * 0.5 - 0.1);
    box(d, height, front + 0.31, 0.26, 3.8, 0.56, r);
    box(d * 0.95, height + 0.18, front + 0.61, 0.05, 3.43, 0.025, WARM, 0, true);
    box(h * 1.16, height, front + 0.12, 2.3, 3.12, 0.14, site.wood ? '85462e' : '294d5c');
    box(h * 0.22, height + 0.88, front + 0.26, 0.08, 1.18, 0.12, BRASS);
    for (let f = 0; f < 4; f++)
      box(h * (0.15 + f * 0.55), height + 0.08, front + 0.21, 0.046, 3, 0.055, BRASS);
  }
  box(0, height + 3.28, front + 0.68, width + 0.7, 0.21, 2.34, r);
  box(0, height + 3.24, front + 1.78, width + 0.5, 0.04, 0.09, WARM, 0, true);
  sign(
    0,
    height + 2.89,
    front + 0.68,
    3.65,
    site.name,
    site.tower
      ? '108 F   /   SKY DECK'
      : site.highrise
        ? '酒店入口    /    HOTEL'
        : '开放参观    ·    ENTRANCE',
    0,
    r
  );
  const l = site.wood ? 3.9 : 5.1,
    c = site.wood ? 21.5 : front + 3;
  box(l, 0.13, c, 2.2, 2.48, 0.44, r);
  box(l, 2.6, c, 2.21, 0.055, 0.48, BRASS);
  sign(
    l,
    2.14,
    c + 0.23,
    2.13,
    site.levels.at(-1)[0],
    '↑   ' + Math.floor(site.levels.at(-1)[1]) + ' m    /    ' + (site.wood ? '旋梯' : '直达电梯'),
    0,
    r
  );
  sign(l, 1.43, c + 0.23, 2.13, '参观入口', '←    VISITORS', 0, r);
  return orient(site, finish());
}
function liftLobby(builder, plan) {
  const { box, sign, g: group, lit } = builder,
    a = plan.s,
    r = plan.out ? 3.9 : plan.head;
  box(0, 0, -2.1, 5.2, r, 0.7, INK);
  box(0, 2.94, 0.14, 5.2, r - 2.94, 4.32, INK);
  for (const l of [-1, 1]) {
    box(l * 2.145, 0, 0.34, 0.91, r, 4.22, INK);
    box(l * 1.74, 0, 2.433, 1.71, r, 0.05, INK);
    for (let c = 0; c < 5; c++) box(l * (1.49 + c * 0.245), 0, 2.47, 0.05, r, 0.05, BRASS);
    box(l * 0.861, 0, 2.423, 0.084, 2.35, 0.15, BRASS);
    box(l * 1, 0, 2.45, 0.06, 2.67, 0.09, WARM, 0, true);
    box(l * 1.7, 1, 2.52, 0.22, 0.52, 0.05, DARK);
    box(l * 1.7, 1.27, 2.56, 0.083, 0.09, 0.02, WARM, 0, true);
  }
  box(0, 2.32, 2.421, 2.8, r - 2.32, 0.07, INK);
  box(0, 2.33, 2.467, 1.82, 0.055, 0.064, BRASS);
  box(0, 2.65, 2.46, 2.12, 0.61, 0.031, '10202a');
  sign(0, 2.95, 2.482, 2.12, plan.i + 1 + 'F    客梯 01', a.name + '    /    LIFT');
  sign(0, 2.18, -2.46, 3.82, a.name, plan.s.levels[plan.i][0] + '   ·   ' + Math.floor(plan.h) + ' m', PI);
  for (const l of [-1, 1])
    sign(2.61 * l, 1.9, 0, 3.25, '观光电梯', 'LIFT   /   ' + (l > 0 ? '←' : '→'), (l * PI) / 2);
  if (!plan.out)
    for (let l = -1; l <= 1; l++) box(l * 0.75, plan.head - 0.09, 3.48, 0.52, 0.06, 1.6, WARM, 0, true);
}
function towerRoom(builder, plan) {
  const { g: group, lit, box, cyl, sign, couch, block, plant, table } = builder,
    radius = plan.radius,
    f = plan.head;
  cyl(0, -0.13, 0, radius + 0.65, 0.13, CONCRETE, 48);
  const u = [0, 0];
  for (let p = 0; p < 48; p++) {
    const m = (g, A) => [A * Math.sin((g * TAU) / 48), f, A * Math.cos((g * TAU) / 48)];
    group.tri([0, f, 0], m(p, radius + 0.77), m(p + 1, radius + 0.77), u, u, u, color('e6ddcd'), [0, -1, 0]);
    if (p % 2 === 0) {
      group.beam(m(p, 4.7), m(p, radius + 0.5), 0.14, color('af9675'));
    }
  }
  for (let p = 0; p < 24; p++) {
    const m = (p * PI) / 12;
    box(10.4 * Math.sin(m), 0.003, 10.4 * Math.cos(m), 0.018, 0.007, 12.5, 'b5aea1', m);
  }
  plan.i || sign(0, 2.88, radius - 0.65, 3.4, '出口  ↗', '返回广场    /    EXIT', PI);
  for (const p of [4.2, 4.34, 8.8, radius - 1.05]) around(group, p, 0.025, 0.008, 64, BRASS);
  for (const p of [4.65, 10.6, radius - 1.68]) around(lit, p, 0.105, f - 0.055, 64, WARM);
  for (let p = 0; p < 24; p++) {
    const m = (p * PI) / 12,
      g = Math.sin(m),
      A = Math.cos(m);
    box(g * radius, 0, A * radius, 0.16, f, 0.16, INK, m);
    if (p || plan.i) {
      box(g * (radius + 0.04), 0.012, A * (radius + 0.04), 0.055, 1.02, 0.055, '758a91', m);
    }
    if (plan.i && p % 3 === 0) {
      const y = m + PI / 24,
        x = Math.round((((plan.s.rot + y) * 180) / PI + 360) % 360),
        M = ['南', '东南', '东', '东北', '北', '西北', '西', '西南'][Math.round(x / 45) % 8];
      sign(
        (radius - 0.02) * Math.sin(y),
        0.92,
        (radius - 0.02) * Math.cos(y),
        1.13,
        M + ' 面观景',
        'LINJIANG   /   ' + Math.floor(plan.h) + ' m',
        y + PI
      );
    }
  }
  around(group, radius + 0.08, 0.074, 1.04, 24, BRASS, 0, !plan.i);
  if (plan.i) {
    if (plan.i === 1) {
      cyl(0, 0.05, -7.5, 2.85, 0.79, INK, 32);
      cyl(0, 0.84, -7.5, 2.88, 0.075, '769d9d', 32);
      block(0, -7.5, 5.7, 5.7);
      for (let p = -5; p <= 5; p++)
        for (let m = -5; m <= 5; m++)
          p * p + m * m > 27 ||
            Math.abs(m - Math.sin(p * 0.52)) < 1.1 ||
            box(
              p * 0.48,
              0.92,
              -7.5 + m * 0.48,
              0.31,
              0.12 + 0.68 * Math.cos(p * 17 + m * 9) ** 4,
              0.31,
              WHITE
            );
      for (const p of [-1, 1]) box(p, 1.04, -7.5 + p * 0.45, 0.18, 0.06, 1.74, BRASS);
      sign(0, 0.56, -4.62, 2.2, '临江城景', 'CITY MODEL');
      for (const p of [-9, 9]) {
        couch(p, -1, p > 0 ? PI / 2 : -PI / 2);
        plant(p, 2.5, 1.45);
        plant(p, -4.5, 1.45);
      }
    } else {
      for (let p = 0; p < 8; p++) {
        const m = ((p + 0.5) * PI) / 4,
          g = 10.4 * Math.sin(m),
          A = 10.4 * Math.cos(m);
        table(g, A);
        couch(g - 1.54 * Math.sin(m), A - 1.54 * Math.cos(m), m, p % 2 ? TEAL : 'ac6747');
        plant(12.3 * Math.sin((p * PI) / 4), 12.3 * Math.cos((p * PI) / 4));
      }
      box(0, 0, -5.2, 5.8, 1.12, 1.1, WOOD);
      block(0, -5.2, 5.8, 1.1);
      box(0, 1.1, -5.2, 6, 0.11, 1.28, WHITE);
      for (const p of [-1, 0, 1]) {
        cyl(p * 1.42, 1.21, -5.2, 0.17, 0.34, INK);
        cyl(p * 1.42, f - 0.92, -5.2, 0.36, 0.32, WARM, 12, 0.13, true);
        cyl(p * 1.42, f - 0.6, -5.2, 0.017, 0.6, INK);
      }
      sign(0, 2.78, -2.49, 3.7, '云端咖啡', 'SKY CAFÉ    /    171 m', PI);
    }
  } else
    for (const p of [-1, 1]) {
      const m = p * 7;
      block(m, 6, 5, 1.25);
      box(m, 0, 6, 5, 1.12, 1.24, '976542');
      box(m, 1.1, 6, 5.2, 0.09, 1.38, WHITE);
      for (let g = -1; g <= 1; g++) {
        box(m + g * 1.45, 1.22, 6, 0.1, 0.42, 0.1, INK);
        box(m + g * 1.45, 1.49, 6, 0.7, 0.4, 0.08, INK);
        box(m + g * 1.45, 1.51, 6.05, 0.64, 0.33, 0.03, '3d95a9', 0, true);
      }
      sign(
        m,
        2.62,
        6.18,
        3.86,
        p > 0 ? '观景导览' : '访客服务',
        p > 0 ? 'OBSERVATORY   /   166 m' : 'VISITOR SERVICES'
      );
      for (const g of [-3.5, 3.5]) plant(m + g, 6, 1.35);
      couch(m, -6);
      couch(m, -2, PI);
      table(m, -4);
    }
  liftLobby(builder, plan);
}
function pagodaRoom(builder, plan) {
  const { g: group, lit, box, cyl, sign } = builder,
    head = plan.head,
    radius = plan.radius,
    sides = 8,
    h = radius / Math.cos(PI / 8),
    d = [0, 0];
  function f(u, p) {
    for (let m = 0; m < sides; m++) {
      const g = ((m - 0.5) * PI) / 4,
        A = ((m + 0.5) * PI) / 4,
        y = (x, M) => [M * Math.sin(x), u, M * Math.cos(x)];
      group.quad(
        y(g, 1.93),
        y(g, h + 0.05),
        y(A, h + 0.05),
        y(A, 1.93),
        d,
        d,
        d,
        d,
        color(p > 0 ? 'a97950' : DARK),
        [0, p, 0]
      );
    }
  }
  f(0, 1);
  f(-0.14, -1);
  f(head, -1);
  if (plan.i === 6) {
    box(0, head, 0, 4.1, 0.12, 4.1, DARK);
  }
  for (let u = 0; u < 16; u++) {
    const p = (u * PI) / 8;
    box(
      ((radius + 1.95) / 2) * Math.sin(p),
      0.002,
      ((radius + 1.95) / 2) * Math.cos(p),
      0.022,
      0.008,
      radius - 1.91,
      '74543c',
      p
    );
  }
  for (let u = 2.14; u < radius; u += 0.41) around(group, u, 0.018, 0.007, 24, '855238');
  plan.i || sign(0, 2.8, radius - 0.04, 3.1, '南门出口', '返回广场   /   EXIT', PI, RED);
  for (let u = 0; u < sides; u++) {
    const p = (u * PI) / 4,
      m = Math.sin(p),
      g = Math.cos(p),
      A = radius * Math.tan(PI / 8) * 2,
      y = (x, M, b, w, v, S, k) => box(g * x + m * b, M, g * b - m * x, w, v, S, k, p);
    y(A / 2, 0, radius, 0.28, head, 0.28, RED);
    if (u || plan.i) (y(0, 0, radius, A, 0.5, 0.16, WOOD), y(0, 0.87, radius, A, 0.13, 0.2, RED));
    else for (const x of [-1, 1]) y(x * 2.42, 0, radius, 0.25, head, 0.29, RED);
    y(0, head - 0.65, radius, A, 0.65, 0.32, RED);
    y(0, head - 0.71, radius, A, 0.08, 0.37, BRASS);
    y(0, head - 0.41, radius * 0.56, 0.24, 0.32, radius * 0.92, WOOD);
    if (u || plan.i) for (let x = 0; x < 7; x++) y((A * (x - 3)) / 7, 0.4, radius, 0.074, 0.5, 0.075, RED);
    for (let x = 0; x < 9; x++) y((A * (x - 4)) / 9, head - 0.66, radius - 0.19, 0.04, 0.52, 0.056, BRASS);
    for (const x of [-1, 1]) y(x * A * 0.42, head - 1.35, radius, 0.11, 0.71, 0.15, RED);
    if (u % 2) {
      const x = (radius - 0.66) * m,
        M = (radius - 0.66) * g;
      cyl(x, head - 1.41, M, 0.025, 1.41, DARK);
      cyl(x, head - 1.93, M, 0.27, 0.58, 'ffae54', 10, 0.27, true);
      for (const b of [head - 1.94, head - 1.42]) cyl(x, b, M, 0.28, 0.06, RED);
      cyl(x, head - 2.16, M, 0.056, 0.25, RED);
    }
  }
  cyl(0, 0, 0, 0.66, head + 1.36, RED);
  if (plan.i < 6) {
    const u = plan.s.levels[plan.i + 1][1] - plan.h,
      p = 36;
    for (let m = 0; m < p; m++) {
      const g = ((m + 0.5) * TAU) / p,
        A = ((m + 1) * u) / p;
      box(1.23 * Math.sin(g), A - 0.16, 1.23 * Math.cos(g), 0.36, 0.16, 1.47, WOOD, g);
      if (m > 1 && m < p - 3) {
        const y = (x, M) => [1.93 * Math.sin(x), M, 1.93 * Math.cos(x)];
        group.beam(y(g, A + 0.85), y(g + TAU / p, A + 0.85 + u / p), 0.083, color(RED));
        if (m % 2 === 0) {
          group.beam(y(g, A - 0.1), y(g, A + 0.9), 0.06, color(RED));
        }
      }
    }
  } else around(group, 1.93, 0.1, 1.04, 12, RED);
  sign(
    0,
    2.54,
    0.71,
    1.55,
    '文峰塔 · ' + (plan.i + 1) + ' 层',
    plan.s.levels[plan.i][0] + '    /    ' + Math.floor(plan.h) + ' m',
    0,
    RED
  );
  plan.i || sign(0, 2.85, -0.73, 2.4, '文峰塔', '文峰塔    ·    七层八角楼阁', PI, RED);
}
function retailRoom(builder, plan) {
  const { g: group, lit, box, cyl, sign, plant, couch, table, block } = builder,
    { width, depth, out: u, i: p, s: m } = plan,
    g = plan.head;
  box(0, -0.1, 0, width * 2 + 0.42, 0.1, depth * 2 + 0.42, u ? 'b29473' : m.shop ? 'e2d4bf' : 'b5c4ca');
  p || sign(0, 2.88, depth - 0.22, 4.1, '出口  ↗', '返回广场   /   EXIT', PI);
  for (let A = -Math.floor(width / 2); A <= Math.floor(width / 2); A++)
    box(A * 2, 0.001, 0, 0.018, 0.005, depth * 2, u ? '8a7055' : '9d9b95');
  for (let A = -Math.floor(depth / 2); A <= Math.floor(depth / 2); A++)
    box(0, 0.001, A * 2, width * 2, 0.005, 0.018, u ? '8a7055' : '9d9b95');
  for (const A of [-1, 1]) {
    box(A * 3.3, 0.002, 0, 0.046, 0.012, depth * 2, BRASS);
    box(0, 0.002, A * 3.3, width * 2, 0.012, 0.046, BRASS);
    for (let y = -width; y < width; y += 2.6) {
      if (p || A < 0 || Math.abs(y) > 2.1) {
        box(y, 0.02, depth * A, 0.073, u ? 1.28 : g, 0.087, INK);
      }
      u || box(y, g - 0.18, 0, 0.11, 0.14, depth * 2, WHITE);
    }
    for (let y = -depth; y < depth; y += 2.4) box(A * width, 0.02, y, 0.088, u ? 1.28 : g, 0.08, INK);
    if (p || A < 0) box(0, 1.12, A * depth, width * 2, 0.1, 0.13, BRASS);
    else
      for (const y of [-1, 1]) {
        box((y * (width + 2.2)) / 2, 1.12, depth, width - 2.2, 0.1, 0.13, BRASS);
        box(y * 2.2, 0, depth, 0.19, 3.45, 0.25, INK);
      }
    box(A * width, 1.12, 0, 0.13, 0.1, depth * 2, BRASS);
  }
  if (u)
    for (const A of [-1, 1]) {
      const y = A * 9;
      for (let x = -8; x <= 8; x++) box(y + x * 0.48, 3.56, 0, 0.18, 0.22, 10.4, WOOD);
      for (const x of [-4.5, 4.5]) {
        box(y, 3.27, x, 8, 0.32, 0.28, DARK);
        for (const M of [-3.6, 3.6]) {
          box(y + M, 0, x, 0.29, 3.36, 0.29, DARK);
          block(y + M, x, 0.29, 0.29);
        }
        couch(y, x * 0.63, x > 0 ? PI : 0, A < 0 ? TEAL : 'bb683e');
      }
      table(y, -1.25);
      table(y, 1.25);
      for (let x = -2; x <= 2; x++) {
        const M = x * 6.4,
          b = A * 10.6;
        if (x) {
          box(M, 0, b, 5.55, 0.44, 1.34, CONCRETE);
          block(M, b, 5.55, 1.34);
          box(M, 0.44, b, 5.44, 0.36, 1.22, '4f8e56');
          cyl(M, 0.78, b, 0.097, 1.67, WOOD);
          for (let w = 0; w < 3; w++)
            group.sphere(
              M + 0.53 * Math.cos(w * 2.1),
              2.35 + 0.28 * w,
              b + 0.46 * Math.sin(w * 2.1),
              1.06,
              7,
              color(w === 0 ? '43845c' : '619952'),
              0.98
            );
        }
      }
    }
  else {
    box(0, g, 0, width * 2, 0.11, depth * 2, WHITE);
    if (!m.shop && p === 2)
      for (const A of [-6.35, 6.35]) {
        plant(A, 8.3, 1.5);
        plant(A, -8.3, 1.5);
        for (let y = -3; y <= 3; y++) box(A, 0, y * 0.38, 0.12, g, 0.15, WOOD);
      }
    box(0, 0, -depth, width * 2, g, 0.23, m.shop ? WOOD : INK);
    for (const A of [-9, -4.2, 4.2, 9]) box(0, g - 0.09, A, width * 2 - 0.25, 0.07, 0.14, WARM, 0, true);
    for (const A of [-1, 1]) {
      const y = A * (width - 0.5);
      if (m.shop) {
        box(y, 0, 0, 0.58, g, depth * 2, '744832');
        block(y, 0, 1.5, depth * 2);
        for (let x = -1; x <= 1; x++) {
          const M = x * 7.5;
          sign(
            y - A * 0.77,
            3.85,
            M,
            5.18,
            p
              ? ['艺术设计', '文学作品', '旅行摄影'][x + 1]
              : A > 0
                ? ['花艺', '生活器物', '香氛馆'][x + 1]
                : ['手作工坊', '烘焙坊', '茶铺'][x + 1],
            p ? 'BOOKS    /    READ' : 'MIXC    /    MARKET',
            (-A * PI) / 2,
            '654035'
          );
          for (let b = 0; b < 4; b++) {
            box(y - A * 0.58, 0.38 + b * 0.68, M, 0.7, 0.096, 6.58, BRASS);
            const w = p ? 28 : 10;
            for (let v = 0; v < w; v++) {
              const S = ['d8a448', '50757b', 'b0593c', 'a1ac89', 'eddec1'][(v + 2 * b) % 5];
              box(
                y - A * 0.58,
                0.48 + b * 0.68,
                M + ((v + 0.5) / w - 0.5) * 6.46,
                0.38,
                0.32 + 0.16 * Math.sin(v + 4 * b) ** 2,
                p ? 0.17 : 0.39,
                S
              );
            }
          }
        }
        for (const x of [-6.6, 1, 7.6]) {
          const M = A * 9;
          block(M, x, 2.1, 3.35);
          box(M, 0.04, x, 2, 0.81, 3.3, WOOD);
          box(M, 0.83, x, 2.12, 0.13, 3.46, WHITE);
          for (let b = -1; b <= 1; b++)
            for (let w = 0; w < 3; w++)
              box(M, 0.97 + w * 0.076, x + b * 0.91, 0.98, 0.072, 0.55, w % 2 ? TEAL : BRASS, 0.09 * b);
        }
        plant(A * 5, 6, 1.33);
        couch(A * 6, -7);
        table(A * 6, -5.4);
      } else if (p === 1) {
        const x = A * 10.8;
        block(x, 0, 6.4, 11.2);
        box(x, 0, 0, 2, 0.73, 10, INK);
        box(x, 0.73, 0, 3.48, 0.14, 10.42, WOOD);
        for (let M = -2; M <= 2; M++)
          for (const b of [-1, 1]) {
            const w = M * 2.02,
              v = x + b * 2.46;
            box(v, 0.05, w, 0.1, 0.44, 0.11, INK);
            box(v, 0.48, w, 0.76, 0.14, 0.84, TEAL);
            box(v + b * 0.35, 0.54, w, 0.13, 0.81, 0.84, TEAL);
            box(x + b * 1.04, 0.89, w, 0.41, 0.035, 0.62, WHITE);
          }
        sign(x, 2.64, -depth + 0.13, 7.3, '临江国贸中心', 'RIVERFRONT  /  CONFERENCE');
      } else {
        for (const x of [-6, 6]) {
          const M = A * 12;
          box(M, 0.006, x, 7, 0.023, 5.41, '465a66');
          box(M, 0.03, x, 6.79, 0.006, 5.23, 'a78861');
          box(M, 0.036, x, 6.7, 0.006, 5.14, '415764');
          for (let b = -1; b <= 1; b++) {
            cyl(M + b * 1.33, 3.92, x, 0.023, 1.18, INK);
            cyl(M + b * 1.33, 3.61, x, 0.37, 0.4, WARM, 14, 0.16, true);
          }
          couch(M, x + 1.62, PI, TEAL);
          couch(M, x - 1.62, 0, TEAL);
          table(M, x);
          plant(M + A * 3.15, x, 1.74);
        }
        p ||
          (block(A * 8, 0, 5, 1.35),
          box(A * 8, 0, 0, 5, 1.15, 1.3, INK),
          box(A * 8, 1.15, 0, 5.15, 0.095, 1.4, BRASS),
          sign(A * 8, 2.31, 0.08, 3.75, A < 0 ? '商务接待' : '访客登记', 'LOBBY   /   INFORMATION'));
      }
    }
    sign(
      0,
      2.63,
      -depth + 0.13,
      6.42,
      m.levels[p][0],
      m.name + '   /   LINJIANG',
      0,
      m.shop ? '653e29' : INK
    );
  }
  liftLobby(builder, plan);
}
function highriseRoom(builder, plan) {
  const { box, cyl, sign, plant, couch, table, block, g: group } = builder,
    { width, depth, head, i: u, s: p } = plan,
    m = p.levels[u][2],
    g = m === 'deck',
    A = m === 'lobby' || m === 'hotel',
    y = 'a36e43',
    x = '763b40',
    M = 'e9dfcb',
    b = '162f42',
    w = [TEAL, x, '446086'][u % 3],
    v = u === 107 ? '临江天际线' : p.name;
  box(0, -0.15, 0, width * 2 + 0.85, 0.15, depth * 2 + 0.85, g ? 'b8c8cb' : m === 'suite' ? 'c19a73' : M);
  box(0, head, 0, width * 2 + 0.85, 0.12, depth * 2 + 0.85, g ? b : 'e1d4bb');
  for (let k = -Math.floor(width / 2); k <= Math.floor(width / 2); k++)
    box(k * 2, 0.001, 0, 0.016, 0.004, 2 * depth, '938779');
  for (let k = -Math.floor(depth / 2); k <= Math.floor(depth / 2); k++)
    box(0, 0.001, k * 2, 2 * width, 0.004, 0.016, '938779');
  for (const k of [-1, 1]) {
    for (let z = -width; z <= width; z += g ? 4.15 : 2.75)
      (u || k < 0 || Math.abs(z) > 2.1) && box(z, 0, depth * k, 0.082, head, 0.13, b);
    for (let z = -depth; z <= depth; z += g ? 4.18 : 2.6) box(width * k, 0, z, 0.13, head, 0.082, b);
    for (const z of [0.08, head - 0.23]) {
      box(0, z, depth * k, 2 * width, 0.15, 0.15, b);
      box(width * k, z, 0, 0.15, 0.15, 2 * depth, b);
    }
    if (!g && (u || k < 0)) {
      box(0, 0.84, depth * k, 2 * width, 0.05, 0.09, BRASS);
    }
    g || box(width * k, 0.84, 0, 0.09, 0.05, 2 * depth, BRASS);
    for (const z of [1, 2, 3]) {
      const V = z * 0.46;
      box(0, head - 0.15, k * (depth - V), 2 * (width - V), 0.13, 0.25, z === 2 ? WARM : y, 0, z === 2);
      box(k * (width - V), head - 0.15, 0, 0.25, 0.13, 2 * (depth - V), z === 2 ? WARM : y, 0, z === 2);
    }
    for (let z = 3.65; z < width - 2; z += 2) {
      box(k * z, head - 0.13, 0, 0.18, 0.13, 2 * depth - 3, y);
      box(k * z, head - 0.16, 0, 0.084, 0.043, 2 * depth - 3, WARM, 0, true);
    }
    for (const z of [-1, 1]) {
      const V = k * (width - 2.45),
        T = z * (depth - 2.45);
      cyl(V, 0, T, 0.32, head, b);
      block(V, T, 0.7, 0.7);
      for (const E of [0.09, head - 0.31]) cyl(V, E, T, 0.39, 0.2, BRASS);
      plant(V - 1.15 * k, T, 1.18);
    }
  }
  if (!u) {
    sign(0, 2.66, depth - 0.18, 3.94, '正门出口', '返回街道   /   EXIT', PI);
    box(0, 0.008, (depth + 3) / 2, 4, 0.012, depth - 3, '225664');
    for (const k of [-1, 1]) box(k * 1.91, 0.024, (depth + 3) / 2, 0.046, 0.008, depth - 3, BRASS);
  }
  liftLobby(builder, plan);
  const S = (k, z, V = true) => {
    box(k, 0, z, 3.5, 0.86, 1, y);
    box(k, 0.86, z, 3.7, 0.09, 1.12, M);
    block(k, z, 3.7, 1.12);
    for (let T = -7; T <= 7; T++) box(k + T * 0.22, 0, z + 0.51, 0.055, 0.85, 0.06, DARK);
    if (V)
      for (const T of [-1, 1]) {
        box(k + T * 0.96, 0.95, z, 0.1, 0.23, 0.1, INK);
        box(k + T * 0.96, 1.14, z, 0.85, 0.48, 0.066, b);
        box(k + T * 0.96, 1.17, z + 0.04, 0.79, 0.4, 0.015, '71a7bb', 0, true);
      }
  };
  if (A) {
    const k = -width * 0.51;
    box(k, 0, 0.28, 7, head, 0.36, b);
    block(k, 0.28, 7, 0.36);
    for (let z = -11; z <= 11; z++) box(k + z * 0.3, 0, 0.51, 0.053, head, 0.08, y);
    sign(k, 2.44, 0.64, 5.6, u ? '临江云际酒店' : p.name, '接待处     /     RECEPTION', 0, b);
    S(k, 2.4);
    plant(k - 2.68, 2.4, 1.28);
    plant(k + 2.68, 2.4);
    for (const z of [-1, 1]) {
      couch(width * 0.51, 2.35 + z * 1.86, z > 0 ? PI : 0, w);
      for (let V = -2; V <= 2; V++) {
        const T = z * width * 0.51 + V * 0.54;
        cyl(T, head - 1.3, 2.34, 0.018, 1.3, BRASS, 6);
        cyl(T, head - 1.32 - Math.abs(V) * 0.12, 2.34, 0.16, 0.17 + Math.abs(V) * 0.12, WARM, 10, 0.14, true);
      }
      plant(z * 4.45, -3.38);
      couch(z * width * 0.46, -depth * 0.65);
      table(z * width * 0.46, -depth * 0.65 + 1.44);
    }
    table(width * 0.51, 2.34, 0.81);
    if (p.tower && !u) {
      sign(width * 0.51, 2.38, -0.23, 5.8, '108F  天际观景厅', '78F   云际酒店    /    SKY HOTEL');
    }
  } else if (m === 'suite')
    for (const k of [-1, 1]) {
      const z = width * 0.51 * k,
        V = -depth * 0.42;
      box(z, 0.008, V + 1.68, 5.8, 0.02, 4.63, '986450');
      box(z, 0, V, 5.36, 2.7, 0.18, y);
      block(z, V, 5.36, 0.18);
      box(z, 0.22, V + 0.12, 3.72, 1.24, 0.18, w);
      box(z, 0.09, V + 1.5, 2.72, 0.48, 2.55, DARK);
      block(z, V + 1.5, 2.82, 2.62);
      box(z, 0.57, V + 1.5, 2.82, 0.29, 2.63, 'fff3de');
      box(z, 0.86, V + 2.32, 2.9, 0.055, 0.64, w);
      sign(z, 2.1, V + 0.11, 3.18, v, 'SUITE    /    ' + (u + 1) + '0' + (k > 0 ? 2 : 1));
      for (const E of [-1, 1]) {
        box(z + E * 0.64, 0.87, V + 0.7, 1.05, 0.18, 0.53, 'fff9f0');
        const _ = z + E * 1.91;
        box(_, 0, V + 0.65, 0.78, 0.65, 0.71, DARK);
        block(_, V + 0.65, 0.78, 0.71);
        cyl(_, 0.65, V + 0.65, 0.048, 0.46, BRASS);
        cyl(_, 1.1, V + 0.65, 0.28, 0.36, WARM, 12, 0.17, true);
      }
      const T = z - k * 3.25;
      box(T, 0, V + 1.23, 0.15, head, 4.25, y);
      block(T, V + 1.23, 0.15, 4.25);
      for (let E = 0; E < 8; E++) box(T, 0, V + 3.41 + E * 0.13, 0.13, head, 0.057, DARK);
      block(T, V + 3.9, 0.15, 1.1);
      box(z, 0, V + 3.94, 3.9, 2.28, 0.19, DARK);
      block(z, V + 3.94, 3.9, 0.28);
      box(z, 1, V + 3.79, 2.46, 1.13, 0.07, INK);
      box(z, 1.05, V + 3.74, 2.34, 1.02, 0.03, '2c6371');
      box(z, 0.23, V + 4.18, 3.62, 0.38, 0.42, y);
      block(z, V + 4.18, 3.62, 0.42);
      box(z, 0.01, depth * 0.53, 4.23, 0.012, 3.71, '986450');
      couch(z, depth * 0.6, PI, w);
      table(z, depth * 0.6 - 1.55);
      plant(z + k * 2.15, depth * 0.5);
      for (const E of [-1, 1])
        for (let _ = 0; _ < 5; _++)
          box(
            k * (width - 0.22 - 0.036 * (_ % 2)),
            0,
            E * depth * 0.59 + _ * 0.193,
            0.14,
            head,
            0.19,
            _ % 2 ? 'bb9979' : 'cfb997'
          );
    }
  else if (m === 'office' || m === 'meeting')
    for (const k of [-1, 1]) {
      const z = width * 0.52 * k;
      if (m === 'office')
        for (let V = -1; V <= 1; V++) {
          const T = V * depth * 0.45;
          S(z, T);
          for (const E of [-1, 1]) {
            cyl(z + E, 0.04, T + 1.04, 0.33, 0.46, INK);
            block(z + E, T + 1.04, 0.69, 0.69);
          }
        }
      else {
        box(z, 0.71, 0, 2.26, 0.12, 7.7, y);
        block(z, 0, 2.26, 7.7);
        for (const V of [-1, 1]) {
          box(z, 0.01, V * 2.45, 1.62, 0.7, 0.24, DARK);
          for (let T = -2; T <= 2; T++) {
            const E = T * 1.43;
            box(z + V * 1.66, 0.04, E, 0.62, 0.48, 0.68, w);
            box(z + V * 1.96, 0.44, E, 0.1, 0.62, 0.68, w);
            block(z + V * 1.66, E, 0.7, 0.68);
          }
        }
        box(z, 0, -5, 4.85, 2.9, 0.18, b);
        block(z, -5, 4.85, 0.18);
        sign(z, 1.93, -4.89, 4.36, p.name, '会议室     /     ' + (u + 1) + ' F');
      }
      plant(z + k * 2.65, depth * 0.36);
    }
  else if (g) {
    for (const k of [-1, 1]) {
      const z = k * width * 0.54;
      cyl(z, 0.01, 0, 2.59, 0.22, INK, 32);
      cyl(z, 0.23, 0, 2.47, 0.48, y, 32);
      cyl(z, 0.71, 0, 2.52, 0.06, WARM, 32, 2.52, true);
      block(z, 0, 5, 5);
      if (k < 0) {
        for (let V = -3; V <= 3; V++)
          for (let T = -3; T <= 3; T++) {
            if (V * V + T * T > 11 || T === 1) continue;
            const E = !V && !T ? 1.85 : 0.18 + (((V + 5) * (T + 4)) % 7) * 0.104;
            box(z + V * 0.61, 0.77, T * 0.61, 0.42, E, 0.38, E > 1 ? BRASS : '568497');
          }
        sign(z, 0.47, 2.56, 2.93, '临江中心', '108 F    /    458 m');
      } else {
        for (let V = 0; V < 6; V++)
          plant(z + 1.46 * Math.cos((V * PI) / 3), 1.46 * Math.sin((V * PI) / 3), 1.38);
        cyl(z, 0.77, 0, 0.57, 1.4, TEAL, 8, 0.14);
      }
      for (const V of [-1, 1]) {
        const T = V * (depth - 1.62),
          E = k * 4.85;
        cyl(E, 0, T, 0.24, 0.13, INK);
        cyl(E, 0.13, T, 0.075, 1.15, BRASS);
        box(E, 1.27, T, 0.47, 0.31, 0.68, b);
        block(E, T, 0.48, 0.69);
        for (const _ of [-1, 1]) box(E + _ * 0.12, 1.34, T - 0.35 * V, 0.14, 0.13, 0.25, INK);
        sign(E, 0.98, T - 0.19 * V, 1.38, '望远镜', '靠近窗边使用', V > 0 ? PI : 0);
        couch(k * width * 0.52, V * depth * 0.49, V > 0 ? 0 : PI, '2c6169');
      }
    }
    sign(0, 2.42, -2.48, 4.52, '临江天际线', '108 F    /    430 m', PI);
  } else
    for (const k of [-1, 1]) {
      const z = width * 0.53 * k;
      if (m === 'garden') {
        for (let V = -2; V <= 2; V++) plant(z + Math.sin(V * 2), V * 2.24, 1.55);
        couch(z - k * 2.5, 0, (-k * PI) / 2, TEAL);
      } else
        for (const V of [-1, 1]) {
          const T = V * depth * 0.41;
          if (m === 'club') {
            couch(z, T - 1.57, 0, w);
          } else {
            couch(z, T - 1.57, 0, x);
            cyl(z, head - 0.78, T, 0.02, 0.78, INK);
            cyl(z, head - 0.94, T, 0.46, 0.29, WARM, 16, 0.18, true);
          }
          table(z, T, 0.88);
          couch(z, T + 1.58, PI, w);
        }
    }
}
export function buildFloor(site, index) {
  const plan = floorPlan(site, index),
    builder = floorBuilder(plan);
  if (site.highrise) {
    highriseRoom(builder, plan);
  } else {
    if (site.tv) {
      towerRoom(builder, plan);
    } else {
      if (site.wood) {
        pagodaRoom(builder, plan);
      } else {
        retailRoom(builder, plan);
      }
    }
  }
  plan.root = orient(site, builder.finish(), plan.h);
  site.wood || ((plan.doors = liftDoors()), plan.root.add(plan.doors));
  return plan;
}
