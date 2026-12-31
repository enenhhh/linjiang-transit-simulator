import {clearPlatformVisits,indexPlatformVisit,platformDoorState,movingDoor} from './platform_state.js';
import {distantCarPose} from './distant_cars.js';
import {displayDistanceBelow,displayDistanceAbove,nearestDisplayPoint} from './render_distance.js';
import {exchangePlan,writeExchange} from './exchange.js';
import {CabinRows} from './cabin_rows.js';
// 地铁渲染总控 MetroView：区间/车站流式构建、列车 LOD（远景实例化 → 外观 → 内饰/司机室）、屏蔽门/扶梯/闸机/PIS 动画、
// 地下模式判定（相机层 + World.setUnderground）、调试相机。依赖 layout.js / ops.js 的数据，不改运营逻辑。
import {updateConcourse} from './concourse.js';
import * as THREE from 'three';
import {PlatformRows} from './platform_rows.js';
import { cullStaticMeshSteps, cullInstances, uploadPrefix } from '../visible_geometry.js';
import { MetroInterest } from './interest.js';
import { MB, col, emitMat, texLining, texConcrete, texGranite, texWall, texCeil, texSteps, texTactile, LAYER_UG, toLayers, frameOf, FONT, FONT_NUM, fontReady, clamp, lerp } from './render_util.js';
import { prepLine, buildSegment, buildSegmentSteps, SEG, K, isUndergroundSection, KM_GLYPHS, metroGroundHoles, HALL } from './render_track.js';
import { SignAtlas, buildUndergroundStationSteps, buildElevatedStationSteps, runSteps, buildEntranceStair, entrancePlug, entranceProfile } from './render_station.js';
import { trainGeos, sharedTrainGeos, Gangways, drawTrainCanvas, CAN, EMIT, BUTTONS } from './render_train.js';
import { activeMetroNotice } from './passenger_info.js';
import { metroGuide } from './destination_pa.js';
import { lcdConsistSide } from './render_lcd.js';
import { CONSIST,metroCarPax,metroSeatOrder } from './train.js';
import { PLAT, CONC_Y } from './layout.js';
import { attachLifts } from './render_lift.js';
import { networkTexture } from './station_identity.js';

const TL = CONSIST.length;

