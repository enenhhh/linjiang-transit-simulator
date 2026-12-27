// 轿厢、层门、选层面板及楼层屏。
import {
  LinearFilter,
  SRGBColorSpace,
  Vector3,
  MeshBasicMaterial,
  Mesh,
  PlaneGeometry,
  Group,
  CanvasTexture,
  Raycaster,
} from 'three';
import { GeoBuilder, hex } from '../city_geo.js';

const PI = Math.PI;
const NAVY = '#101e27';
const GOLD = '#dea96a';
const WHITE = '#fff4d5';
const LIGHT = '#ffdb94';
function liftBuilder() {
  const geo = new GeoBuilder(),
    box = (x, y, z, width, height, depth, tint) =>
      geo.box(x, y, z, width, height, depth, 0, hex(tint), { bottom: true }),
    metal = (x, y, z, width, height, yaw, tint) =>
      geo.panel(x, y, z, width, height, yaw, [0, 0, 1, 1], hex(tint));
  function trim(centerX, baseY, centerZ, yaw, width, height, warm = false) {
    const cos = Math.cos(yaw),
      sinZ = -Math.sin(yaw),
      normal = [-sinZ, 0, cos],
      uv = [0, 0],
      stops = [0, 0.08, 0.27, 0.51, 0.73, 0.9, 1],
      palette = warm
        ? ['#584332', '#927158', '#d2b898', '#90745a', '#78624c', '#bda17e', '#5f4a39']
        : ['#4d575c', '#849095', '#c4cdca', '#8b9596', '#657379', '#aeb8b7', '#586264'],
      point = (u, v) => [
        centerX + (u - 0.5) * width * cos,
        baseY + height * v,
        centerZ + (u - 0.5) * width * sinZ,
      ];
    for (let i = 1; i < stops.length; i++) {
      const left = stops[i - 1],
        right = stops[i],
        v = geo.nv;
      geo.quad(
        point(left, 0),
        point(right, 0),
        point(right, 1),
        point(left, 1),
        uv,
        uv,
        uv,
        uv,
        [1, 1, 1],
        normal
      );
      for (let S = v; S < geo.nv; S++) {
        const k = ((geo.p[S * 3] - centerX) * cos + (geo.p[S * 3 + 2] - centerZ) * sinZ) / width + 0.5,
          z = hex(palette[k < (left + right) * 0.5 ? i - 1 : i]),
          V = geo.p[S * 3 + 1] > baseY + height / 2 ? 1 : 0.48;
        for (let T = 0; T < 3; T++) geo.c[S * 3 + T] = z[T] * V;
      }
    }
  }
  function n(a, r, l, c = true) {
    const h = [
        '#937049',
        '#fbd39b',
        '#fff4cd',
        '#edc28c',
        '#966d47',
        '#6d4a30',
        '#a4744d',
        '#765337',
        '#493123',
        '#664634',
        '#af7f51',
        '#ce955a',
      ],
      d = [0, 0],
      f = (u, p) => {
        const m = (u * PI) / 6,
          g = 0.043 * Math.cos(m),
          A = 0.964 + 0.043 * Math.sin(m);
        return c ? [a + g, A, r + p] : [a + p, A, r + g];
      };
    for (let u = 0; u < 12; u++) {
      const p = ((u + 0.5) * PI) / 6,
        m = Math.cos(p);
      geo.quad(f(u, -l / 2), f(u, l / 2), f(u + 1, l / 2), f(u + 1, -l / 2), d, d, d, d, hex(h[u]), [
        c ? m : 0,
        Math.sin(p),
        c ? 0 : m,
      ]);
    }
    for (const u of [-1, 1])
      for (let p = 0; p < 12; p++) {
        const m = (u * l) / 2;
        geo.tri([a + (c ? 0 : m), 0.964, r + (c ? m : 0)], f(p, m), f(p + 1, m), d, d, d, hex('#d7aa70'), [
          c ? 0 : u,
          0,
          c ? u : 0,
        ]);
      }
  }
  function o() {
    return new Mesh(geo.build(), new MeshBasicMaterial({ vertexColors: true }));
  }
  return { box, panel: metal, metal: trim, mesh: o, rail: n };
}
function orient(site, group) {
  group.position.set(site.x, 0, site.z);
  group.rotation.y = site.rot;
  return group;
}
function panelMesh(parent, x, y, z, width, height, yaw, pixelWidth, pixelHeight, draw, dynamic = false) {
  if (typeof document == 'undefined') return;
  const canvas = document.createElement('canvas');
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  const ctx = canvas.getContext('2d'),
    texture = new CanvasTexture(canvas);
  if (dynamic) {
    texture.generateMipmaps = false;
    texture.minFilter = LinearFilter;
  }
  texture.colorSpace = SRGBColorSpace;
  const mesh = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map: texture }));
  mesh.position.set(x, y, z);
  mesh.rotation.y = yaw;
  parent.add(mesh);
  const update = (...args) => {
    draw(ctx, ...args);
    texture.needsUpdate = true;
  };
  dynamic || update();
  return update;
}
function text(ctx, value, x, y, size, fill = WHITE, align = 'center', maxWidth = 980) {
  ctx.fillStyle = fill;
  ctx.font = '600 ' + size + 'px "Noto Sans CJK SC",sans-serif';
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(value, x, y, maxWidth);
}
function rect(ctx, x, y, width, height, fill) {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, width, height);
}
function dot(ctx, x, y, radius, fill) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, 2 * PI);
  ctx.fillStyle = fill;
  ctx.fill();
}
function drawMural(ctx, site) {
  const gradient = ctx.createLinearGradient(0, 0, 0, 512);
  gradient.addColorStop(0, '#102536');
  gradient.addColorStop(0.72, '#397578');
  gradient.addColorStop(1, '#132938');
  rect(ctx, 0, 0, 1024, 512, gradient);
  dot(ctx, 789, 136, 66, '#ffda97');
  for (let layer = 0; layer < 2; layer++) {
    ctx.beginPath();
    ctx.moveTo(0, 400);
    for (let x = 0; x <= 1024; x += 8)
      ctx.lineTo(
        x,
        260 +
          layer * 46 +
          Math.sin(x * 0.017 + layer) * 31 +
          Math.cos(x * 0.006 + layer * 4) * 34 +
          Math.sin(x * 0.044) * 6
      );
    ctx.lineTo(1024, 400);
    ctx.fillStyle = layer ? '#205056' : '#538080';
    ctx.fill();
  }
  for (let s = 0; s < 44; s++) {
    const n = s * 24,
      o = 259 + Math.sin(s * 4.51) * 38 + Math.cos(s * 0.47) * 31;
    rect(ctx, n, o, 23, 383 - o, '#112f3d');
    rect(ctx, n, o, 2, 383 - o, '#c79866');
    for (let a = 0; a < 7; a++) (s + a) % 3 === 1 && rect(ctx, n + 5, o + 9 + a * 9, 12, 2, '#dfba87');
  }
  for (let s = 0; s < 4; s++) {
    rect(ctx, 595 + s * 5, 75 - s * 16, 55 - s * 10, 301 + s * 16, '#132934');
    rect(ctx, 595 + s * 5, 75 - s * 16, 2, 294 + s * 16, LIGHT);
  }
  rect(ctx, 0, 376, 1024, 136, '#112835');
  for (let s = 0; s < 95; s++)
    rect(ctx, (s * 167) % 1009, 380 + ((s * 37) % 130), 14 + (s % 12) * 4, 2, s % 4 ? '#34606b' : '#daa769');
  text(ctx, site.name, 55, 87, 52, WHITE, 'left', 462);
  text(ctx, 'L I N J I A N G     /     ' + site.levels.length + ' F', 58, 150, 22, LIGHT, 'left');
}
function drawIndicator(ctx, site, status) {
  const { floor, up, label, speed, target, progress } = status;
  rect(ctx, 0, 0, 768, 160, '#07171f');
  rect(ctx, 0, 0, 7, 160, LIGHT);
  if (up) {
    text(ctx, up > 0 ? '▲' : '▼', 53, 73, 51, '#7ef9dc');
  }
  text(ctx, floor + 1 + 'F', 178, 77, 82, '#fff5da', 'center', 199);
  rect(ctx, 296, 26, 2, 96, '#485861');
  const c = site.levels[target][0].replace(/^\d+F /, '');
  text(ctx, target + 1 + 'F  ' + c, 326, 53, 40, WHITE, 'left', 425);
  text(ctx, label, 326, 108, 28, '#86e4d4', 'left', 212);
  text(ctx, speed.toFixed(1) + ' m/s', 740, 108, 27, LIGHT, 'right');
  rect(ctx, 0, 154, 768, 6, '#294049');
  rect(ctx, 0, 154, 768 * progress, 6, '#77e5cf');
}
function liftDoor(side) {
  const { box, metal, mesh } = liftBuilder();
  box(0, 0.005, 0, 0.82, 2.32, 0.089, '#344149');
  for (const n of [-1, 1]) {
    const o = n === 1 ? 0 : PI,
      a = n * 0.051;
    metal(0, 0.016, a, o, 0.809, 2.29, true);
    for (const r of [0.205, 1.91, 1.935]) box(0, r, a, 0.813, 0.009, 0.009, '#53483c');
    box(-side * 0.39, 0.016, a, 0.016, 2.29, 0.008, '#f5d6a0');
  }
  return mesh();
}
export function liftDoors() {
  const group = new Group();
  for (const side of [-1, 1]) {
    const door = liftDoor(side);
    door.position.set(side * 0.411, 0, 2.351);
    group.add(door);
  }
  return group;
}
export function buildLift(site, startFloor) {
  const group = orient(site, new Group()),
    { box, metal, mesh, rail } = liftBuilder(),
    palette = site.tv
      ? ['#142f41', '#2c536b', '#577796']
      : site.shop
        ? ['#493631', '#714b3e', '#ab8063']
        : ['#21272c', '#48372e', '#825439'];
  box(0, -0.12, 0.38, 3.4, 0.145, 4.03, NAVY);
  for (let m = 0; m < 4; m++)
    for (let g = 0; g < 5; g++) {
      const A = Math.min(m, 3 - m) + Math.min(g, 4 - g);
      box(
        (m - 1.5) * 0.82,
        0.025,
        -1.18 + g * 0.78,
        0.816,
        0.012,
        0.776,
        ['#706961', '#aaa195', '#cfc5b7', '#e6d9c6'][A]
      );
    }
  box(0, 2.78, 0.38, 3.4, 0.14, 4.12, '#171b21');
  for (const m of [-1, 1]) {
    for (const g of [1.29, 1.34]) {
      box(g * m, 0.038, 0.38, 0.018, 0.004, 2 * g + 0.5, GOLD);
      box(0, 0.038, 0.38 + m * (g + 0.25), 2 * g, 0.004, 0.018, GOLD);
    }
    for (const g of [1.15, 1.37, 1.47]) {
      const A = g === 1.37 ? WHITE : GOLD;
      box(g * m, 2.695, 0.38, 0.062, 0.09, 2 * g + 0.49, A);
      box(0, 2.695, 0.38 + m * (g + 0.25), 2 * g, 0.09, 0.062, A);
    }
  }
  for (const m of [-1, 1])
    for (let g = 0; g < 5; g++) box(m * (1.204 + g * 0.025), 2.742, 0.38, 0.012, 0.049, 2.41, '#4d3d32');
  for (let m = 0; m < 7; m++)
    box(0, 2.744, 0.38 + (m - 3) * 0.372, 2.2, 0.045, 0.353, m % 2 ? '#ffefd1' : '#fff7e8');
  for (const m of [-1, 1]) {
    box(m * 1.64, 0, 0.38, 0.1, 2.82, 4.07, palette[0]);
    for (let g = 0; g < 5; g++) {
      const A = -1.177 + g * 0.78;
      metal(m * 1.582, 0.13, A, (-m * PI) / 2, 0.745, 2.53, !site.tv);
      for (let y = -5; y <= 5; y++)
        box(1.563 * m, 0.16, A + y * 0.064, 0.035, 2.47, 0.049, y % 3 ? palette[1] : palette[2]);
      box(m * 1.546, 0.15, A + 0.367, 0.027, 2.53, 0.014, GOLD);
    }
    for (const g of [-1.44, -0.02, 1.96]) box(m * 1.534, 0.15, g, 0.064, 2.53, 0.041, LIGHT);
    for (const g of [0.1, 2.61]) box(m * 1.55, g, 0.38, 0.086, 0.035, 3.86, LIGHT);
    for (const g of [-1.18, 0.21, 1.66]) box(1.49 * m, 0.921, g, 0.19, 0.075, 0.074, GOLD);
    rail(m * 1.405, 0.21, 3.17);
    box(m * 1.23, 0, 2.245, 0.807, 2.8, 0.1, NAVY);
    metal(1.22 * m, 0.06, 2.186, PI, 0.76, 2.6);
    for (const g of [0.853, 1.573]) box(m * g, 0.04, 2.17, 0.029, 2.64, 0.052, GOLD);
    box(0.89 * m, 0.08, 2.158, 0.016, 2.58, 0.02, LIGHT);
  }
  box(0, 0, -1.633, 3.35, 2.82, 0.125, palette[0]);
  for (let m = -25; m <= 25; m++)
    box(m * 0.061, 0.15, -1.544, 0.038, 2.5, 0.07, palette[(Math.abs(m) % 2) + 1]);
  box(0, 1.106, -1.495, 2.65, 1.385, 0.095, GOLD);
  panelMesh(group, 0, 1.8, -1.441, 2.58, 1.293, 0, 1024, 512, m => drawMural(m, site));
  rail(0, -1.37, 2.76, false);
  for (const m of [-1.2, 0, 1.2]) box(m, 0.923, -1.46, 0.085, 0.063, 0.19, GOLD);
  box(0, 2.313, 2.24, 1.7, 0.514, 0.205, NAVY);
  box(0, 2.323, 2.124, 1.64, 0.37, 0.022, GOLD);
  const updateIndicator = panelMesh(
    group,
    0,
    2.51,
    2.11,
    1.59,
    0.331,
    PI,
    768,
    160,
    (ctx, state) => drawIndicator(ctx, site, state),
    true
  );
  box(1.493, 1.25, 0.44, 0.076, 1.03, 1.19, NAVY);
  panelMesh(group, 1.449, 1.76, 0.44, 1.136, 0.964, -PI / 2, 512, 432, ctx => {
    rect(ctx, 0, 0, 512, 432, '#102b35');
    text(ctx, site.name, 32, 53, 39, WHITE, 'left', 445);
    text(ctx, '楼 层 导 览    /    DIRECTORY', 33, 112, 21, LIGHT, 'left');
    const count = site.levels.length;
    const highlights = site.tower ? [107, 105, 77, 29, 0] : [count - 1, Math.floor(count / 2), 0];
    highlights.forEach((floor, row) => {
      const y = 169 + row * 54;
      rect(ctx, 33, y - 26, 446, 1, '#547478');
      text(ctx, floor + 1 + 'F', 35, y, 27, LIGHT, 'left');
      text(ctx, site.levels[floor][0].replace(/^\d+F /, ''), 155, y, 27, WHITE, 'left');
    });
  });
  box(1.209, 1.14, 2.141, 0.47, 0.89, 0.052, NAVY);
  panelMesh(group, 1.209, 1.588, 2.109, 0.435, 0.842, PI, 256, 496, ctx => {
    rect(ctx, 0, 0, 256, 496, '#18232a');
    text(ctx, 'LJ   01', 128, 64, 47, LIGHT);
    text(ctx, '乘 客 电 梯', 128, 128, 27);
    rect(ctx, 23, 162, 210, 2, GOLD);
    text(ctx, '额定载重', 128, 210, 25);
    text(ctx, '1 600 kg', 128, 265, 38);
    text(ctx, '限乘  21 人', 128, 325, 27);
    for (let col = 0; col < 11; col++)
      for (let row = 0; row < 4; row++) dot(ctx, 48 + 16 * col, 385 + 16 * row, 4, '#060c0e');
  });
  const floorCount = site.levels.length,
    buttons = [floorCount - 1, site.tower ? 77 : Math.floor(floorCount / 2), 0, 'more'];
  box(-1.223, 0.71, 2.125, 0.556, 1.49, 0.086, NAVY);
  const updateButtons = panelMesh(
    group,
    -1.223,
    1.465,
    2.078,
    0.51,
    1.4,
    PI,
    256,
    704,
    (ctx, selected) => {
      rect(ctx, 0, 0, 256, 704, '#142129');
      text(ctx, '选 层   /   LIFT', 128, 48, 25, LIGHT);
      buttons.forEach((target, index) => {
        const y = 139 + index * 144,
          active = selected === target;
        dot(ctx, 128, y, 62, active ? '#88ffe4' : '#bb9768');
        dot(ctx, 128, y, 54, active ? '#235849' : '#21333c');
        text(
          ctx,
          typeof target == 'number' ? target + 1 + 'F' : '•••',
          128,
          y,
          37,
          active ? '#a1ffde' : WHITE
        );
      });
      text(ctx, '全部楼层', 128, 664, 22, LIGHT);
    },
    true
  );
  box(0, 0, 2.302, 1.74, 0.041, 0.35, '#817361');
  for (let strip = 0; strip < 5; strip++) box(0, 0.041, 2.17 + 0.061 * strip, 1.73, 0.007, 0.025, '#b9ae99');
  group.add(mesh());
  const doors = liftDoors();
  group.add(doors);
  let lastReadout = '',
    lastTarget = -2;
  group.userData.setOpen = gap => {
    doors.children.forEach((leaf, index) => {
      leaf.position.x = (index ? 1 : -1) * (0.411 + gap * 0.842);
    });
  };
  group.userData.readout = state => {
    if (lastTarget !== state.target) {
      lastTarget = state.target;
      updateButtons == null || updateButtons(lastTarget);
    }
    const key = [
      state.floor,
      state.label,
      state.target,
      state.speed.toFixed(1),
      Math.floor(state.progress * 100),
    ].join('/');
    if (lastReadout !== key) {
      lastReadout = key;
      updateIndicator == null || updateIndicator(state);
    }
  };
  group.userData.pick = (camera, x, y) => {
    const raycaster = new Raycaster();
    raycaster.setFromCamera({ x: x, y: y }, camera);
    group.updateMatrixWorld(true);
    const inverse = group.matrixWorld.clone().invert(),
      ray = raycaster.ray.applyMatrix4(inverse);
    if (ray.direction.z <= 0) return;
    const hit = ray.at((2.078 - ray.origin.z) / ray.direction.z, new Vector3());
    if (Math.abs(hit.x + 1.223) > 0.29) return;
    const index = Math.round((((2.165 - hit.y) * 704) / 1.4 - 139) / 144);
    if (index >= 0 && index < 4) return buttons[index];
  };
  return group;
}