// ---------------- 共享材质 ----------------
let MATS = null;
// Near glass is shared across trains and reused after leaving a view. Only
// restore visibility if this view hid it, not if it was already hidden.
function resetNearGlass(view) {
  const glass = view.mats.trainGlassNear;
  glass.opacity = 0.16;
  if (view._hidNearGlass) {
    glass.visible = true;
    view._hidNearGlass = false;
  }
  return glass;
}
function glyphAtlas() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 192, 64, 64);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 44);
  g.fillStyle = '#111'; g.font = `700 34px ${FONT_NUM}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  [...KM_GLYPHS].forEach((ch, i) => g.fillText(ch, i * 20 + 10, 22));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const uv = (ch) => { const i = KM_GLYPHS.indexOf(ch); if (i < 0) return null; return [(i * 20 + 1) / 256, 1 - 42 / 256, (i * 20 + 19) / 256, 1 - 2 / 256]; };
  return { tex: t, uv, c, redraw: () => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 44); g.fillStyle = '#111'; g.font = `700 34px ${FONT_NUM}`; [...KM_GLYPHS].forEach((ch, i) => g.fillText(ch, i * 20 + 10, 22)); t.needsUpdate = true; } };
}
export function metroMats() {
  if (MATS) return MATS;
  const glyph = glyphAtlas();
  const stepTex = (k) => { const t = texSteps().clone(); t.needsUpdate = true; return t; };
  MATS = {
    glyph,
    lin: emitMat({ map: texLining(), roughness: 0.95 }),
    con: emitMat({ map: texConcrete(), roughness: 0.92 }),
    det: emitMat({ map: glyph.tex, roughness: 0.7, metalness: 0.15, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    rail: emitMat({ roughness: 0.35, metalness: 0.75 }),
    floor: emitMat({ map: texGranite(), roughness: 0.35, metalness: 0.05 }),
    wall: emitMat({ map: texWall(), roughness: 0.4 }),
    ceil: emitMat({ map: texCeil(), roughness: 0.6, metalness: 0.05 }),
    misc: emitMat({ roughness: 0.55, metalness: 0.2 }),
    tact: emitMat({ map: texTactile(), roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    conc: emitMat({ map: texConcrete(), roughness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xbcd6e2, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
    stepsUp: emitMat({ map: stepTex(), roughness: 0.4, metalness: 0.5 }),
    stepsDown: emitMat({ map: stepTex(), roughness: 0.4, metalness: 0.5 }),
    plug: new THREE.MeshBasicMaterial({ color: 0x07080a }),
    // 列车
    trainGlassNear: new THREE.MeshStandardMaterial({ color: 0xcfe6f0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
    trainGlassFar: new THREE.MeshStandardMaterial({ color: 0x9fc0d0, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }),
    door: emitMat({ roughness: 0.4, metalness: 0.4 }),
    bogie: emitMat({ roughness: 0.7, metalness: 0.3 }),
    bellow: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    bellowIn: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: 0x35383a }),
    far: emitMat({ roughness: 0.5, metalness: 0.3 }, { tint: true }),
    pax: emitMat({ roughness: 0.8 }, { tint: true }),
    riders: emitMat({ roughness: 0.8 }, { tint: true, riders: true }),
  };
  // 客室曝光只作用于轨行区。雾化后压黑非发光表面，避免雾色把暗部重新提亮。
  const tunnelK = { value: 0 }, trackAxis = { value: new THREE.Vector3() };
  for (const mat of [MATS.lin, MATS.con, MATS.det, MATS.rail]) {
    const compile = mat.onBeforeCompile, key = mat.customProgramCacheKey();
    mat.userData.tunnelK = tunnelK;
    mat.userData.trackAxis = trackAxis;
    mat.customProgramCacheKey = () => key + 'Track';
    mat.onBeforeCompile = function (sh, renderer) {
      compile.call(this, sh, renderer);
      sh.uniforms.uTunnelK = tunnelK;
      sh.uniforms.uTrackAxis = trackAxis;
      sh.fragmentShader = 'uniform float uTunnelK;\nuniform vec3 uTrackAxis;\n' +
        sh.fragmentShader.replace('#include <fog_fragment>', `#include <fog_fragment>
          if (vEmit < 0.5 && uTunnelK > 0.0) {
            float ahead = abs(dot(normalize(vViewPosition), uTrackAxis));
            gl_FragColor.rgb *= 1.0 - uTunnelK * (1.0 - smoothstep(0.76, 0.97, ahead));
          }`);
    };
  }
  MATS.stepsUp.map.wrapS = MATS.stepsUp.map.wrapT = THREE.RepeatWrapping; MATS.stepsDown.map.wrapS = MATS.stepsDown.map.wrapT = THREE.RepeatWrapping;
  // 区间灯具 / 信号机的常亮发光（kind 1：1.4，kind 9：2.5）
  MATS.det.userData.uE[1] = 1.6; MATS.det.userData.uE[9] = 2.5;
  for (const k of ['floor', 'wall', 'ceil', 'misc', 'tact']) { MATS[k].userData.uE[6] = 1.8; MATS[k].userData.uE[9] = 1.2; }
  // 盖板：近处丢弃（车站流式构建范围内显示真实楼梯）
  MATS.plugU = { c: { value: new THREE.Vector3(1e9, 0, 1e9) }, r: { value: 300 } };
  MATS.plug.onBeforeCompile = (sh) => {
    sh.uniforms.uNearC = MATS.plugU.c; sh.uniforms.uNearR = MATS.plugU.r;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPW;').replace('#include <project_vertex>', '#include <project_vertex>\nvPW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPW; uniform vec3 uNearC; uniform float uNearR;').replace('void main() {', 'void main() {\n  if (distance(vPW.xz, uNearC.xz) < uNearR) discard;');
  };
  fontReady().then(() => glyph.redraw());
  return MATS;
}
const meshOf = (mb, mat, o = {}) => { if (!mb.count) { mb.free && mb.free(); return null; } const m = new THREE.Mesh(mb.build(), mat); mb.free && mb.free(); m.castShadow = !!o.cast; m.receiveShadow = !!o.recv; m.matrixAutoUpdate = false; m.updateMatrix(); return m; };

// ---------------- 常驻部分（World 调用）：地面开洞多边形、敞口段/洞口段区间、出入口亭内楼梯开口段 + 盖板 ----------------
export function metroPermanent(city, LA) {
  const mats = metroMats(), preps = [...LA.lines.values()].map(LL => prepLine(LA, LL));
  const holes = metroGroundHoles(LA, preps);
  const grp = new THREE.Group(); grp.name = 'metroPermanent';
  const perm = new Set();
  for (const P of preps) {
    for (const R of P.runs) if (R.kind === K.TRENCH) { const k0 = Math.floor(Math.max(0, R.a - 60) / SEG), k1 = Math.floor(Math.min(P.LL.C.length - 1, R.b + 60) / SEG); for (let k = k0; k <= k1; k++) perm.add(`${P.LL.id}:${k}`); }
  }
  const segMeshes = [];
  for (const key of perm) {
    const [lid, k] = key.split(':').map(Number), P = preps.find(p => p.LL.id === lid);
    const r = buildSegment(LA, P, k, { glyphUV: mats.glyph.uv });
    const g = new THREE.Group();
    for (const [n, m] of [['lin', mats.lin], ['con', mats.con], ['rail', mats.rail]]) { const me = meshOf(r.G[n], m, { recv: true }); if (me) g.add(me); }
    const det = meshOf(r.G.det, mats.det); if (det) { det.userData.detail = true; g.add(det); }
    g.userData = { key, s0: r.s0, s1: r.s1 }; toLayers(g); grp.add(g); segMeshes.push(g);
  }
  // 出入口亭内开口段（按 1600 m 瓦片合并）+ 深处盖板
  const tiles = new Map(), plug = new MB(2048);
  const T = (x, z) => { const k = `${Math.floor(x / 1600)},${Math.floor(z / 1600)}`; let t = tiles.get(k); if (!t) tiles.set(k, t = { floor: new MB(4096), wall: new MB(2048), ceil: new MB(256), misc: new MB(4096), glass: new MB(1024), sign: new MB(16), stepsUp: new MB(512), stepsDown: new MB(16), tact: new MB(16), conc: new MB(16) }); return t; };
  for (const S of LA.M.stations) S.entrances.forEach((e, i) => { if (e.stair) return; const E = LA.stationLayout(S.id).entrances[i]; buildEntranceStair(T(e.x, e.z), e, 'upper', { closed: !!(E && E.closed) }); entrancePlug(plug, e); });
  for (const t of tiles.values()) {
    const g = new THREE.Group();
    for (const n of ['floor', 'wall', 'ceil', 'misc', 'glass', 'stepsUp']) { const me = meshOf(t[n], mats[n === 'glass' ? 'glass' : n]); if (me) g.add(me); }
    toLayers(g); grp.add(g);
  }
  const pm = meshOf(plug, mats.plug); if (pm) { pm.frustumCulled = false; grp.add(pm); }
  return { group: grp, holes, perm, segMeshes, preps };
}

// ---------------- PIS 画布 ----------------
function drawPIS(g, w, h, d) {
  if (d.lineId === 10) {
    // 固定三列，终点名、车种、倒计时不会相互遮挡。沿用 512×160 画布。
    g.fillStyle = '#091625'; g.fillRect(0,0,w,h);
    g.fillStyle = '#086776'; g.fillRect(0,0,w,44);
    g.textBaseline = 'middle'; g.textAlign = 'left';
    g.font = `700 26px ${FONT}`; g.fillStyle = '#fff';
    g.fillText(d.localOnly ? '10号线  ·  本站仅停普通车' : '10号线  ·  列车到站信息',12,23,w-110);
    g.textAlign = 'right'; g.font = `600 25px ${FONT_NUM}`; g.fillText(d.clock,w-12,23,85);
    g.fillStyle = '#33495c'; g.fillRect(10,101,w-20,1);
    d.rows.slice(0,2).forEach((r,i)=>{
      const y = 73+i*57, tag = r.clear ? '终到' : r.express ? '快车' : '普通车';
      g.fillStyle = r.clear ? '#ffc193' : r.express ? '#ffd065' : '#8de4ec'; g.fillRect(11,y-20,95,40);
      g.textAlign = 'center'; g.font = `800 26px ${FONT}`; g.fillStyle = '#081629'; g.fillText(tag,58,y+1,87);
      g.textAlign = 'left'; g.fillStyle = i ? '#d3e2ed' : '#fff'; g.font = `700 31px ${FONT}`;
      g.fillText(r.dest || d.toward,121,y,218);
      g.textAlign = 'right'; g.fillStyle = i ? '#c2d9e8' : '#ffdb80'; g.font = `700 29px ${FONT}`; g.fillText(r.text,w-12,y,147);
    });
    if (!d.rows.length) {
      g.textAlign = 'center'; g.fillStyle = '#c2d9e8'; g.font = `600 26px ${FONT}`;
      g.fillText('往' + d.toward + ' · 暂无列车信息',w/2,102,w-20);
    }
    return;
  }
  g.fillStyle = '#04070c'; g.fillRect(0, 0, w, h);
  g.fillStyle = d.color || '#1e88e5'; g.fillRect(0, 0, w, h * 0.26);
  g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = `700 ${h * 0.16}px ${FONT}`; g.fillText(`${d.lineId}号线  开往 ${d.toward || ''}`, 10, h * 0.13);
  g.textAlign = 'right'; g.font = `600 ${h * 0.15}px ${FONT_NUM}`; g.fillText(d.clock || '', w - 10, h * 0.13);
  const rows = d.rows || [];
  rows.slice(0, 2).forEach((r, i) => {
    const y = h * (0.45 + i * 0.3);
    g.textAlign = 'left'; g.fillStyle = i ? '#9fb3c8' : '#ffd54a'; g.font = `700 ${h * (i ? 0.16 : 0.2)}px ${FONT}`;
    g.fillText(i ? '第二班' : '下一班', 10, y);
    g.fillText(r.dest ? `开往 ${r.dest}` : '', w * 0.3, y);
    g.textAlign = 'right'; g.fillText(r.text, w - 10, y);
  });
  if (!rows.length) { g.fillStyle = '#9fb3c8'; g.textAlign = 'center'; g.font = `600 ${h * 0.18}px ${FONT}`; g.fillText('本站暂无列车信息', w / 2, h * 0.6); }
}

// ---------------- 列车视图 ----------------
class TrainView {
  constructor(V, lineId) {
    const M = V.city.metro, L = M.lines.find(l => l.id === lineId);
    this.V = V; this.lineId = lineId; this.color = L.color;
    const geos = trainGeos(L.color), sh = sharedTrainGeos(), mats = V.mats;
    this.canvas = document.createElement('canvas'); this.canvas.width = CAN.W; this.canvas.height = CAN.H;
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    const mk = () => { const m = emitMat({ map: this.tex, roughness: 0.42, metalness: 0.35 }); const u = m.userData.uE; u[EMIT.interior] = 2.0; u[EMIT.display] = u[EMIT.lcdSide] = 1.4; u[EMIT.ad] = 0.45; u[EMIT.console] = 0.8; u[EMIT.marker] = 1.5; return m; };
    this.mats = [mk(), mk(), mk()];   // 车 0 / 中间车 / 车 5
    this.root = new THREE.Group(); this.root.name = 'train' + lineId;
    this.cars = CONSIST.cars.map((c, i) => {
      const g = geos[c.type], grp = new THREE.Group(), body = new THREE.Group();
      const mat = this.mats[i === 0 ? 0 : i === 5 ? 2 : 1];
      if (i === 5) body.rotation.y = Math.PI;
      const shell = new THREE.Mesh(g.shell, mat), glass = new THREE.Mesh(g.glass, mats.trainGlassFar), int = new THREE.Mesh(i === 5 ? g.intRear : g.int, mat);
      shell.castShadow = true; shell.receiveShadow = true; int.visible = false;
      body.add(shell, glass, int); grp.add(body); this.root.add(grp);
      grp.matrixAutoUpdate = false;
      return { grp, body, shell, glass, int, type: c.type, len: c.len, idx: i, cab: g.cab, seats: g.seats, rot: i === 5 };
    });
    this.doors = new THREE.InstancedMesh(sh.door, mats.door, 96); this.doors.frustumCulled = false; cullInstances(this.doors); this.root.add(this.doors);
    this.gw = new Gangways(5, 6);
    this.gwOut = new THREE.Mesh(this.gw.out, mats.bellow); this.gwIn = new THREE.Mesh(this.gw.inn, mats.bellowIn); this.gwOut.frustumCulled = false; this.gwIn.frustumCulled = false; this.gwIn.visible = false;
    this.root.add(this.gwOut, this.gwIn);
    // 司机室屏幕 + 手柄（两端司机室各一套）
    this.dmiCanvas = document.createElement('canvas'); this.dmiCanvas.width = 1024; this.dmiCanvas.height = 384;
    this.dmiTex = new THREE.CanvasTexture(this.dmiCanvas); this.dmiTex.colorSpace = THREE.SRGBColorSpace;
    this.dmiMat = new THREE.MeshBasicMaterial({ map: this.dmiTex, toneMapped: false });
    // These are per-view resources, unlike the line-colour shared shells and wheels.
    // Reused pooled views keep them. Eviction / exit must release each exactly once.
    this._cabOwned = new Set();
    const own = x => (this._cabOwned.add(x),x);
    this.handleMat = own(new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.4, metalness: 0.4 }));
    this.cabParts = [];
    for (const ci of [0, 5]) {
      const car = this.cars[ci], cab = car.cab, grpC = new THREE.Group();
      const sc = cab.screens;
      const addScreen = (s, u0, u1) => {
        const geo = own(new THREE.PlaneGeometry(s.w, s.h)); const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) { uv.setX(i, u1 - uv.getX(i) * (u1 - u0)); uv.setY(i, 1 - uv.getY(i)); }   // 屏幕平面绕 x 轴放倒后左右、上下都与画布相反，在 UV 上一次性校正（画布按正常方向绘制）
        const m = new THREE.Mesh(geo, this.dmiMat); m.position.set(s.c[0], s.c[1], s.c[2]); m.rotation.x = -Math.PI / 2 - sc.tilt; grpC.add(m); return m;
      };
      addScreen(sc.dmi, 0, 0.56); addScreen(sc.tcms, 0.58, 1);
      const lever = new THREE.Group(); lever.position.set(...cab.master.pos);
      const stick = new THREE.Mesh(own(new THREE.BoxGeometry(0.03, cab.master.len, 0.03)), this.handleMat); stick.position.y = cab.master.len / 2; lever.add(stick);
      const knob = new THREE.Mesh(own(new THREE.SphereGeometry(0.03, 10, 8)), own(new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.5 }))); knob.position.y = cab.master.len; lever.add(knob);
      const base = new THREE.Mesh(own(new THREE.BoxGeometry(0.1, 0.02, 0.22)), this.handleMat); base.position.y = 0.005; grpC.add(lever);
      const rev = new THREE.Group(); rev.position.set(...cab.reverser.pos); const rs = new THREE.Mesh(own(new THREE.BoxGeometry(0.025, cab.reverser.len, 0.025)), this.handleMat); rs.position.y = cab.reverser.len / 2; rev.add(rs); grpC.add(rev);
      const bm = new THREE.Mesh(base.geometry, this.handleMat); bm.position.copy(lever.position); grpC.add(bm);
      grpC.visible = false; car.body.add(grpC);
      this.cabParts.push({ ci, grp: grpC, lever, rev });
    }
    this.drawer = null; this.state = {}; this._lod = -1; this.train = null; this._canvasKey = ''; this._lcdSeq = new Map();
    this.handle = 0; this.reverser = 1;
    toLayers(this.root);
    V.root.add(this.root);
  }
  bind(t) { this.train = t; this.root.visible = true; this._canvasKey = ''; this._posePath = null; this.setLOD(1); }
  release() { this.train = null; this.root.visible = false; }
  setLOD(l) {   // 0：外观（无内饰）1：外观 + 内饰（近处/车内）
    if (l === this._lod) return; this._lod = l;
    const near = l >= 1;
    for (const c of this.cars) { c.int.visible = near; c.glass.material = near ? this.V.mats.trainGlassNear : this.V.mats.trainGlassFar; c.shell.castShadow = !near || true; }
    this.gwIn.visible = near;
    for (const p of this.cabParts) p.grp.visible = near;
  }
  // 司机室：主控手柄级位（-1 制动 … +1 牵引）、方向手柄（-1/0/1）、按钮灯
  setHandle(notch) { this.handle = clamp(notch, -1, 1); for (const p of this.cabParts) p.lever.rotation.x = -this.handle * 0.6; }
  setReverser(v) { this.reverser = v; for (const p of this.cabParts) p.rev.rotation.x = -v * 0.5; }
  setButtonLit(name, on) { const i = BUTTONS.indexOf(name); if (i < 0) return; for (const m of [this.mats[0], this.mats[2]]) m.userData.uE[EMIT.btn0 + i] = on ? 2.2 : 0.05; }
  setDMICanvasDrawer(fn) { this.drawer = fn; }
  setNextStation(next, dest, here, doorsOpen) { this.state.next = next; this.state.dest = dest; this.state.here = here; this.state.doorsOpen = doorsOpen; }
  // 司机视点（世界坐标）：前端司机室
  cabEye(lead = true) {
    const t = this.train; if (!t) return null;
    const ci = (t.aEnd === lead) ? 0 : 5, car = this.cars[ci], e = car.cab.eye;
    const v = new THREE.Vector3(e[0], e[1], e[2]); car.grp.updateMatrixWorld(true); v.applyMatrix4(car.body.matrixWorld);
    const fwd = new THREE.Vector3(0, 0, 1).transformDirection(car.body.matrixWorld);
    return { pos: v, fwd, car: ci };
  }
  update(dt, ops, camPos, time) {
    const t = this.train, V = this.V; if (!t) return;
    const poses = this.poses || (this.poses = []);
    // 车身/贯通道只依赖线路、前端里程与编组朝向。停站仍逐帧更新车门、
    // 门灯、客流与显示；不重复上传不动的 96 扇门和整列贯通道网格。
    const g = this._poseScratch ||= { m:new THREE.Matrix4(), q:new THREE.Quaternion(), e:new THREE.Euler(0,0,0,'YXZ'),
      p:new THREE.Vector3(), s1:new THREE.Vector3(1,1,1), lm:new THREE.Matrix4(), rot:new THREE.Matrix4().makeRotationY(Math.PI),
      matrices:this.cars.map(c=>c.grp.matrix), lengths:this.cars.map(c=>c.len) };
    const {m,q,e,p,s1,lm,rot} = g;
    const poseChanged = this._posePath!==t.path || this._poseD!==t.d || this._poseAEnd!==t.aEnd;
    if (poseChanged) {
      this._posePath=t.path; this._poseD=t.d; this._poseAEnd=t.aEnd;
      for (let i=0;i<6;i++) {
        const P=ops.carPose(t,i); poses[i]=P;
        e.set(-P.pitch,P.heading,P.roll,'YXZ');q.setFromEuler(e);p.set(P.x,P.y,P.z);
        this.cars[i].grp.matrix.compose(p,q,s1);this.cars[i].grp.matrixWorldNeedsUpdate=true;
      }
    }
    const ds=t.doorState,kL=ds.kLeft,kR=ds.kRight;
    if (poseChanged || kL!==this._kL || kR!==this._kR) {
      this._kL=kL;this._kR=kR;
      const origin=this.doors.position.set(poses[2].x,poses[2].y,poses[2].z);
      const plugL=.076*clamp(kL/.2,0,1),slideL=.655*clamp((kL-.2)/.8,0,1);
      const plugR=.076*clamp(kR/.2,0,1),slideR=.655*clamp((kR-.2)/.8,0,1);
      let n=0;
      for(let i=0;i<6;i++){
        const c=CONSIST.cars[i],mc=this.cars[i].grp.matrix;
        for(const fromA of c.doors){
          const zc=c.center-fromA;
          for(let sx=1;sx>=-1;sx-=2){
            const plug=sx===1?plugL:plugR,slide=sx===1?slideL:slideR;
            for(let sz=-1;sz<=1;sz+=2){
              lm.makeTranslation(sx*(1.375+plug),0,zc+sz*(.3275+slide));
              if(sx<0)lm.multiply(rot);
              m.multiplyMatrices(mc,lm);
              m.elements[12]-=origin.x;m.elements[13]-=origin.y;m.elements[14]-=origin.z;
              this.doors.setMatrixAt(n++,m);
            }
          }
        }
      }
      this.doors.instanceMatrix.needsUpdate=true;
    }
    if(poseChanged || this._gwLOD!==this._lod){this.gw.update(g.matrices,g.lengths,this._lod>=1);this._gwLOD=this._lod;}
    // 灯光：前白后红，门灯（开关门闪烁、开门常亮）
    const lead = t.aEnd ? 0 : 2, tail = t.aEnd ? 2 : 0, run = t.state !== 'layover';
    this.mats[lead].userData.uE[EMIT.head] = run ? 3.2 : 0.4; this.mats[lead].userData.uE[EMIT.tail] = 0;
    this.mats[tail].userData.uE[EMIT.head] = 0; this.mats[tail].userData.uE[EMIT.tail] = run ? 2.4 : 0.6;
    this.mats[1].userData.uE[EMIT.head] = 0; this.mats[1].userData.uE[EMIT.tail] = 0;
    const blink = (time % 0.8) < 0.4, lamp = (st) => (st === 'open' ? 2.5 : st === 'closed' ? 0 : blink ? 2.5 : 0.1);
    const lL = lamp(ds.left), lR = lamp(ds.right);
    for (const [mi, rotd] of [[0, false], [1, false], [2, true]]) { const u = this.mats[mi].userData.uE; u[EMIT.doorPX] = rotd ? lR : lL; u[EMIT.doorNX] = rotd ? lL : lR; }
    // 画布（下一站 / 终点 / 开门）
    const st = t.path.stops[t.stopIdx], ps = t.path.stops, M = V.city.metro;
    const dest = ps.length ? M.stations[ps[ps.length - 1].stationId].name : '';
    const next = st ? M.stations[st.stationId].name : '';
    const here = t.stationId != null ? M.stations[t.stationId].name : '';
    const open = ds.left !== 'closed' || ds.right !== 'closed';
    // 车内 LCD 动态线路图：阶段（运行 / 即将到站 / 开门）、两站间进度、换乘信息。只在近处（LOD1）按阶段/进度变化重绘，远处只画目的地
    const near = this._lod >= 1, ps0 = t.path.stops, prev = ps0[t.stopIdx - 1];
    const doorsOpen = open && t.state !== 'run';
    const toNext = st ? st.d - t.d : 1e9, span = st && prev ? Math.max(50, st.d - prev.d) : 1000;
    const at = t.state !== 'run' && t.stationId != null;
    const phase = at ? (doorsOpen ? 'open' : 'at') : st && toNext < 320 && t.state === 'run' ? 'approach' : 'run';
    // Bound redraws by distance on long express sections, not by frame rate.
    const steps = t.express ? clamp(Math.round(span/55),24,160) : 24;
    const progQ = at ? 0 : Math.round(clamp(1 - toNext / span, 0, 1) * steps);
    const consistSide = lcdConsistSide(at ? t.doorSide : st?.doorSide, t.aEnd);
    const doorMotion = consistSide ? ds[consistSide] : null;
    const focusId = at ? t.stationId : st?.stationId;
    const notice = near ? activeMetroNotice(t,ops.time)?.kind : null;
    const key = `${dest}|${next}|${here}|${doorsOpen}|${V.fontsOK}|${t.express}` +
      (near ? `|${t.dir}|${phase}|${notice || progQ}|${consistSide}|${doorMotion}` : '');
    if (key !== this._canvasKey) {
      this._canvasKey = key;
      if (!this._lcdSeq.has(t.dir)) {
        const seq = V.LA.lines.get(t.lineId).stations;
        const list=(t.dir>0?seq:seq.slice().reverse()).map(q => ({ id:q.id, s:q.s, name:M.stations[q.id].name,
          xfer:(M.stations[q.id].lines||[]).filter(l=>l!==t.lineId).map(l=>({id:l,color:M.lines.find(k=>k.id===l)?.color||'#888'})) }));
        this._lcdSeq.set(t.dir,list);
      }
      try { drawTrainCanvas(this.canvas.getContext('2d'), { lineId:t.lineId, color:this.color, dest, next, here,
        doorsOpen, interior:near, phase, notice, prog:progQ/steps, focusId, consistSide, doorMotion, terminal:st?.terminal,
        guide:notice && focusId!=null ? metroGuide(V.city,M.stations[focusId],t.dir) : null,
        express:t.express, fastStops:V.LA.lines.get(t.lineId).fastStops,
        trainS:near && t.express && !at && !notice ? t.path.sAtPath(Math.max(0,t.d-TL/2)) : null,
        stations:this._lcdSeq.get(t.dir), adSeed:t.id }); } catch (e) { console.error('[trainCanvas]', e && e.message, e && e.stack); }
      this.tex.needsUpdate = true;
    }
    // drawer 返回 false 表示本帧未重绘（节流），此时不重新上传纹理
    if (this.drawer && this._lod >= 1) { if (this.drawer(this.dmiCanvas.getContext('2d'), this.dmiCanvas.width, this.dmiCanvas.height, t.dmi || ops._dmi?.(t), t) !== false) this.dmiTex.needsUpdate = true; }
    else if (this._lod >= 1 && (!this._dmiT || time - this._dmiT > 0.25)) { this._dmiT = time; defaultDMI(this.dmiCanvas.getContext('2d'), 1024, 384, t, ops, M); this.dmiTex.needsUpdate = true; }
    if (!t.isPlayer) { this.setHandle(t.v > 0.3 ? (t.dyn.Ftr > 1000 ? 0.6 : t.dyn.Fe + t.dyn.Fair > 1000 ? -0.6 : 0) : -1); }
  }
  dispose() {
    this.V.root.remove(this.root);
    for(const resource of this._cabOwned)resource.dispose();
    this._cabOwned.clear();
    this.tex.dispose(); this.dmiTex.dispose(); this.mats.forEach(m => m.dispose()); this.dmiMat.dispose(); this.gw.dispose(); this.doors.dispose();
  }
}
// 默认 DMI（AI 列车 / 未接管时）：速度表 + 目标距离条 + 模式/车门/下一站；TCMS 简页
function defaultDMI(g, w, h, t, ops, M) {
  const d = t.dmi || {}, v = Math.abs(t.v) * 3.6, vmax = t.ln?.spec?.vmax ? t.ln.spec.vmax * 3.6 : 80;
  g.fillStyle = '#0a1622'; g.fillRect(0, 0, w * 0.56, h);
  const cx = w * 0.17, cy = h * 0.55, r = h * 0.36;
  g.lineWidth = 10; g.strokeStyle = '#26384a'; g.beginPath(); g.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25); g.stroke();
  const ang = (x) => Math.PI * (0.75 + 1.5 * clamp(x / 100, 0, 1));
  const vp = d.vPermit ?? vmax;
  g.strokeStyle = '#f0f0f0'; g.beginPath(); g.arc(cx, cy, r, Math.PI * 0.75, ang(vp)); g.stroke();
  g.strokeStyle = '#ff9a1a'; g.beginPath(); g.arc(cx, cy, r, ang(vp), ang(Math.min(100, vp + 5))); g.stroke();
  g.strokeStyle = '#ff3b30'; g.lineWidth = 5; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(ang(v)) * r * 0.85, cy + Math.sin(ang(v)) * r * 0.85); g.stroke();
  g.fillStyle = '#fff'; g.font = `700 ${h * 0.16}px ${FONT_NUM}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(Math.round(v)), cx, cy + r * 0.45);
  g.font = `500 ${h * 0.06}px ${FONT_NUM}`; g.fillStyle = '#8fb0cc'; for (let k = 0; k <= 100; k += 20) { const a = ang(k); g.fillText(String(k), cx + Math.cos(a) * r * 1.18, cy + Math.sin(a) * r * 1.18); }
  // 目标距离条
  const dt = d.dTarget ?? 0, bx = w * 0.36, bh = h * 0.7;
  g.fillStyle = '#16283a'; g.fillRect(bx, h * 0.15, 26, bh);
  g.fillStyle = '#3ad16a'; const f = clamp(dt / 1000, 0, 1); g.fillRect(bx, h * 0.15 + bh * (1 - f), 26, bh * f);
  g.fillStyle = '#cfe'; g.font = `600 ${h * 0.06}px ${FONT_NUM}`; g.fillText(`${Math.round(dt)} m`, bx + 13, h * 0.1);
  g.textAlign = 'left'; g.font = `700 ${h * 0.08}px ${FONT}`; g.fillStyle = '#ffd54a'; g.fillText(t.mode || 'ATO', w * 0.42, h * 0.2);
  g.fillStyle = '#cfe'; g.font = `600 ${h * 0.065}px ${FONT}`;
  const st = t.path.stops[t.stopIdx];
  g.fillText(`下一站 ${st ? M.stations[st.stationId].name : ''}`, w * 0.42, h * 0.38);
  g.fillText(`车门 ${t.doorState.left === 'closed' && t.doorState.right === 'closed' ? '关闭' : '开启'}`, w * 0.42, h * 0.53);
  g.fillText(d.preview || '', w * 0.42, h * 0.68);
  // TCMS
  const x0 = w * 0.58; g.fillStyle = '#e9eef2'; g.fillRect(x0, 0, w - x0, h);
  g.fillStyle = '#244a6e'; g.fillRect(x0, 0, w - x0, h * 0.14); g.fillStyle = '#fff'; g.font = `700 ${h * 0.07}px ${FONT}`; g.fillText('TCMS  列车状态', x0 + 12, h * 0.07);
  for (let i = 0; i < 6; i++) { const x = x0 + 14 + i * ((w - x0 - 28) / 6); g.fillStyle = '#9aa8b4'; g.fillRect(x, h * 0.3, (w - x0 - 28) / 6 - 6, h * 0.16); g.fillStyle = '#123'; g.font = `600 ${h * 0.055}px ${FONT_NUM}`; g.fillText(['Tc', 'Mp', 'M', 'M', 'Mp', 'Tc'][i], x + 8, h * 0.38);
    const ld = t.carLoad ? t.carLoad[i] : 0; g.fillStyle = ld > 1 ? '#e53935' : ld > 0.6 ? '#fbc02d' : '#43a047'; g.fillRect(x, h * 0.5, ((w - x0 - 28) / 6 - 6) * clamp(ld, 0, 1.2) / 1.2, h * 0.05); }
  g.fillStyle = '#123'; g.font = `600 ${h * 0.06}px ${FONT}`; g.fillText(`网压 1500 V  牵引 ${Math.round(t.dyn.Ftr / 1000)} kN  电制 ${Math.round(t.dyn.Fe / 1000)} kN`, x0 + 12, h * 0.72);
  g.fillText(`载客 ${Math.round(t.displayLoad ?? t.load)} 人`, x0 + 12, h * 0.85);
}

// ---------------- 主类 ----------------
export class MetroView {
  /**
   * @param scene THREE.Scene
   * @param city  城市数据
   * @param layout getMetroLayout(city)
   * @param ops   MetroOps
   * @param world World（setUnderground / 常驻部分）
   * @param opts  {surfaceOnly:bool（公交驾驶模式：只画地表可见部分）, maxViews, segR, stationR}
   */
  constructor(scene, city, layout, ops, world, opts = {}) {
    this.scene = scene; this.city = city; this.LA = layout; this.ops = ops; this.world = world; this.opts = opts;
    this.surfaceOnly = !!opts.surfaceOnly;
    this.mats = metroMats();
    this.root = new THREE.Group(); this.root.name = 'metroView'; scene.add(this.root);
    this.preps = world && world.metroPerm ? world.metroPerm.preps : [...layout.lines.values()].map(LL => prepLine(layout, LL));
    this.perm = world && world.metroPerm ? world.metroPerm.perm : new Set();
    this.segs = new Map(); this.stations = new Map(); this.views = new Map(); this.pool = [];
    this.maxViews = opts.maxViews || 6; this.time = 0; this.mode = 'surface'; this.k = 0; this.fontsOK = 0;
    this.stats = { segs: 0, stations: 0, views: 0, far: 0, buildMs: 0 };
    // 段中心采样（用于距离判定）
    this.segInfo = [];
    for (const P of this.preps) for (let k = 0; k < P.nSeg; k++) {
      const C = P.LL.C, s0 = k * SEG, s1 = Math.min(C.length, (k + 1) * SEG), pts = [];
      for (let s = s0; s <= s1; s += 25) { const p = C.at(s); pts.push([p.x, p.y, p.z]); }
      let ug = false, surf = false; for (const R of P.runs) if (R.b > s0 && R.a < s1) { if (isUndergroundSection(R.kind)) ug = true; else surf = true; }
      this.segInfo.push({ key: `${P.LL.id}:${k}`, P, k, pts, ug, surf });
    }
    this._segInterest = new MetroInterest(this.segInfo.filter(I => !this.perm.has(I.key)));
    // 轨道点网格（地下判定）
    this.grid = new Map();
    for (const P of this.preps) { const C = P.LL.C; for (let i = 0; i < C.n; i += 2) { const key = `${Math.floor(C.x[i] / 50)},${Math.floor(C.z[i] / 50)}`; let l = this.grid.get(key); if (!l) this.grid.set(key, l = []); l.push({ lid: P.LL.id, i, x: C.x[i], y: C.y[i], z: C.z[i], s: C.s[i] }); } }
    this.portals = this.preps.flatMap(P => P.LL.line.portals.map(p => ({ lid: P.LL.id, ...p })));
    // 地下照明（只在地下层）
    this.ugHemi = new THREE.HemisphereLight(0xfff6e8, 0x9a9488, 1.25); this.ugHemi.layers.set(LAYER_UG); this.ugHemi.visible = false;
    this.ugDir = new THREE.DirectionalLight(0xffffff, 0.55); this.ugDir.position.set(0.3, 1, 0.2); this.ugDir.layers.set(LAYER_UG); this.ugDir.visible = false;
    this.ugAmb = new THREE.AmbientLight(0xfff4e8, 0.55); this.ugAmb.layers.set(LAYER_UG); this.ugAmb.visible = false;
    // 第 11 轮：有 World 时地下照明由 World 把太阳光 / 半球光渐变过去（灯数恒定，不触发着色器重编译），这里只留环境光
    this._ownUg = !(world && world.sun && world.hemi);
    if (this._ownUg) this.root.add(this.ugHemi, this.ugDir, this.ugDir.target, this.ugAmb);
    else { this.root.add(this.ugAmb); for (const l of [world.sun, world.hemi]) l.layers.enable(LAYER_UG); }
    // 夜间高架站补光：地面层只有很弱的夜间半球光，高架站台/雨棚下一片漆黑；靠近高架站时叠加一盏暖白半球光
    this.nightFill = new THREE.HemisphereLight(0xdfe8ff, 0x6a6458, 0); this.nightFill.layers.enable(0); this.nightFill.layers.enable(LAYER_UG); this.root.add(this.nightFill);
    this._elevSt = Object.values(city.metro?.stations || {}).filter(S => S.kind === 'elevated');
    // 实例化：远景车厢、转向架、轮对、乘客
    const sh = sharedTrainGeos();
    const inst = (geo, mat, n, color) => { const m = new THREE.InstancedMesh(geo, mat, n); m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); if (color) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage); toLayers(m); this.root.add(m); return m; };
    this.far = inst(sh.far, this.mats.far, 6 * 64, true); this.far.castShadow = false;
    this.bogM = inst(sh.bogieM, this.mats.bogie, 12 * this.maxViews); this.bogT = inst(sh.bogieT, this.mats.bogie, 12 * this.maxViews);
    this.wheels = inst(sh.wheel, this.mats.bogie, 24 * this.maxViews);
    // Geometry and visibility only; no effect on metro's service or train model.
    // The per-pass culler excludes transparent and shadow-casting/receiving batches.
    for(const mesh of [this.far,this.bogM,this.bogT,this.wheels]) cullInstances(mesh);
    this.paxS = inst(sh.paxStand, this.mats.riders, 1400, true); this.paxSit = inst(sh.paxSit, this.mats.riders, 600, true);
    // The rider shader's only instance-ID predicate is ID < cabinCount. Keep
    // a mixed cabin prefix intact. Bound its full legal walking displacement
    // from the same constants as the shader; use the lowest real vertex Y.
    for(const people of [this.paxS,this.paxSit]){
      const geo=people.geometry;geo.computeBoundingBox();
      const y=geo.boundingBox.min.y, pad=.0095*(22*Math.max(0,.84-y)+16*Math.max(0,1.4-y));
      cullInstances(people,{localVertexRadius:pad,indexClassBoundary:()=>this.mats.riders.userData.cabinCount.value});
    }
    this.lineCol = new Map(city.metro.lines.map(l => [l.id, new THREE.Color(l.color)]));
    fontReady().then(() => { this.fontsOK = 1; this._networkSheet?.refresh(); for (const s of this.stations.values()) { s.atlas.redraw(); s._pisKey = null; } });
    this._tmp = { m: new THREE.Matrix4(), m2: new THREE.Matrix4(), wheelRot: new THREE.Matrix4(), wheelBack: new THREE.Matrix4().makeTranslation(0,-.42,0), wheelOut: new THREE.Matrix4(), v: new THREE.Vector3(), q: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, 'YXZ'), s: new THREE.Vector3(1, 1, 1), c: new THREE.Color() };
    this._paxSeed = 1;
  }

  // ================= 地下判定 =================
  // 返回 {mode:'surface'|'transition'|'under', k(0 地面 … 1 地下)}
  classify(p) {
    if (p.y > -0.3) return { mode: 'surface', k: 0 };
    // 出入口斜井
    for (const S of this.city.metro.stations) {
      if (Math.abs(S.x - p.x) > 400 || Math.abs(S.z - p.z) > 400) continue;
      for (const e of S.entrances) {
        if (e.stair) continue;
        const dx = p.x - e.x, dz = p.z - e.z; if (dx * dx + dz * dz > 900) continue;
        const fx = Math.sin(e.h), fz = Math.cos(e.h), a = dx * fx + dz * fz, b = -dx * fz + dz * fx;
        const pr = entranceProfile();
        if (a > pr.aB - 7 && a < 4 && Math.abs(b) < 3 && p.y > CONC_Y - 1.5) return { mode: 'transition', k: clamp((-p.y - 0.5) / 5.5, 0, 1) };
      }
    }
    // 区间：靠近洞口时过渡
    const key = `${Math.floor(p.x / 50)},${Math.floor(p.z / 50)}`;
    let best = null;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = this.grid.get(`${Math.floor(p.x / 50) + i},${Math.floor(p.z / 50) + j}`); if (!l) continue; for (const q of l) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < 14 && Math.abs(p.y - q.y - 2) < 6 && (!best || d < best.d)) best = { d, q }; } }
    if (best) {
      if (best.q.y > -6.5) return { mode: 'surface', k: 0 };
      for (const pt of this.portals) if (pt.lid === best.q.lid && Math.abs(pt.s - best.q.s) < 220) return { mode: 'transition', k: clamp(Math.abs(pt.s - best.q.s) / 220, 0.3, 1) };
      return { mode: 'under', k: 1 };
    }
    return p.y < -1.5 ? { mode: 'under', k: 1 } : { mode: 'surface', k: 0 };
  }
  setMode(m, k, camera) {
    this.mode = m; this.k = k;
    // 只改 地面层(0) 与 地下层 两位，保留相机上的其他层（公交车内后视镜用独立的层）
    if (camera) { const keep = camera.layers.mask & ~(1 | (1 << LAYER_UG)); camera.layers.mask = keep | (m === 'under' ? (1 << LAYER_UG) : m === 'transition' ? (1 | (1 << LAYER_UG)) : 1); }
    this.ugAmb.visible = m !== 'surface';
    if (this._ownUg) this.ugHemi.visible = this.ugDir.visible = m !== 'surface';
    else if (m === 'under' && this.nightFill) this.nightFill.intensity = 0;
    this.ugHemi.intensity = 1.25 * (m === 'under' ? 1 : k); this.ugDir.intensity = 0.55 * (m === 'under' ? 1 : k);
    if (this.world && this.world.setUnderground) this.world.setUnderground(m === 'surface' ? null : { mode: m, k });
  }
  get isUnderground() { return this.mode === 'under'; }

  // ================= 流式构建 =================
  _buildSeg(I) { return runSteps(this._buildSegSteps(I)); }
  *_buildSegSteps(I) {
    const r = yield* buildSegmentSteps(this.LA, I.P, I.k, { glyphUV: this.mats.glyph.uv });
    yield;
    const g = new THREE.Group(); g.name = 'seg' + I.key;
    let committed = false;
    try {
      for (const [n, m] of [['lin', this.mats.lin], ['con', this.mats.con], ['rail', this.mats.rail]]) {
        const me = meshOf(r.G[n], m, { recv: !I.ug });
        if (me) { g.add(me); yield n; }
      }
      const det = meshOf(r.G.det, this.mats.det);
      if (det) { det.userData.detail = true; g.add(det); yield 'detail'; }
      for (const obj of g.children) { yield* cullStaticMeshSteps(obj, 18); yield 'cull'; }
      if (I.ug) toLayers(g);
      this.root.add(g); committed = true;
      return { g, det, I };
    } finally { if (!committed) this._freeGroup(g); }
  }
  _freeGroup(g) { g.traverse(o => { if (o.geometry && !o.userData.sharedGeo) o.geometry.dispose(); }); g.removeFromParent(); }
  _buildStation(S) { return runSteps(this._buildStationSteps(S)); }
  // 车站分步构建：结构/站台/屏蔽门/吊顶/站厅/楼扶梯/出入口（render_station.js 内的 yield）→ 网格与材质 → 标识图集
  *_buildStationSteps(S) {
    const st = this.LA.stationLayout(S.id);
    // Own the atlas even while the nested structural generator is suspended.
    const elevated = S.kind === 'elevated', atlas = new SignAtlas(2048, elevated ? 512 : 1024);
    const rec = { S, st, atlas, buried: [], pis: [], psd: [], _pisT: 0 };
    let committed = false;
    try {
      const build = elevated ? buildElevatedStationSteps : buildUndergroundStationSteps;
      const R = yield* build(this.LA, st, { atlas });
      yield;
      const fonts = this.fontsOK;
      if (fonts) atlas.redraw();
      yield;
      yield* this._stationMeshSteps(rec, R);
      if (!fonts && this.fontsOK) atlas.redraw(); // fonts may resolve between slices
      this.root.add(rec.g);
      committed = true;
      return rec;
    } finally {
      if (!committed) this._freeStation(rec);
    }
  }
  *_stationMeshSteps(rec, R) {
    const { S, st, atlas, buried, pis, psd } = rec;
    const g = rec.g = new THREE.Group(); g.name = 'station' + S.id;
    const signMat = rec.signMat = emitMat({ map: atlas.tex, roughness: 0.4 }); signMat.userData.uE[1] = 0.9; signMat.userData.uE[2] = 1.4;
    const miscMat = rec.miscMat = emitMat({ roughness: 0.55, metalness: 0.2 }); miscMat.userData.uE[6] = 1.8; miscMat.userData.uE[9] = 0.6;
    const B = R.B;
    const add = (mb, mat) => { const me = meshOf(mb, mat, { recv: S.kind === 'elevated' }); if (me) g.add(me); };
    const pairs = [[B.floor, this.mats.floor], [B.wall, this.mats.wall], [B.ceil, this.mats.ceil], [B.misc, miscMat], [B.glass, this.mats.glass],
      [B.sign, signMat], [B.stepsUp, this.mats.stepsUp], [B.stepsDown, this.mats.stepsDown], [B.tact, this.mats.tact], [B.conc, this.mats.conc]];
    for (let i = 0; i < pairs.length; i++) {
      add(...pairs[i]);
      if (i % 2) yield 'mesh';
    }
    // 本站的所有线网灯箱合为一次绘制；首座车站创建底图，多站共用。
    if (B.diagram?.count) {
      this._networkSheet ||= networkTexture(this.LA.M);
      add(B.diagram, this._networkSheet.mat);
    }
    yield 'diagram';
    // Only the static meshes are culled. Large per-mesh BVHs can yield internally.
    for (const obj of g.children) { yield* cullStaticMeshSteps(obj, 12); yield 'cull'; }
    const buriedRecords=[];
    const registerBuried=(obj,padXZ=0)=>{
      if(S.kind==='elevated'||!this.world?.buriedLeaves||!obj?.isMesh||obj.children.length||obj.castShadow)return;
      // For stationary meshes geometry is in station-root coordinates. For
      // the two explicitly admitted sliding instance sets, start at closed
      // pose and add their full horizontal travel; Y is invariant.
      let localBox;
      if(obj.isInstancedMesh){
        const prior=obj.boundingBox;obj.boundingBox=null;obj.computeBoundingBox();localBox=obj.boundingBox.clone();obj.boundingBox=prior;
      }else{
        if(!obj.geometry.boundingBox)obj.geometry.computeBoundingBox();localBox=obj.geometry.boundingBox.clone();
      }
      localBox.min.x-=padXZ;localBox.max.x+=padXZ;localBox.min.z-=padXZ;localBox.max.z+=padXZ;
      if(localBox.max.y < -1.06) {
        buried.push(obj);buriedRecords.push([obj,{localBox,box:localBox.clone(),matrix:new THREE.Matrix4(),serial:-1,hidden:false,root:g}]);
      }
    };
    for (const obj of g.children) registerBuried(obj);
    yield 'bounds';
    for (const P of R.info.psd) {
      const n = P.leaves.length * 2, geo = psdLeafGeo(P.H), mesh = new THREE.InstancedMesh(geo.frame, miscMat, n), gl = new THREE.InstancedMesh(geo.glass, this.mats.glass, n);
      mesh.frustumCulled = gl.frustumCulled = false; g.add(mesh, gl); cullInstances(mesh);
      const o = { ...P, mesh, gl, k: -1 }; this._setPSD(o, 0);
      registerBuried(mesh, .72); registerBuried(gl, .72);
      psd.push(o); yield 'psd';
    }
    const gates = rec.gates = R.info.gates;
    if (gates.length) {
      const gateMesh = rec.gateMesh = new THREE.InstancedMesh(gateFlapGeo(), this.mats.glass, gates.length * 2);
      gateMesh.frustumCulled = false; g.add(gateMesh);
      gates.forEach(G => { G.open = 0; G.target = 0; });
    } else rec.gateMesh = null;
    yield 'gates';
    for (const P of R.info.pis) {
      const c = document.createElement('canvas'); c.width = 512; c.height = 160; const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
      pis.push({ ...P, c, tex, mat, text: null });
      const me = new THREE.Mesh(P.quads.build(), mat); me.matrixAutoUpdate = false; g.add(me); registerBuried(me);
      yield 'pis';
    }
    rec.lifts = attachLifts(g, st, miscMat, this.mats.glass);
    yield 'lifts';
    if (S.kind !== 'elevated') toLayers(g);
    rec.info = R.info; rec.per = R.per;
    if (rec.gateMesh) {
      this._updateGates(rec, 0, true);
      registerBuried(rec.gateMesh, .32);
    }
    // No yield after publishing the first leaf. A cancelled build is never visible.
    for (const [o,r] of buriedRecords) this.world.buriedLeaves.set(o,r);
  }
  _freeStation(rec) {
    for (const o of rec.buried || []) this.world?.buriedLeaves?.delete(o);
    // Only station-owned resources: the shared materials and network sheet outlive a station.
    rec.g?.traverse(o => { if (o.isInstancedMesh) o.dispose(); o.geometry?.dispose(); });
    rec.signMat?.dispose(); rec.miscMat?.dispose(); rec.atlas.tex.dispose();
    for (const p of rec.pis) { p.tex.dispose(); p.mat.dispose(); }
    rec.g?.removeFromParent();
  }
  // 屏蔽门开度
  _setPSD(o, k) {
    if (Math.abs(o.k - k) < 1e-3) return; o.k = k;
    const m = new THREE.Matrix4(), b = new THREE.Matrix4(); let n = 0;
    for (const L of o.leaves) {
      const t = L.t, nn = L.n, up = [0, 1, 0];
      for (const sd of [-1, 1]) {
        const off = sd * (0.35 + 0.7 * k);
        // 保持两侧的实例坐标系均为右手系。活动扇沿站台侧的独立导轨移动，
        // 不能占用列车塞拉门的外摆包络（原来两者都在 1.455 m）。
        b.makeBasis(new THREE.Vector3(nn[2],0,-nn[0]), new THREE.Vector3(...up), new THREE.Vector3(...nn));
        b.setPosition(L.x + t[0] * off - nn[0] * 0.10, L.y, L.z + t[2] * off - nn[2] * 0.10);
        o.mesh.setMatrixAt(n, b); o.gl.setMatrixAt(n, b); n++;
      }
    }
    o.mesh.instanceMatrix.needsUpdate = true; o.gl.instanceMatrix.needsUpdate = true;
  }
  _updateGates(rec, dt, force) {
    const G = rec.gates; if (!G.length) return;
    let dirty = force;
    for (const g of G) { const v = g.open + clamp((g.flowOpen?1:g.target) - g.open, -dt * 4, dt * 4); if (v !== g.open) { g.open = v; dirty = true; } }
    if (!dirty) return;
    const m = new THREE.Matrix4(), e = new THREE.Euler(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
    let n = 0;
    const sl = new THREE.Matrix4();
    for (const g of G) for (const sd of [-1, 1]) {
      const F = g.F, w = F.W(g.u, g.v + sd * 0.34, g.y + 0.62);
      q.setFromEuler(e.set(0, F.h + (sd > 0 ? 0 : Math.PI), 0)); p.set(w[0], w[1], w[2]);
      m.compose(p, q, s).multiply(sl.makeTranslation(-0.3 * g.open, 0, 0)); rec.gateMesh.setMatrixAt(n++, m);
    }
    rec.gateMesh.instanceMatrix.needsUpdate = true;
  }
  /** 当前漫游车站的轿厢位置与开度；异步加载时，完成建模的下一帧即可跟上。 */
  setLifts(stationId, cars) { this.stations.get(stationId)?.lifts?.sync(cars); }
  /** 闸机扇门开合（stationId，gateIdx 为 info.gates 下标，open:boolean） */
  setGateOpen(stationId, idx, open) { const r = this.stations.get(stationId); if (r && r.gates[idx]) r.gates[idx].target = open ? 1 : 0; }
  /** PIS 文本：lines = [{dest, text}]，toward 为方向（不传则由运营数据自动刷新） */
  setPISText(stationId, lineId, track, rows, toward) { const r = this.stations.get(stationId); if (!r) return; const p = r.pis.find(q => q.lineId === lineId && q.track === track); if (p) { p.manual = { rows, toward }; p.text = null; } }
  stationMesh(id) { const r = this.stations.get(id); return r ? r.g : null; }
  trainMesh(train) { const id = typeof train === 'number' ? train : train.id; const v = this.views.get(id); return v ? v : null; }

  _acquireView(t) {
    let v = this.pool.find(x => x.lineId === t.lineId) || null;
    if (v) this.pool.splice(this.pool.indexOf(v), 1); else v = new TrainView(this, t.lineId);
    v.bind(t); this.views.set(t.id, v); return v;
  }
  _releaseView(id) { const v = this.views.get(id); if (!v) return; v.release(); this.views.delete(id); this.pool.push(v); while (this.pool.length > 4) this.pool.shift().dispose(); }

  // 分帧构建：当前任务（生成器）不再需要时取消；按优先级取下一个；在预算内反复 next()
  beginVisualFrame(budget){ this._frameBuildBudget=budget; }
  finishVisualFrame(){ this._frameBuildBudget=null; }
  _runJobs(jobs, t0, budgetMs) {
    const J = this._job;
    if (J && !jobs.some(j => j.key === J.key)) {
      // Hysteresis applies to admitted work only. No camera hint, a teleport or
      // a hard mode exclusion cancels even when the frame's quota is exhausted.
      const cp = this._lastCp, S = J.S, I = J.I;
      let keep = false;
      if (cp && Number.isFinite(cp.x) && Number.isFinite(cp.z)) {
        if (S) {
          const elevated = S.kind === 'elevated';
          const admit = elevated ? 700 : (this.opts?.stationR || 340);
          const sx = Number(S.x), sz = Number(S.z);
          keep = (elevated || !this.surfaceOnly) && Number.isFinite(sx) && Number.isFinite(sz) &&
            Math.hypot(sx - cp.x, sz - cp.z) < admit + 100;
        } else if (I?.pts && (I.surf || !I.ug || !this.surfaceOnly)) {
          const {d} = nearestDisplayPoint(I.pts, cp.x, cp.z, this._nearestDisplay ??= {});
          const limit = I.surf || !I.ug ? (this.opts?.segR || 650) + 100 :
            this.isUnderground || this.mode === 'transition' ? 520 : 180;
          keep = d < limit;
        }
      }
      if (!keep) {
        try { J.gen.return(); } catch (e) { /* keep the existing cancellation fallback */ }
        this._job = null;
        this.stats.jobsCancelled = (this.stats.jobsCancelled || 0) + 1;
      }
    }
    jobs.sort((a, b) => a.p - b.p);
    // The original standalone/prime time bound stays unchanged. Within a
    // rendered frame only actual admitted build work counts; traffic, station
    // classification and repeated candidate scans cannot exhaust the quota.
    const budget=Number.isFinite(budgetMs)?this._frameBuildBudget:null;
    const start=budget?performance.now():t0, allowance=budget?budget.remaining('metro',budgetMs,!!(this._job || jobs.length)):budgetMs;
    if(allowance>0)try { while (performance.now() - start < allowance) {
      if (!this._job) {
        const j = jobs.find(j => !(j.I ? this.segs.has(j.I.key) : this.stations.has(j.S.id))); if (!j) break;
        jobs.splice(jobs.indexOf(j), 1);
        this._job = { ...j, gen: j.I ? this._buildSegSteps(j.I) : this._buildStationSteps(j.S) };
      }
      const a = performance.now(), r = this._job.gen.next(), dtS = performance.now() - a;
      this.stats.buildMs += dtS; this._job.n = (this._job.n || 0) + 1;
      if (!(dtS < (this.stats.worstStep?.ms || 0))) this.stats.worstStep = { ms: +dtS.toFixed(1), job: this._job.key, step: this._job.n, label: r.done ? 'final' : r.value };
      if (r.done) {
        const j = this._job; this._job = null;
        if (j.I) this.segs.set(j.I.key, r.value);
        else this.stations.set(j.S.id, r.value);
      }
    } } finally { budget?.charge('metro',performance.now()-start); }
    this.stats.stepMax = Math.max(this.stats.stepMax || 0, performance.now() - t0);
  }
  /** 构建相机附近所有内容（传送后调用） */
  prime(pos) { this._prime = true; this.update(0, { position: pos, layers: { mask: 1 } }, 12, true); this._prime = false; }

  // ================= 每帧 =================
  update(dt, camera, timeOfDay = 12, force = false) {
    if (this.nightFill) {   // 夜间 + 靠近高架站：补光
      const t = ((timeOfDay % 24) + 24) % 24, night = t >= 19.5 || t < 5 ? 1 : t >= 18 ? (t - 18) / 1.5 : t < 6.5 ? (6.5 - t) / 1.5 : 0;
      let near = 0;
      if (night > 0 && camera) { let d2 = 1e12; for (const S of this._elevSt) { const dx = S.x - camera.position.x, dz = S.z - camera.position.z; d2 = Math.min(d2, dx * dx + dz * dz); } const d = Math.sqrt(d2); near = d < 120 ? 1 : d < 260 ? (260 - d) / 140 : 0; }
      this.nightFill.intensity = 0.9 * night * near;
    }
    this.time += dt;
    const cp = camera.position, M = this.city.metro, ops = this.ops;
    // 1. 地下模式
    const cls = this.surfaceOnly ? { mode: 'surface', k: 0 } : this.classify(cp);
    if (camera.isCamera) this.setMode(cls.mode, cls.k, camera);
    const under = cls.mode !== 'surface';
    if (this.mats.plugU) { this.mats.plugU.c.value.set(cp.x, 0, cp.z); this.mats.plugU.r.value = this.surfaceOnly ? 0 : 300; }
    // 2. 区间分段 / 3. 车站：按“距离 − 行进方向前瞻”排序，分帧构建（每帧预算 opts.buildMs，默认 5 ms；force/prime 时同步建完）
    const tB = performance.now(), budgetMs = force ? Infinity : (this.opts.buildMs || 5);
    const vel = this._vel || (this._vel = new THREE.Vector3()), lp = this._lastCp || (this._lastCp = cp.clone());
    if (dt > 0) { const k = Math.min(1, dt * 2); vel.x += ((cp.x - lp.x) / dt - vel.x) * k; vel.z += ((cp.z - lp.z) / dt - vel.z) * k; if (Math.hypot(cp.x - lp.x, cp.z - lp.z) > 200) vel.set(0, 0, 0); }
    lp.copy(cp);
    const spd = Math.hypot(vel.x, vel.z), ahead = Math.min(450, spd * 8);
    const prio = (x, z, d) => { if (spd < 1) return d; const dx = x - cp.x, dz = z - cp.z, L = Math.hypot(dx, dz) || 1; return d - Math.max(0, (dx * vel.x + dz * vel.z) / (L * spd)) * ahead; };
    const jobs = [];
    const segR = this.opts.segR || 650, ugR = 420;
    for (const I of this._segInterest.ordered(cp.x, cp.z, Math.max(segR, ugR) + 120, this.segs)) {
      const {d,np}=nearestDisplayPoint(I.pts,cp.x,cp.z,this._nearestDisplay??={});
      const need = (I.surf && d < segR) || (I.ug && !this.surfaceOnly && d < ugR && (under || d < 140));
      I.d = d;
      if (need) { if (!this.segs.has(I.key)) jobs.push({ key: 'seg:' + I.key, p: prio(np[0], np[2], d), I }); } else if (this.segs.has(I.key) && d > (I.surf ? segR : ugR) + 120) { this._freeGroup(this.segs.get(I.key).g); this.segs.delete(I.key); }
      else if (this.segs.has(I.key) && !(I.surf && d < segR + 120) && I.ug && !under && d > 200) { this._freeGroup(this.segs.get(I.key).g); this.segs.delete(I.key); }
    }
    if (this.world && this.world.metroPerm) for (const g of this.world.metroPerm.segMeshes) for (const c of g.children) if (c.userData.detail) c.visible = displayDistanceBelow(c.geometry.boundingSphere.center.x-cp.x,c.geometry.boundingSphere.center.z-cp.z,c.geometry.boundingSphere.radius+180);
    // 3. 车站
    const stR = this.opts.stationR || 340;
    for (const S of M.stations) {
      const dx=S.x-cp.x,dz=S.z-cp.z,el=S.kind==='elevated',has=this.stations.has(S.id);
      if(has){
        if(displayDistanceAbove(dx,dz,el?800:stR+120)){this._freeStation(this.stations.get(S.id));this.stations.delete(S.id);}
      }else if((el||!this.surfaceOnly)&&displayDistanceBelow(dx,dz,el?700:stR)){
        const d=Math.hypot(dx,dz);
        jobs.push({key:'st:'+S.id,p:prio(S.x,S.z,d)-60,S});
      }
    }
    this._runJobs(jobs, tB, budgetMs);
    for (const s of this.segs.values()) if (s.det) s.det.visible = s.I.d < 180;
    // 4. 列车 LOD
    const far = this.far; let nf = 0;
    const cand = [];clearPlatformVisits(this.stations);
    for (const t of ops.trains) {
      indexPlatformVisit(this.stations,t);
      const p = t.path.positionAt(t.d - TL / 2, this._centerProbe ||= {}), d = Math.hypot(p.x - cp.x, p.y - cp.y, p.z - cp.z);
      const visible = this.surfaceOnly || !under ? p.y > -8.5 || d < 60 : d < 700;
      t._vd = d; t._vis = visible;
      if (visible && d < 270) cand.push(t);
    }
    cand.sort((a, b) => a._vd - b._vd);
    const keep = new Set(cand.slice(0, this.maxViews).map(t => t.id));
    for (const id of [...this.views.keys()]) if (!keep.has(id) || !ops.trains.includes(this.views.get(id).train)) this._releaseView(id);
    for (const t of cand.slice(0, this.maxViews)) if (!this.views.has(t.id)) this._acquireView(t);
    const T = this._tmp;
    for (const t of ops.trains) {
      if (this.views.has(t.id) || !t._vis || t._vd > 3200) continue;
      const c = this.lineCol.get(t.lineId);
      for (let i = 0; i < 6 && nf < far.instanceMatrix.count; i++) {
        const P = distantCarPose(t,i,this._farPose ||= {},this._farBogieA ||= {},this._farBogieB ||= {});
        T.e.set(-P.pitch, P.heading, 0, 'YXZ'); T.q.setFromEuler(T.e); T.v.set(P.x, P.y, P.z);
        T.m.compose(T.v, T.q, T.s); far.setMatrixAt(nf, T.m); far.setColorAt(nf, c); nf++;
      }
    }
    far.count = nf; uploadPrefix(far.instanceMatrix, nf * 16); if (far.instanceColor) uploadPrefix(far.instanceColor, nf * 3);
    // 车辆运行时客室灯常亮。白天、隧道或站台已有环境光时减去部分补光，
    // 不影响窗外、站台、司机室仪表和屏蔽门。沿用现有 emit 属性和材质批次。
    const daylight = clamp(Math.min(timeOfDay - 5.5, 19.5 - timeOfDay) / 2, 0, 1);
    const fill = lerp(.56 - .2 * daylight, .24, cls.k);
    this.mats.door.userData.uE[EMIT.cabin] = fill * .87;
    this.mats.riders.userData.uE[EMIT.cabin] = fill * .72;
    // 5. 列车视图更新 + 转向架/轮对/乘客
    let nb = 0, nbt = 0, nw = 0, np = 0, nps = 0;
    for (const v of this.views.values()) {
      const t = v.train, inside = this.cameraInTrain(v, cp);
      v.setLOD(t._vd < 70 || inside || (t.state !== 'run' && t._vd < 120) ? 1 : 0);
      for (const mat of v.mats) mat.userData.uE[EMIT.cabin] = fill;
      v.update(dt, ops, cp, this.time);
      const ang = -(t.d / 0.42) * (t.aEnd ? 1 : -1);
      T.wheelRot.makeRotationX(ang);
      for (let i = 0; i < 6; i++) {
        const P = v.poses[i], car = v.cars[i], motor = CONSIST.cars[i].motor;
        T.e.set(-P.pitch, P.heading, P.roll * 0.3, 'YXZ'); T.q.setFromEuler(T.e);
        for (const b of P.bogies) {
          T.v.set(b.x, b.y, b.z); T.m.compose(T.v, T.q, T.s);
          if (motor) this.bogM.setMatrixAt(nb++, T.m); else this.bogT.setMatrixAt(nbt++, T.m);
          for (const z of [-1.1, 1.1]) { T.m2.makeTranslation(0, 0.42, z).multiply(T.wheelRot).multiply(T.wheelBack); this.wheels.setMatrixAt(nw++, T.wheelOut.multiplyMatrices(T.m,T.m2)); }
        }
        if (v._lod >= 1) { const r = this._placePax(v, i, car, np, nps); np = r[0]; nps = r[1]; }
      }
    }
    this.mats.riders.userData.cabinCount.value = np;
    this._tunnelExposure(camera, cls);
    // 5b. 站台候车乘客（驾驶模式另有动态 PlatformCrowd，游览/乘车/地表可见高架站由这里统一渲染，避免站台空无一人）
    if (!this.opts.noStationCrowd) {
      for (const rec of this.stations.values()) {
        if ((rec.g && !rec.g.visible) || !rec.psd || !rec.psd.length) continue;
        if (displayDistanceAbove(rec.S.x-cp.x,rec.S.z-cp.z,220)) continue;
        np = this._placeStationPax(rec, np, rec.frameTrains);
      }
    }
    this.bogM.count = nb; this.bogT.count = nbt; this.wheels.count = nw; this.paxS.count = np; this.paxSit.count = nps;
    for (const m of [this.bogM, this.bogT, this.wheels, this.paxS, this.paxSit]) { uploadPrefix(m.instanceMatrix, m.count * 16); if (m.instanceColor) uploadPrefix(m.instanceColor, m.count * 3); }
    if(this.walker||this.concourse)updateConcourse(this,this.walker,this.walkFocus,dt,this.nightFill?.intensity||0);
    // 6. 车站动画：屏蔽门、门头灯、扶梯、闸机、PIS
    const blink = (this.time % 0.8) < 0.4;
    for (const rec of this.stations.values()) {
      for (const o of rec.psd) {
        let k = 0, moving = false;
        for (const t of rec.frameTrains) {
          if (t.lineId !== o.lineId || t.state === 'run') continue;
          const st = t.path.stops[t.stopIdx]; if (!st || st.track !== o.track) continue;
          const ds=t.doorState;k=platformDoorState(t,ds);moving=movingDoor(ds);
        }
        this._setPSD(o, k);
        rec.miscMat.userData.uE[o.lamp] = moving ? (blink ? 2.5 : 0.1) : k > 0.5 ? 2.0 : 0.0;
      }
      this._updateGates(rec, dt, false);
      rec._pisT -= dt;
      if (rec._pisT <= 0) { rec._pisT = 1; this._updatePIS(rec, timeOfDay); }
    }
    const sp = 0.5 / 1.6 * dt; this.mats.stepsUp.map.offset.y = (this.mats.stepsUp.map.offset.y + sp) % 1; this.mats.stepsDown.map.offset.y = (this.mats.stepsDown.map.offset.y - sp + 1) % 1;
    this.stats.segs = this.segs.size; this.stats.stations = this.stations.size; this.stats.views = this.views.size; this.stats.far = nf;
  }
  _tunnelExposure(camera, cls) {
    const { tunnelK, trackAxis } = this.mats.det.userData;
    tunnelK.value = 0;
    trackAxis.value.set(0, 0, 0);
    const glass = resetNearGlass(this);
    if (!camera.isCamera || cls.k <= 0) return;
    const cp = camera.position;
    for (const v of this.views.values()) for (const car of v.cars) {
      const m = car.grp.matrix.elements;
      const x = cp.x - m[12], y = cp.y - m[13], z = cp.z - m[14];
      const lx = x*m[0] + y*m[1] + z*m[2], ly = x*m[4] + y*m[5] + z*m[6], lz = x*m[8] + y*m[9] + z*m[10];
      if (Math.abs(lx) > 1.44 || ly < 1 || ly > 3.55 || Math.abs(lz) > car.len/2 + .34) continue;
      const t = v.train, offset = CONSIST.cars[car.idx].center - lz;
      const at = t.path.pointAt(t.d - (t.aEnd ? offset : TL - offset));
      let d = Infinity;
      for (const stop of this.LA.lines.get(t.lineId).stations) d = Math.min(d, Math.abs(stop.s - at.s));
      const smooth = THREE.MathUtils.smoothstep;
      // 车窗所在位置接近站台或洞口时逐渐恢复外景，车头、车尾分别过渡。
      tunnelK.value = smooth(d, 65, 110) * smooth(-at.y, 6.5, 10) * smooth(cls.k, .3, .85);
      glass.opacity = .16 * (1 - tunnelK.value);
      // At exactly zero alpha both passes of this unshadowed window leave
      // the destination unchanged. Keep even the faintest transition visible.
      if (glass.opacity === 0 && glass.visible && glass.transparent &&
          glass.blending === THREE.NormalBlending && !glass.premultipliedAlpha &&
          !glass.depthWrite && !glass.stencilWrite && !glass.alphaToCoverage) {
        glass.visible = false;
        this._hidNearGlass = true;
      }
      if (car.cab && Math.abs(lz) > car.len / 2 - 2.6) {
        trackAxis.value.set(m[8], m[9], m[10]).applyQuaternion(this._tmp.q.copy(camera.quaternion).invert());
      }
      return;
    }
  }
  cameraInTrain(v, cp) {
    const P = v.poses && v.poses[2]; if (!P) return false;
    const mid = v.train.path.positionAt(v.train.d - TL / 2, this._centerProbe ||= {});
    return Math.hypot(mid.x - cp.x, mid.z - cp.z) < TL / 2 + 2 && Math.abs(cp.y - mid.y - 2) < 2.2;
  }
  _placePax(vehicle, carIndex, car, count, standing) {
    const train = vehicle.train,
      temp = this._tmp,
      matrix = car.grp.matrix,
      time = this.ops.time;
    if (train.exchangeGroups?.length) {
      if (car.transfer?.source !== train.flowExchange) {
        car.transfer = exchangePlan(train, carIndex, car);
      }
    } else {
      car.transfer = null;
    }
    const plan = car.transfer,
      active = plan && time < plan.end,
      base = active ? plan.base : metroCarPax(train, carIndex),
      u = (A, y, x, M = 1, b = 0) => {
        const w = y ? this.paxSit : this.paxS,
          nps = y ? standing : count;
        if (nps >= w.instanceMatrix.count) return;
        temp.m2.makeRotationY(A.h).setPosition(A.x, 1.1 + b, A.z);
        temp.m2.elements[5] = M;
        temp.m.multiplyMatrices(matrix, temp.m2);
        w.setMatrixAt(nps, temp.m);
        const S = train.id * 97 + carIndex * 13 + x * 53;
        w.setColorAt(nps, temp.c.setHSL((S % 157) / 157, 0.42, 0.33 + (S % 29) * 0.01));
        if (y) {
          standing++;
        } else {
          count++;
        }
      };
    if(base.seated)standing=(car.seatedRows??=new CabinRows(car,carIndex,true)).write(this.paxSit,standing,base.seated,matrix,train.id);
    if(base.visibleStanding)count=(car.standingRows??=new CabinRows(car,carIndex,false)).write(this.paxS,count,base.visibleStanding,matrix,train.id);
    if (active) {
      const A = (car.walkPose ??= {});
      for (const y of plan.list)
        writeExchange(y, time, A) && u(A, A.sit, y.i + (y.sit ? 0 : 64), A.sy, A.bob);
    }
    return [count, standing];
  }
  /** 站台静态/微动候车人群：按 ops.waiting 在每个屏蔽门两侧排两列，朝向轨道，共用 paxS InstancedMesh。 */
  _placeStationPax(station, numPax, visits = this.ops.trains) {
    const s = this._tmp,
      sid = station.S.id,
      maxP = this.paxS.instanceMatrix.count;
    if (!station._crowdDoors) {
      station._crowdDoors = [];
      const seen = new Set();
      for (const l of station.psd) {
        const key = `${l.lineId}:${l.track}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const h = this.LA.platformOf(l.lineId, sid, l.track),
          LL = this.LA.lines.get(l.lineId),
          trk = LL && LL.tracks[l.track];
        if (!h || !trk || !h.psd || !h.psd.length) continue;
        const dir = l.track === '+' ? 1 : -1,
          doors = h.psd.map(m => {
            const g = trk.pointAtD(m.d);
            let nx = m.x - g.x,
              nz = m.z - g.z;
            const x = Math.hypot(nx, nz) || 1;
            nx /= x;
            nz /= x;
            return {
              x: m.x,
              y: m.y,
              z: m.z,
              nx,
              nz,
              tx: -nz,
              tz: nx,
            };
          });
        station._crowdDoors.push({
          lineId: l.lineId,
          dir,
          track: l.track,
          doors,
        });
      }
    }
    for (const grp of station._crowdDoors) {
      if (numPax >= maxP) break;
      let wait = this.ops.platformWaiting(sid, grp.lineId, grp.track),
        c = 0;
      for (const g of visits)
        !g.inWindow ||
          g.stationId !== sid ||
          g.lineId !== grp.lineId ||
          g.path.stops[g.stopIdx]?.track !== grp.track ||
          !g.flowExchange ||
          ((wait += Math.ceil(g.boardLeft)),
          g.boardLeft > 0 && this.ops.time >= g.boardStart && (c = (this.ops.time - g.boardStart) % 1));
      const h = Math.min(144, wait),
        d = grp.doors,
        dn = d.length;
      if (!dn) continue;
      const n=Math.max(0,Math.min(Math.ceil(h),maxP-numPax));
      if(n){
        const rows=grp.rows ||= new PlatformRows(sid*131+grp.lineId*19+(grp.dir>0?7:3),d);
        rows.write(this.paxS.instanceMatrix.array,this.paxS.instanceColor.array,numPax,n,c);
        numPax+=n;
      }
    }
    return numPax;
  }
  _updatePIS(rec, tod) {
    const clock = `${String(Math.floor(tod)).padStart(2, '0')}:${String(Math.floor((tod % 1) * 60)).padStart(2, '0')}`;
    let info = null; try { info = this.ops.stationPlatformInfo(rec.S.id); } catch (e) { info = []; }
    for (const p of rec.pis) {
      const I = info.find(q => q.lineId === p.lineId && q.track === p.track);
      const rows = p.manual ? p.manual.rows : (I ? I.next.slice(0, 2).map(a => ({
        dest: a.dest, express: a.express,
        text: a.atPlatform ? '列车已到站' : a.arriving || a.eta < 45 ? '即将进站' : `${Math.max(1, Math.round(a.eta / 60))} 分钟`
      })) : []);
      const fastStops = this.LA.lines.get(p.lineId).fastStops;
      const localOnly = !!fastStops && !fastStops.has(rec.S.id);
      const docked = !p.manual && fastStops && I?.train != null ? this.ops.trainById(I.train) : null;
      if (docked && (docked.closingService || (docked.nextStop?.terminal && docked.state === 'dwell'))) {
        rows.unshift({ clear:true, dest:'只下不上', text:'正在清客' });
      }
      const toward = p.manual?.toward || (I ? I.toward : '');
      const key = JSON.stringify(rows) + toward + clock + this.fontsOK;
      if (key === p.text) continue; p.text = key;
      drawPIS(p.c.getContext('2d'), p.c.width, p.c.height, { lineId: p.lineId, toward, localOnly, rows, clock, color: this.city.metro.lines.find(l => l.id === p.lineId).color });
      p.tex.needsUpdate = true;
    }
  }

  // ================= 调试相机 =================
  /** 返回 {pos:Vector3, look:Vector3}；where: platform|platformTrain|concourse|gates|passage|stairsTop|stairsBottom|tunnel|crossover|portal|elevated|cabin|cab|transfer|depot */
  debugView(o = {}) {
    const LA = this.LA, M = this.city.metro, V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
    const S = o.stationId != null ? M.stations[o.stationId] : M.stations.find(s => s.kind === 'underground');
    const st = LA.stationLayout(S.id), lid = o.lineId ?? S.lines[0], LL = LA.lines.get(lid), q = LL.stations.find(t => t.id === S.id);
    const box = st.boxes.find(b => b.lineId === lid) || st.boxes[0], F = frameOf(box.cx, box.cz, box.h), rail = q.rail, yP = rail + PLAT.floor;
    const w = o.where || 'platform';
    if (w === 'platform') { const v = o.v ?? (S.kind === 'elevated' ? 7.5 : 2.2); return { pos: V3(F.W(o.u ?? -38, v, yP + 1.65)), look: V3(F.W((o.u ?? -38) + 30, v + (o.dv ?? 4.5), yP + 1.2)) }; }
    if (w === 'concourse' || w === 'gates') { const c = st.concourses.find(c => c.lineId === lid) || st.concourses[0], ue = 1; return { pos: V3(F.W(c.paid.u1 + 12, -4, c.y + 1.7)), look: V3(F.W(c.paid.u1 - 4, 1.5, c.y + 1.0)) }; }
    // 出入口：只取开放的地下出入口亭；'passage' 需要至少一段水平通道（楼梯直落站厅的出入口没有通道）
    const kio = st.entrances.filter(e => e.kind === 'kiosk' && !e.closed && (w !== 'passage' || e.passage.length >= 2)), E = kio.length ? kio[(o.entrance ?? 0) % kio.length] : null;
    if (w === 'stairsTop' && E) { const e = S.entrances[st.entrances.indexOf(E)], fx = Math.sin(e.h), fz = Math.cos(e.h); return { pos: V3([e.x + fx * 7.5, 1.75, e.z + fz * 7.5]), look: V3([e.x - fx * 6, -4.5, e.z - fz * 6]) }; }
    if (w === 'stairsBottom' && E) { const e = S.entrances[st.entrances.indexOf(E)], fx = Math.sin(e.h), fz = Math.cos(e.h), pr = entranceProfile(); return { pos: V3([e.x + fx * (pr.aB - 4.5), CONC_Y + 1.6, e.z + fz * (pr.aB - 4.5)]), look: V3([e.x + fx * (pr.a2 + 2), pr.stairY(pr.a2) + 1.5, e.z + fz * (pr.a2 + 2)]) }; }
    // 通道：取最长一段通道的 1/4 处（通道中线上，距两端转角足够远），朝通道前进方向
    if (w === 'passage' && E) { const P = E.passage; let k = 1, L = 0; for (let i = 1; i < P.length; i++) { const d = Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z); if (d > L) { L = d; k = i; } } const a = P[k - 1], b = P[k], t = L > 8 ? 0.25 : 0.5; return { pos: V3([a.x + (b.x - a.x) * t, CONC_Y + 1.65, a.z + (b.z - a.z) * t]), look: V3([b.x, CONC_Y + 1.4, b.z]) }; }
    if (w === 'transfer' && st.transferRuns) { const R = st.transferRuns[0], D = LA.stationLayout(S.id).boxes.find(b => b.lineId === R.lineId), Fd = frameOf(D.cx, D.cz, D.h); return { pos: V3(Fd.W(R.u0 - R.k * 2.2, R.k * 2.4, R.yTop + 1.7)), look: V3(Fd.W(R.u0 + R.k * 12, R.k * 2.2, R.yTop - 5)) }; }
    if (w === 'tunnel') { const s = o.s ?? q.s + 260, T = LL.tracks[o.track || '+'], p = T.at(s), sd = (o.track || '+') === '+' ? -1 : 1, r = [-Math.cos(p.h), Math.sin(p.h)]; return { pos: V3([p.x + r[0] * sd * 1.3, p.y + 2.4, p.z + r[1] * sd * 2.2]), look: V3([p.x + Math.sin(p.h) * 40 * (o.back ? -1 : 1), p.y + 1.6, p.z + Math.cos(p.h) * 40 * (o.back ? -1 : 1)]) }; }
    if (w === 'crossover') { const X = LL.switches[o.x ?? 0], c = LL.C.at((X.s0 + X.s1) / 2 + (X.end === 'A' ? -38 : 38)), dirX = X.end === 'A' ? 1 : -1; return { pos: V3([c.x + c.rx * 3.5, c.y + 3.6, c.z + c.rz * 3.5]), look: V3([c.x + c.fx * 35 * dirX, c.y, c.z + c.fz * 35 * dirX]) }; }
    if (w === 'portal') { const pt = LL.line.portals[0], c = LL.C.at(pt.s - pt.dir * 60), dd = pt.dir; return { pos: V3([c.x + c.rx * 2.0, c.y + 2.2, c.z + c.rz * 2.0]), look: V3([c.x + c.fx * 60 * dd, c.y + 3.0 + 3, c.z + c.fz * 60 * dd]) }; }
    if (w === 'elevatedTrack') { const s = o.s ?? q.s - 160, c = LL.C.at(s); return { pos: V3([c.x + c.rx * 26, c.y + 6, c.z + c.rz * 26]), look: V3([c.x + c.fx * 20, c.y + 1.5, c.z + c.fz * 20]) }; }
    if (w === 'depot') { const C = LL.C, a = C.at(C.length - 230), b = C.at(C.length - 20); return { pos: V3([a.x + a.rx * 14, a.y + 9, a.z + a.rz * 14]), look: V3([b.x, b.y + 2, b.z]) }; }
    if (w === 'cabin' || w === 'cab') {
      const t = o.trainId != null ? this.ops.trainById(o.trainId) : this.ops.trains[0]; if (!t) return null;
      const v = this.views.get(t.id) || this._acquireView(t); v.setLOD(1); v.update(0, this.ops, new THREE.Vector3(), this.time);
      if (w === 'cab') { const E2 = v.cabEye(true); const look = E2.pos.clone().addScaledVector(E2.fwd, 20).add(new THREE.Vector3(0, -0.6, 0)); return { pos: E2.pos, look, train: t }; }
      const ci = o.car ?? 2, car = v.cars[ci]; car.grp.updateMatrixWorld(true);
      if (o.local) { car.body.updateMatrixWorld(true); return { pos: new THREE.Vector3(...o.local.pos).applyMatrix4(car.body.matrixWorld), look: new THREE.Vector3(...o.local.look).applyMatrix4(car.body.matrixWorld), train: t }; }   // 车体局部坐标摆位（截图核查用）
      const zA = car.len / 2 - 1.2, pos = new THREE.Vector3(0.0, 1.10 + 1.6, -(car.len / 2) + 2.2).applyMatrix4(car.grp.matrixWorld), look = new THREE.Vector3(0, 1.10 + 1.45, car.len / 2 + 20).applyMatrix4(car.grp.matrixWorld);
      return { pos, look, train: t };
    }
    return { pos: V3(F.W(0, 0, yP + 1.7)), look: V3(F.W(20, 0, yP + 1.5)) };
  }
  dispose() {
    if (this._hidNearGlass) resetNearGlass(this);
    if(this.concourse)updateConcourse(this,null,null,0);
    if (this._job) { try { this._job.gen.return(); } catch (e) { /* ignore */ } this._job = null; }
    for (const s of this.segs.values()) this._freeGroup(s.g); this.segs.clear();
    for (const r of this.stations.values()) this._freeStation(r); this.stations.clear();
    this._networkSheet?.dispose(); this._networkSheet = null;
    for (const id of [...this.views.keys()]) this._releaseView(id); for (const v of this.pool) v.dispose(); this.pool = [];
    for (const m of [this.far, this.bogM, this.bogT, this.wheels, this.paxS, this.paxSit]) m.dispose();
    this.scene.remove(this.root);
    if (this.world && this.world.setUnderground) this.world.setUnderground(null);
  }
}
// 屏蔽门门扇几何（局部：x=沿站台，y 自站台面，z=法线朝轨道）
function psdLeafGeo(H) {
  const f = new MB(256), g = new MB(64), w = 0.7, top = H;
  f.box(0, 0.06, 0, w, 0.08, 0.05, col('#9aa1a8')); f.box(0, top - 0.04, 0, w, 0.08, 0.05, col('#9aa1a8'));
  for (const s of [-1, 1]) f.box(s * (w / 2 - 0.03), top / 2, 0, 0.06, top, 0.05, col('#9aa1a8'));
  f.box(0, Math.min(1.1, top * 0.5), 0.028, w - 0.1, 0.03, 0.005, col('#e2b21a'));
  g.box(0, top / 2, 0, w - 0.08, top - 0.14, 0.02, [1, 1, 1]);
  return { frame: f.build(), glass: g.build() };
}
function gateFlapGeo() { const g = new MB(64); g.box(0.15, 0, 0, 0.3, 0.5, 0.02, [1, 1, 1]); return g.build(); }
