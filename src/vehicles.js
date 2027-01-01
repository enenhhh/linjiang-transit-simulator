import { CITY_ELECTRIC_6M, compactBody, compactCabin, compactConsole, compactDoor, compactSeats, compactSeatGeo, compactFar, copyBusPart } from './city_electric_6m.js';
import { localDoors } from './door_geometry.js';
import {personGeometry} from './indoor_people.js';
import { cabinMotion } from './bus_cabin.js';
import {citizenRider} from './city_cyclist.js';
import {GeoBuilder,hex as bikeColor} from './city_geo.js';
import { BUS_TEXT_FONT, BUS_NUMBER_FONT, busDisplayFontsSettled, prepareBusDisplayFonts, measureBusText } from './bus_display_fonts.js';
// 车辆建模：公交车（精细外观+内饰）、社会车辆、自行车/电动车、行人
// 局部坐标：车头 +z，右侧 = -x（车门侧），左侧 = +x（驾驶座侧）。
import * as THREE from 'three';
import { vehiclePrimitive } from './vehicle_batches.js';
import { cullInstances } from './visible_geometry.js';
import { bodyPaint, wrapForBus } from './bus_liveries.js';
import { wrapLayer } from './bus_wrap_art.js';
import { inwardDoorGuide, GUIDE_FROM_SEAM } from './bus_door_motion.js';
import { buildStopBell } from './heritage_bell.js';
import { HERITAGE_BUS, heritageFinishes, buildHeritageCoach } from './heritage_coach.js';
import { createBusLcd } from './bus_lcd.js';
import { CabinCycle, ledSpeed, modernScreen } from './bus_pis.js';
import { busInstruments, instrumentStyle } from './bus_instruments.js';
import { busTripDisplay } from './transit_copy.js';
import { clearanceNeed, tightTurns, maxBusLengthFor, BUS_CLASS, compactRoadEligible } from './bus_fit.js';

/** 车内后视镜所在的渲染层（1、2 已被地铁地下层等占用） */
export const MIRROR_LAYER = 5;
export const BUS_TYPES = {
  b12: {
    key: 'b12', name: '12米纯电动', desc: '平头、车顶电池包，城市干线主力车型', length: 12, width: 2.55, height: 3.2, wheelbase: 5.9,
    frontOverhang: 2.65, mass: 12500, maxPassengers: 90, seats: 30, doors: 2,
    maxPower: 280, maxPowerKW: 280, maxDriveForce: 38000, turnRadius: 11, steerRate: 0.5,
    wheelRadius: 0.5, maxSpeed: 69 / 3.6, battery: 350, drive: 'ev',
    style: { face: 'flat', band: 'pillar', roof: 'battery', scheme: 'solid' },
  },
  e12: {
    key: 'e12', name: '12米新一代纯电动', desc: '流线前脸、黑色窗带、低矮导流罩，大站快车常用', length: 12, width: 2.55, height: 3.25, wheelbase: 6.0,
    frontOverhang: 2.7, mass: 12800, maxPassengers: 92, seats: 31, doors: 2,
    maxPower: 300, maxPowerKW: 300, maxDriveForce: 40000, turnRadius: 11, steerRate: 0.5,
    wheelRadius: 0.5, maxSpeed: 80 / 3.6, battery: 400, drive: 'ev2',
    doorModes: ['swing-in', 'plug-slide'],
    style: { face: 'curved', band: 'black', roof: 'slim', scheme: 'solid' },
  },
  b10: {
    key: 'b10', name: '10.5米插电混动', desc: '圆灯镀铬格栅、车顶气瓶罩，双色涂装的老款车', displays: { lcd: false, led: true, scrolling: true }, length: 10.5, width: 2.5, height: 3.15, wheelbase: 5.0,
    frontOverhang: 2.45, mass: 10500, maxPassengers: 75, seats: 24, doors: 2,
    maxPower: 240, maxPowerKW: 240, maxDriveForce: 32000, turnRadius: 9.8, steerRate: 0.55,
    wheelRadius: 0.48, maxSpeed: 69 / 3.6, battery: 280, drive: 'hybrid',
    style: { face: 'retro', band: 'pillar', roof: 'gas', scheme: 'twoTone' },
  },
  b8: {
    key: 'b8', name: '8米社区巴士', desc: '短轴距，适合支路和微循环线路', length: 8, width: 2.3, height: 2.95, wheelbase: 3.9,
    frontOverhang: 1.95, mass: 6800, maxPassengers: 45, seats: 16, doors: 2, doorLeaves: [1, 2],
    maxPower: 180, maxPowerKW: 180, maxDriveForce: 24000, turnRadius: 7.8, steerRate: 0.65,
    wheelRadius: 0.42, maxSpeed: 65 / 3.6, battery: 140, drive: 'evS',
    style: { face: 'flat', band: 'pillar', roof: 'ac', scheme: 'solid' },
  },
  b18: {
    key: 'b18', name: '18米铰接BRT', desc: '前后两节车厢，中间铰接盘和折棚，三开门大容量', length: 18, width: 2.55, height: 3.25, wheelbase: 5.9,
    frontOverhang: 2.65, mass: 18500, maxPassengers: 150, seats: 42, doors: 3,
    maxPower: 360, maxPowerKW: 360, maxDriveForce: 52000, turnRadius: 12, steerRate: 0.45,
    wheelRadius: 0.5, maxSpeed: 80 / 3.6, battery: 480, drive: 'evH',
    doorModes: ['swing-in', 'plug-slide', 'plug-slide'],
    artic: { front: 10.3, gap: 0.7, rear: 7.0, rearOverhang: 2.7, hitch: 1.9, trailer: 5.05 },
    style: { face: 'curved', band: 'black', roof: 'slim', scheme: 'brt' },
  },
  t12: {
    key: 't12', name: '12米无轨电车', desc: '车顶两根集电杆，沿架空线网行驶；离线可用车载电池', length: 12, width: 2.55, height: 3.2, wheelbase: 5.9,
    frontOverhang: 2.65, mass: 12800, maxPassengers: 90, seats: 30, doors: 2,
    maxPower: 260, maxPowerKW: 260, maxDriveForce: 38000, turnRadius: 11, steerRate: 0.5,
    wheelRadius: 0.5, maxSpeed: 60 / 3.6, battery: 120, trolley: true, drive: 'trolley',
    style: { face: 'flat', band: 'pillar', roof: 'trolley', scheme: 'twoTone' },
  },
  d11: {
    key: 'd11', name: '11米双层观光巴士', desc: '上下两层，车身高 4.2 米，游览线路专用', length: 11.3, width: 2.55, height: 4.2, wheelbase: 5.6,
    frontOverhang: 2.6, mass: 15500, maxPassengers: 95, seats: 62, doors: 2, decks: 2,
    maxPower: 300, maxPowerKW: 300, maxDriveForce: 40000, turnRadius: 11, steerRate: 0.5,
    wheelRadius: 0.5, maxSpeed: 60 / 3.6, battery: 380, drive: 'evD',
    style: { face: 'flat', band: 'black', roof: 'none', scheme: 'solid' },
  },
  // ---- 修复轮 1 新增车型（追加在后面，旧车型的键和顺序不变） ----
  e10: {
    key: 'e10', name: '10.5米纯电动', desc: '贯穿式灯带、黑色前围、车顶单电池包，中等客流线路的新主力', length: 10.5, width: 2.5, height: 3.2, wheelbase: 5.0,
    frontOverhang: 2.45, mass: 10200, maxPassengers: 78, seats: 25, doors: 2,
    maxPower: 230, maxPowerKW: 230, maxDriveForce: 31500, turnRadius: 9.8, steerRate: 0.55,
    wheelRadius: 0.48, maxSpeed: 69 / 3.6, battery: 300, drive: 'evM',
    style: { face: 'visor', band: 'black', roof: 'pack', scheme: 'solid' },
  },
  h12: {
    key: 'h12', name: '12米氢燃料电池', desc: '车顶前部储氢瓶舱、车尾散热风扇，续航长，配给郊区和环线', length: 12, width: 2.55, height: 3.3, wheelbase: 6.0,
    frontOverhang: 2.7, mass: 13400, maxPassengers: 88, seats: 32, doors: 2,
    maxPower: 240, maxPowerKW: 240, maxDriveForce: 37000, turnRadius: 11, steerRate: 0.5,
    wheelRadius: 0.5, maxSpeed: 80 / 3.6, battery: 520, drive: 'fcell', fuel: '氢',
    doorModes: ['swing-in', 'plug-slide'],
    style: { face: 'visor', band: 'pillar', roof: 'h2', scheme: 'h2' },
  },
  c12: {
    key: 'c12', name: '12米机场大巴', desc: '白色车身配线路色宽腰带、大弧度前风挡、侧面行李舱门，最高 100 km/h，配给大站快车', length: 12, width: 2.55, height: 3.45, wheelbase: 6.1,
    frontOverhang: 2.7, mass: 13800, maxPassengers: 58, seats: 41, doors: 2,
    maxPower: 320, maxPowerKW: 320, maxDriveForce: 40000, turnRadius: 11.4, steerRate: 0.48,
    wheelRadius: 0.5, maxSpeed: 100 / 3.6, battery: 420, drive: 'coach',
    style: { face: 'coach', band: 'black', roof: 'slim', scheme: 'coach' },
  },
  r10: HERITAGE_BUS,
  [CITY_ELECTRIC_6M.key]: CITY_ELECTRIC_6M,
};
/** 架空线高度（接触线到路面，m）——无轨电车集电杆抬到这个高度 */
export const TROLLEY_WIRE_H = 5.75;
/**
 * 修复轮 1（B04）：一条线配哪些车。
 * 返回的第一项是这条线的“推荐车型”（玩家默认开的车），整个列表是 AI 公交在这条线上会出现的车。
 * 规则只有一份：道路条件允许的最长车级别（bus_fit.maxBusLengthFor）先卡上限，再按线路层级选车。
 * 所以推荐的车一定不会被 busCompatibilityForLine 警告。
 */
export function busFleetForLine(line) {
  if (!line) return ['b12'];
  if (line._fleet) return line._fleet;
  const fleet = fleetOf(line);
  try { Object.defineProperty(line, '_fleet', { value: fleet, enumerable: false, configurable: true }); } catch (e) { /* 冻结对象：不缓存 */ }
  return fleet;
}
/** 修复轮 3（S32）：快速路 / 高速限速 80–100 km/h。线路上快速路超过 300 m 的，只配最高车速不低于 80 km/h 的车型 */
export const XWAY_MIN_SPEED = 80 / 3.6, XWAY_MIN_M = 300;
export const lineUsesXway = (line) => ((line && line.roadStats && line.roadStats.xwayM) || 0) > XWAY_MIN_M;
function fleetOf(line) {
  let f = fleetBase(line);
  if (!line.trolley) { const low = f.filter(k => fitsClearance(line, k)); f = low.length ? low : ['e12']; }
  if (!lineUsesXway(line)) return f;
  const fast = f.filter(k => BUS_TYPES[k] && BUS_TYPES[k].maxSpeed >= XWAY_MIN_SPEED - 1e-6);
  return fast.length ? fast : ['e12'];
}
/** 修复轮 3（S06）：沿线有限高的，去掉过不去的车型（双层车 4.2 m 过不了限高 4 m 的桥洞） */
function fitsClearance(line, key) { const lim = line && line.roadStats && line.roadStats.minHeightLimit; return lim == null || !BUS_TYPES[key] || clearanceNeed(BUS_TYPES[key]) <= lim + 1e-6; }
function fleetBase(line) {
  if (line.trolley) return ['t12'];
  const t = line.type, tier = line.tier || t, rs = line.roadStats;
  // 修复轮 3（S13）：走高架的 BRT 快线（B4、B5）上下高架只有单车道匝道（限速 40，弯道半径小），18 米铰接车不上匝道，改配 12 米快线车
  if (t === 'brt') return rs && rs.rampM > 0 ? ['e12', 'c12'] : ['b18'];
  if (t === 'community') return ['b8'];
  const maxLen = rs ? (rs.maxBusLength || maxBusLengthFor(rs)) : 12;
  if (maxLen <= 8) return ['b8'];
  if (line.pilotExpress) return ['e10']; // 快15先用 10.5 米纯电动试点，不预设大客流
  let h = 0; for (const c of String(line.name ?? line.id ?? '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const mid = h % 3 === 0 ? ['b10', 'e10'] : ['e10', 'b10'];   // 中型车以新的 10.5 米纯电动为主，老款混动逐步退到副车
  // 游2 的 12 米代表车需借道，11.3 米双层的短轴距却能通过；按实车逐一检查，而不豁免限高或窄路。
  if (t === 'tourist') {
    const order = line.name === '游2' ? ['d11', 'r10'] : ['r10', 'd11'];
    const compatible = order.filter(k => busCompatibilityForLine(line, k).ok);
    if (compatible.length) return compatible;
  }
  if (maxLen < 12) return mid;
  if (tier === 'airport') return ['c12'];
  if (t === 'express') return h % 3 === 0 ? ['c12', 'e12'] : ['e12', 'c12'];
  if (t === 'bridge') return ['e12', 'b18'];
  if (t === 'night') return ['e10'];
  if (tier === 'feeder') return mid;
  if (tier === 'suburb') return ['h12', 'b12'];
  if (tier === 'trunk') return h % 2 ? ['b12', 'e12'] : ['e12', 'b12'];
  return [['b12', 'h12'], ['e12', 'b12'], ['h12', 'e12'], ['b12', 'e12']][h % 4];
}
// Simulation menu options do not alter the ordinary salted fleet assignment.
// The real dispatch chooses compact vehicles for complete low-demand duties.
export function busRideTypesForLine(line){
  const base=busFleetForLine(line),result=base.slice();
  if(line?.type==='community'&&compactRoadEligible(line,CITY_ELECTRIC_6M))result.push(CITY_ELECTRIC_6M.key);
  else if(compactRoadEligible(line,BUS_TYPES.b8)&&!result.includes('b8'))result.push('b8');
  return result;
}
/** 线路默认车型。salt = 0 时是推荐车型；AI 公交传入自己的序号，按 2:1 在车队里轮换 */
export function busTypeForLine(line, salt = 0) {
  const f = busFleetForLine(line);
  if (!salt || f.length === 1) return f[0];
  return f[[0, 1, 0][Math.abs(salt) % 3] % f.length];
}

/** 评估车型对线路道路条件的适配度，供选车菜单警告与测试使用。
 *  和 busFleetForLine 用同一套标准：只有“比这条线可配的最长车还大”或“比推荐车型多出需要借道的右转”才警告。 */
export function busCompatibilityForLine(line, typeKey) {
  const T = BUS_TYPES[typeKey];
  if (!line || !T) return { ok: true, warnings: [] };
  const warnings = [];
  const rs = line.roadStats;
  if (T.trolley && !line.trolley) warnings.push('这条线路没有架空线，无轨电车将落下集电杆用车载电池行驶。');
  if (rs) {
    const maxLen = rs.maxBusLength || maxBusLengthFor(rs);
    const cls = T.length <= 8.5 ? 8 : T.length <= 11 ? 10.5 : T.length <= 13 ? 12 : 18;
    const narrow = Math.round(rs.narrowRoadM || 0);
    if (cls > maxLen && narrow > 0) {
      warnings.push(maxLen <= 8
        ? `该线路有约 ${narrow} m 单车道支路，${T.length} 米车会车和转弯都很紧，建议用 8 米社区巴士。`
        : `该线路有约 ${narrow} m 单车道支路，建议用 10.5 米车；${T.length} 米车通过时要放慢并注意对向来车。`);
    }
    const base = BUS_CLASS[Math.min(maxLen, 12)] || BUS_CLASS[12];
    const extra = tightTurns(T, rs) - tightTurns(base, rs);
    if (T.exactEnvelope && tightTurns(T,rs)>0) warnings.push(`该线路有 ${tightTurns(T,rs)} 处右转需要额外转向空间，注意车身扫掠。`);
    if (cls > Math.min(maxLen, 12) && extra > 0) warnings.push(`该线路有 ${extra} 处右转，${T.length} 米车需要借用对向车道才能转过去。`);
    if (T.artic && line.type !== 'brt' && line.type !== 'bridge' && !warnings.length && cls > maxLen) warnings.push('18 米铰接车只配给 BRT 走廊，本线站台长度按 12 米车设计。');
    if (rs.minHeightLimit != null && clearanceNeed(T) > rs.minHeightLimit + 1e-6) warnings.push(`该线路有限高 ${rs.minHeightLimit} m 的桥下路段，这款车高 ${T.height} m，过不去。`);
    // 修复轮 3（S13、S32）
    if (T.artic && rs.rampM > 0) warnings.push(`该线路要走约 ${Math.round(rs.rampM / 2 / 10) * 10} m 单车道匝道（限速 40），18 米铰接车转不顺，建议用 12 米车。`);
    if (lineUsesXway(line) && T.maxSpeed < XWAY_MIN_SPEED - 1e-6) warnings.push(`该线路有约 ${(rs.xwayM / 2000).toFixed(1)} km 快速路（限速 80），这款车最高只能开到 ${Math.round(T.maxSpeed * 3.6)} km/h，会压住后车。`);
  }
  return { ok: warnings.length === 0, warnings };
}

// ---------------- 共享材质/几何 ----------------
const MAT = {};
function mat(key, make) { if (!MAT[key]) { MAT[key] = make(); if (MAT[key] && MAT[key].userData) MAT[key].userData.shared = true; } return MAT[key]; }
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1, ...o });
const M = {
  get white() { return mat('white', () => std(0xf2f4f5, { roughness: 0.35, metalness: 0.2 })); },
  get dark() { return mat('dark', () => std(0x1c1f22, { roughness: 0.7 })); },
  get black() { return mat('black', () => std(0x0b0b0c, { roughness: 0.9 })); },
  get grey() { return mat('grey', () => std(0x7d838a, { roughness: 0.5, metalness: 0.4 })); },
  get chrome() { return mat('chrome', () => std(0xc8cdd2, { roughness: 0.2, metalness: 0.9 })); },
  get tire() { return mat('tire', () => std(0x161616, { roughness: 0.95 })); },
  get rim() { return mat('rim', () => std(0xb9bec4, { roughness: 0.3, metalness: 0.8 })); },
  get glass() { return mat('glass', () => new THREE.MeshStandardMaterial({ color: 0x708a9c, roughness: 0.04, metalness: 0.35, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide })); },
  get glassCar() { return mat('glassCar', () => std(0x1b2731, { roughness: 0.1, metalness: 0.7 })); },
  get floor() { return mat('floor', () => std(0x4a4f55, { roughness: 0.95 })); },
  get floorStrip() { return mat('floorStrip', () => std(0xd8b020, { roughness: 0.8 })); },
  get ceiling() { return mat('ceiling', () => std(0xe4e6e8, { roughness: 0.8, side: THREE.DoubleSide })); },
  get wallIn() { return mat('wallIn', () => std(0xcfd3d6, { roughness: 0.7, side: THREE.DoubleSide })); },
  get pole() { return mat('pole', () => std(0xf2c200, { roughness: 0.35, metalness: 0.3 })); },
  get strap() { return mat('strap', () => std(0x2a2f36, { roughness: 0.8 })); },
  get bell() { return mat('bell', () => std(0xd01818, { roughness: 0.4, emissive: 0x300000 })); },
  get seat() { return mat('seat', () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 })); },
  get seatFrame() { return mat('seatFrame', () => std(0x5a6068, { roughness: 0.4, metalness: 0.6 })); },
  get panel() { return mat('panel', () => std(0x2b2f35, { roughness: 0.6 })); },
  get skin() { return mat('skin', () => std(0xe0b48f, { roughness: 0.8 })); },
  // 灯：开/关两套共享材质，通过切换 mesh.material 实现
  get headOff() { return mat('headOff', () => std(0xdfe6ea, { roughness: 0.1, metalness: 0.5 })); },
  get headOn() { return mat('headOn', () => new THREE.MeshBasicMaterial({ color: 0xfffbe8 })); },
  get drlOn() { return mat('drlOn', () => new THREE.MeshBasicMaterial({ color: 0xeaf6ff })); },
  get tailOff() { return mat('tailOff', () => std(0x5a0a0a, { roughness: 0.3 })); },
  get tailOn() { return mat('tailOn', () => new THREE.MeshBasicMaterial({ color: 0xff2a1a })); },
  get tailDim() { return mat('tailDim', () => new THREE.MeshBasicMaterial({ color: 0x9a1010 })); },
  get ambOff() { return mat('ambOff', () => std(0x7a4a10, { roughness: 0.3 })); },
  get ambOn() { return mat('ambOn', () => new THREE.MeshBasicMaterial({ color: 0xffa020 })); },
  get revOff() { return mat('revOff', () => std(0xbfc4c8, { roughness: 0.3 })); },
  get revOn() { return mat('revOn', () => new THREE.MeshBasicMaterial({ color: 0xffffff })); },
  get ceilOff() { return mat('ceilOff', () => std(0xdde3e6, { roughness: 0.4 })); },
  get ceilOn() { return mat('ceilOn', () => new THREE.MeshBasicMaterial({ color: 0xf4fbff })); },
};
// Bus saloon lights only affect the cabin surfaces. Keep one shared lit
// variant per material rather than adding a PointLight to every AI vehicle.
const CABIN_FILL = new WeakMap();
function cabinFillMaterial(base, strength) {
  if (CABIN_FILL.has(base)) return CABIN_FILL.get(base);
  const lit=base.clone();
  const original=base.onBeforeCompile;
  lit.userData.shared=true;
  lit.userData.cabinFill=true;
  lit.onBeforeCompile=function(shader, renderer) {
    original.call(this,shader,renderer);
    shader.uniforms.cabinFill={ value:strength };
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nuniform float cabinFill;')
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.97, 0.90) * cabinFill;');
  };
  lit.customProgramCacheKey=()=>base.customProgramCacheKey()+'|bus-saloon';
  CABIN_FILL.set(base,lit);
  return lit;
}
function bindCabinFill(group) {
  const strength=new Map([[M.floor,.74],[M.floorStrip,.35],[M.ceiling,.29],[M.wallIn,.37],
    [M.pole,.48],[M.strap,.52],[M.seat,.57],[M.seatFrame,.57],[M.panel,.52],
    [busPassengerMaterial(),.39]]);
  const surfaces=[];
  group.traverse(mesh=>{
    if (!mesh.isMesh) return;
    const amount = strength.get(mesh.material) ?? mesh.material.userData?.heritageFill;
    if (amount) surfaces.push({mesh,base:mesh.material,amount});
  });
  let state=false;
  return on=>{
    on=!!on;
    if(on===state)return;
    for(const {mesh,base,amount} of surfaces) mesh.material=on?cabinFillMaterial(base,amount):base;
    state=on;
  };
}
const colorMat = (hex, o) => mat('c' + hex + (o ? JSON.stringify(o) : ''), () => std(hex, o || { roughness: 0.35, metalness: 0.3 }));

const GEO = {};
function geo(key, make) { if (!GEO[key]) { GEO[key] = make(); if (GEO[key] && GEO[key].userData) GEO[key].userData.shared = true; } return GEO[key]; }
/** 释放一个车辆/对象树的 GPU 资源：模块级缓存（geo()/mat() 创建、userData.shared）的几何体/材质保留，其余几何体、材质及其贴图 dispose */
export function disposeObject3D(root) {
  if (!root) return;
  root.traverse(o => {
    if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
    if (o.isInstancedMesh && o.dispose) o.dispose();
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) {
      if (m.userData?.shared) continue;
      for (const k of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'alphaMap', 'aoMap']) if (m[k] && m[k].isTexture && !m[k].userData?.shared) m[k].dispose();
      m.dispose();
    }
  });
  root.removeFromParent();
}
const BOX = () => geo('box', () => vehiclePrimitive(new THREE.BoxGeometry(1, 1, 1)));
const CYL = () => geo('cyl', () => vehiclePrimitive(new THREE.CylinderGeometry(1, 1, 1, 12)));
const CYL6 = () => geo('cyl6', () => vehiclePrimitive(new THREE.CylinderGeometry(1, 1, 1, 6)));
const SPH = () => geo('sph', () => vehiclePrimitive(new THREE.SphereGeometry(1, 10, 8)));
const PLANE = () => geo('plane', () => new THREE.PlaneGeometry(1, 1));

// 车灯光晕纹理（径向渐变，加色混合）
function glowTextureShared() {
  return mat('glowTex', () => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,250,230,1)');
    grd.addColorStop(0.28, 'rgba(255,235,190,0.65)');
    grd.addColorStop(1, 'rgba(255,220,150,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** 单位盒子缩放放置 */
function box(parent, material, sx, sy, sz, x, y, z, opt) {
  const m = new THREE.Mesh(BOX(), material);
  m.scale.set(sx, sy, sz); m.position.set(x, y, z);
  if (opt && opt.cast) m.castShadow = true;
  parent.add(m); return m;
}
function cyl(parent, material, r, len, x, y, z, axis = 'y', g = CYL()) {
  const m = new THREE.Mesh(g, material);
  m.scale.set(r, len, r); m.position.set(x, y, z);
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  parent.add(m); return m;
}

// ---------------- LED 线路牌（单行点阵：橙色站名 + 中央红色线路号，超长滚动）----------------
// 按实际 RGBA 内存顺序取色，不假设宿主字节序。保留原来的实色底、暗点、红点和橙点。
const [LED_BG, LED_DIM, LED_RED, LED_AMBER] = new Uint32Array(new Uint8Array([
  8, 6, 4, 255,  42, 24, 4, 255,  255, 66, 69, 255,  255, 163, 26, 255,
]).buffer);
// 只保留前/侧/内屏和尾屏两种尺寸的工作区，不为每辆车分配。putImageData 会同步复制内容。
const ledBuffers = new Map();
const [LED_ICE, LED_MINT, LED_GLOW, LED_FIRE, LED_EMBER] = new Uint32Array(new Uint8Array([
  235, 249, 255, 255,  62, 255, 192, 255,  72, 118, 122, 255,
  255, 85, 40, 255,    142, 48, 12, 255,
]).buffer);
// Same initial raster across vehicles on the same service. Preserve individual
// animation/texture state, and only cache zero-phase rasters: moving glyphs
// retain their original per-vehicle draw and scroll position. ImageData
// snapshots own their bytes; no live canvas or vehicle survives in the cache.
const ledInitialRasters = new Map();
let ledRasterFonts, ledRasterReady, ledRasterBytes = 0;
function ledInitialKey(led, cfg) {
  const fonts = globalThis.document?.fonts;
  if (typeof ImageData !== 'function' || !busDisplayFontsSettled() || fonts?.status !== 'loaded' ||
      led._scrollX !== 0 || led._animFrame !== 0 || cfg.mode === 'turn') return null;
  if (ledRasterFonts !== fonts || ledRasterReady !== fonts.ready) {
    ledInitialRasters.clear(); ledRasterBytes = 0; ledRasterFonts = fonts; ledRasterReady = fonts.ready;
  }
  return JSON.stringify([led.canvas.width,led.canvas.height,document.documentElement?.dir,document.documentElement?.lang,cfg]);
}
function rememberLedInitial(key, led, image, cabin) {
  if (key == null || ledRasterFonts.status !== 'loaded' || ledRasterReady !== ledRasterFonts.ready) return;
  const bytes=image.data.byteLength;
  if (bytes > 2097152) return;
  if (ledInitialRasters.has(key)) return;
  while (ledRasterBytes + bytes > 2097152 && ledInitialRasters.size) {
    const oldest=ledInitialRasters.keys().next().value;
    ledRasterBytes-=ledInitialRasters.get(oldest).image.data.byteLength;
    ledInitialRasters.delete(oldest);
  }
  const saved=new ImageData(image.data.slice(),image.width,image.height);
  ledInitialRasters.set(key,{image:saved,span:led._scrollSpan,
    metrics:cabin?[led._labelW,led._textW,led._midY]:null});
  ledRasterBytes+=bytes;
}
const CABIN_VIEW = 240; // 预留右边 16 列，两个点阵刷新之间只移动材质 UV，不逐帧读写像素。
function ledBuffer(g, w, h) {
  const key = w * 65536 + h;
  let buf = ledBuffers.get(key);
  if (!buf) {
    const off = document.createElement('canvas');
    off.width = Math.floor(w / 2); off.height = Math.floor(h / 2);
    // 字模必须在 CPU 上采样，避免每次滚动时等待进行中的 WebGL 场景。
    const o = off.getContext('2d', { willReadFrequently: true });
    const image = g.createImageData(w, h);
    const pixels = new Uint32Array(image.data.buffer, image.data.byteOffset, w * h);
    pixels.fill(LED_BG);
    buf = { o, image, pixels, cw: off.width, ch: off.height };
    ledBuffers.set(key, buf);
  }
  return buf;
}
function makeLedTexture(w = 512, h = 64, route = false) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 2;
  return { canvas: c, tex, route, _cfg: null, _key: '', _scrollX: 0, _scrollSpan: 0, _scrollT: 0, _animFrame: 0 };
}
function renderLed(led) {
  const { canvas: c, _cfg: cfg } = led; if (!cfg) return;
  const g = c.getContext('2d', { willReadFrequently: true }), w = c.width;
  const rasterKey=ledInitialKey(led,cfg);
  const cached=rasterKey==null?null:ledInitialRasters.get(rasterKey);
  if(cached){
    led._scrollSpan=cached.span;
    if(cached.metrics){led._measure=cfg;[led._labelW,led._textW,led._midY]=cached.metrics;}
    g.putImageData(cached.image,0,0);
    return;
  }
  const buf = ledBuffer(g, w, c.height);
  const { o, image, pixels, cw, ch } = buf;
  const cabin = cfg.mode === 'cabin';
  // 内屏带轻微光晕。工作区再给外牌用时，确保其余像素仍和原来逐点一致。
  if (buf.cabin && !cabin) pixels.fill(LED_BG);
  buf.cabin = cabin;
  o.fillStyle = '#000'; o.fillRect(0, 0, cw, ch);
  o.textBaseline = 'middle'; o.textAlign = 'left';
  const font = BUS_TEXT_FONT;
  const inkCenteredY = (text, centerY) => {
    const m = measureBusText(o, String(text || ''));
    return Number.isFinite(m.actualBoundingBoxAscent) && Number.isFinite(m.actualBoundingBoxDescent)
      ? centerY + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2
      : centerY;
  };
  const drawMarquee = (text, x, avail, fs, y, scrollX, align = 'center') => {
    text = String(text || '');
    o.font = `800 ${fs}px ${font}`;
    const metrics = measureBusText(o, text), tw = metrics.width;
    const centerY = y ?? ch / 2;
    const midY = Number.isFinite(metrics.actualBoundingBoxAscent) && Number.isFinite(metrics.actualBoundingBoxDescent)
      ? centerY + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2
      : centerY;
    if (tw <= avail) {
      const px = align === 'left' ? x : align === 'right' ? x + avail - tw : x + (avail - tw) / 2;
      o.fillText(text, px, midY);
      return 0;
    }
    const gap = Math.max(fs * 2.2, 18), span = tw + gap;
    o.save(); o.beginPath(); o.rect(x, 0, avail, ch); o.clip();
    let px = x - (scrollX % span);
    while (px < x + avail) { o.fillText(text, px, midY); px += span; }
    o.restore();
    return span;
  };
  if (cabin) {
    const label = cfg.label ? cfg.label + '：' : '';
    const fs = cfg.modern ? 22 : 24;
    o.font = `700 ${fs}px ${font}`;
    if (led._measure !== cfg) {
      led._measure = cfg;
      led._labelW = measureBusText(o, label).width;
      led._textW = led._labelW + measureBusText(o, cfg.text).width;
      led._midY = inkCenteredY(label + cfg.text, ch / 2);
    }
    led._scrollSpan = Math.max(0, led._textW + 6 - CABIN_VIEW);
    const x = led._scrollSpan ? 3 - led._scrollX : (CABIN_VIEW - led._textW) / 2;
    // 双色字模在同一 CPU 缓冲里采样，一次提交；新屏薄荷绿栏头、白色正文，旧屏单色。
    if (label) { o.fillStyle = '#ff0000'; o.fillText(label, x, led._midY); }
    o.fillStyle = '#fff'; o.fillText(cfg.text, x + led._labelW, led._midY);
  } else if (cfg.mode === 'route') {
    // 单行复刻参考牌：线路号居中红色，起点/终点分别在两侧橙色显示；不换行，超宽各自在区域内滚动。
    const lineName = String(cfg.lineName || '公交').replace(/路$/, '').trim() || '公交';
    const leftText = String(cfg.origin || '始发站'), rightText = String(cfg.destination || '终点站');
    const centerX = cw / 2, centerY = ch / 2, edge = 2;
    const sideFs = Math.min(ch * 0.56, 18);
    let numberFs = Math.min(ch * 0.9, 29);
    o.font = `900 ${numberFs}px ${font}`;
    while (measureBusText(o, lineName).width > cw * 0.42 && numberFs > 8) { numberFs = Math.max(8, numberFs - 1); o.font = `900 ${numberFs}px ${font}`; }
    const numberW = measureBusText(o, lineName).width;
    const centerGap = Math.max(2, Math.ceil(sideFs * 0.25));
    const centerHalf = numberW / 2 + centerGap;
    const leftAvail = Math.max(1, Math.floor(centerX - centerHalf - edge));
    const rightX = Math.min(cw - 1, Math.ceil(centerX + centerHalf));
    const rightAvail = Math.max(1, cw - rightX - edge);
    o.textAlign = 'left'; o.fillStyle = '#ffa31a';
    const s1 = drawMarquee(leftText, edge, leftAvail, sideFs, centerY, led._scrollX, 'right');
    const s2 = drawMarquee(rightText, rightX, rightAvail, sideFs, centerY, led._scrollX, 'left');
    o.fillStyle = '#ff4245'; o.textAlign = 'center'; o.font = `900 ${numberFs}px ${font}`;
    const numberMetrics = measureBusText(o, lineName);
    const numberOffsetX = Number.isFinite(numberMetrics.actualBoundingBoxLeft) && Number.isFinite(numberMetrics.actualBoundingBoxRight)
      ? (numberMetrics.actualBoundingBoxLeft - numberMetrics.actualBoundingBoxRight) / 2
      : 0;
    o.fillText(lineName, centerX + numberOffsetX, inkCenteredY(lineName, centerY));
    led._scrollSpan = Math.max(s1, s2);
  } else if (cfg.mode === 'rear') {
    // 后牌空间更小：只放“线路号 + 终点/状态”，居中显示，不带起点站名。
    const text = String(cfg.text || '');
    let fs = Math.min(ch * 0.78, 24);
    o.fillStyle = '#ffa31a'; o.textAlign = 'center'; o.font = `800 ${fs}px ${font}`;
    while (measureBusText(o, text).width > cw - 8 && fs > 10) { fs -= 1; o.font = `800 ${fs}px ${font}`; }
    if (measureBusText(o, text).width <= cw - 8) {
      o.fillText(text, cw / 2, inkCenteredY(text, ch / 2));
      led._scrollSpan = 0;
    } else {
      o.textAlign = 'left';
      led._scrollSpan = drawMarquee(text, 3, cw - 6, fs, ch / 2, led._scrollX);
    }
  } else if (cfg.mode === 'turn') {
    led._scrollSpan = 0;
    const right = cfg.side === 'right', dir = right ? 1 : -1;
    const arrowW = Math.min(cw * 0.38, 64), cycle = arrowW;
    const centerY = ch / 2;
    // 一列点阵箭头沿指示方向连续移动；循环时从另一侧接续，效果类似车辆真实 LED 转向提示。
    const drawArrow = (x) => {
      o.fillStyle = '#ffa31a';
      if (right) {
        o.fillRect(x, centerY - 2, 9, 4);
        o.beginPath(); o.moveTo(x + 17, centerY); o.lineTo(x + 8, centerY - 7); o.lineTo(x + 8, centerY + 7); o.closePath(); o.fill();
      } else {
        o.fillRect(x + 8, centerY - 2, 9, 4);
        o.beginPath(); o.moveTo(x, centerY); o.lineTo(x + 9, centerY - 7); o.lineTo(x + 9, centerY + 7); o.closePath(); o.fill();
      }
    };
    o.save(); o.beginPath(); o.rect(0, 0, arrowW, ch); o.clip();
    const phase = (led._animFrame || 0) * dir * 2.4;
    for (let i = 0; i < 3; i++) {
      const x = ((i * 21 + phase) % cycle + cycle) % cycle;
      drawArrow(x); drawArrow(x - cycle);
    }
    o.restore();
    const label = right ? '右转向' : '左转向';
    const line = String(cfg.lineName || '公交').replace(/路$/, '') || '公交';
    const x0 = arrowW + 5, avail = Math.max(1, cw - x0);
    let nfs = Math.min(ch * 0.9, 29); o.font = `900 ${nfs}px ${font}`;
    while (measureBusText(o, line).width > avail * 0.42 && nfs > 8) { nfs -= 1; o.font = `800 ${nfs}px ${font}`; }
    o.fillStyle = '#ff4245'; o.textAlign = 'left'; o.fillText(line, x0, inkCenteredY(line, centerY));
    const lx = x0 + measureBusText(o, line).width + 4;
    let lfs = Math.min(ch * 0.64, 18); o.font = `800 ${lfs}px ${font}`;
    while (measureBusText(o, label).width > cw - lx && lfs > 8) { lfs -= 1; o.font = `700 ${lfs}px ${font}`; }
    o.fillStyle = '#ffa31a'; o.fillText(label, lx, inkCenteredY(label, centerY));
  } else {
    const text = cfg.text || '';
    // 文字模式（车内滚动条等）需要点亮前景像素，不能用黑字画在黑底上。
    o.fillStyle = '#fff';
    const fs = Math.min(ch * 0.78, Math.max(10, ch * 0.78));
    led._scrollSpan = drawMarquee(text, 3, cw - 6, fs, ch / 2, led._scrollX);
  }
  const d = o.getImageData(0, 0, cw, ch).data;
  if (cabin) {
    const label = cfg.modern ? LED_MINT : cfg.heritage ? LED_AMBER : LED_FIRE;
    const body = cfg.modern ? LED_ICE : label, glow = cfg.modern ? LED_GLOW : LED_EMBER;
    // 微光使小屏远看时不因缩小采样变成断笔。继续使用已有的 512×64 工作区。
    for (let y=0, i=0; y<ch; y++) for (let x=0,j=2*y*w; x<cw; x++,i+=4,j+=2) {
      const lit = d[i] > 90;
      pixels[j] = lit ? (d[i] > 2*d[i+1] ? label : body) : LED_DIM;
      pixels[j+1] = pixels[j+w] = lit ? glow : LED_BG;
    }
    rememberLedInitial(rasterKey,led,image,true);
    g.putImageData(image, 0, 0);
    return;
  }
  // 每个 2×2 单元只更新左上角像素；其余三个一直保持原底色。整屏只提交一次。
  for (let y = 0, i = 0; y < ch; y++) {
    for (let x = 0, j = 2 * y * w; x < cw; x++, i += 4, j += 2) {
      const r = d[i];
      pixels[j] = r > 90 ? (r > d[i + 1] * 2 ? LED_RED : LED_AMBER) : LED_DIM;
    }
  }
  rememberLedInitial(rasterKey,led,image,false);
  g.putImageData(image, 0, 0);
}
function drawLed(led, value, sub) {
  let cfg;
  if (value && typeof value === 'object') {
    cfg = value.mode === 'rear'
      ? { mode: 'rear', text: String(value.text || '') }
      : value.mode === 'turn'
        ? { mode: 'turn', side: value.side === 'right' ? 'right' : 'left', lineName: String(value.lineName || '公交'), text: String(value.text || '') }
        : value.lineName
        ? { mode: 'route', lineName: String(value.lineName), origin: String(value.origin || '始发站'), destination: String(value.destination || '终点站'), loop: !!value.loop }
        : { mode: 'text', text: String(value.text || '') };
  } else {
    cfg = { mode: 'text', text: sub ? `${value || ''}   ${sub}` : String(value || '') };
  }
  const key = JSON.stringify(cfg);
  if (key === led._key) return;
  if (led._cfg?.mode === 'cabin') {
    led.tex.offset.x = 0; led.tex.repeat.x = 1; led.program = null;
  }
  led._key = key; led._cfg = cfg; led._scrollX = 0; led._scrollT = 0; led._animFrame = 0;
  renderLed(led); led.tex.needsUpdate = true;
}
function updateLed(led, dt) {
  if (!led || led._cfg?.mode === 'cabin') return false;
  const animated = led._cfg?.mode === 'turn';
  if (!led._scrollSpan && !animated) return false;
  led._scrollT += Math.max(0, dt || 0);
  if (led._scrollT < 0.14) return false;
  const elapsed = led._scrollT; led._scrollT = 0;
  if (led._scrollSpan) led._scrollX = (led._scrollX + elapsed * 22) % led._scrollSpan;
  if (animated) led._animFrame = ((led._animFrame || 0) + Math.max(1, Math.floor(elapsed / 0.14))) % 32;
  renderLed(led); led.tex.needsUpdate = true;
  return true;
}

function updateCabinLed(led, info, dt, modern, heritage) {
  const cycle = led.program ||= new CabinCycle();
  const speed = ledSpeed(modern);
  const end = Math.max(3.6, 1.45 + led._scrollSpan / speed);
  const change = cycle.step(info, dt, cycle.elapsed >= end);
  if (change) {
    led._cfg = {mode:'cabin', modern, heritage, ...change};
    led._key = '';
    led.tex.repeat.x = CABIN_VIEW / 256;
    led._scrollX = 0; led.tex.offset.x = 0;
    renderLed(led); led.tex.needsUpdate = true;
    return;
  }
  // 先静置再完整滚完，尾字停留；每次仅当 16 列预留区即将耗尽才重画字模。
  const x = Math.min(led._scrollSpan, Math.max(0, cycle.elapsed - .76) * speed);
  if (x - led._scrollX >= 15) {
    led._scrollX = Math.floor(x);
    renderLed(led); led.tex.needsUpdate = true;
  }
  led.tex.offset.x = (x - led._scrollX) / 256;
}

// ---------------- 共享几何：座椅、车 ----------------
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
function boxGeo(sx, sy, sz, x, y, z, rx = 0) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z); return g;
}
// 座椅（朝 +z），原点为座椅地面投影中
function seatGeo() {
  return geo('seat', () => mergeGeometries([
    boxGeo(0.44, 0.09, 0.42, 0, 0.45, 0.02),           // 坐垫
    boxGeo(0.44, 0.55, 0.07, 0, 0.78, -0.2, -0.12),    // 靠背
    boxGeo(0.4, 0.08, 0.05, 0, 1.06, -0.24, -0.12),    // 头枕/把手
  ]));
}
function seatFrameGeo() {
  return geo('seatFrame', () => mergeGeometries([
    boxGeo(0.05, 0.42, 0.05, 0, 0.21, 0.05),
    boxGeo(0.36, 0.04, 0.04, 0, 0.4, 0.05),
    boxGeo(0.04, 0.04, 0.4, 0, 0.02, 0.05),
  ]));
}
// 坐姿和站姿各缓存一份低面数网格。顶点色保存肤色、发色、裤鞋，paxCloth 只给衣服开实例染色。
function busPassengerGeo(seated) {
  const g=personGeometry({sit:seated});
  if(!g.boundingBox)g.computeBoundingBox();
  if(!g.hasAttribute('paxCloth'))g.setAttribute('paxCloth',g.getAttribute('tint'));
  return g;
}
const BUS_PAX_TOPS = [0x416b92, 0xb54d49, 0x487b5c, 0xceb386, 0x765884, 0xa76d41, 0xbbbcc0, 0x536578, 0x955972];
function busPassengerMaterial() {
  return mat('busPaxMat', () => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
    m.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        #ifdef USE_INSTANCING
          float stride=instanceMatrix[1].x*sign(position.x);
          transformed.z += stride*(8.0*max(0.0,0.8-position.y)-6.0*step(.15,abs(position.x))*max(0.0,1.20-position.y));
        #endif
      `);
      shader.vertexShader = 'attribute float paxCloth;\n' + shader.vertexShader.replace('#include <color_vertex>', `
        #include <color_vertex>
        #ifdef USE_INSTANCING_COLOR
          vColor.xyz = color * mix(vec3(1.0), instanceColor, paxCloth);
        #endif
      `);
    };
    return m;
  });
}

// 每个车厢、姿态有独立伪随机序列；洗牌不用固定步长（固定步长与容量有公因数时会反复占同一位置）。
function passengerRandom(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x9e3779b9) | 0;
    let h = Math.imul(s ^ (s >>> 16), 0x21f0aaad);
    h = Math.imul(h ^ (h >>> 15), 0x735a2d97);
    return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
  };
}
function prepareBusPassengers(mesh, spots, seated, seed, ceiling) {
  const r = passengerRandom(seed), order = spots.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  order.sort((a,b) => seated ? +(Math.abs(a.x)<.7) - +(Math.abs(b.x)<.7) : a.z-b.z);
  const dummy = new THREE.Object3D(), color = new THREE.Color();
  const height = mesh.geometry.boundingBox.max.y;
  order.forEach((p, i) => {
    dummy.rotation.y = (r() - 0.5) * (seated ? 0.14 : Math.PI);
    dummy.position.set(p.x, p.y, p.z);
    // 双层车下层的抬高地台/轮包座位，上方留一点净空，不伸进上层底板。
    const sy = Math.min(0.95 + r() * 0.07, ((p.upper ? Infinity : ceiling) - p.y - 0.025) / height);
    dummy.scale.set(1, sy, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, color.setHex(BUS_PAX_TOPS[Math.floor(r() * BUS_PAX_TOPS.length)]));
  });
  if (order.length) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; }
}
function wheelGeos(r, w) {
  return geo('wheel' + r + '_' + w, () => {
    const tire = new THREE.CylinderGeometry(r, r, w, 20); tire.rotateZ(Math.PI / 2);
    const rim = new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.02, 14); rim.rotateZ(Math.PI / 2);
    const hub = new THREE.CylinderGeometry(r * 0.2, r * 0.2, w + 0.06, 8); hub.rotateZ(Math.PI / 2);
    const rimAll = mergeGeometries([rim, hub]);
    tire.userData.shared=rimAll.userData.shared=true;
    return { tire:vehiclePrimitive(tire), rim:vehiclePrimitive(rimAll) };
  });
}
function makeWheel(r, w) {
  const g = wheelGeos(r, w);
  const spin = new THREE.Group();
  const t = new THREE.Mesh(g.tire, M.tire); t.castShadow = true;
  const rm = new THREE.Mesh(g.rim, M.rim);
  // 轮毂辐条标记，便于看出滚
  const sp = new THREE.Mesh(BOX(), M.grey); sp.scale.set(w + 0.04, r * 1.1, r * 0.12);
  spin.add(t, rm, sp);
  return spin;
}

// ---------------- 灯光控制（共用）----------------
function makeLightController(lamps) {
  // lamps: {head:[], tail:[], brake:[], turnL:[], turnR:[], reverse:[], interior:[]}
  const st = { head: false, brake: false, turnL: false, turnR: false, hazard: false, interior: false, reverse: false, blink: true };
  const apply = () => {
    const blinkOn = !st.blink || (Math.floor(performance.now() / 380) % 2 === 0);
    const L = (st.turnL || st.hazard) && blinkOn, R = (st.turnR || st.hazard) && blinkOn;
    for (const m of lamps.head) m.material = st.head ? M.headOn : M.headOff;
    for (const m of lamps.tail) m.material = st.brake ? M.tailOn : (st.head ? M.tailDim : M.tailOff);
    for (const m of lamps.turnL) m.material = L ? M.ambOn : M.ambOff;
    for (const m of lamps.turnR) m.material = R ? M.ambOn : M.ambOff;
    for (const m of lamps.reverse) m.material = st.reverse ? M.revOn : M.revOff;
    for (const m of lamps.interior) m.material = st.interior ? (m.userData.warmOn || M.ceilOn) : M.ceilOff;
    return L || R;
  };
  return {
    state: st,
    setLights(o = {}) { Object.assign(st, o); return apply(); },
    update() { return apply(); },
  };
}
const newLamps = () => ({ head: [], tail: [], turnL: [], turnR: [], reverse: [], interior: [] });

// ---------------- 远景 LOD：把整车烘成 1 个顶点色网格（1 次 draw call）----------------
const LOD_MAT = () => mat('lodVC', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 }));
// 保留原始索引，避免一只轮胎或车身盒子的每个三角形都重复变换共享顶点。
// 不合并接缝，不改变三角形顺序；没有索引的零件用原始顺序补齐。
function indexOfPart(src) {
  if (src.index) return src.index;
  const n = src.attributes.position.count, ids = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
  for (let i = 0; i < n; i++) ids[i] = i;
  return new THREE.BufferAttribute(ids, 1);
}
function indexedCopy(geometry) {
  if (geometry.index) return new THREE.BufferGeometry().copy(geometry);
  const g = copyBusPart(geometry);
  g.setIndex(indexOfPart(g));
  return g;
}
function bakePart(o, transform, c) {
  // 保留独立的源副本和烘焙几何（原版也是两个 geometry）。Three 为每个
  // geometry 生成 UUID；减少这个次数会改变后续天气、雨滴等共用随机序列。
  const src = indexedCopy(o.userData.lodGeo || o.geometry);
  const gg = new THREE.BufferGeometry();
  gg.setIndex(src.index);
  gg.setAttribute('position', src.getAttribute('position'));
  gg.setAttribute('normal', src.getAttribute('normal'));
  gg.applyMatrix4(transform);
  const n = gg.getAttribute('position').count, col = new Float32Array(n * 3);
  c.copy(o.material.color || c.set(0x888888));
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  if(o.userData.bakeColors&&src.attributes.color)col.set(src.attributes.color.array);
  else if(o.userData.lodGeo)for(let i=0;i<n;i++)col.set(o.userData.lodColor,3*i);
  gg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return gg;
}
/** 把 parent 的直接子 Mesh（静态、非灯、非实例化）按材质合并，减少 draw call */
function fixedLocalMatrix(o){
  o.updateMatrix();o.matrixAutoUpdate=false;o._fixedLocalMatrix=true;return o;
}
// Static vehicle parts with a conventional indexed layout can be transformed
// into their final slices directly. Atypical shapes still use mergeGeometries.
function packedFloat(a, size) {
  return (a?.constructor === THREE.Float32BufferAttribute || a?.constructor === THREE.BufferAttribute) &&
    a.array instanceof Float32Array && a.itemSize === size && !a.normalized && a.gpuType === THREE.FloatType;
}
function mergeIndexedParts(list) {
  let vertices = 0, indices = 0;
  for (const {geometry: g} of list) {
    const {position, normal, uv} = g.attributes, idx = g.index;
    if (idx?.constructor !== THREE.Uint16BufferAttribute || idx.normalized || idx.itemSize !== 1 ||
        !packedFloat(position, 3) || !packedFloat(normal, 3) || !packedFloat(uv, 2) ||
        position.count !== normal.count || position.count !== uv.count ||
        g.morphTargetsRelative || Object.keys(g.morphAttributes).length ||
        Object.keys(g.attributes).length !== 3) return null;
    vertices += position.count; indices += idx.count;
  }
  // 65535 is reserved for primitive restart. Leave wide meshes to Three.
  if (vertices > 65535) return null;
  const index = new THREE.Uint16BufferAttribute(indices, 1);
  const position = new Float32Array(vertices * 3), normal = new Float32Array(vertices * 3);
  const uv = new Float32Array(vertices * 2);
  let base = 0, dst = 0;
  for (const o of list) {
    o.updateMatrix();
    const src = o.geometry, a = src.attributes, end = base + a.position.count;
    const p = position.subarray(base * 3, end * 3), n = normal.subarray(base * 3, end * 3);
    p.set(a.position.array); n.set(a.normal.array); uv.set(a.uv.array, base * 2);
    // Keep one temporary geometry per part: Three generates UUIDs from the
    // game's random stream. The original matrix and normal operations still
    // round to Float32 once, but no longer need private copies of index / UV.
    const part = new THREE.BufferGeometry();
    part.setAttribute('position', new THREE.BufferAttribute(p, 3));
    part.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    part.applyMatrix4(o.matrix);
    part.dispose();
    const ids = src.index.array;
    for (let i = 0; i < ids.length; i++) index.array[dst++] = base + ids[i];
    base = end;
  }
  const merged = new THREE.BufferGeometry().setIndex(index);
  const data = {position, normal, uv};
  for (const name of Object.keys(list[0].geometry.attributes)) {
    merged.setAttribute(name, new THREE.BufferAttribute(data[name], name === 'uv' ? 2 : 3));
  }
  return merged;
}
function mergeStatic(parent, skip) {
  parent.updateMatrix();
  const by = new Map();
  for (const o of [...parent.children]) {
    if (!o.isMesh || o.isInstancedMesh || skip.has(o) || !o.visible || o.children.length) continue;
    if (!by.has(o.material)) by.set(o.material, []);
    by.get(o.material).push(o);
  }
  for (const [m, list] of by) {
    if (list.length < 2) continue;
    let merged = mergeIndexedParts(list);
    if (!merged) {
      const geos = list.map(o => {
        o.updateMatrix();
        const g = indexedCopy(o.geometry);
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
        return g.applyMatrix4(o.matrix);
      });
      merged = mergeGeometries(geos);
      geos.forEach(g => g.dispose());
    }
    const mm = fixedLocalMatrix(new THREE.Mesh(merged, m));
    mm.castShadow = list.some(o => o.castShadow); mm.receiveShadow = list.some(o => o.receiveShadow);
    list.forEach(o => parent.remove(o));
    parent.add(mm);
  }
}
// 车底接触阴影：一张边缘柔化的黑色贴片。没有实时阴影的档位（流畅 / 关闭阴影）用它让车“落地”，
// 全部车辆共用一份材质，setBlobShadows(false) 时材质不可见，渲染器直接跳过，不占 draw call。
let BLOB_ON = false;
function blobMat() {
  return mat('blob', () => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const im = x.createImageData(64, 64);
    for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) {
      const u = Math.abs(i - 31.5) / 31.5, v = Math.abs(j - 31.5) / 31.5;
      const a = Math.max(0, 1 - Math.pow(u, 5)) * Math.max(0, 1 - Math.pow(v, 7));   // 圆角矩形，边缘渐隐
      const k = (j * 64 + i) * 4; im.data[k] = im.data[k + 1] = im.data[k + 2] = 255 * a; im.data[k + 3] = 255;
    }
    x.putImageData(im, 0, 0);
    const t = new THREE.CanvasTexture(c);
    const m = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: t, transparent: true, opacity: 0.5, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    m.visible = BLOB_ON; return m;
  });
}
export function setBlobShadows(on) { BLOB_ON = !!on; if (MAT.blob) MAT.blob.visible = BLOB_ON; }
function addBlob(g, W, L, z = 0) {
  if (typeof document === 'undefined') return;
  const m = new THREE.Mesh(geo('blobPlane', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), blobMat());
  m.scale.set(W + 0.9, 1, L + 0.9); m.position.set(0, 0.035, z); m.renderOrder = 1; m.name = 'blob';
  fixedLocalMatrix(m);g.add(m);
}
/** roots: 要烘的子树（不传=整个 g）。在 g 位于原点时调用。返回 setFar(bool)。 */
// 第 11 轮：同一车型的外壳只烘一次（LOD_BASE），不同线路颜色只换一份 Uint8 顶点色（liveryLodGeo），位置/法线缓冲共用。
// 以前每来一辆公交都要现场合并 8 千个三角形 + 建 118 个子网格，车一靠近就卡一下。
const LOD_BASE = new Map();            // key → 烘好的外壳几何体（userData.ranges = 车身漆顶点区间）
const LIVERY_GEO = new WeakMap();      // base → Map(hex → 换好颜色的几何体)
const DOOR_LOCAL = new Map();          // typeKey → 车门局部坐标（外壳模型没有车门节点）
function liveryLodGeo(base, color) {
  let m = LIVERY_GEO.get(base); if (!m) LIVERY_GEO.set(base, m = new Map());
  const key = color.getHex(); let gg = m.get(key); if (gg) return gg;
  gg = new THREE.BufferGeometry();
  gg.setIndex(base.index);
  gg.setAttribute('position', base.getAttribute('position')); gg.setAttribute('normal', base.getAttribute('normal'));
  const src = base.getAttribute('color').array, n = src.length, col = new Uint8Array(n);
  for (let i = 0; i < n; i++) col[i] = Math.max(0, Math.min(255, Math.round(src[i] * 255)));
  const R = Math.round(color.r * 255), G = Math.round(color.g * 255), B = Math.round(color.b * 255), rg = base.userData.ranges || [];
  for (let k = 0; k < rg.length; k += 2) for (let i = rg[k] * 3, e = (rg[k] + rg[k + 1]) * 3; i < e; i += 3) { col[i] = R; col[i + 1] = G; col[i + 2] = B; }
  gg.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
  gg.boundingSphere = base.boundingSphere; gg.boundingBox = base.boundingBox; gg.userData.shared = true;
  m.set(key, gg); return gg;
}
// Three 的 updateMatrixWorld 不检查 visible；每辆远车仍逐个旋转轮胎、扶手、
// 座椅与乘客的所有隐藏子节点。仅在烘焙外壳生效时更新车身和可见子树；
// 贴地影是后来添加的同级节点，也要随车移动。切回近景的第一帧恢复完整递归。
function switchVehicleLOD(g, detail, lod) {
  const updateAll = g.updateMatrixWorld;
  let far = false;
  g.updateMatrixWorld = function(force) {
    if (!this.visible) { this.matrixWorldNeedsUpdate=true; return; } // pooled or out of range
    if (!far) return updateAll.call(this, force);
    this.updateWorldMatrix(false, false);
    this.matrixWorldNeedsUpdate = false;
    for (const child of this.children) if (child.visible) child.updateMatrixWorld(true);
  };
  const fn = v => {
    v = !!v;
    if (v === far) return;
    far = v; lod.visible = v;
    for (const ch of detail) ch.visible = !v;
    if (!v) g.matrixWorldNeedsUpdate = true;
  };
  fn.lod = lod;
  return fn;
}
function attachFarLOD(g, roots = [g], opt = null) {
  const base0 = opt && opt.key ? LOD_BASE.get(opt.key) : null;
  if (base0) {
    const detail = [...g.children];
    const lod = new THREE.Mesh(liveryLodGeo(base0, opt.paint.color), LOD_MAT());
    lod.castShadow = false; lod.visible = false; lod.name = 'farLOD'; g.add(lod);
    return switchVehicleLOD(g, detail, lod);
  }
  g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), m4 = new THREE.Matrix4();
  const parts = []; const c = new THREE.Color(); const ranges = []; let vOff = 0;
  for (const r of roots) r.traverseVisible(o => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.noLOD) return;
    const gg = bakePart(o, m4.multiplyMatrices(inv, o.matrixWorld), c);
    const n = gg.attributes.position.count;
    if (opt && opt.paint && o.material === opt.paint) ranges.push(vOff, n);
    vOff += n;
    parts.push(gg);
  });
  const detail = [...g.children];
  let merged = mergeGeometries(parts);
  if (opt && opt.key) { merged.userData.ranges = ranges; merged.userData.shared = true; merged.computeBoundingSphere(); merged.computeBoundingBox(); LOD_BASE.set(opt.key, merged); merged = liveryLodGeo(merged, opt.paint.color); }
  const lod = new THREE.Mesh(merged, LOD_MAT());
  parts.forEach(p => p.dispose());
  lod.castShadow = false; lod.visible = false; // 远景不投影，省掉阴影 pass 的 draw call
  lod.name = 'farLOD'; g.add(lod);
  return switchVehicleLOD(g, detail, lod);
}
const lodKeyOf = (T, part, scheme) => T.key + '|' + part + '|' + scheme;
/** 该车型的外壳是否已经烘好（没烘好时先建一辆完整模型） */
export function hasBusShell(typeKey) {
  const T = BUS_TYPES[typeKey] || BUS_TYPES.b12, sc = (T.style && T.style.scheme) || 'solid';
  return T.artic ? LOD_BASE.has(T.key + 'f|front|' + sc) && LOD_BASE.has(T.key + 'r|rear|' + sc) : LOD_BASE.has(lodKeyOf(T, 'full', sc));
}
/** 远处 AI 公交用的外壳模型：1~3 个 draw call，共用几何体，创建几乎不花时间。接口是完整模型的子集。 */
export function createBusShell(typeKey, livery = {}) {
  const T = BUS_TYPES[typeKey] || BUS_TYPES.b12, sc = (T.style && T.style.scheme) || 'solid';
  if (!hasBusShell(typeKey)) return null;
  const g = new THREE.Group(); g.name = 'busShell_' + T.key;
  const units = [];
  const unit = (key) => { const m = new THREE.Mesh(liveryLodGeo(LOD_BASE.get(key), colorMat(bodyPaint(T, livery.color, livery.wrapId)).color), LOD_MAT()); m.name = 'farLOD'; m.userData.baseKey = key; units.push(m); return m; };
  let setArticulation = null;
  if (T.artic) {
    const A = T.artic, L = T.length, zFc = L / 2 - A.front / 2, zJ = L / 2 - A.front - A.gap / 2, zRc = -(A.gap / 2 + A.rear / 2);
    const f = unit(T.key + 'f|front|' + sc); f.position.z = zFc; g.add(f);
    const pivot = new THREE.Group(); pivot.position.z = zJ; g.add(pivot);
    const r = unit(T.key + 'r|rear|' + sc); r.position.z = zRc; pivot.add(r);
    const bel = new THREE.Mesh(BOX(), M.dark); bel.scale.set(T.width - 0.12, T.height - 0.6, A.gap + 0.2); bel.position.set(0, T.height / 2, zJ); g.add(bel);
    let art = 0;
    setArticulation = (a) => { a = Math.max(-0.95, Math.min(0.95, a)); if (Math.abs(a - art) < 1e-4) return; art = a; pivot.rotation.y = a; bel.rotation.y = a / 2; };
  } else g.add(unit(lodKeyOf(T, 'full', sc)));
  addBlob(g, T.width, T.length);
  Object.assign(g.userData, {
    shell: true, type: T, typeKey: T.key, length: T.length, width: T.width, height: T.height, hasPoles: false,
    doorLocal: (DOOR_LOCAL.get(T.key) || []).map(v => v.clone()),
    wrapId: wrapForBus(T, livery.wrapId).id,
    setLivery(color, id) { g.userData.wrapId = wrapForBus(T, id).id; const c = colorMat(bodyPaint(T, color, id)).color; for (const m of units) m.geometry = liveryLodGeo(LOD_BASE.get(m.userData.baseKey), c); },
  });
  if (setArticulation) g.userData.setArticulation = setArticulation;
  return g;
}

// ---------------- 仪表盘纹 ----------------
const FONT_NUM = BUS_NUMBER_FONT;
// 驾驶台遮光罩：圆角外壳共用，沿局部 +z 向前延伸，面板朝驾驶座（-z）。
function dashHousing() {
  return geo('dashHousing', () => {
    const s = new THREE.Shape();
    s.moveTo(-.38, -.126); s.lineTo(.38, -.126); s.lineTo(.38, .071);
    s.quadraticCurveTo(.38, .124, .324, .124); s.lineTo(-.324, .124);
    s.quadraticCurveTo(-.38, .124, -.38, .071); s.closePath();
    return new THREE.ExtrudeGeometry(s, { depth: .133, bevelSize: .007, bevelThickness: .007, bevelSegments: 1, curveSegments: 4 });
  });
}

// ================= 公交 =================
export function createBusMesh(typeKey = 'b12', livery = {}) {
  const T = BUS_TYPES[typeKey] || BUS_TYPES.b12;
  const g = T.artic ? buildArticBus(T, livery) : buildBusUnit(T, T.key, livery, 'full');
  if (!DOOR_LOCAL.has(T.key)) DOOR_LOCAL.set(T.key, g.userData.doorLocal.map(v => v.clone()));
  return g;
}
/** 一节车厢。part：'full' 整车 | 'front' 铰接车前节（没有车尾）| 'rear' 铰接车后节（没有前脸和驾驶区，单轴） */
function buildBusUnit(T, typeKey, livery = {}, part = 'full') {
  const compact = T.key === CITY_ELECTRIC_6M.key;
  const ST = T.style || {}, decks2 = T.decks === 2, hasLcd = T.displays?.lcd !== false;
  const L = T.length, W = T.width, H = T.height, hw = W / 2;
  const zF = L / 2, zR = -L / 2, wr = T.wheelRadius;
  const rAx = part === 'rear' ? zR + (T.rearOverhang || 2.7) : zF - T.frontOverhang - T.wheelbase;
  const fAx = part === 'rear' ? zF + 9 : zF - T.frontOverhang;
  const axles = part === 'rear' ? [rAx] : [fAx, rAx];
  const floorY = 0.36, roofY = H - 0.25, winY0 = 1.12, winY1 = decks2 ? 2.2 : roofY - 0.22;
  const cY = decks2 ? 2.3 : roofY;                      // 下层车厢的顶
  const off = () => new THREE.Group();                  // 不挂到车上的临时组：该部位在这一节不存在
  const scheme = livery.scheme || ST.scheme || 'solid';
  const bodyCol = bodyPaint(T, livery.color, livery.wrapId);
  const paint = colorMat(bodyCol);
  // 涂装：solid 整车线路色；twoTone 米色裙板；brt 银色裙板；h2 白色裙板 + 青色腰线（氢能车）；coach 白色车身 + 线路色宽腰带（机场大巴）
  const skirtMat = scheme === 'twoTone' ? colorMat(0xf1ede2) : scheme === 'brt' ? colorMat(0xcfd4d9, { roughness: 0.4, metalness: 0.45 })
    : (scheme === 'h2' || scheme === 'coach') ? colorMat(0xf4f6f8) : paint;
  const topMat = ST.band === 'black' ? M.black : (scheme === 'twoTone' || scheme === 'brt' || scheme === 'h2') ? paint : M.white;
  const stripeMat = (scheme === 'twoTone' || scheme === 'brt' || scheme === 'coach') ? paint : scheme === 'h2' ? colorMat(0x2fb4e8) : colorMat(livery.stripe ?? 0xffffff);
  const stripeH = scheme === 'brt' ? 0.3 : scheme === 'coach' ? 0.42 : scheme === 'twoTone' ? 0.2 : scheme === 'h2' ? 0.14 : 0.08;
  const g = new THREE.Group(); g.name = 'bus_' + T.key;
  const ext = new THREE.Group(), int = new THREE.Group();
  g.add(ext, int);
  const lamps = newLamps();
  const R = T.heritage ? heritageFinishes({colorMat, mat}) : null;

  // ---- 门位置（-x 侧）。 ----
  const dW = T.doorW || (typeKey === 'b8' ? 1.0 : 1.2);
  const doorZ = localDoors(T);
  const doorGaps = doorZ.map(z => [z - dW / 2, z + dW / 2]);
  const wheelGaps = axles.map(a => [a - wr - 0.12, a + wr + 0.12]);
  const zs = zR + 0.08, ze = zF - 0.08; // 侧墙范围

  // 计算一 [a,b] 减去若干区间
  const subtract = (a, b, gaps) => {
    let segs = [[a, b]];
    for (const [g0, g1] of gaps) {
      const out = [];
      for (const [s0, s1] of segs) {
        if (g1 <= s0 || g0 >= s1) { out.push([s0, s1]); continue; }
        if (g0 > s0) out.push([s0, g0]);
        if (g1 < s1) out.push([g1, s1]);
      }
      segs = out;
    }
    return segs.filter(s => s[1] - s[0] > 0.02);
  };

  const wrapSides = [];
  const platZ0 = T.platformZ ?? (part === 'front' ? zR - 2 : rAx - wr - 0.2);
  if (compact) {
    const details = compactBody({ext, int, M, box, cyl, geo, colorMat, paint, lamps, axles, wrapSides, T});
    mergeStatic(details,new Set());
    for (const m of details.children) m.userData.noLOD = true;
  } else {
  // ---- 底盘/地板 ----
  box(ext, M.dark, W - 0.1, 0.22, L - 0.3, 0, 0.24, 0);
  box(int, R?.floor ?? M.floor, W - 0.12, 0.05, L - 0.2, 0, floorY, 0);
  // 后部抬高平台（后桥之后）
  if (platZ0 > zR + 0.3) {
    // 后门在后桥以后时，只在左排座椅下方做抬高台，过道与右侧门槛全程低地板。
    const raisedW = T.rearVestibule ? hw-.28 : W-.12, raisedX = T.rearVestibule ? hw-.06-raisedW/2 : 0;
    box(int, R?.floor ?? M.floor, raisedW, .42, platZ0 - zR - .1, raisedX, floorY+.21, (platZ0+zR+.1)/2);
    box(int, M.floorStrip, raisedW-.02, .03, .06, raisedX, floorY+.43, platZ0-.03);
  }
  // 轮包（内部）
  for (const az of axles) for (const sx of [1, -1]) {
    if (az === fAx && sx < 0) continue; // 前门侧前轮包被台阶覆
    box(int, M.panel, 0.42, 0.5, wr * 2 + 0.2, sx * (hw - 0.3), floorY + 0.25, az);
  }

  // ---- 侧墙 ----
  for (const side of [1, -1]) {
    const x = side * (hw - 0.02);
    const gaps = side < 0 ? doorGaps : [];
    // 下裙板与腰线一起断开，避开轮拱 / 门，不能让装饰条横穿轮胎。
    const skirt = subtract(zs, ze, [...gaps, ...wheelGaps]);
    wrapSides.push({ side, skirt, upper:subtract(zs, ze, gaps) });
    for (const [a, b] of skirt) {
      box(ext, skirtMat, 0.05, winY0 - 0.32, b - a, x, (winY0 + 0.32) / 2, (a + b) / 2, { cast: true });
      if (!R) box(ext, stripeMat, 0.06, stripeH, b - a, x, 0.58 + stripeH / 2, (a + b) / 2);
    }
    // 轮拱上方
    for (const [a, b] of subtract(zs, ze, gaps).flatMap(s => wheelGaps.filter(w => w[0] < s[1] && w[1] > s[0]).map(w => [Math.max(w[0], s[0]), Math.min(w[1], s[1])]))) {
      box(ext, skirtMat, 0.05, winY0 - wr * 2 - 0.12, b - a, x, (winY0 + wr * 2 + 0.12) / 2, (a + b) / 2);
      box(ext, M.black, 0.08, 0.08, b - a, x, wr * 2 + 0.1, (a + b) / 2);
    }
    for (const [a, b] of subtract(zs, ze, gaps)) {
      // 车窗玻璃 + 立柱
      box(ext, M.glass, 0.03, winY1 - winY0, b - a, x, (winY0 + winY1) / 2, (a + b) / 2);
      const n = Math.max(1, Math.round((b - a) / (R ? .89 : 1.45)));
      for (let i = 0; i <= n; i++) box(ext, R?.wood ?? M.black, 0.07, winY1 - winY0, R ? .068 : .08, x, (winY0 + winY1) / 2, a + (b - a) * i / n);
      box(ext, R?.wood ?? M.black, 0.07, 0.06, b - a, x, winY0, (a + b) / 2);
    }
    // 机场大巴：驾驶侧裙板上的行李舱门缝和拉手
    if (scheme === 'coach' && side > 0 && part === 'full') {
      for (let z = rAx + wr + 0.5; z < fAx - wr - 0.4; z += 1.35) {
        box(ext, M.dark, 0.058, 0.5, 0.025, x, 0.36, z);
        box(ext, M.chrome, 0.06, 0.03, 0.16, x, 0.48, z + 0.3);
      }
    }
    // 上饰带（全长
    if (!decks2) box(ext, R ? paint : topMat, 0.06, roofY - winY1, ze - zs, x, (winY1 + roofY) / 2, (zs + ze) / 2, { cast: true });
    else {
      // 双层：两层车窗之间是一条宽腰带，上层车窗通长
      for (const [a, b] of subtract(zs, ze, gaps)) box(ext, paint, 0.06, 0.6, b - a, x, 2.5, (a + b) / 2, { cast: true });
      box(ext, paint, 0.06, 0.22, ze - zs, x, 2.9, (zs + ze) / 2, { cast: true });
      box(ext, colorMat(0xffffff), 0.065, 0.05, ze - zs, x, 2.97, (zs + ze) / 2);
      const u0 = 3.01, u1 = roofY - 0.2;
      box(ext, M.glass, 0.03, u1 - u0, ze - zs, x, (u0 + u1) / 2, (zs + ze) / 2);
      const n2 = Math.max(2, Math.round((ze - zs) / 1.45));
      for (let i = 0; i <= n2; i++) box(ext, M.black, 0.07, u1 - u0, 0.08, x, (u0 + u1) / 2, zs + (ze - zs) * i / n2);
      box(ext, paint, 0.06, 0.2, ze - zs, x, roofY - 0.1, (zs + ze) / 2, { cast: true });
    }
    // 内墙板（下）
    for (const [a, b] of subtract(zs, ze, gaps)) box(int, R?.panel ?? M.wallIn, 0.03, winY0 - floorY, b - a, x - side * 0.05, (winY0 + floorY) / 2, (a + b) / 2);
  }
  // ---- 车顶 ----
  if (!R) box(ext, M.white, W, 0.08, L - 0.1, 0, roofY + 0.02, 0, { cast: true });
  if (!decks2) box(int, R?.ceiling ?? M.ceiling, W - 0.14, 0.02, L - 0.3, 0, cY - 0.06, 0);
  else {
    // 双层：下层顶板和上层地板在楼梯口（驾驶位后方，车身左侧）留洞；楼梯 8 级，从前往后上（第 11 轮：以前上层地板是整块，没有楼梯，上不去）
    const sz0 = zF - 1.9, sz1 = zF - 3.4, sx0 = 0.1, sx1 = hw - 0.07;
    const slab = (mat, w, th, y) => {
      box(int, mat, w, th, sz1 - (zR + 0.15), 0, y, (sz1 + zR + 0.15) / 2);
      box(int, mat, w, th, (zF - 0.15) - sz0, 0, y, (zF - 0.15 + sz0) / 2);
      box(int, mat, sx0 + w / 2, th, sz0 - sz1, (sx0 - w / 2) / 2, y, (sz0 + sz1) / 2);
    };
    slab(M.ceiling, W - 0.14, 0.02, cY - 0.06); slab(M.floor, W - 0.12, 0.06, 2.34);
    box(int, M.ceiling, W - 0.14, 0.02, L - 0.3, 0, roofY - 0.06, 0);
    const nS = 8, run = (sz0 - sz1) / nS, rise = (2.37 - floorY) / nS;
    for (let k = 0; k < nS; k++) {
      const top = floorY + rise * (k + 1), zc = sz0 - run * (k + 0.5);
      box(int, M.wallIn, sx1 - sx0, top - floorY, run, (sx0 + sx1) / 2, (top + floorY) / 2, zc);
      box(int, M.floorStrip, sx1 - sx0, 0.02, run * 0.35, (sx0 + sx1) / 2, top + 0.01, zc + run * 0.3);      // 防滑条
    }
    // 上层楼梯口护栏（靠过道一侧和前端）+ 扶手
    box(int, M.wallIn, 0.03, 0.82, sz0 - sz1 - 0.05, sx0, 2.37 + 0.41, (sz0 + sz1) / 2 + 0.03);
    box(int, M.wallIn, sx1 - sx0, 0.82, 0.03, (sx0 + sx1) / 2, 2.37 + 0.41, sz0);
    box(int, M.pole, 0.035, 0.035, sz0 - sz1, sx0, 2.37 + 0.86, (sz0 + sz1) / 2);
    const hr = box(int, M.pole, 0.035, 0.035, Math.hypot(sz0 - sz1, 2.37 - floorY), sx1 - 0.05, (floorY + 2.37) / 2 + 0.9, (sz0 + sz1) / 2); hr.rotation.x = Math.atan2(2.37 - floorY, sz0 - sz1);
  }
  // 电池仓（车顶前后）、空
  const roofKind = part !== 'full' ? 'slim' : (ST.roof || 'battery');
  const roofBoxLen = L * 0.32;
  const acBox = (z) => { box(ext, M.white, W * 0.8, 0.26, 2.0, 0, roofY + 0.19, z, { cast: true }); for (const k of [-0.5, 0.5]) cyl(ext, M.dark, 0.28, 0.03, k * W * 0.4, roofY + 0.33, z); };
  if (roofKind === 'battery') {
    box(ext, M.white, W * 0.82, 0.24, roofBoxLen, 0, roofY + 0.18, zF - 1.4 - roofBoxLen / 2, { cast: true });
    box(ext, M.grey, W * 0.84, 0.03, roofBoxLen + 0.02, 0, roofY + 0.07, zF - 1.4 - roofBoxLen / 2);
    acBox(rAx + 0.4);
    box(ext, M.white, W * 0.78, 0.22, L * 0.22, 0, roofY + 0.17, zR + 0.8 + L * 0.11);
  } else if (roofKind === 'ac') acBox(rAx + 0.4);
  else if (roofKind === 'gas') {
    // 车顶气瓶：一排横卧气瓶 + 两侧护罩
    const z0 = zF - 1.6, n = 5;
    for (let k = 0; k < n; k++) cyl(ext, M.grey, 0.19, W * 0.74, 0, roofY + 0.26, z0 - k * 0.5, 'x');
    for (const sx of [1, -1]) box(ext, skirtMat, 0.05, 0.36, n * 0.5 + 0.3, sx * W * 0.4, roofY + 0.22, z0 - (n - 1) * 0.25, { cast: true });
    acBox(rAx + 0.9);
  } else if (roofKind === 'slim') {
    // 低矮通长导流罩
    box(ext, topMat === M.black ? M.white : topMat, W * 0.9, 0.16, L * 0.84, 0, roofY + 0.14, 0, { cast: true });
    box(ext, M.dark, W * 0.6, 0.05, 1.6, 0, roofY + 0.24, part === 'rear' ? 0.4 : rAx + 0.6);
  } else if (roofKind === 'trolley') {
    box(ext, M.white, W * 0.8, 0.22, 2.2, 0, roofY + 0.17, zF - 2.6, { cast: true });
    acBox(rAx - 0.4);
  } else if (roofKind === 'pack') {
    // 修复轮 1（e10）：车顶中前部一块带散热槽的电池包，两侧线路色导流板
    const zc = (fAx + rAx) / 2 + 0.9, len = L * 0.36;
    box(ext, M.grey, W * 0.7, 0.2, len, 0, roofY + 0.16, zc, { cast: true });
    for (let k = 0; k < 5; k++) box(ext, M.dark, W * 0.62, 0.02, 0.07, 0, roofY + 0.27, zc - len / 2 + 0.35 + k * (len - 0.7) / 4);
    for (const sx of [1, -1]) box(ext, paint, 0.05, 0.3, len + 1.1, sx * W * 0.4, roofY + 0.19, zc - 0.1, { cast: true });
    acBox(rAx + 0.2);
  } else if (roofKind === 'h2') {
    // 修复轮 1（h12）：车顶前部储氢瓶舱（白色整流罩 + 青色饰条 + 泄放口），车尾燃料电池散热器的两只风扇
    const len = L * 0.34, zc = zF - 1.2 - len / 2;
    box(ext, M.white, W * 0.88, 0.36, len, 0, roofY + 0.24, zc, { cast: true });
    box(ext, M.white, W * 0.8, 0.2, 0.5, 0, roofY + 0.16, zF - 0.95);
    for (const sx of [1, -1]) box(ext, colorMat(0x2fb4e8), 0.03, 0.1, len - 0.3, sx * W * 0.445, roofY + 0.26, zc);
    for (const k of [-0.25, 0.25]) cyl(ext, M.grey, 0.045, 0.14, k * W, roofY + 0.48, zc - len / 2 + 0.3);
    acBox((fAx + rAx) / 2 - 0.6);
    const zr = zR + 1.25;
    box(ext, M.grey, W * 0.8, 0.22, 1.9, 0, roofY + 0.17, zr, { cast: true });
    for (const k of [-0.45, 0.45]) { cyl(ext, M.dark, 0.34, 0.03, 0, roofY + 0.29, zr + k); cyl(ext, M.chrome, 0.07, 0.035, 0, roofY + 0.3, zr + k); }
  }
  }

  // 无轨电车集电杆：两根杆铰在车顶中部，杆头向后搭在架空线上
  let poles = null, poleLen = 6.2;
  const poleBaseY = roofY + 0.34;
  if (T.trolley) {
    box(ext, M.dark, 1.3, 0.2, 1.5, 0, roofY + 0.16, 0.8, { cast: true });
    for (const sx of [1, -1]) box(ext, M.grey, 0.12, 0.16, 0.5, sx * 0.3, roofY + 0.3, 0.8);
    box(ext, M.grey, 0.7, 0.22, 0.4, 0, roofY + 0.17, zR + 0.5);              // 车尾拉绳器
    poles = [];
    for (const sx of [0.3, -0.3]) {
      const pv = new THREE.Group(); pv.position.set(sx, poleBaseY, 0.8); pv.rotation.order = 'YXZ'; pv.userData.noLOD = true;
      cyl(pv, M.grey, 0.028, poleLen, 0, 0, -poleLen / 2, 'z');
      box(pv, M.black, 0.09, 0.12, 0.34, 0, 0.03, -poleLen);                   // 集电靴
      ext.add(pv); poles.push(pv);
    }
  }
  const setPoles = (lat = 0, up = true) => {
    if (!poles) return;
    const pitch = up ? Math.asin(Math.max(-0.2, Math.min(0.9, (TROLLEY_WIRE_H - poleBaseY) / poleLen))) : 0.035;
    const yaw = up ? -Math.asin(Math.max(-0.8, Math.min(0.8, lat / (poleLen * Math.cos(pitch))))) : 0;
    for (const pv of poles) pv.rotation.set(pitch, yaw, 0);
  };
  const setPolePoses = (solvedPoles, up = true) => {
    if (!poles) return;
    if (!Array.isArray(solvedPoles) || !solvedPoles.length) { setPoles(0, up); return; }
    for (let i = 0; i < poles.length; i++) {
      const sp = solvedPoles[Math.min(i, solvedPoles.length - 1)];
      if (!sp || !up) poles[i].rotation.set(0.035, 0, 0);
      else poles[i].rotation.set(sp.pitch, sp.yaw, 0);
    }
  };
  setPoles(0, false);

  // ---- 前脸 ----（三种：flat 平头 / curved 流线 / retro 圆灯格栅）
  const faceG = part === 'rear' ? off() : ext;
  const face = ST.face || 'flat';
  const wsTop = decks2 ? 2.2 : roofY - 0.42, signY = decks2 ? 2.62 : roofY - 0.21, mirY = decks2 ? 2.5 : roofY;
  const wsBot = face === 'curved' ? 1.02 : face === 'coach' ? 0.92 : face === 'visor' ? 1.1 : 1.18;
  const tailG = part === 'front' ? off() : ext;
  if (!compact) {
  box(faceG, (face === 'curved' || face === 'visor') ? M.black : face === 'coach' ? paint : skirtMat, W, wsBot - 0.33, 0.08, 0, (wsBot + 0.33) / 2, zF - 0.04, { cast: true });
  box(faceG, M.black, W * 0.96, 0.18, 0.1, 0, 0.3, zF - 0.02); // 保险杠
  if (face === 'curved') { box(faceG, paint, W, 0.22, 0.1, 0, 0.5, zF - 0.01); box(faceG, paint, W * 0.5, 0.1, 0.09, 0, 0.97, zF - 0.035); }
  box(faceG, M.glass, W - 0.08, wsTop - wsBot, 0.03, 0, (wsBot + wsTop) / 2, zF - 0.02);
  box(faceG, R ? paint : M.black, W, 0.42, 0.08, 0, signY, zF - 0.04); // 线路牌底
  box(faceG, M.black, 0.08, roofY - 1.18, 0.1, hw - 0.04, (1.18 + roofY) / 2, zF - 0.04);
  box(faceG, M.black, 0.08, roofY - 1.18, 0.1, -hw + 0.04, (1.18 + roofY) / 2, zF - 0.04);
  if (face === 'flat' || face === 'retro') box(faceG, M.black, 0.05, wsTop - wsBot, 0.04, 0, (wsBot + wsTop) / 2, zF - 0.01); // 中柱
  if (face === 'visor') { box(faceG, paint, W, 0.16, 0.1, 0, 0.46, zF - 0.01); box(faceG, paint, 0.1, 0.5, 0.09, hw - 0.05, 0.8, zF - 0.035); box(faceG, paint, 0.1, 0.5, 0.09, -hw + 0.05, 0.8, zF - 0.035); }
  if (face === 'coach') { box(faceG, skirtMat, W, 0.2, 0.1, 0, 0.47, zF - 0.01); box(faceG, M.chrome, W * 0.7, 0.03, 0.04, 0, 0.6, zF + 0.012); }
  if (decks2) {
    box(faceG, paint, W, 0.2, 0.08, 0, 2.31, zF - 0.04); box(faceG, paint, W, 0.18, 0.08, 0, 2.92, zF - 0.04);
    box(faceG, M.glass, W - 0.08, roofY - 0.2 - 3.01, 0.03, 0, (3.01 + roofY - 0.2) / 2, zF - 0.02);
    box(faceG, paint, W, 0.2, 0.08, 0, roofY - 0.1, zF - 0.04, { cast: true });
  }
  // 雨刮
  for (const sx of [0.45, -0.45]) { const wp = box(faceG, M.black, 0.9, 0.03, 0.03, sx, wsBot + 0.07, zF + 0.01); wp.rotation.z = 0.35 * Math.sign(sx); }
  // 大灯
  for (const sx of [1, -1]) {
    const tl = sx > 0 ? lamps.turnL : lamps.turnR;
    if (R) {
      // 贯穿两侧的小圆灯，另有独立的中央铜框大灯。
      for (const u of [.63, .804, .978]) {
        const x = sx * u;
        cyl(faceG, R.brass, .077, .042, x, .512, zF + .022, 'z');
        (u > .9 ? tl : lamps.head).push(cyl(faceG, u > .9 ? M.ambOff : M.headOff, .055, .024, x, .512, zF + .045, 'z'));
      }
    } else if (face === 'curved') {
      lamps.head.push(box(faceG, M.headOff, 0.56, 0.07, 0.04, sx * (hw - 0.4), 0.8, zF + 0.01));
      lamps.head.push(box(faceG, M.headOff, 0.3, 0.04, 0.04, sx * (hw - 0.3), 0.7, zF + 0.01));
      tl.push(box(faceG, M.ambOff, 0.22, 0.05, 0.04, sx * (hw - 0.82), 0.8, zF + 0.01));
    } else if (face === 'visor') {
      // 贯穿式灯带（左右各半条）+ 下方方形远光
      lamps.head.push(box(faceG, M.headOff, hw - 0.14, 0.045, 0.04, sx * (hw / 2 - 0.02), 0.9, zF + 0.012));
      lamps.head.push(box(faceG, M.headOff, 0.2, 0.12, 0.04, sx * (hw - 0.34), 0.7, zF + 0.01));
      tl.push(box(faceG, M.ambOff, 0.2, 0.04, 0.04, sx * (hw - 0.34), 0.6, zF + 0.01));
    } else if (face === 'coach') {
      // 竖排双透镜大灯
      lamps.head.push(cyl(faceG, M.headOff, 0.09, 0.05, sx * (hw - 0.24), 0.78, zF + 0.01, 'z'));
      lamps.head.push(cyl(faceG, M.headOff, 0.075, 0.05, sx * (hw - 0.24), 0.57, zF + 0.01, 'z'));
      tl.push(box(faceG, M.ambOff, 0.07, 0.34, 0.04, sx * (hw - 0.44), 0.68, zF + 0.01));
    } else if (face === 'retro') {
      lamps.head.push(cyl(faceG, M.headOff, 0.11, 0.05, sx * (hw - 0.26), 0.66, zF + 0.01, 'z'));
      lamps.head.push(cyl(faceG, M.headOff, 0.11, 0.05, sx * (hw - 0.52), 0.66, zF + 0.01, 'z'));
      tl.push(box(faceG, M.ambOff, 0.16, 0.09, 0.04, sx * (hw - 0.22), 0.88, zF + 0.01));
    } else {
      lamps.head.push(box(faceG, M.headOff, 0.38, 0.14, 0.04, sx * (hw - 0.3), 0.62, zF + 0.01));
      lamps.head.push(box(faceG, M.headOff, 0.3, 0.03, 0.04, sx * (hw - 0.3), 0.73, zF + 0.01));
      tl.push(box(faceG, M.ambOff, 0.14, 0.1, 0.04, sx * (hw - 0.6), 0.62, zF + 0.01));
    }
    // 侧转向灯（侧面）
    tl.push(box(faceG, M.ambOff, 0.04, 0.08, 0.2, sx * (hw + 0.005), 0.5, zF - 0.7));
    tl.push(box(ext, M.ambOff, 0.04, 0.08, 0.2, sx * (hw + 0.005), 0.5, rAx + 0.9));
  }
  if (face === 'retro') {
    box(faceG, M.chrome, 1.0, 0.26, 0.03, 0, 0.66, zF + 0.01);
    for (let k = 0; k < 4; k++) box(faceG, M.black, 0.94, 0.025, 0.035, 0, 0.57 + k * 0.06, zF + 0.012);
    box(faceG, M.chrome, W * 0.98, 0.05, 0.04, 0, 0.42, zF + 0.01);
  } else if (!R) box(faceG, M.chrome, face === 'visor' ? 0.3 : 0.7, 0.05, 0.03, 0, face === 'curved' ? 0.62 : face === 'coach' ? 0.74 : face === 'visor' ? 0.72 : 0.95, zF + 0.01);   // logo
  // 外后视镜（伸出，羊角式）
  for (const sx of [1, -1]) {
    const arm = box(faceG, M.black, 0.04, 0.04, 0.55, sx * (hw + 0.05), mirY - 0.1, zF + 0.2);
    arm.rotation.y = sx * 0.6;
    box(faceG, M.black, 0.04, 0.5, 0.04, sx * (hw + 0.22), mirY - 0.38, zF + 0.42);
    box(faceG, M.dark, 0.22, 0.38, 0.08, sx * (hw + 0.24), mirY - 0.62, zF + 0.44);
  }

  // ---- 车尾 ----
  box(tailG, skirtMat, W, 1.6, 0.08, 0, 1.05, zR + 0.04, { cast: true });
  box(tailG, M.black, W * 0.96, 0.2, 0.1, 0, 0.32, zR + 0.02);
  box(tailG, M.glass, W - 0.4, roofY - 2.25, 0.03, 0, (2.25 + roofY - 0.42) / 2 - 0.2, zR + 0.02);
  box(tailG, paint, W, roofY - 1.85, 0.06, 0, (1.85 + roofY) / 2, zR + 0.06);
  for (const sx of [1, -1]) {
    lamps.tail.push(box(tailG, M.tailOff, 0.12, 0.42, 0.04, sx * (hw - 0.12), 0.95, zR - 0.01));
    (sx > 0 ? lamps.turnL : lamps.turnR).push(box(tailG, M.ambOff, 0.12, 0.16, 0.04, sx * (hw - 0.12), 1.26, zR - 0.01));
    lamps.reverse.push(box(tailG, M.revOff, 0.12, 0.1, 0.04, sx * (hw - 0.12), 0.66, zR - 0.01));
  }
  lamps.tail.push(box(tailG, M.tailOff, 0.6, 0.05, 0.04, 0, roofY - 0.05, zR - 0.01)); // 高位刹车
  // 充电口（左侧后部 +x） x
  box(ext, M.dark, 0.03, 0.3, 0.4, hw + 0.01, 0.95, zR + 1.2);
  box(ext, M.grey, 0.02, 0.12, 0.12, hw + 0.02, 0.95, zR + 1.2);
  // 车牌
  box(faceG, R?.plate ?? colorMat(0x1a4fd0, { roughness: 0.5 }), 0.44, 0.14, 0.02, 0, 0.5, zF + 0.01);
  box(tailG, R?.plate ?? colorMat(0x1a4fd0, { roughness: 0.5 }), 0.44, 0.14, 0.02, 0, 0.62, zR - 0.01);

  }

  // ---- 车轮 ----
  const wheels = [], steerPivots = [];
  const wheelW = T.wheelWidth ?? 0.32;
  for (const az of axles) for (const sx of [1, -1]) {
    const track = az === fAx ? T.frontTrack : T.rearTrack;
    const pivot = new THREE.Group(); pivot.position.set(sx * (track ? track / 2 : hw - 0.2), wr, az);
    if (compact) pivot.name = az === fAx ? 'frontWheel' : 'rearWheel';
    const wh = makeWheel(wr, wheelW); pivot.add(wh); ext.add(pivot);
    if (compact) {
      // 一片轮毂装饰共用一次材质合批。前后均为单胎。
      wh.remove(wh.children[2]);
      const hub = new THREE.Group(), x = sx * .128;
      const disk=(mat,r,x,y,z)=>{
        const diskGeo=geo('c6Disk',()=>new THREE.CircleGeometry(1,8));
        const o=new THREE.Mesh(diskGeo,mat);
        o.position.set(x,y,z);o.rotation.y=sx*Math.PI/2;o.scale.setScalar(r);
        hub.add(o);
      };
      const alloy = colorMat(0xd2d6d9,{metalness:.33,roughness:.38});
      cyl(hub,alloy,.231,.018,x,0,0,'x');
      cyl(hub,M.dark,.085,.028,sx*.14,0,0,'x');
      cyl(hub,alloy,.059,.034,sx*.142,0,0,'x');
      for (let j=0;j<8;j++) {
        const a=j*Math.PI/4, y=Math.cos(a), z=Math.sin(a);
        disk(M.dark,.03,sx*.139,y*.177,z*.177);
        disk(M.grey,.012,sx*.141,y*.106,z*.106);
      }
      mergeStatic(hub,new Set());
      wh.add(hub);
    }
    wheels.push(wh); if (az === fAx) steerPivots.push(pivot);
    if (!compact && az === rAx) { const w2 = makeWheel(wr, wheelW); w2.position.x = -sx * 0.34; pivot.add(w2); wheels.push(w2); } // 后双
  }

  // ---- -x 右侧车门：普通车用双扇内摆，指定门位用外移塞拉 ----
  const doors = [], guidePose = { angle: 0, guideTravel: 0 };
  doorZ.forEach((dz, i) => {
    const mode = T.doorModes?.[i] ?? 'swing-in';
    const inward = mode === 'swing-in';
    const leaves = [];
    const single = inward && T.doorLeaves?.[i] === 1;
    for (const s of (single ? [1] : [-1, 1])) {
      const pivot = new THREE.Group();
      const lw = single ? dW : dW / 2;
      // 内摆门的导向滑块要从合缝处沿门梁移动，不能把门扇铰死在门框上。
      pivot.position.set(-hw + 0.02, 0, dz + s * (inward ? dW / 2 - (1 - GUIDE_FROM_SEAM) * lw : lw / 2));
      const leaf = new THREE.Group();
      if (inward) leaf.position.z = s * (0.5 - GUIDE_FROM_SEAM) * lw;
      pivot.add(leaf);
      if (compact) compactDoor({leaf, lw, M, box, cyl, mergeStatic});
      else {
      box(leaf, M.glass, 0.03, 2.2, lw - 0.06, 0, 0.36 + 1.2, 0);
      box(leaf, R?.wood ?? paint, 0.05, R ? .74 : .22, lw - .02, 0, R ? .73 : .47, 0);
      box(leaf, M.black, 0.06, 2.42, 0.05, 0, 1.57, s * (lw / 2 - 0.025));
      box(leaf, M.black, 0.06, 2.42, 0.05, 0, 1.57, -s * (lw / 2 - 0.025));
      box(leaf, M.black, 0.06, 0.05, lw - 0.02, 0, 2.76, 0);
      box(leaf, R?.brass ?? M.pole, 0.03, 1.2, 0.03, 0.05, 1.5, 0); // 内侧扶手
      if (R) {
        for (const y of [1.10, 2.24, 2.69]) box(leaf, R.wood, .064, .046, lw - .03, 0, y, 0);
        box(leaf, R.panel, .059, .53, lw - .136, 0, .737, 0);
        for (const x of [-1,1]) box(leaf, R.brass, .063, .49, .012, 0, .737, x*(lw/2-.085));
        for (const y of [.49,.98]) box(leaf, R.brass, .063, .012, lw-.16, 0,y,0);
        mergeStatic(leaf, new Set());
      }
      }
      ext.add(pivot);
      leaves.push({ pivot, s, base: pivot.position.clone(), lw });
    }
    // 门框、台阶、门
    const dTop = compact ? 2.46 : decks2 ? 2.8 : roofY;
    if (compact) {
      box(ext,M.black,.095,.15,dW+.14,-hw+.017,2.44,dz);
      box(ext,M.dark,.127,.082,dW+.06,-hw+.026,.278,dz);
      box(int,M.floorStrip,.095,.018,dW,-hw+.117,.367,dz);
    }
    box(ext, M.black, 0.08, dTop - 0.35, 0.06, -hw + 0.01, (dTop + 0.35) / 2, dz - dW / 2 - 0.03);
    box(ext, M.black, 0.08, dTop - 0.35, 0.06, -hw + 0.01, (dTop + 0.35) / 2, dz + dW / 2 + 0.03);
    if (!compact) box(ext, M.black, 0.08, decks2 ? 0.1 : roofY - winY1 - 0.04, dW, -hw + 0.01, 2.83, dz).visible = decks2 || roofY - 2.83 > 0.05;
    box(int, M.floorStrip, 0.25, 0.04, dW, -hw + 0.2, floorY - 0.04, dz); // 台阶警示
    box(int, M.floor, 0.3, 0.12, dW, -hw + 0.18, floorY - 0.1, dz);
    if (!R) lamps.interior.push(box(int, M.ceilOff, 0.12, 0.03, dW * 0.8, -hw + 0.25, cY - 0.08, dz));
    const door = {
      side: 'right', mode, localZ: dz, localX: -hw, leaves, t: 0, mesh: leaves.map(l => l.pivot),
      open(t) { setDoor(i, t); },
    };
    doors.push(door);
  });
  function setDoor(i, t) {
    const d = doors[i]; if (!d) return;
    t = Math.min(1, Math.max(0, t)); d.t = t;
    if (d.mode === 'swing-in') {
      inwardDoorGuide(t, guidePose);
      for (const l of d.leaves) {
        l.pivot.position.z = l.base.z + l.s * l.lw * guidePose.guideTravel;
        l.pivot.rotation.y = l.s * guidePose.angle;
      }
      return;
    }
    const out = Math.min(1, t / 0.35);           // 先外摆
    const slide = Math.max(0, (t - 0.25) / 0.75); // 再沿车身滑开
    const e = slide * slide * (3 - 2 * slide);
    for (const l of d.leaves) {
      l.pivot.position.set(l.base.x - out * 0.12, l.base.y, l.base.z + l.s * e * (l.lw * 0.95));
      l.pivot.rotation.y = -l.s * out * 0.08 * (1 - e);
    }
  }

  // ---- LED 线路 ----
  // 头牌和侧牌的尺寸、文案及滚动时相完全相同，共用一张纹理，每轮只推进一次。
  const ledFront = makeLedTexture(512, 64, true), ledRear = makeLedTexture(256, 64, true);
  const ledMat = (l) => new THREE.MeshBasicMaterial({ map: l.tex, toneMapped: false });
  const fm = new THREE.Mesh(PLANE(), ledMat(ledFront)); fm.scale.set(W * (R ? .725 : .86), R ? .265 : .36, 1); fm.position.set(0, signY, zF + (R ? .038 : .005)); faceG.add(fm);
  const sm = new THREE.Mesh(PLANE(), ledMat(ledFront)); sm.scale.set(1.5, 0.22, 1); sm.rotation.y = -Math.PI / 2;
  sm.position.set(-hw - 0.035, winY1 - 0.18, doorZ[0] - dW / 2 - 1.2); ext.add(sm);
  const rm = new THREE.Mesh(PLANE(), ledMat(ledRear)); rm.scale.set(0.8, 0.22, 1); rm.rotation.y = Math.PI;
  rm.position.set(0, roofY - 0.3, zR - 0.01); tailG.add(rm);
  if (compact) {
    fm.scale.set(1.18,.163,1); fm.position.set(0,2.424,2.896); fm.rotation.x=-.084;
    sm.scale.set(1.21,.157,1); sm.position.set(-1.044,2.414,-.918);
    rm.scale.set(1.03,.168,1); rm.position.set(0,1.521,-2.967); rm.rotation.x=.084;
  }
  let routeDisplay = busTripDisplay({ lineName: livery.lineName || '城市公交', origin: livery.origin || '始发站', destination: livery.destination || '终点站' });
  let rearTurnSide = null, rearBrakeOn = false, displayOff = false;
  const rearDisplayText = () => {
    const line = String(routeDisplay.lineName || '公交').replace(/路$/, '').trim() || '公交';
    const suffix = rearTurnSide ? (rearTurnSide === 'right' ? '右转弯' : '左转弯') : rearBrakeOn ? '刹车' : (routeDisplay.destination || '终点站');
    if (routeDisplay.depotDeparture && !rearTurnSide && !rearBrakeOn) return `${routeDisplay.origin} ${line} ${suffix}`;
    return `${line} ${suffix}`;
  };
  const renderExteriorDisplay = () => {
    // 转向/制动提示只写在车尾屏；车头和侧屏始终保留线路信息，不跟着灯光闪烁。
    if (displayOff) {
      drawLed(ledFront, ''); drawLed(ledRear, '');
      return;
    }
    drawLed(ledFront, routeDisplay);
    drawLed(ledRear, { mode: 'rear', text: rearDisplayText() });
  };
  const setDisplay = (info, sub) => {
    displayOff = info?.off === true;
    if (displayOff) { renderExteriorDisplay(); return; }
    if (info && typeof info === 'object') routeDisplay = {...busTripDisplay(info),depotDeparture:!!info.depotDeparture};
    else routeDisplay = busTripDisplay({ lineName: info || '城市公交', origin: '始发站', destination: String(sub || '').replace(/^开往\s*/, '') || '终点站' });
    renderExteriorDisplay();
  };
  const setRearStatus = (side, braking = false) => {
    // 只接收信号方向/制动状态，不接收灯泡的闪烁相位，避免文字随转向灯明灭反复切换。
    const turn = side === 'left' || side === 'right' ? side : null;
    // 转向优先于制动；关屏期间仍保存最新灯态，重新上电由 setDisplay 完整刷新。
    const changed = turn !== rearTurnSide || (!turn && !!braking !== rearBrakeOn);
    rearTurnSide = turn;
    rearBrakeOn = !!braking;
    if (changed && !displayOff) drawLed(ledRear, { mode: 'rear', text: rearDisplayText() });
  };

  // ================= 内饰 =================
  // 驾驶区（+x 前）
  const drvG = part === 'rear' ? off() : int;
  const drvX = hw - 0.58, drvZ = part === 'rear' ? zF + 0.75 : zF - 1.35;
  const drvSeat = new THREE.Mesh(seatGeo(), colorMat(0x30343a, { roughness: 0.8 }));
  drvSeat.scale.set(1.15, 1.1, 1.1); drvSeat.position.set(drvX, floorY + 0.12, drvZ); drvG.add(drvSeat);
  box(drvG, M.seatFrame, 0.35, 0.5, 0.35, drvX, floorY + 0.25, drvZ);
  // 台面在屏幕下方，不再穿过屏幕中线。实际仪表面板与驾驶眼点近似垂直。
  const dashboard = new THREE.Group(); drvG.add(dashboard);
  const style = instrumentStyle(T), old = style === 'heritage';
  dashboard.userData.style = style;
  const shell = old ? colorMat(0x443933, { roughness: .84 }) : M.panel;
  // 右侧仪表台前收，给最前一扇内摆门和它的扶手留出实际扫掠空间。
  if (compact) compactConsole({dashboard, box, cyl, M, colorMat, mergeStatic});
  else if (doors[0]?.mode === 'swing-in' && part !== 'rear') {
    const cut = doors[0].leaves[0].lw + .06;
    box(dashboard, shell, W - .2 - cut, .75, .54, cut / 2, floorY + .704, zF - .36);
    box(dashboard, shell, W - .21 - cut, .055, .59, cut / 2, floorY + 1.09, zF - .36);
    const edge = zF - .085, jamb = doorZ[0] + dW / 2 + .22;
    if (edge - jamb > .02) {
      for (const [height, y] of [[.75, .704], [.055, 1.09]]) {
        box(dashboard, shell, cut, height, edge - jamb, -hw + .1 + cut / 2, floorY + y, (edge + jamb) / 2);
      }
    }
  } else {
    box(dashboard, shell, W - .2, .75, .54, 0, floorY + .704, zF - .36);
    box(dashboard, shell, W - .21, .055, .59, 0, floorY + 1.09, zF - .36);
  }
  // 保持下沿与方向盘间距，把上方视野让给路面；指针刻度比数字屏多留一点空间。
  const gaugeScale = style === 'digital' ? .85 : .88, panelTilt = .27;
  box(dashboard, M.dark, .765 * gaugeScale, .085, .205, drvX, floorY + 1.135, zF - .578);
  const screenY = floorY + 1.253 - .104 * (1 - gaugeScale) * Math.cos(panelTilt), screenZ = zF - .664;
  const housing = new THREE.Mesh(dashHousing(), M.dark);
  housing.scale.set(gaugeScale, gaugeScale, 1);
  housing.position.set(drvX, screenY - .003, screenZ + .012); housing.rotation.x = panelTilt; dashboard.add(housing);
  const instruments = busInstruments(T, !!livery.lights && part !== 'rear');
  const dashTex = new THREE.CanvasTexture(instruments.canvas); dashTex.colorSpace = THREE.SRGBColorSpace;
  const scr = new THREE.Mesh(PLANE(), new THREE.MeshBasicMaterial({ map: dashTex, toneMapped: false }));
  scr.scale.set(.72 * gaugeScale, .208 * gaugeScale, 1); scr.position.set(drvX, screenY, screenZ);
  scr.rotation.set(panelTilt, Math.PI, 0); dashboard.add(scr);
  // 右手侧的翘板开关、警示键和除霜出风口。
  const singleFront = doors[0]?.leaves.length === 1;
  const controlOffset = compact ? -.38 : singleFront ? .28 : 0;
  box(dashboard, M.dark, .39, .035, .197, drvX - .61 + controlOffset, floorY + 1.126, zF - .521);
  for (let k = 0; k < 8; k++) {
    const x = drvX - .482 - (k % 4) * .085 + controlOffset, z = zF - .479 - Math.floor(k / 4) * .083;
    box(dashboard, k === 3 ? M.bell : M.panel, .061, .028, .064, x, floorY + 1.15, z).rotation.x = -.13;
    box(dashboard, M.rim, .033, .003, .009, x, floorY + 1.163, z - .01);
  }
  for (let k = 0; k < 4; k++) box(dashboard, M.black, .30, .003, .017, drvX - .61 + controlOffset, floorY + 1.118, zF - .17 - .046 * k);
  mergeStatic(dashboard, new Set([scr]));

  // 车头沿 +z。远侧轮缘应高于靠近司机的一侧，盘面法线朝上、朝驾驶座。
  // 立柱上端与轮毂同心；自转仍绕倾斜后的局部 z 轴，正角度在司机眼中为顺时针。
  const steeringWheel = new THREE.Group(), tilt = old ? 1.19 : 1.135;
  steeringWheel.position.set(drvX, floorY + 1.038, drvZ + .423);
  const col = cyl(steeringWheel, M.dark, .043, .62, 0, -.31 * Math.sin(tilt), .31 * Math.cos(tilt));
  col.rotation.x = tilt - Math.PI / 2;
  // 转向灯/雨刮拨杆装在固定转向柱上，不跟方向盘一起转。
  for (const side of [-1, 1]) {
    cyl(steeringWheel, M.dark, .012, .266, side * .142, -.024, .075, 'x');
    cyl(steeringWheel, M.panel, .024, .084, side * .266, -.024, .075, 'x');
    cyl(steeringWheel, M.rim, .025, .006, side * .285, -.024, .075, 'x');
  }
  mergeStatic(steeringWheel, new Set());
  const swTilt = new THREE.Group(); swTilt.rotation.x = tilt; steeringWheel.add(swTilt);
  const swSpin = new THREE.Group(); swTilt.add(swSpin);
  const leather = colorMat(0x35393d, { roughness: .73, emissive: 0x111419 });
  const ring = new THREE.Mesh(geo('swRing', () => new THREE.TorusGeometry(.231, .019, 8, 36)), leather); swSpin.add(ring);
  const spoke = (a, width, m, z, len) => {
    const sp = box(swSpin, m, len, width, .016, Math.cos(a) * .126, Math.sin(a) * .126, z);
    sp.rotation.z = a;
  };
  for (const a of (old ? [0, Math.PI, -Math.PI / 2] : [.07, Math.PI - .07, -1.32, -1.82])) {
    spoke(a, old ? .028 : .043, leather, 0, .207);
    if (!old) spoke(a, .009, M.rim, -.009, .123);
  }
  if (old) cyl(swSpin, M.dark, .065, .056, 0, 0, -.012, 'z');
  else cyl(swSpin, leather, .083, .067, 0, 0, -.014, 'z').scale.z = .056;
  box(swSpin, M.rim, .046, .01, .004, 0, 0, old ? -.042 : -.049);
  const mark = new THREE.Mesh(geo('swMark', () => new THREE.TorusGeometry(.231, .020, 8, 3, .086)), old ? M.rim : M.white);
  mark.rotation.z = Math.PI / 2 - .043; swSpin.add(mark);
  mergeStatic(swSpin, new Set([ring]));
  drvG.add(steeringWheel);
  steeringWheel.userData.spin = swSpin;
  // 车内后视镜：镜面材质由 game 的低分辨率渲染目标提供
  const mirrorMat = new THREE.MeshBasicMaterial({ color: 0x0a1018, toneMapped: false });
  const mirror = new THREE.Mesh(PLANE(), mirrorMat);
  mirror.scale.set(compact ? .433 : .6, compact ? .124 : .16, 1);
  mirror.position.set(compact ? -.122 : 0, compact ? 2.124 : 2.0, zF - .38);
  mirror.rotation.set(-0.06, Math.PI, 0);
  mirror.layers.set(MIRROR_LAYER); mirror.userData.noLOD = true;   // 独立层：镜面只给玩家主相机画，镜内相机不画自己
  drvG.add(mirror);
  if (compact) box(drvG, M.black, .479, .164, .06, -.122, 2.124, zF - .33);
  else box(drvG, M.black, 0.7, 0.24, 0.06, 0, 2.0, zF - 0.33);
  // 驾驶舱隔离门/护栏
  if (compact) {
    box(drvG, M.wallIn, .87, .75, .05, drvX, .735, 1.1);
    box(drvG, M.glass, .86, .99, .026, drvX, 1.604, 1.1);
    for(const x of [.033,.89]) cyl(drvG,M.rim,.018,1.747,x,1.238,1.1);
    cyl(drvG,M.rim,.019,.873,drvX,1.114,1.1,'x');
  } else {
  box(drvG, M.wallIn, 0.04, 1.1, 0.9, drvX - 0.45, floorY + 0.55, drvZ - 0.15);
  box(drvG, M.glass, 0.03, 0.7, 0.9, drvX - 0.45, floorY + 1.45, drvZ - 0.15);
  box(drvG, M.wallIn, 0.9, 1.6, 0.04, drvX + 0.0, floorY + 0.8, drvZ - 0.62);
  cyl(drvG, M.pole, 0.022, 1.6, drvX - 0.45, floorY + 0.8 + 0.4, drvZ - 0.6);
  // 投币 + 刷卡机（前门内侧，驾驶员右手边）
  // 单扇门扫掠更深，把刷卡柱及投币箱移到门槛后侧，避开整片门扇。
  const fareZ = singleFront ? doorZ[0] - dW / 2 - .22 : drvZ + .3;
  box(drvG, M.grey, 0.32, 0.9, 0.3, drvX - 0.75, floorY + 0.45, fareZ);
  box(drvG, M.chrome, 0.28, 0.03, 0.26, drvX - 0.75, floorY + 0.91, fareZ);
  const reader = box(drvG, colorMat(0x1060c0, { roughness: 0.4 }), 0.18, 0.26, 0.08, -0.15, floorY + 1.25, fareZ + .05);
  reader.rotation.y = -0.6;
  box(drvG, new THREE.MeshBasicMaterial({ color: 0x40ff80 }), 0.12, 0.08, 0.01, -0.12, floorY + 1.3, fareZ + .1).rotation.y = -0.6;
  cyl(drvG, M.pole, 0.022, 1.3, -0.15, floorY + 0.6, fareZ + .05);
  }
  // 车内 LED 屏（前部，朝后）
  const ledIn = makeLedTexture(512, 64), modern = modernScreen(typeKey);
  const displays = [ledFront, ledRear, ledIn];
  const updateDisplays = (dt) => { for (const led of displays) updateLed(led, dt); };
  // 新一代车辆配车内 LCD；旧款车型可在 BUS_TYPES.displays 中关闭，只保留 LED 滚动条屏。
  const lcd = hasLcd ? createBusLcd({ modern, line: livery.lineName || '', color: livery.color ?? 0x1a8f4c }) : null;
  let lim = null;
  if (lcd) {
    lim = new THREE.Mesh(PLANE(), new THREE.MeshBasicMaterial({ map: lcd.tex, toneMapped: false })); lim.scale.set(0.92, 0.345, 1); lim.rotation.y = Math.PI;
    const lcdX = compact ? .222 : -.2, lcdY = compact ? 2.247 : cY - .3;
    lim.position.set(lcdX, lcdY, drvZ - .7); drvG.add(lim);
    box(drvG, M.black, 1.0, 0.42, 0.06, lcdX, lcdY, drvZ - .665);
  }
  // 仅有条屏的旧车挂到驾驶室后方，不能跟着铛铛车尾门退到最后一排身后。
  const ledZ = compact ? 1.28 : hasLcd ? (doorZ[1] ?? (rAx + 1)) - .9 : drvZ - .79;
  const ledY = compact ? 2.338 : cY - (hasLcd ? .17 : .29), ledW = modern ? 1.04 : .96;
  const lim2 = new THREE.Mesh(PLANE(), ledMat(ledIn)); lim2.scale.set(ledW, ledW / 7.5, 1); lim2.rotation.y = Math.PI;
  lim2.position.set(0, ledY, ledZ); drvG.add(lim2);
  box(drvG, M.black, ledW+.05, ledW/7.5+.045, .056, 0, ledY, ledZ+.031);

  // 座椅布局
  const seatMats = R ? [R.seat, R.seatAlt] : [colorMat(0x1f5fbf, { roughness: 0.75 }), colorMat(0x7d8792, { roughness: 0.75 })];
  const seatG = compact ? geo('c6Seat',compactSeatGeo) : seatGeo(), frameG = seatFrameGeo();
  const seatList = compact ? compactSeats() : [];
  if (!compact) {
  const pitch = 0.78;
  const blocked = (z) => doorGaps.some(([a, b]) => z > a - 0.45 && z < b + 0.35) || z > drvZ - 0.8;
  const wheelBlock = (z) => Math.abs(z - fAx) < wr + 0.25;
  for (let z = zR + 0.55; z < zF - 1.5; z += pitch) {
    const onPlat = z < platZ0;
    for (const side of [1, -1]) {
      if (side < 0 && (blocked(z) || (T.rearVestibule && onPlat))) continue;
      if (side > 0 && z > drvZ - 0.8) continue;
      if (wheelBlock(z) && side > 0) continue;
      if (decks2 && side > 0 && z > zF - 3.85 && z < zF - 1.5) continue;   // 楼梯占位
      // 复古车把原车尾座位移到两轮包之间，后门两侧和正后方均留空。
      const paired = T.rearVestibule && z > rAx + wr + .28 && z < fAx - wr - .28;
      const nCol = (side > 0 || onPlat || paired) ? 2 : 1;
      for (let c = 0; c < nCol; c++) {
        const x = side * (hw - 0.32 - c * 0.46);
        const y = (onPlat ? floorY + 0.42 : floorY) + ((Math.abs(z - rAx) < wr + 0.3) ? 0.45 : 0);
        seatList.push({ x, y, z });
      }
    }
  }
  // 最后一排加中间
  if (part !== 'front' && !T.rearVestibule) seatList.push({ x: 0, y: floorY + 0.42, z: zR + 0.55 });
  // 双层：上层 2+2 座椅（楼梯口留空）
  if (decks2) for (let z = zR + 0.7; z < zF - 1.0; z += 0.8) for (const x of [-(hw - 0.32), -(hw - 0.78), hw - 0.78, hw - 0.32]) { if (x > 0 && z > zF - 3.4 && z < zF - 1.9) continue; seatList.push({ x, y: 2.37, z, upper: true }); }
  }
  const seatInst = new THREE.InstancedMesh(seatG, M.seat, seatList.length);
  const frameInst = new THREE.InstancedMesh(frameG, R?.wood ?? M.seatFrame, seatList.length);
  const mtx = new THREE.Matrix4(), col3 = new THREE.Color();
  seatList.forEach((s, i) => {
    mtx.makeTranslation(s.x, s.y, s.z); seatInst.setMatrixAt(i, mtx); frameInst.setMatrixAt(i, mtx);
    if (compact) col3.setHex(0x407fca);
    else col3.copy(seatMats[(i % 7 === 0 || Math.abs(s.x) < 0.3) ? 1 : 0].color); seatInst.setColorAt(i, col3);
  });
  cullInstances(seatInst); cullInstances(frameInst);
  int.add(seatInst, frameInst);

  if (compact) compactCabin({int, M, box, cyl, colorMat, seatList, lamps, doors});
  else {
  // 扶手杆：顶部两条纵向横杆 + 黄色竖杆（座椅过道侧
  const railY = cY - 0.25;
  for (const sx of [0.5, -0.5]) cyl(int, R?.brass ?? M.pole, 0.018, drvZ - 0.6 - zR - 0.6, sx, railY, (zR + 0.6 + drvZ - 0.6) / 2, 'z');
  const poleZ = [];
  for (let z = zR + 1.2; z < drvZ - 0.6; z += 1.55) poleZ.push(z);
  for (const z of poleZ) for (const sx of [1, -1]) {
    const x = sx * (hw - 0.85 + (sx < 0 ? 0.4 : 0));
    if (sx < 0 && ((T.rearVestibule && z < platZ0) || doors.some(d => d.mode === 'swing-in' && Math.abs(d.localZ - z) <= dW / 2 + dW * .15 + .05))) continue;
    const onPlat = z < platZ0; const y0 = onPlat ? floorY + 0.42 : floorY;
    cyl(int, R?.brass ?? M.pole, 0.018, railY - y0, x, (railY + y0) / 2, z);
    // 下车铃按
    if (!R && (sx < 0 || z < platZ0)) box(int, M.bell, 0.05, 0.08, 0.05, x + (sx > 0 ? -0.03 : 0.03), y0 + 1.25, z);
  }
  // 门区竖杆与下车铃
  for (const d of doors) for (const s of [-1, 1]) {
    const z = d.localZ + s * (dW / 2 + (d.mode === 'swing-in' ? .23 : .10));
    cyl(int, R?.brass ?? M.pole, 0.02, cY - floorY, -hw + 0.35, (cY + floorY) / 2, z);
    if (!R) box(int, M.bell, 0.06, 0.1, 0.05, -hw + 0.38, floorY + 1.3, z);
  }
  if (R) g.userData.stopBell = buildStopBell({int, R, M, mat, geo, box, cyl, mergeStatic, hw, zR, rear:doorZ.at(-1)});
  // 拉环（实例化
  const strapG = geo('strap', () => mergeGeometries([boxGeo(0.03, 0.22, 0.012, 0, -0.11, 0), new THREE.TorusGeometry(0.06, 0.012, 5, 12).translate(0, -0.27, 0)]));
  const strapPos = [];
  for (const sx of [1, -1]) for (let z = zR + 1.5; z < drvZ - 0.9; z += 0.42) strapPos.push([sx * 0.5, railY, z]);
  const strapInst = new THREE.InstancedMesh(strapG, R?.leather ?? M.strap, strapPos.length);
  strapPos.forEach((p, i) => { mtx.makeTranslation(p[0], p[1], p[2]); strapInst.setMatrixAt(i, mtx); });
  cullInstances(strapInst);
  int.add(strapInst);
  // 顶灯（两条灯带）
  if (R) buildHeritageCoach({ ext, int, R, M, paint, geo, mat, box, cyl, lamps, doorGaps, wheelGaps, seatList, subtract,
    roofY, winY0, winY1, wsTop, wsBot, signY, zF, zR, zs, ze, hw, W, L, cY, railY, drvZ, lim2, mergeStatic });
  else for (const sx of [1, -1]) lamps.interior.push(box(int, M.ceilOff, 0.14, 0.03, L - 2.5, sx * (hw - 0.45), cY - 0.08, -0.4));
  }
  // 每节车厢只有坐姿、站姿两个实例批次；载客量只改可见实例数，不移动已经显示的乘客。
  const standSpots = [];
  const addStandSpot = (x, z) => {
    if (T.rearVestibule && z < platZ0) return; // 禁止站客堵住后门或遮住下车铃
    if (decks2 && x > 0 && z > zF - 3.65 && z < zF - 1.65) return; // 避开楼梯
    standSpots.push({ x, y: z < platZ0 ? floorY + 0.42 : floorY, z });
  };
  if (compact) {
    for (const z of [-1.5,-.94,-.38]) {
      addStandSpot(-.21,z); addStandSpot(.21,z+.18);
    }
  } else for (let z = zR + 1.4; z < drvZ - 1.0; z += 0.68) {
    addStandSpot(-0.18, z); addStandSpot(0.22, z + 0.32);
  }
  const paxBatch = (seated, spots, salt) => {
    const capacity = Math.max(1, spots.length) + (seated ? 0 : 24);
    const mesh = new THREE.InstancedMesh(busPassengerGeo(seated), busPassengerMaterial(), capacity);
    mesh.name = seated ? 'busPaxSit' : 'busPaxStand';
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
    mesh.userData.noLOD = true;
    cullInstances(mesh);
    int.add(mesh);
    let lastSeed;
    const show = (n, seed) => {
      if (n > 0 && seed !== lastSeed) {
        prepareBusPassengers(mesh, spots, seated, seed ^ salt, cY - 0.06);
        lastSeed = seed;
      }
      mesh.count = n;
    };
    show.mesh = mesh;
    return show;
  };
  const showSeated = paxBatch(true, seatList, 0x18e19c1b);
  const showStanding = paxBatch(false, standSpots, 0x64aa9844);
  const motion = cabinMotion(showSeated.mesh, showStanding.mesh, seatList.length, hw, zF, platZ0, doors[0]?.localZ ?? zF - 1.2);
  const setPassengers = (count = 0, seed = 17, bus, doorZ) => {
    const n = Math.max(0, Math.round(count || 0)), key = seed | 0;
    motion.before();
    showSeated(Math.min(n, seatList.length), key);
    showStanding(Math.min(Math.max(0, n - seatList.length), standSpots.length), key);
    motion(n, key, bus, doorZ);
  };
  // 内部点光源（夜间车内亮）
  // 第 11 轮：实时灯源只给玩家开的车（livery.lights）。three.js 里场景中“灯的数量”一变，所有材质的着色器都要重新编译；
  // 以前每辆 AI 公交都带一盏点光源 + 一盏聚光灯（亮度 0 也算），车一进入细节距离灯数就变 → 全场景重编译 → 卡一下，
  // 而且每多一辆近处的公交，所有像素都要多算两盏灯。灯也不再挂在会被隐藏的内饰 / 车头组里（切视角时同样会触发重编译）。
  const realLights = !!livery.lights && part !== 'rear';
  const inLight = realLights ? new THREE.PointLight(R ? 0xffddad : 0xeaf4ff, 0, 9, 1.6) : { intensity: 0, position: new THREE.Vector3(), isStub: true };
  inLight.position.set(0, cY - 0.4, 0); if (realLights) g.add(inLight);
  // 车头大灯：聚光灯 + 镜面光晕 + 地面光斑（关闭时全部隐藏）
  const headLight = realLights ? new THREE.SpotLight(0xfff4e0, 0, 90, 0.62, 0.6, 1.1) : { intensity: 0, position: new THREE.Vector3(), target: { position: new THREE.Vector3() }, isStub: true };
  headLight.position.set(0, 0.85, zF - 0.1); headLight.target.position.set(0, 0, zF + 26);
  if (realLights) g.add(headLight, headLight.target);
  const glowMat = new THREE.MeshBasicMaterial({ map: glowTextureShared(), color: 0xfff6dc, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const poolMat = new THREE.MeshBasicMaterial({ map: glowTextureShared(), color: 0xffedc0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  glowMat.visible=poolMat.visible=false;
  const headGlow = new THREE.Group();
  for (const sx of [1, -1]) {
    const gm = new THREE.Mesh(PLANE(), glowMat); gm.userData.noLOD = true;
    gm.scale.set(compact ? .58 : 1, compact ? .31 : .55, 1);
    gm.position.set(sx * (hw - .3), compact ? .758 : .62, zF + .05);
    headGlow.add(gm);
  }
  const pool = new THREE.Mesh(PLANE(), poolMat); pool.userData.noLOD = true;
  pool.rotation.x = -Math.PI / 2; pool.scale.set(7.5, 16, 1); pool.position.set(0, 0.04, zF + 9);
  headGlow.add(pool);
  faceG.add(headGlow);
  // 倒车白光地面光斑（不增加实时灯源，给倒车影像照明）
  const revPoolMat = new THREE.MeshBasicMaterial({ map: glowTextureShared(), color: 0xdfeaff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  revPoolMat.visible=false;
  const revPool = new THREE.Mesh(PLANE(), revPoolMat); revPool.userData.noLOD = true;
  revPool.rotation.x = -Math.PI / 2; revPool.scale.set(5.5, 10, 1); revPool.position.set(0, 0.04, zR - 6);
  tailG.add(revPool);

  // ================= 接口 =================
  const lc = makeLightController(lamps);
  let setCabinFill;
  let blinkPhase = 0;
  const ud = g.userData;
  Object.assign(ud, {
    type: T, typeKey, doors, exterior: ext, interior: int, steeringWheel, dashboard, dashScreen: scr,
    driverEye: new THREE.Vector3(drvX, floorY + (compact ? 1.55 : 1.5), drvZ - (compact ? .247 : .2)),
    doorLocal: doors.map(d => new THREE.Vector3(-hw - 0.3, 0, d.localZ)), mirror, mirrorMat,
    seats: seatList, length: L, width: W, height: H, lamps, headLight, interiorLight: inLight,
    setDoor,
    getDoor: (i) => doors[i]?.t ?? 0,
    setWheels(steerAngle = 0, rollDist = 0) {
      // steerAngle: 正=右转；右侧为 -x，绕 y 轴负向旋转使车头朝 -x
      for (const p of steerPivots) {
        // 转弯中心在后轴延长线上，内轮转角更大。
        p.rotation.y = compact ? -Math.atan2(T.wheelbase * Math.tan(steerAngle),
          T.wheelbase + p.position.x * Math.tan(steerAngle)) : -steerAngle;
      }
      const a = rollDist / wr;
      for (const w of wheels) w.rotation.x = a;
      swSpin.rotation.z = steerAngle * 14; // 方向盘（总传动比 14）显示；正=右
    },
    setSteeringWheel(rad) { swSpin.rotation.z = rad; },
    setLights(o) {
      const blinking = lc.setLights(o);
      if (o && 'interior' in o) {
        inLight.intensity = o.interior ? 4 : 0;
        setCabinFill?.(o.interior);
      }
      const nightGlow = o && o.glow != null ? o.glow : 1;
      const on = !!lc.state.head;
      headLight.intensity = on && o && o.spot !== false ? (lc.state.headBeam ? 2600 : 1000) : 0;
      glowMat.opacity = on ? 0.6 * nightGlow : 0;
      poolMat.opacity = on ? 0.3 * nightGlow : 0;
      revPoolMat.opacity = lc.state.reverse ? 0.5 : 0;
      // These three specific additive sheets cast no shadow and write neither
      // depth nor stencil. SrcAlpha*source+dest is exactly dest at alpha=0.
      // Preserve geometry, sorting and every nonzero luminosity.
      glowMat.visible=glowMat.opacity!==0;poolMat.visible=poolMat.opacity!==0;revPoolMat.visible=revPoolMat.opacity!==0;
      return blinking;
    },
    updateLights() { return lc.update(); },
    setDisplay(info, sub) { setDisplay(info, sub); },
    setDriver: () => {}, setFleetId: () => {},
    setRearStatus,
    updateDisplays,
    lcd, lcdMesh: lim, setPoles, setPolePoses, setPassengers, poleConfig: poles ? { length: poleLen, baseY: poleBaseY, baseZ: 0.8, baseHalf: 0.3 } : null, hasPoles: !!poles, part,
    setInnerDisplay(text) { drawLed(ledIn, text); },
    cabinLed: ledIn,
    updateCabin(info, dt, near = true) {
      updateCabinLed(ledIn, info, dt, modern, !!R);
      if (lcd) { lcd.set(info); lcd.update(dt, true, near); }
    },
    // 仪表内容（取整后）不变时不重绘、不重新上传纹理
    updateDash(d) { if (instruments.update(d)) dashTex.needsUpdate = true; },
    setInteriorVisible(v) { int.visible = v; },
  });
  setDisplay(routeDisplay);
  drawLed(ledIn, livery.lineName ? livery.lineName + ' 欢迎乘车' : '欢迎乘车');
  lcd?.drawIdle();
  lc.update();
  // 正常启动在生成城市时并行预载；如果离线字体比首帧慢，按当前
  // 内容补绘一次，不重置报站页、滚动位置或车辆的空驶状态。
  if (!busDisplayFontsSettled() && typeof document !== 'undefined' && document.fonts?.load) {
    prepareBusDisplayFonts().then(() => {
      for (const led of displays) if (led._cfg) {
        led._measure = null; renderLed(led); led.tex.needsUpdate = true;
      }
      lcd?.redrawFonts();
    });
  }
  g.traverse(o => { if (o.isMesh && o.parent && ext === o.parent) o.receiveShadow = false; });
  const signsAndLights=Object.values(lamps).flat().concat([fm,sm,rm,scr,lim,lim2]);
  const skip=new Set([...signsAndLights,mirror]);
  mergeStatic(ext,skip); mergeStatic(int,skip);
  for(const m of signsAndLights)if(m)fixedLocalMatrix(m);
  for(const m of int.children)if(m.isInstancedMesh)fixedLocalMatrix(m);
  // 远处保留整车造型，铜线与花徽在该距离已不到一个像素，不烘进每辆 AI 的远景网格。
  if (R) for(const m of ext.children) if (m.material===R.brass || m.material===R.bronze) m.userData.noLOD=true;
  setCabinFill = bindCabinFill(int);
  const lodKey = lodKeyOf(T, part, scheme);
  const lodRoot = compact && !LOD_BASE.has(lodKey)
    ? compactFar({ M, box, cyl, paint, colorMat, T, axles }) : ext;
  ud.setFar = attachFarLOD(g, [lodRoot], { key: lodKey, paint }); // 远处只画外壳烘焙网格（无内饰/点光源）
  // 换涂装：回收池里的车拿给另一条线路用时，只换车身漆材质和外壳顶点色，不重建模型
  const paintMeshes = []; g.traverse(o => { if (o.isMesh && o.material === paint) paintMeshes.push(o); });
  let curPaint = paint; const lodMesh = ud.setFar.lod;
  // Middle distance: use the baked body, retaining the live signs and
  // lights. Their original transform is local to ext (identity). Offset
  // these faces by 6 mm while overlaid on the baked parts to avoid z-fighting.
  let mid=false, live;
  ud.setRoadDetail = level => {
    const active=level===1;
    if(active!==mid){
      if(!live)live=[fm,sm,rm,...lamps.tail,...lamps.head,...lamps.turnL,...lamps.turnR,...lamps.reverse]
        .filter(o=>o.parent===ext).map(o=>[o,o.position.clone()]);
      for(const [o,p] of live){
        (active?g:ext).add(o);
        o.position.copy(p);
        if(active){
          if(o===sm)o.position.x-=.006;
          else if(compact && (o===fm || o===rm))o.position.z=Math.sign(p.z)*2.989;
          else o.position.z+=Math.sign(p.z)*.006;
        }
        o.updateMatrix();
      }
      mid=active;
    }
    ud.setFar(level!==0);
    lodMesh.castShadow=active;
  };
  const stickers = wrapLayer(ext, { key:lodKey, compact, part, hw, roofY, decks2, zR, zF, rAx, fAx, sides:wrapSides });
  ud.wrapId = wrapForBus(T, livery.wrapId).id;
  stickers(ud.wrapId);
  ud.setLivery = (color, id) => {
    // 即使底漆相同，贴花也要跟着变，避免车辆回池后串广告。
    const next = wrapForBus(T, id).id;
    if (ud.wrapId !== next) { stickers(next); ud.wrapId = next; }
    const np = colorMat(bodyPaint(T, color, id)); if (np === curPaint) return;
    for (const m of paintMeshes) m.material = np; curPaint = np;
    lodMesh.geometry = liveryLodGeo(LOD_BASE.get(lodKey), np.color);
  };
  // 增开的是司机本人，不占乘客配额、不占玩家的第一人称驾驶位。
  if (part !== 'rear') {
    const driver = new THREE.InstancedMesh(busPassengerGeo(true), busPassengerMaterial(), 1);
    cullInstances(driver);
    driver.count = 0; driver.name = 'busDriver'; driver.frustumCulled = false;
    driver.setMatrixAt(0, new THREE.Matrix4().makeTranslation(drvX, floorY + .19, drvZ + .07));
    driver.setColorAt(0, new THREE.Color(0x345f83));
    int.add(driver);
    ud.setDriver = (present) => { driver.count = present ? 1 : 0; ud.driverOnboard = !!present; };
  }
  // 字牌所有面复用一张窄图，只在车辆回收改自编号时上传，不按画面帧重绘。
  let plate=null, plateCtx=null, plateTex=null;
  ud.setFleetId = (value) => {
    const id = String(value ?? '').trim().slice(0, 12);
    if (id === ud.fleetId) return; ud.fleetId = id;
    if (!id && !plate) return;
    if (!plate) {
      const c=document.createElement('canvas'); c.width=192; c.height=56; plateCtx=c.getContext('2d');
      plateTex = new THREE.CanvasTexture(c); plateTex.colorSpace = THREE.SRGBColorSpace;
      const material = new THREE.MeshBasicMaterial({map:plateTex, transparent:true, alphaTest:.1, toneMapped:false, polygonOffset:true, polygonOffsetFactor:-2});
      plate = new THREE.Group(); plate.name = 'busFleetId';
      const label=(x,y,z,h,w) => {const m=new THREE.Mesh(PLANE(),material);m.scale.set(w,.20,1);m.position.set(x,y,z);m.rotation.y=h;plate.add(m);};
      if (compact) {
        label(0,.416,2.991,0,.405);
        label(0,.416,-2.991,Math.PI,.405);
        for(const m of plate.children) m.scale.y=.119;
      } else {
      if (part !== 'rear') label(-(hw-.45), .73, zF+.13, 0, .67);
      if (part !== 'front') label(hw-.49, 1.51, zR-.10, Math.PI, .73);
      label(hw+.051,.91, zF-.91, Math.PI/2, .71);
      // 右侧前门不可贴编号：放在门后留白而非压到动门上。
      label(-hw-.051,.89, Math.min(zF-2.1, (doorZ[0] ?? zF-1)-dW/2-.52), -Math.PI/2, .71);
      }
      ext.add(plate);
    }
    plate.visible = !!id; if (!id) return;
    plateCtx.clearRect(0,0,192,56); plateCtx.fillStyle='rgba(242,248,245,0.9)'; plateCtx.fillRect(3,4,186,48);
    plateCtx.fillStyle='#152633'; plateCtx.font='800 39px ' + FONT_NUM;
    plateCtx.textAlign='center'; plateCtx.textBaseline='middle'; plateCtx.fillText(id,96,30,175);
    plateTex.needsUpdate=true;
  };
  if (livery.fleetId != null) ud.setFleetId(livery.fleetId);
  if (livery.driver) ud.setDriver(true);
  if (livery.displayOff) setDisplay({off:true});
  addBlob(g, W, L);
  return g;
}

/** 18 米铰接车：前节（带驾驶区）+ 铰接盘 + 折棚 + 后节。整车原点在全长的中点；setArticulation(a) 让后节绕铰接盘转 a 弧度 */
function buildArticBus(T, livery = {}) {
  const A = T.artic, L = T.length, W = T.width, H = T.height;
  const Tf = { ...T, key: T.key + 'f', length: A.front, doors: 2, artic: null };
  const Tr = { ...T, key: T.key + 'r', length: A.rear, doors: 1, doorModes: T.doorModes?.slice(2), doorAt: [0.55], rearOverhang: A.rearOverhang, artic: null };
  const zFc = L / 2 - A.front / 2, zJ = L / 2 - A.front - A.gap / 2, zRc = -(A.gap / 2 + A.rear / 2);
  const g = new THREE.Group(); g.name = 'bus_' + T.key;
  const f = buildBusUnit(Tf, Tf.key, livery, 'front'); f.position.z = zFc; g.add(f);
  const pivot = new THREE.Group(); pivot.position.set(0, 0, zJ); g.add(pivot);
  const r = buildBusUnit(Tr, Tr.key, livery, 'rear'); r.position.z = zRc; pivot.add(r);
  // 折棚：一圈圈的框，转弯时整体转一半角度
  const bel = new THREE.Group(); bel.position.set(0, 0, zJ); g.add(bel);
  const ribs = [], n = 7, y0 = 0.3, y1 = H - 0.3, span = A.gap + 0.24;
  for (let k = 0; k < n; k++) {
    const z = -span / 2 + span * k / (n - 1), d = (k % 2 ? 0.06 : 0);
    ribs.push(boxGeo(0.07, y1 - y0, 0.11, W / 2 - 0.06 - d, (y0 + y1) / 2, z), boxGeo(0.07, y1 - y0, 0.11, -W / 2 + 0.06 + d, (y0 + y1) / 2, z),
      boxGeo(W - 0.1 - d * 2, 0.07, 0.11, 0, y1 - d, z), boxGeo(W - 0.1, 0.07, 0.11, 0, y0, z));
  }
  const belMesh = new THREE.Mesh(mergeGeometries(ribs), M.dark); belMesh.castShadow = true; bel.add(belMesh);
  // 铰接盘（车内地板上的圆盘）
  const disc = new THREE.Mesh(CYL(), M.floorStrip); disc.scale.set(W / 2 - 0.16, 0.04, W / 2 - 0.16); disc.position.set(0, 0.4, zJ); g.add(disc);
  const fu = f.userData, ru = r.userData, nf = fu.doors.length;
  const zR0 = zJ + zRc;                                  // 后节中心（直线状态）
  const V3 = (v, dz) => new THREE.Vector3(v.x, v.y, v.z + dz);
  let art = 0;
  Object.assign(g.userData, {
    type: T, typeKey: T.key, doors: [...fu.doors, ...ru.doors], exterior: fu.exterior, interior: fu.interior,
    steeringWheel: fu.steeringWheel, dashboard: fu.dashboard, dashScreen: fu.dashScreen,
    driverEye: V3(fu.driverEye, zFc),
    doorLocal: [...fu.doorLocal.map(v => V3(v, zFc)), ...ru.doorLocal.map(v => V3(v, zR0))],
    mirror: fu.mirror, mirrorMat: fu.mirrorMat,
    seats: [...fu.seats.map(q => ({ ...q, z: q.z + zFc })), ...ru.seats.map(q => ({ ...q, z: q.z + zR0 }))],
    length: L, width: W, height: H, lamps: fu.lamps, headLight: fu.headLight, interiorLight: fu.interiorLight,
    setDoor(i, t) { if (i < nf) fu.setDoor(i, t); else ru.setDoor(i - nf, t); },
    getDoor: (i) => (i < nf ? fu.getDoor(i) : ru.getDoor(i - nf)),
    setWheels(steer = 0, roll = 0) { fu.setWheels(steer, roll); ru.setWheels(0, roll); },
    setSteeringWheel: fu.setSteeringWheel,
    setLights(o) {
      const b = fu.setLights(o); ru.setLights({ ...o, spot: false });
      if (o && 'interior' in o) disc.material=o.interior?cabinFillMaterial(M.floorStrip,.35):M.floorStrip;
      return b;
    },
    updateLights(frontFirst=false) {
      if(!frontFirst){ru.updateLights();return fu.updateLights();}
      const blink=fu.updateLights();ru.updateLights();return blink;
    },
    setDisplay(info, sub) { fu.setDisplay(info, sub); ru.setDisplay(info, sub); },
    setRearStatus(side, braking) { fu.setRearStatus(side, braking); ru.setRearStatus(side, braking); },
    updateDisplays(dt) { fu.updateDisplays(dt); ru.updateDisplays(dt); },
    setInnerDisplay: fu.setInnerDisplay, updateCabin: fu.updateCabin, cabinLed: fu.cabinLed, updateDash: fu.updateDash,
    setDriver: fu.setDriver,
    setFleetId(id) { fu.setFleetId(id); ru.setFleetId(id); g.userData.fleetId=fu.fleetId; },
    setInteriorVisible(v) { fu.setInteriorVisible(v); ru.setInteriorVisible(v); },
    setRoadDetail(level){fu.setRoadDetail(level);ru.setRoadDetail(level);disc.visible=level===0;},
    setFar(far) { fu.setFar(far); ru.setFar(far); disc.visible = !far; },
    wrapId: fu.wrapId,
    setLivery(c, id) { fu.setLivery(c, id); ru.setLivery(c, id); g.userData.wrapId = fu.wrapId; },
    lcd: fu.lcd, lcdMesh: fu.lcdMesh, setPoles() {}, setPolePoses() {}, setPassengers(n = 0, seed = 17, bus) { const f = Math.ceil(n * 0.58); fu.setPassengers && fu.setPassengers(f, seed, bus); ru.setPassengers && ru.setPassengers(Math.max(0, n - f), seed + 31, bus, fu.doorLocal[0].z + zFc - zR0); }, poleConfig: null, hasPoles: false,
    artic: A, jointZ: zJ,
    /** 后节相对前节的夹角（弧度，正 = 车尾甩向 +x） */
    setArticulation(a) { a = Math.max(-0.95, Math.min(0.95, a)); if (Math.abs(a - art) < 1e-4) return; art = a; pivot.rotation.y = a; bel.rotation.y = a / 2; },
  });
  if (livery.fleetId != null) g.userData.fleetId = String(livery.fleetId);
  return g;
}

// ================= 社会车辆（低面数 ================
const CAR_COLORS = [0xf5f5f5, 0x111111, 0x8a8f96, 0xc0c4c8, 0x1d3f7a, 0x8b1a1a, 0x2a5b3a, 0x6b4a2a, 0xd8d0b8, 0x3a3f46];
const CAR_DIM = {
  sedan: { L: 4.7, W: 1.82, H: 1.45, cab: [0.48, 0.3, 0.75], ride: 0.32, wr: 0.32 },
  taxi: { L: 4.6, W: 1.8, H: 1.48, cab: [0.48, 0.3, 0.75], ride: 0.32, wr: 0.32 },
  suv: { L: 4.75, W: 1.9, H: 1.72, cab: [0.58, 0.2, 0.86], ride: 0.42, wr: 0.36 },
  mpv: { L: 5.0, W: 1.9, H: 1.85, cab: [0.72, 0.12, 0.92], ride: 0.38, wr: 0.34 },
  van: { L: 5.3, W: 2.0, H: 2.3, cab: [0.82, 0.05, 0.95], ride: 0.4, wr: 0.36 },
  truck: { L: 7.2, W: 2.3, H: 3.0, ride: 0.5, wr: 0.46 },
  // 修复轮 3（S30）：皮卡（双排座 + 敞开货斗）、小型客车（7 米考斯特式）
  pickup: { L: 5.35, W: 1.9, H: 1.8, ride: 0.44, wr: 0.37 },
  minibus: { L: 7.0, W: 2.1, H: 2.7, ride: 0.42, wr: 0.4 },
};
let _rnd = 12345;
const rand = () => { _rnd = (_rnd * 16807) % 2147483647; return _rnd / 2147483647; };

export function createCarMesh(kind = 'sedan', color) {
  const d = CAR_DIM[kind] || CAR_DIM.sedan;
  const g = new THREE.Group(); g.name = 'car_' + kind;
  const lamps = newLamps();
  const col = color ?? (kind === 'taxi' ? 0x1f8a4f : kind === 'minibus' ? (rand() < 0.7 ? 0xf0f0ec : 0xd9d2c0) : CAR_COLORS[Math.floor(rand() * CAR_COLORS.length)]);
  const paint = colorMat(col);
  const { L, W, H, ride, wr } = d; const hw = W / 2, zF = L / 2, zR = -L / 2;
  if (kind === 'truck') {
    const cabL = 1.9;
    box(g, paint, W, H * 0.78, cabL, 0, ride + H * 0.39, zF - cabL / 2, { cast: true });
    box(g, M.glassCar, W - 0.1, 0.7, 0.04, 0, ride + H * 0.58, zF + 0.005);
    box(g, colorMat(rand() < 0.5 ? 0x2c5ea8 : 0xd8d8d8), W + 0.05, H - ride - 0.1, L - cabL - 0.2, 0, ride + 0.05 + (H - ride - 0.1) / 2 + 0.05, zR + (L - cabL - 0.2) / 2, { cast: true });
    box(g, M.dark, W - 0.3, 0.3, L - 0.4, 0, ride, 0);
  } else if (kind === 'pickup') {
    // 修复轮 3（S30）：皮卡 —— 前半是双排驾驶室，后半是敞开的货斗（三面栏板）
    const bodyH = (H - ride) * 0.5, cabLen = L * 0.42, bedLen = L * 0.36, cabZ = zF - L * 0.2 - cabLen / 2, cabH = H - ride - bodyH;
    box(g, paint, W, bodyH, L - bedLen, 0, ride + bodyH / 2, zR + bedLen + (L - bedLen) / 2, { cast: true });
    box(g, paint, W * 0.92, cabH * 0.12, cabLen * 0.92, 0, H - cabH * 0.06, cabZ, { cast: true });
    box(g, M.glassCar, W * 0.9, cabH * 0.88, cabLen, 0, ride + bodyH + cabH * 0.44, cabZ);
    box(g, M.dark, W - 0.12, 0.08, bedLen, 0, ride + 0.2, zR + bedLen / 2);                         // 货斗底板
    for (const sx of [1, -1]) box(g, paint, 0.06, bodyH, bedLen, sx * (hw - 0.03), ride + bodyH / 2, zR + bedLen / 2, { cast: true });
    box(g, paint, W, bodyH, 0.06, 0, ride + bodyH / 2, zR + 0.03, { cast: true });                   // 后栏板
    box(g, M.dark, W + 0.02, 0.1, L * 0.98, 0, ride + 0.08, 0);
  } else if (kind === 'minibus') {
    // 修复轮 3（S30）：小型客车 —— 方盒车身，一圈车窗带，白色为主
    const bodyH = H - ride;
    box(g, paint, W, bodyH, L, 0, ride + bodyH / 2, 0, { cast: true });
    box(g, M.glassCar, W + 0.02, bodyH * 0.3, L * 0.84, 0, ride + bodyH * 0.66, -L * 0.03);
    box(g, M.glassCar, W - 0.16, bodyH * 0.36, 0.04, 0, ride + bodyH * 0.64, zF + 0.005);
    box(g, colorMat(0x2c6fb8), W + 0.015, 0.14, L * 0.96, 0, ride + bodyH * 0.36, 0);
    box(g, M.dark, W + 0.02, 0.1, L * 0.98, 0, ride + 0.08, 0);
  } else {
    const bodyH = (H - ride) * 0.52;
    box(g, paint, W, bodyH, L, 0, ride + bodyH / 2, 0, { cast: true });
    const [cl, cOff, cTop] = d.cab; // 车舱长度比例、前移、顶宽比
    const cabLen = L * cl, cabH = H - ride - bodyH;
    const cz = -L * 0.06 + L * cOff * 0.4 - (kind === 'sedan' || kind === 'taxi' ? 0.1 : 0);
    box(g, paint, W * 0.92, cabH * 0.12, cabLen * 0.9, 0, H - cabH * 0.06, cz, { cast: true });
    box(g, M.glassCar, W * 0.9, cabH * 0.88, cabLen, 0, ride + bodyH + cabH * 0.44, cz);
    box(g, M.dark, W + 0.02, 0.1, L * 0.98, 0, ride + 0.08, 0);
    if (kind === 'taxi') {
      box(g, colorMat(0xf2c200), W + 0.005, bodyH * 0.5, L * 0.7, 0, ride + bodyH * 0.5, 0);
      box(g, new THREE.MeshBasicMaterial({ color: 0xffffff }), 0.4, 0.12, 0.18, 0, H + 0.06, cz);
    }
  }
  for (const sx of [1, -1]) {
    lamps.head.push(box(g, M.headOff, 0.3, 0.1, 0.03, sx * (hw - 0.25), ride + 0.45, zF + 0.01));
    lamps.tail.push(box(g, M.tailOff, 0.28, 0.1, 0.03, sx * (hw - 0.22), ride + (kind === 'truck' ? 0.3 : 0.5), zR - 0.01));
    (sx > 0 ? lamps.turnL : lamps.turnR).push(box(g, M.ambOff, 0.1, 0.08, 0.03, sx * (hw - 0.06), ride + 0.45, zF + 0.01));
    (sx > 0 ? lamps.turnL : lamps.turnR).push(box(g, M.ambOff, 0.1, 0.08, 0.03, sx * (hw - 0.06), ride + (kind === 'truck' ? 0.3 : 0.5), zR - 0.01));
  }
  const wg = geo('carWheel' + wr, () => { const c = new THREE.CylinderGeometry(wr, wr, 0.24, 10); c.rotateZ(Math.PI / 2); return c; });
  const wheels = [];
  const ax = kind === 'truck' ? [zF - 1.2, zR + 1.4] : kind === 'minibus' ? [zF - 1.25, zR + 1.75] : [zF - L * 0.19, zR + L * 0.2];
  for (const z of ax) for (const sx of [1, -1]) {
    const w = new THREE.Mesh(wg, M.tire); w.position.set(sx * (hw - 0.14), wr, z); g.add(w); wheels.push(w);
  }
  const lc = makeLightController(lamps);
  Object.assign(g.userData, {
    kind, length: L, width: W, height: H, lamps,
    setLights: (o) => lc.setLights(o), updateLights: () => lc.update(),
    setWheels(steer = 0, roll = 0) {
      // 先绕竖轴打方向，再绕轮轴滚动；后轮不随前轮一起转向。
      for (let i = 0; i < wheels.length; i++) wheels[i].rotation.set(roll / wr, i < 2 ? -steer : 0, 0, 'YXZ');
    },
  });
  lc.update();
  g.userData.setFar = attachFarLOD(g);
  addBlob(g, d.W, d.L);
  // Only wheels receive local transform updates in the road car model.
  // Lights change materials, and the complete vehicle moves via its root.
  for(const o of g.children)if(o.isMesh&&!wheels.includes(o))fixedLocalMatrix(o);
  return g;
}

// ================= 自行车/电动车 电动车（含骑手）=================
export function createBikeMesh(kind = 'bicycle') {
  const g = new THREE.Group(); g.name = kind;
  const moto = kind === 'moto';   // 修复轮 3（S30）：摩托车 —— 走机动车道，外形在电动车的基础上加大（粗轮胎、油箱、排气管）
  const eb = kind === 'ebike' || moto;
  const r = moto ? 0.3 : eb ? 0.24 : 0.34;
  const wg = geo('bikeWheel' + r, () => {
    const tube=moto?.069:eb?.051:.024;
    const t=new THREE.TorusGeometry(r-tube,tube,5,eb?14:18);
    t.rotateY(Math.PI/2);
    if(eb)return t;
    // Five double-sided strips span the rim. A shared indexed wheel turns the
    // spokes with the tyre, without a material group or wireframe overlay.
    const P=Array.from(t.attributes.position.array),N=Array.from(t.attributes.normal.array);
    const C=[],I=Array.from(t.index.array);
    const ink=bikeColor(0x1f242a),wire=bikeColor(0x839199);
    for(let j=0;j<P.length;j+=3)C.push(...ink);
    for(let j=0;j<5;j++){
      const theta=j*Math.PI/5,s=Math.sin(theta),c=Math.cos(theta);
      for(const side of [-1,1]){
        const n=P.length/3;
        for(const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
          const len=(r-tube)*a,w=.0038*b*side;
          P.push(0,c*len-s*w,s*len+c*w);N.push(side,0,0);C.push(...wire);
        }
        I.push(n,n+1,n+2,n,n+2,n+3);
      }
    }
    t.setIndex(I);t.deleteAttribute('uv');
    for(const [k,a] of [['position',P],['normal',N],['color',C]])t.setAttribute(k,new THREE.Float32BufferAttribute(a,3));
    return t;
  });
  const wz = moto ? 0.7 : 0.55;
  const wheelMat=eb?M.tire:LOD_MAT();
  const fw = new THREE.Mesh(wg, wheelMat); fw.position.set(0, r, wz); g.add(fw);
  const bw = new THREE.Mesh(wg, wheelMat); bw.position.set(0, r, -wz); g.add(bw);
  if(!eb)fw.userData.bakeColors=bw.userData.bakeColors=true;
  // A subpixel spoke flickers at 40 m. Bake the distant rolling silhouette
  // with a smaller ring and the same outside radius, keeping steering close up.
  const rim=geo('cycleFar'+r,()=>{
    const d=moto?.069:eb?.051:.026;
    return new THREE.TorusGeometry(r-d,d,4,12).rotateY(Math.PI/2);
  });
  for(const wheel of [fw,bw]){
    wheel.userData.lodGeo=rim;wheel.userData.lodColor=bikeColor(0x1f242a);
  }
  let handle;
  const frameCol = colorMat([0xc02020, 0x2050c0, 0x202020, 0xe0e0e0, 0x30a050][Math.floor(rand() * 5)]);
  if (moto) {
    box(g, M.dark, 0.3, 0.3, 0.75, 0, r + 0.12, 0, { cast: true });               // 发动机
    box(g, frameCol, 0.34, 0.22, 0.5, 0, r + 0.42, 0.15, { cast: true });         // 油箱
    box(g, M.black, 0.3, 0.1, 0.6, 0, r + 0.4, -0.38);                            // 座垫
    box(g, frameCol, 0.2, 0.08, 0.3, 0, r + 0.36, -0.8);                          // 尾部
    const fk = box(g, M.dark, 0.08, 0.62, 0.08, 0, r + 0.32, 0.6); fk.rotation.x = -0.35;   // 前叉
    handle=box(g, M.black, 0.66, 0.04, 0.04, 0, r + 0.72, 0.42);                         // 车把
    box(g, M.dark, 0.07, 0.07, 0.6, 0.2, r + 0.02, -0.5);                         // 排气管
  } else if (eb) {
    box(g, frameCol, 0.34, 0.35, 0.9, 0, r + 0.25, -0.05, { cast: true });
    box(g, M.black, 0.26, 0.1, 0.5, 0, r + 0.47, -0.25);
    box(g, frameCol, 0.3, 0.5, 0.12, 0, r + 0.5, 0.42);
    handle=box(g, M.black, 0.6, 0.04, 0.04, 0, r + 0.95, 0.42);
    box(g,M.dark,.049,.22,.049,0,1.082,.42);
    box(g,M.black,.5,.046,.397,0,.24,.151);
  } else {
    // The city bike has a real bottom bracket, two triangles and a fork.
    // All fixed tubes and the saddle share a single vertex-coloured draw.
    const tubes=new GeoBuilder(420),paint=frameCol.color.toArray(),steel=bikeColor(0x8d9ba3),rubber=bikeColor(0x202833);
    const seat=[0,.83,-.176],bb=[0,.311,-.018],bar=[0,.87,.41],neck=[0,.70,.45];
    for(const [a,b] of [[bb,seat],[seat,bar],[bar,neck],[neck,bb]])tubes.beam(a,b,.042,paint);
    tubes.beam(neck,[0,1.06,.443],.032,steel);
    tubes.beam(seat,[0,.925,-.203],.031,steel);
    for(const x of [-.041,.041]){
      const rear=[x,.34,-.55];
      tubes.beam(seat,rear,.024,paint);tubes.beam(bb,rear,.028,paint);
      tubes.beam(neck,[x,.34,.55],.028,paint);
    }
    tubes.box(0,.902,-.215,.174,.048,.224,0,rubber,{bottom:true});
    tubes.box(0,.295,-.018,.206,.032,.032,0,steel);
    for(const z of [-.55,.55])tubes.box(0,.309,z,.105,.062,.062,0,rubber);
    const frame=new THREE.Mesh(tubes.build(),LOD_MAT());frame.userData.bakeColors=true;g.add(frame);
    handle=box(g,M.black,.534,.03,.031,0,1.06,.443);
  }
  const ped=citizenRider(kind,Math.floor(rand()*1e6),LOD_MAT());g.add(ped);
  const head = box(g, M.headOff, moto ? 0.14 : 0.08, moto ? 0.12 : 0.06, 0.03, 0, r + (moto ? 0.6 : eb ? 0.7 : 0.62), moto ? 0.74 : 0.5);
  const lamps = newLamps(); lamps.head.push(head);
  lamps.tail.push(box(g, M.tailOff, moto ? 0.14 : 0.07, 0.05, 0.03, 0, r + (moto ? 0.38 : 0.45), moto ? -0.96 : -0.55));
  const lc = makeLightController(lamps);
  Object.assign(g.userData, {
    kind, length: moto ? 2.1 : 1.8, width: moto ? 0.8 : 0.6, rider: ped,
    setLights: (o) => lc.setLights(o), updateLights: () => lc.update(),
    setWheels(s=0, roll=0, agent=null, dt=.033) {
      const pose=ped.userData.sync(s,roll,agent,dt);
      fw.rotation.set(roll/r,pose.turn,0,'YXZ');bw.rotation.x=roll/r;
      handle.rotation.y=pose.turn;g.rotation.z=pose.lean;
    },
  });
  lc.update();
  g.userData.setFar = attachFarLOD(g);
  // The animated front/rear wheels, handlebar and rider remain live.
  for(const o of g.children)if(o.isMesh&&o!==fw&&o!==bw&&o!==handle&&o!==ped)fixedLocalMatrix(o);
  return g;
}

// ================= 行人 =================
const CLOTH = [0x2b4a7a, 0xb03030, 0x303030, 0xe0e0e0, 0x4a7a3a, 0xc08a30, 0x6a3a8a, 0x8aa0b8, 0xd07090];
const PANTS = [0x1a1f2a, 0x2a3a5a, 0x3a3a3a, 0x6a5a4a, 0x111111];
const HAIR = [0x111111, 0x2a1a10, 0x4a3020, 0x888888];
export function createPedestrianMesh(seed = 1, opt = {}) {
  let s = (seed * 9301 + 49297) % 233280 || 1;
  const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const pick = (a) => a[Math.floor(r() * a.length)];
  const g = new THREE.Group(); g.name = 'ped';
  const h = 1.55 + r() * 0.3; const k = h / 1.756;
  const top = new THREE.Color(opt.driver ? 0x345f83 : pick(CLOTH));
  const body = new THREE.Group(); body.scale.setScalar(k); g.add(body);
  const hip=.889;
  const mat=new THREE.MeshLambertMaterial({vertexColors:true});
  const cloth=new THREE.MeshLambertMaterial({vertexColors:true,color:top});
  for(const m of [cloth,mat])m.onBeforeCompile=sh=>{
    sh.vertexShader='attribute float tint;\nvarying float clothing;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nclothing=tint;');
    sh.fragmentShader='varying float clothing;\n'+sh.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb=mix(vec3(1.),diffuse,clothing);\n#include <color_fragment>');
  };
  const part=(section,x=0,y=0)=>{
    const m=new THREE.Mesh(personGeometry({section}),Math.abs(section)===2?mat:cloth);
    m.position.set(x,y,0);m.castShadow=true;body.add(m);return m;
  };
  part(0);
  if(opt.driver)box(body,M.white,.067,.025,.012,.09,1.23,.135);
  const legL=part(2,.102,hip),legR=part(-2,-.102,hip);
  const armL=part(4,.235,1.34),armR=part(-4,-.235,1.34);
  let umbrella = null, bag = null;
  if (opt.rider) {
    legL.rotation.x = legR.rotation.x = -1.3; armL.rotation.x = armR.rotation.x = -1.1;
    body.position.y = -hip * 0.85 * k;
  } else if (!opt.driver) {
    const u = r();
    if (u < 0.25) bag = box(armR, colorMat(pick([0x2a2a2a, 0x7a4a2a, 0xc0c0c0])), 0.08, 0.28, 0.3, 0, -0.65, 0);
    else if (u < 0.4) bag = box(body, colorMat(0x203040), 0.3, 0.38, 0.14, 0, hip + 0.32, -0.18); // 双肩包
    umbrella = new THREE.Group();
    const canopy = new THREE.Mesh(geo('umb', () => new THREE.ConeGeometry(0.55, 0.25, 8, 1, true)), colorMat(pick([0x1a1a1a, 0xc02020, 0x2050a0, 0x30a060, 0xe0c020]), { roughness: 0.6, side: THREE.DoubleSide }));
    canopy.position.y = 0.95;
    const stick = cyl(umbrella, M.black, 0.01, 0.95, 0, 0.47, 0);
    umbrella.add(canopy); umbrella.position.set(0, -0.5, 0.1); armL.add(umbrella); umbrella.visible = false;
  }
  let umbrellaOn = false;
  Object.assign(g.userData, {
    height: h,
    walk(phase, amp = 1) {
      // amp：0 静止，1 步行，>1 小跑（PedLOD 传 1.6）。跑步时摆幅更大、上身前倾、手臂摆幅加大
      const run = Math.max(0, Math.min(1, amp - 1));
      const sw = Math.sin(phase), a = sw * 0.55 * Math.min(amp, 1) * (1 + run * 0.35);
      legL.rotation.x = a; legR.rotation.x = -a;
      armR.rotation.x = a * (0.8 + run * 0.5);
      armL.rotation.x = umbrellaOn ? -1.4 : -a * (0.8 + run * 0.5);
      body.position.y = Math.abs(Math.cos(phase)) * (0.03 + run * 0.03) * Math.min(amp, 1);
      body.rotation.x = run * 0.12;
      body.rotation.y = sw * 0.06 * Math.min(amp, 1);
    },
    pedal(a) { legL.rotation.x = -1.3 + Math.sin(a) * 0.4; legR.rotation.x = -1.3 - Math.sin(a) * 0.4; },
    setUmbrella(on) { if (!umbrella) return; umbrellaOn = on; umbrella.visible = on; umbrella.rotation.x = on ? 1.4 : 0; armL.rotation.x = on ? -1.4 : 0; },
    hasUmbrella: !!umbrella,
  });
  return g;
}

// =====================================================================
// 游览模式：玩家化身 / 共享单车 / 玩家驾驶的小汽车
// =====================================================================

/**
 * 玩家驾驶的小汽车参数（与 BUS_TYPES 字段兼容，可直接交给 BusPhysics）
 * 数值参考常见 B 级轿车 / 紧凑型 SUV：整备质量、轴距、功率、极速、最小转弯半径。
 */
export const CAR_TYPES = {
  mpv: {
    key:'mpv',name:'商务 MPV',length:5,width:1.9,height:1.85,wheelbase:3.06,frontOverhang:.95,
    mass:2140,maxPowerKW:177,maxDriveForce:7450,turnRadius:5.95,steerRate:.79,wheelRadius:.36,
    gearRatio:8.6,maxSpeed:175/3.6,corneringFront:10.3,corneringRear:11.6,cd:.33,crr:.013,
    belt:.93,seatEye:1.43,maxBrakeDecel:9.4,tireMu:.95,absEff:.9,
  },
  sedan: {
    key: 'sedan', name: '轿车', length: 4.75, width: 1.84, height: 1.46, wheelbase: 2.75,
    frontOverhang: 0.95, mass: 1500, maxPowerKW: 110, maxDriveForce: 5600, turnRadius: 5.5,
    steerRate: 0.9, wheelRadius: 0.32, gearRatio: 8.2, maxSpeed: 180 / 3.6,
    corneringFront: 11, corneringRear: 12.5, cd: 0.29, crr: 0.011, belt: 0.92, seatEye: 1.17,
    // 制动：踏板到底请求 10 m/s²，干燥路面峰值附着 1.0，ABS 保持 93% → 100→0 约 41 m（雨天 grip 0.72 约 57 m）
    maxBrakeDecel: 10, tireMu: 1.0, absEff: 0.93,
  },
  suv: {
    key: 'suv', name: 'SUV', length: 4.7, width: 1.9, height: 1.72, wheelbase: 2.81,
    frontOverhang: 0.92, mass: 1850, maxPowerKW: 150, maxDriveForce: 7000, turnRadius: 5.8,
    steerRate: 0.85, wheelRadius: 0.36, gearRatio: 8.6, maxSpeed: 190 / 3.6,
    corneringFront: 10.5, corneringRear: 12, cd: 0.35, crr: 0.012, belt: 1.08, seatEye: 1.38,
    // SUV 更重、轮胎偏舒适：峰值附着 0.95，ABS 90% → 100→0 约 45 m（雨天约 61 m）
    maxBrakeDecel: 10, tireMu: 0.95, absEff: 0.9,
  },
};

/** 把一个 Group 子树烘成一个顶点色 BufferGeometry（用于实例化） */
export function bakeVertexColorGeometry(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), m4 = new THREE.Matrix4();
  const parts = []; const c = new THREE.Color();
  root.traverse(o => {
    if (!o.isMesh || !o.visible) return;
    const gg = bakePart(o, m4.multiplyMatrices(inv, o.matrixWorld), c);
    parts.push(gg);
  });
  const out = mergeGeometries(parts);
  parts.forEach(p => p.dispose());
  return out;
}

/**
 * 玩家化身：带膝、肘关节的人物（只有玩家使用 1 个，不影响 AI 行人开销）。
 * userData.animate({ mode:'walk'|'ride'|'sit'|'idle', phase, speed, pedal, lean, stagger, dt })
 * 局部坐标：脚底为原点，面朝 +z。
 */
export function createPlayerAvatar(seed = 0x5e7d, opt = {}) {
  let s = (seed * 9301 + 49297) % 233280 || 1;
  const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const g = new THREE.Group(); g.name = 'playerAvatar';
  const top = colorMat(opt.top ?? 0x2f6db5, { roughness: 0.85 }), pants = colorMat(opt.pants ?? 0x23293a, { roughness: 0.85 });
  const shoe = colorMat(0x2a2a2a, { roughness: 0.7 }), sole = colorMat(0xeeeeee, { roughness: 0.8 });
  const hairM = colorMat(opt.hair ?? 0x1a1410, { roughness: 0.9 });
  const k = (opt.height ?? 1.74) / 1.74;
  const body = new THREE.Group(); body.scale.setScalar(k); g.add(body);
  const HIP = 0.965;
  const pelvis = new THREE.Group(); pelvis.position.y = HIP; body.add(pelvis);
  box(pelvis, pants, 0.34, 0.16, 0.2, 0, 0.02, 0, { cast: true });
  const torso = new THREE.Group(); torso.position.y = 0.08; pelvis.add(torso);
  box(torso, top, 0.38, 0.5, 0.22, 0, 0.27, 0, { cast: true });
  box(torso, top, 0.42, 0.1, 0.23, 0, 0.5, 0);                     // 肩
  box(torso, colorMat(0x1d4f88, { roughness: 0.85 }), 0.39, 0.06, 0.225, 0, 0.04, 0); // 下摆
  box(torso, M.skin, 0.08, 0.07, 0.08, 0, 0.58, 0);                // 颈
  const headG = new THREE.Group(); headG.position.y = 0.6; torso.add(headG);
  const head = new THREE.Mesh(SPH(), M.skin); head.scale.set(0.105, 0.125, 0.115); head.position.y = 0.12; headG.add(head);
  const hair = new THREE.Mesh(SPH(), hairM); hair.scale.set(0.11, 0.075, 0.12); hair.position.set(0, 0.18, -0.012); headG.add(hair);
  box(headG, hairM, 0.2, 0.08, 0.06, 0, 0.12, -0.085);
  // 四肢：上段 pivot → 下段 pivot
  const limb2 = (parent, x, y, m1, m2, w, l1, l2, endFn) => {
    const p1 = new THREE.Group(); p1.position.set(x, y, 0); parent.add(p1);
    box(p1, m1, w, l1, w, 0, -l1 / 2, 0, { cast: true });
    const p2 = new THREE.Group(); p2.position.y = -l1; p1.add(p2);
    box(p2, m2, w * 0.88, l2, w * 0.88, 0, -l2 / 2, 0, { cast: true });
    if (endFn) endFn(p2, l2);
    return [p1, p2];
  };
  const foot = (p, l) => { box(p, shoe, 0.1, 0.08, 0.25, 0, -l - 0.02, 0.06); box(p, sole, 0.105, 0.025, 0.26, 0, -l - 0.065, 0.06); };
  const hand = (p, l) => { const hm = new THREE.Mesh(SPH(), M.skin); hm.scale.set(0.045, 0.055, 0.045); hm.position.y = -l - 0.03; p.add(hm); };
  const [hipL, kneeL] = limb2(pelvis, 0.1, -0.02, pants, pants, 0.14, 0.45, 0.42, foot);
  const [hipR, kneeR] = limb2(pelvis, -0.1, -0.02, pants, pants, 0.14, 0.45, 0.42, foot);
  const [shL, elL] = limb2(torso, 0.25, 0.5, top, M.skin, 0.085, 0.29, 0.25, hand);
  const [shR, elR] = limb2(torso, -0.25, 0.5, top, M.skin, 0.085, 0.29, 0.25, hand);
  // 斜挎包
  box(torso, colorMat(0x30353c), 0.06, 0.6, 0.03, 0.05, 0.28, 0.115).rotation.z = 0.6;
  box(torso, colorMat(0x30353c), 0.22, 0.18, 0.08, -0.19, 0.0, 0.05);
  const st = { lean: 0, bob: 0 };
  const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
  Object.assign(g.userData, {
    height: 1.74 * k, hipHeight: HIP * k, head: headG,
    /** 步态/姿态 */
    animate(o = {}) {
      const mode = o.mode || 'walk';
      let hl = 0, hr = 0, kl = 0, kr = 0, sl = 0, sr = 0, el = -0.15, er = -0.15, lean = 0, twist = 0, bob = 0, roll = 0, py = 0;
      if (mode === 'walk' || mode === 'idle') {
        const v = Math.abs(o.speed || 0), ph = o.phase || 0;
        const w = clampN(v / 1.1, 0, 1), run = clampN((v - 1.9) / 2.4, 0, 1);
        const sn = Math.sin(ph), cs = Math.cos(ph);
        const hipA = (0.42 + 0.38 * run) * w;
        hl = -hipA * sn; hr = hipA * sn;
        // 摆动相屈膝（髋向前摆动时），支撑相膝几乎伸直
        const kneeA = (0.55 + 0.85 * run) * w;
        kl = 0.06 * w + kneeA * Math.max(0, cs) ** 1.4; kr = 0.06 * w + kneeA * Math.max(0, -cs) ** 1.4;
        const armA = (0.32 + 0.45 * run) * w;
        sl = armA * sn; sr = -armA * sn;
        el = -(0.18 + 1.15 * run) * Math.max(w, 0.3) - 0.1 * w * Math.max(0, sn);
        er = -(0.18 + 1.15 * run) * Math.max(w, 0.3) - 0.1 * w * Math.max(0, -sn);
        lean = 0.04 * w + 0.2 * run + clampN(o.accel || 0, -2, 3) * 0.03;
        twist = 0.07 * sn * w;
        // 骨盆高度跟随支撑腿几何（双腿分开时降低），跑步时有腾空
        bob = -0.87 * (1 - Math.cos(hipA * sn)) + run * w * 0.04 * Math.max(0, Math.cos(2 * ph));
        if (w < 0.02) { // 站立：呼吸
          const t = (o.time || 0);
          lean = 0.01 * Math.sin(t * 1.3); sl = 0.03 * Math.sin(t * 1.3); sr = -sl; el = er = -0.12;
        }
      } else if (mode === 'ride') {
        const p = o.pedal || 0;
        // 简化的踩踏：大腿随曲柄上下，小腿补偿
        hl = -1.05 - 0.32 * Math.sin(p); hr = -1.05 + 0.32 * Math.sin(p);
        kl = 1.25 + 0.38 * Math.sin(p + 0.9); kr = 1.25 - 0.38 * Math.sin(p + 0.9);
        sl = sr = -0.95; el = er = -0.35; lean = 0.38; py = 0;
        if (o.footDown) { hr = -0.25; kr = 0.15; hl = -1.1; kl = 1.3; roll = 0.06; }
      } else if (mode === 'sit') {
        hl = hr = -1.55; kl = kr = 1.5; sl = sr = -0.35; el = er = -0.75; lean = -0.05;
        if (o.drive) { sl = sr = -0.9; el = er = -0.55; }
      }
      if (o.stagger) { roll += Math.sin((o.time || 0) * 14) * 0.12 * o.stagger; lean += 0.15 * o.stagger; }
      st.lean += (lean - st.lean) * Math.min(1, (o.dt || 0.016) * 8);
      hipL.rotation.x = hl; hipR.rotation.x = hr; kneeL.rotation.x = kl; kneeR.rotation.x = kr;
      shL.rotation.x = sl; shR.rotation.x = sr; elL.rotation.x = el; elR.rotation.x = er;
      shL.rotation.z = 0.06; shR.rotation.z = -0.06;
      torso.rotation.x = st.lean; torso.rotation.y = twist; pelvis.rotation.y = -twist * 0.6;
      torso.rotation.z = roll;
      pelvis.position.y = HIP + bob + py;
      headG.rotation.x = -st.lean * 0.6 + (o.lookPitch || 0) * 0.5;
    },
    setHeadVisible(v) { headG.visible = v; },
  });
  g.userData.animate({ mode: 'idle' });
  return g;
}

/**
 * 共享单车（玩家骑行用，含转向前叉、曲柄脚踏、车筐、后货架），不带骑手。
 * 局部：车头 +z，车把高度 barY，车座 saddle{y,z}。
 */
export function createShareBikeMesh(color = 0xf2b705, opt = {}) {
  const g = new THREE.Group(); g.name = 'shareBike';
  const lean = new THREE.Group(); g.add(lean);
  const R = 0.33, WB = 1.06, zF = WB / 2, zR = -WB / 2;
  const frame = colorMat(color, { roughness: 0.4, metalness: 0.3 });
  const dark = M.dark, steel = M.grey;
  const tireG = geo('sbTire', () => { const t = new THREE.TorusGeometry(R - 0.02, 0.028, 6, 22); t.rotateY(Math.PI / 2); return t; });
  const discG = geo('sbDisc', () => { const c = new THREE.CylinderGeometry(R - 0.04, R - 0.04, 0.012, 16); c.rotateZ(Math.PI / 2); return c; });
  const hubMat = mat('sbHub', () => new THREE.MeshStandardMaterial({ color: 0xc9ced2, roughness: 0.4, metalness: 0.6, transparent: true, opacity: 0.55, depthWrite: false }));
  const mkWheel = (parent, z) => {
    const w = new THREE.Group(); w.position.set(0, R, z); parent.add(w);
    w.add(new THREE.Mesh(tireG, M.tire));
    const d = new THREE.Mesh(discG, hubMat); d.userData.noLOD = true; w.add(d);
    const sp = box(w, steel, 0.02, (R - 0.05) * 2, 0.025, 0, 0, 0); sp.userData.spoke = true;
    box(w, steel, 0.02, 0.025, (R - 0.05) * 2, 0, 0, 0);
    cyl(w, steel, 0.03, 0.12, 0, 0, 0, 'x');
    return w;
  };
  const tube = (a, b, rad = 0.022, m = frame) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz);
    const t = new THREE.Mesh(CYL(), m); t.scale.set(rad, L, rad);
    t.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / L, dy / L, dz / L));
    lean.add(t); return t;
  };
  const rearW = mkWheel(lean, zR);
  // 车架（低跨式）：头管 → 下管 → 五通 → 座管 → 后上叉/后下叉
  const head = [0, 0.86, zF - 0.12], bb = [0, 0.27, -0.02], seatTop = [0, 0.8, -0.24], rearAx = [0, R, zR];
  tube([0, 0.62, zF - 0.17], [0, 0.95, zF - 0.1], 0.03);             // 头管
  tube([0, 0.7, zF - 0.16], [0, 0.3, 0.12], 0.034);                  // 下管（弯梁）
  tube([0, 0.3, 0.12], bb, 0.034);
  tube(bb, seatTop, 0.03);                                           // 座管
  tube(bb, rearAx, 0.018);                                           // 后下叉
  tube(seatTop, rearAx, 0.016);                                      // 后上叉
  box(lean, frame, 0.07, 0.08, 0.3, 0, 0.36, 0.06);                  // 电池/锁盒
  // 后货架 + 挡泥板
  box(lean, dark, 0.16, 0.025, 0.36, 0, R + 0.38, zR + 0.02);
  tube([0.07, R + 0.37, zR + 0.15], [0.07, R, zR], 0.01, steel); tube([-0.07, R + 0.37, zR + 0.15], [-0.07, R, zR], 0.01, steel);
  const fend = box(lean, frame, 0.07, 0.02, 0.5, 0, R * 2 + 0.06, zR - 0.02); fend.rotation.x = 0.1;
  const tail = box(lean, M.tailOff, 0.06, 0.04, 0.02, 0, R + 0.35, zR - 0.17);
  // 车座
  const saddle = { y: 0.93, z: -0.27 };
  tube(seatTop, [0, saddle.y - 0.04, saddle.z], 0.016, steel);
  box(lean, M.black, 0.15, 0.06, 0.26, 0, saddle.y, saddle.z);
  // 转向组件：前叉、前轮、车把、车筐（绕头管轴转动，轴略后倾）
  const steerAxis = new THREE.Group(); steerAxis.position.set(0, 0.62, zF - 0.17); steerAxis.rotation.x = -0.3; lean.add(steerAxis);
  const steer = new THREE.Group(); steerAxis.add(steer);
  const toLocal = (p) => { steerAxis.updateMatrix(); return new THREE.Vector3(...p).applyMatrix4(new THREE.Matrix4().copy(steerAxis.matrix).invert()); };
  const fw = new THREE.Group(); const fwp = toLocal([0, R, zF]); fw.position.copy(fwp); steer.add(fw);
  fw.add(new THREE.Mesh(tireG, M.tire));
  { const d = new THREE.Mesh(discG, hubMat); d.userData.noLOD = true; fw.add(d); }
  box(fw, steel, 0.02, (R - 0.05) * 2, 0.025, 0, 0, 0); box(fw, steel, 0.02, 0.025, (R - 0.05) * 2, 0, 0, 0);
  { const fl = Math.hypot(fwp.y, fwp.z), th = -Math.atan2(fwp.z, -fwp.y);
    for (const sx of [0.045, -0.045]) { const f = box(steer, steel, 0.018, fl, 0.02, sx, fwp.y / 2, fwp.z / 2); f.rotation.x = th; } }
  box(steer, steel, 0.025, 0.36, 0.025, 0, 0.2, 0);                  // 立管
  const bar = box(steer, M.black, 0.56, 0.025, 0.025, 0, 0.38, -0.06);
  for (const sx of [0.25, -0.25]) box(steer, M.black, 0.05, 0.04, 0.12, sx, 0.38, -0.1);
  const basket = new THREE.Group(); basket.position.set(0, 0.24, 0.22); steer.add(basket);
  const bm = colorMat(0x3a3f45, { roughness: 0.6 });
  box(basket, bm, 0.36, 0.02, 0.28, 0, -0.12, 0); box(basket, bm, 0.36, 0.24, 0.015, 0, 0, 0.14); box(basket, bm, 0.36, 0.24, 0.015, 0, 0, -0.14);
  box(basket, bm, 0.015, 0.24, 0.28, 0.18, 0, 0); box(basket, bm, 0.015, 0.24, 0.28, -0.18, 0, 0);
  const headLamp = box(steer, M.headOff, 0.08, 0.05, 0.03, 0, 0.1, 0.08);
  // 曲柄 + 脚踏
  const crank = new THREE.Group(); crank.position.set(0, bb[1], bb[2]); lean.add(crank);
  cyl(crank, steel, 0.09, 0.02, 0.06, 0, 0, 'x');
  const armA = box(crank, M.black, 0.02, 0.17, 0.03, 0.08, -0.085, 0), armB = box(crank, M.black, 0.02, 0.17, 0.03, -0.08, 0.085, 0);
  const pedA = box(crank, M.black, 0.1, 0.025, 0.06, 0.13, -0.17, 0), pedB = box(crank, M.black, 0.1, 0.025, 0.06, -0.13, 0.17, 0);
  // 支架（停放时放下）
  const stand = box(lean, steel, 0.015, 0.3, 0.015, -0.08, 0.15, zR + 0.25); stand.rotation.z = -0.5;
  // 车牌 / 二维码
  box(lean, colorMat(0xffffff, { roughness: 0.6 }), 0.005, 0.1, 0.12, 0.04, 0.83, zF - 0.14);
  box(lean, colorMat(0x111111, { roughness: 0.6 }), 0.006, 0.06, 0.06, 0.043, 0.83, zF - 0.14);
  const lamps = newLamps(); lamps.head.push(headLamp); lamps.tail.push(tail);
  const lc = makeLightController(lamps);
  Object.assign(g.userData, {
    kind: 'shareBike', saddle, barY: 1.0, wheelBase: WB, wheelR: R, leanGroup: lean, stand,
    setSteer(a) { steer.rotation.y = a; },
    setWheels(roll) { rearW.rotation.x = fw.rotation.x = roll / R; },
    setCrank(a) { crank.rotation.x = a; pedA.rotation.x = pedB.rotation.x = -a; },
    setLean(l) { lean.rotation.z = l; },
    setStand(v) { stand.visible = v; },
    setLights: (o) => lc.setLights(o), updateLights: () => lc.update(),
  });
  lc.update();
  return g;
}

/** 停放共享单车的实例化几何（一次 draw call，顶点色） */
export function shareBikeInstGeometry(color = 0xf2b705) {
  return geo('sbInst' + color, () => {
    const b = createShareBikeMesh(color);
    b.userData.setStand(true);
    b.traverse(o => { if (o.userData && o.userData.noLOD) o.visible = false; });
    return bakeVertexColorGeometry(b);
  });
}

/**
 * 玩家驾驶的小汽车：开窗可见的车内（座椅/方向盘/仪表）、可开启的驾驶侧车门、
 * 前轮转向、刹车灯/倒车灯/转向灯/双闪。左舵（驾驶位在 +x 侧）。
 */
export function createPlayerCarMesh(typeKey = 'sedan', color = 0xd8dde3, hire=null) {
  const T = CAR_TYPES[typeKey] || CAR_TYPES.sedan;
  const L = T.length, W = T.width, H = T.height, hw = W / 2, zF = L / 2, zR = -L / 2, wr = T.wheelRadius;
  const fAx = zF - T.frontOverhang, rAx = fAx - T.wheelbase;
  const belt = T.belt, base = 0.24;
  const suv = typeKey === 'suv'||typeKey==='mpv';
  const zWs = suv ? zF - 1.25 : zF - 1.5;           // 风挡下沿
  const zRoofF = zWs - (suv ? 0.55 : 0.75);         // 车顶前沿
  const zRoofR = suv ? zR + 0.35 : zR + 1.25;       // 车顶后沿
  const zRw = suv ? zR + 0.12 : zR + 0.62;          // 后窗下沿
  const zDoorR = zWs - 1.18;                        // 前门后沿
  const g = new THREE.Group(); g.name = 'playerCar_' + typeKey;
  const body = new THREE.Group(); g.add(body);
  const paint = colorMat(color, { roughness: 0.28, metalness: 0.55 });
  const trim = M.black, lamps = newLamps();
  const glass = mat('carGlassT', () => new THREE.MeshStandardMaterial({ color: 0x1c2a33, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }));
  const subtract = (a, b, gaps) => {
    let segs = [[a, b]];
    for (const [g0, g1] of gaps) {
      const out = [];
      for (const [s0, s1] of segs) { if (g1 <= s0 || g0 >= s1) { out.push([s0, s1]); continue; } if (g0 > s0) out.push([s0, g0]); if (g1 < s1) out.push([g1, s1]); }
      segs = out;
    }
    return segs.filter(s => s[1] - s[0] > 0.02);
  };
  const arch = [[fAx - wr - 0.07, fAx + wr + 0.07], [rAx - wr - 0.07, rAx + wr + 0.07]];
  const archTop = wr * 2 + 0.05;
  // ---- 底盘 ----
  box(body, M.dark, W - 0.5, 0.16, L - 0.5, 0, base + 0.02, 0);
  // ---- 侧围（避开轮拱；驾驶侧前门单独）----
  const doorGap = [[zDoorR, zWs - 0.02]];
  const rearEnd=Math.max(zDoorR-1.04,rAx+wr+.075);
  const hireGap=hire?[[rearEnd,zDoorR-.02]]:[];
  for (const sx of [1, -1]) {
    const x = sx * (hw - 0.04);
    const gaps = sx > 0 ? doorGap : hireGap;
    for (const [a, b] of subtract(zR + 0.12, zF - 0.12, [...arch, ...gaps])) box(body, paint, 0.08, belt - base, b - a, x, (belt + base) / 2, (a + b) / 2, { cast: true });
    for (const [a0, b0] of arch) {
      const segs = subtract(Math.max(a0, zR + 0.12), Math.min(b0, zF - 0.12), gaps);
      for (const [a, b] of segs) box(body, paint, 0.08, belt - archTop, b - a, x, (belt + archTop) / 2, (a + b) / 2);
      box(body, trim, 0.1, 0.05, b0 - a0, x, archTop, (a0 + b0) / 2);
    }
    box(body, trim, 0.09, 0.07, L - 0.5, x, base + 0.04, 0);                    // 侧裙
    if (sx < 0) for (const z of hire?[zWs-.85]:[zWs - 0.85, zDoorR - 0.5]) box(body, M.chrome, 0.1, 0.03, 0.14, x - sx * 0.01, belt - 0.12, z); // 门把手
  }
  // ---- 前后 ----
  box(body, paint, W - 0.02, belt - base - 0.06, 0.12, 0, (belt + base) / 2 - 0.03, zF - 0.06, { cast: true });
  box(body, paint, W - 0.02, belt - base - 0.06, 0.12, 0, (belt + base) / 2 - 0.03, zR + 0.06, { cast: true });
  box(body, trim, W, 0.18, 0.16, 0, base + 0.12, zF - 0.04);                      // 前保险杠
  box(body, trim, W, 0.18, 0.16, 0, base + 0.12, zR + 0.04);
  box(body, M.dark, W * 0.46, 0.14, 0.03, 0, base + 0.35, zF + 0.005);           // 进气格栅
  box(body, colorMat(0x1a4fd0, { roughness: 0.5 }), 0.44, 0.14, 0.02, 0, base + 0.2, zF + 0.04);
  box(body, colorMat(0x1a4fd0, { roughness: 0.5 }), 0.44, 0.14, 0.02, 0, base + 0.38, zR - 0.005);
  box(body, paint, W - 0.04, 0.06, zF - 0.06 - zWs, 0, belt - 0.03, (zF - 0.06 + zWs) / 2, { cast: true }); // 引擎盖
  box(body, paint, W - 0.04, 0.06, zRw - (zR + 0.06), 0, belt - 0.03, (zRw + zR + 0.06) / 2, { cast: true }); // 后备厢盖
  // ---- 车舱 ----
  const roofY = H - 0.03;
  box(body, paint, W - 0.16, 0.06, zRoofF - zRoofR, 0, roofY, (zRoofF + zRoofR) / 2, { cast: true });
  const slab = (z0, y0, z1, y1, m, w = W - 0.12, t = 0.02) => {
    const dz = z1 - z0, dy = y1 - y0, len = Math.hypot(dz, dy);
    const b = box(body, m, w, t, len, 0, (y0 + y1) / 2, (z0 + z1) / 2); b.rotation.x = -Math.atan2(dy, dz); return b;
  };
  slab(zWs, belt, zRoofF, roofY - 0.02, glass);                                  // 前风挡
  slab(zRw, belt, zRoofR, roofY - 0.02, glass);                                  // 后风挡
  for (const sx of [1, -1]) {                                                    // A/C 柱
    const xs = sx * (hw - 0.07);
    const a = slab(zWs, belt, zRoofF, roofY - 0.02, paint, 0.07, 0.06); a.position.x = xs;
    const c = slab(zRw, belt, zRoofR, roofY - 0.02, paint, 0.07, 0.06); c.position.x = xs;
    box(body, paint, 0.07, roofY - belt, 0.09, xs, (roofY + belt) / 2, zDoorR - 0.02); // B 柱
    box(body, paint, 0.07, 0.05, zRoofF - zRoofR, xs, roofY - 0.03, (zRoofF + zRoofR) / 2);
  }
  // 侧窗（梯形，ShapeGeometry 放在 y-z 平面）
  const sideWin = (pts, x, parent = body) => {
    const sh = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    const gg = new THREE.ShapeGeometry(sh); gg.rotateY(-Math.PI / 2);           // 形状 x→世界 z
    const m = new THREE.Mesh(gg, glass); m.position.x = x; parent.add(m); return m;
  };
  const yT = roofY - 0.04;
  const zAtA = (y) => zWs + (zRoofF - zWs) * (y - belt) / (yT - belt);
  const zAtC = (y) => zRw + (zRoofR - zRw) * (y - belt) / (yT - belt);
  const rearPivot=hire?new THREE.Group():null;
  if(hire){
    rearPivot.position.set(-hw+.04,0,zDoorR-.02);g.add(rearPivot);
    const len=zDoorR-.02-rearEnd;
    box(rearPivot,paint,.08,belt-base,len,0,(belt+base)*.5,-len*.5);
    box(rearPivot,M.chrome,.1,.03,.14,-.01,belt-.12,-len+.16);
    const topRear=Math.max(rearEnd,zAtC(yT)+.025);
    const pane=sideWin([[zDoorR-.02,belt],[rearEnd,belt],[topRear,yT],[zDoorR-.02,yT]],0,rearPivot);
    pane.position.z=-(zDoorR-.02);
    sideWin([[rearEnd,belt],[zAtC(belt),belt],[zAtC(yT),yT],[topRear,yT]],-(hw-.06));
  }else sideWin([[zDoorR + 0.03, belt], [zAtC(belt), belt], [zAtC(yT), yT], [zDoorR + 0.03, yT]].map(([z, y]) => [z, y]).reverse(), -(hw - 0.06));
  sideWin([[zDoorR + 0.03, belt], [zAtC(belt), belt], [zAtC(yT), yT], [zDoorR + 0.03, yT]], hw - 0.06);
  sideWin([[zDoorR - 0.03, belt], [zWs - 0.04, belt], [zAtA(yT) - 0.02, yT], [zDoorR - 0.03, yT]].reverse(), -(hw - 0.06));
  // 驾驶侧前门（铰链在前沿）
  const doorPivot = new THREE.Group(); doorPivot.position.set(hw - 0.04, 0, zWs - 0.02); g.add(doorPivot);
  const dl = zWs - 0.02 - zDoorR;
  box(doorPivot, paint, 0.08, belt - base, dl, 0, (belt + base) / 2, -dl / 2, { cast: true });
  box(doorPivot, M.chrome, 0.1, 0.03, 0.14, 0.01, belt - 0.12, -dl + 0.25);
  box(doorPivot, M.wallIn, 0.02, belt - base - 0.1, dl - 0.1, -0.05, (belt + base) / 2, -dl / 2);   // 门内饰
  { const sh = new THREE.Shape([[0, belt], [-dl + 0.05, belt], [-dl + 0.05, yT], [zAtA(yT) - zWs + 0.02 - 0.02, yT]].map(([z, y]) => new THREE.Vector2(z, y)));
    const gg = new THREE.ShapeGeometry(sh); gg.rotateY(-Math.PI / 2); const m = new THREE.Mesh(gg, glass); m.position.x = -0.02; doorPivot.add(m); }
  const mirrorL = box(doorPivot, paint, 0.16, 0.1, 0.12, 0.12, belt + 0.06, -0.12);
  box(body, paint, 0.16, 0.1, 0.12, -hw - 0.08, belt + 0.06, zWs - 0.14);        // 乘客侧后视镜
  (lamps.turnL).push(box(doorPivot, M.ambOff, 0.02, 0.03, 0.08, 0.2, belt + 0.04, -0.12));
  (lamps.turnR).push(box(body, M.ambOff, 0.02, 0.03, 0.08, -hw - 0.16, belt + 0.04, zWs - 0.14));
  // ---- 灯 ----
  for (const sx of [1, -1]) {
    lamps.head.push(box(body, M.headOff, 0.36, 0.1, 0.03, sx * (hw - 0.3), belt - 0.12, zF + 0.005));
    (sx > 0 ? lamps.turnL : lamps.turnR).push(box(body, M.ambOff, 0.12, 0.05, 0.03, sx * (hw - 0.08), belt - 0.12, zF + 0.006));
    lamps.tail.push(box(body, M.tailOff, 0.34, 0.1, 0.03, sx * (hw - 0.26), belt - 0.1, zR - 0.005));
    (sx > 0 ? lamps.turnL : lamps.turnR).push(box(body, M.ambOff, 0.1, 0.05, 0.03, sx * (hw - 0.08), belt - 0.1, zR - 0.006));
    lamps.reverse.push(box(body, M.revOff, 0.1, 0.05, 0.03, sx * (hw - 0.5), belt - 0.18, zR - 0.006));
  }
  lamps.tail.push(box(body, M.tailOff, 0.5, 0.03, 0.03, 0, roofY - 0.06, zRoofR - 0.01)); // 高位刹车灯
  // ---- 车内 ----
  const inside = new THREE.Group(); g.add(inside);
  const seatM = colorMat(0x2b2f36, { roughness: 0.85 });
  box(inside, colorMat(0x22252a, { roughness: 0.95 }), W - 0.3, 0.04, zWs - zRw - 0.2, 0, base + 0.12, (zWs + zRw) / 2);
  const seatZ = zWs - 1.12, eyeX = 0.37;
  for (const sx of [1, -1]) {
    box(inside, seatM, 0.5, 0.12, 0.5, sx * eyeX, base + 0.3, seatZ);
    const bk = box(inside, seatM, 0.5, 0.62, 0.1, sx * eyeX, base + 0.66, seatZ - 0.3); bk.rotation.x = -0.18;
    box(inside, seatM, 0.26, 0.16, 0.08, sx * eyeX, base + 1.05, seatZ - 0.36);
  }
  box(inside, seatM, W - 0.36, 0.14, 0.5, 0, base + 0.3, seatZ - 0.95);
  const rb = box(inside, seatM, W - 0.36, 0.6, 0.1, 0, base + 0.66, seatZ - 1.24); rb.rotation.x = -0.15;
  box(inside, M.panel, 0.2, 0.25, 0.9, 0, base + 0.32, seatZ + 0.15);            // 中控通道
  const dashM = colorMat(0x3a3f47, { roughness: 0.8 });
  const dash = box(inside, dashM, W - 0.2, 0.26, 0.5, 0, belt - 0.16, zWs - 0.2);
  box(inside, dashM, W - 0.24, 0.04, 0.34, 0, belt - 0.02, zWs - 0.1);
  box(inside, M.panel, 0.42, 0.07, 0.14, eyeX, belt + 0.01, zWs - 0.34);   // 仪表罩
  // 仪表屏
  const dashCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  let dashTex = null, scr = null;
  if (dashCanvas) {
    dashCanvas.width = 256; dashCanvas.height = 96;
    dashTex = new THREE.CanvasTexture(dashCanvas); dashTex.colorSpace = THREE.SRGBColorSpace;
    scr = new THREE.Mesh(PLANE(), new THREE.MeshBasicMaterial({ map: dashTex, toneMapped: false }));
    scr.scale.set(0.3, 0.11, 1); scr.position.set(eyeX, belt + 0.0, zWs - 0.415); scr.rotation.set(-0.35, Math.PI, 0); scr.rotation.order = 'YXZ';
    scr.rotation.set(-0.3, Math.PI, 0);
    inside.add(scr);
  }
  // 中控屏
  box(inside, new THREE.MeshBasicMaterial({ color: 0x163a55 }), 0.24, 0.15, 0.02, 0, belt - 0.08, zWs - 0.46).rotation.x = -0.25;
  // 方向盘
  const swPivot = new THREE.Group(); swPivot.position.set(eyeX, belt - 0.1, zWs - 0.66); swPivot.rotation.x = 0.35; inside.add(swPivot);
  const swSpin = new THREE.Group(); swPivot.add(swSpin);
  swSpin.add(new THREE.Mesh(geo('carSw', () => new THREE.TorusGeometry(0.175, 0.018, 8, 26)), M.black));
  box(swSpin, M.dark, 0.34, 0.03, 0.02, 0, 0, 0); box(swSpin, M.dark, 0.03, 0.17, 0.02, 0, -0.085, 0);
  box(swSpin, M.dark, 0.08, 0.08, 0.05, 0, 0, -0.01);
  cyl(inside, M.black, 0.03, 0.4, eyeX, belt - 0.12, zWs - 0.45, 'z').rotation.x = Math.PI / 2 + 0.42;
  // 车内后视镜
  box(inside, M.black, 0.22, 0.06, 0.02, 0, roofY - 0.13, zRoofF - 0.08);
  // ---- 车轮 ----
  const wheels = [], steerPivots = [];
  for (const az of [fAx, rAx]) for (const sx of [1, -1]) {
    const pivot = new THREE.Group(); pivot.position.set(sx * (hw - 0.17), wr, az);
    const wh = makeWheel(wr, 0.22); pivot.add(wh); g.add(pivot);
    wheels.push(wh); if (az === fAx) steerPivots.push(pivot);
  }
  // ---- 车灯光晕（夜间） ----
  const glowMat = new THREE.MeshBasicMaterial({ map: glowTextureShared(), color: 0xfff6dc, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const poolMat = new THREE.MeshBasicMaterial({ map: glowTextureShared(), color: 0xffedc0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  glowMat.visible=poolMat.visible=false;
  for (const sx of [1, -1]) { const gm = new THREE.Mesh(PLANE(), glowMat); gm.scale.set(0.7, 0.4, 1); gm.position.set(sx * (hw - 0.3), belt - 0.12, zF + 0.04); g.add(gm); }
  const pool = new THREE.Mesh(PLANE(), poolMat); pool.rotation.x = -Math.PI / 2; pool.scale.set(5, 12, 1); pool.position.set(0, 0.05, zF + 6.5); g.add(pool);
  const skip = new Set(Object.values(lamps).flat());
  mergeStatic(body, skip); mergeStatic(inside, skip.add(scr));
  const lc = makeLightController(lamps);
  let doorT = 0;
  if(hire){
    const cab=hire.kind==='cab';
    let lamp=null,flag=null,display=null;
    if(cab){
      box(g,M.black,.65,.05,.24,0,H+.026,-.15);
      lamp=box(g,new THREE.MeshBasicMaterial({color:0xa3ffca}),.59,.16,.19,0,H+.125,-.15);
      flag=box(g,new THREE.MeshBasicMaterial({color:0x56ee8c}),.24,.09,.06,-.48,belt+.095,zWs-.3);
      for(const side of [-1,1])box(g,colorMat(0xffdf86),.014,.065,Math.min(1.6,L*.34),side*(hw+.004),belt-.195,.3);
    }
    if(typeof document!=='undefined'){
      const screen=(width,height,w,h,x,y,z,rotation)=>{
        const cv=document.createElement('canvas');cv.width=width;cv.height=height;
        const map=new THREE.CanvasTexture(cv);map.colorSpace=THREE.SRGBColorSpace;
        const m=new THREE.Mesh(PLANE(),new THREE.MeshBasicMaterial({map,toneMapped:false,side:THREE.DoubleSide}));
        m.scale.set(w,h,1);m.position.set(x,y,z);m.rotation.y=rotation;g.add(m);
        return (text,bg,col,size=52)=>{
          const ctx=cv.getContext('2d');ctx.fillStyle=bg;ctx.fillRect(0,0,width,height);
          ctx.fillStyle=col;ctx.font='bold '+size+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
          ctx.fillText(text,width/2,height/2,width-10);map.needsUpdate=true;
        };
      };
      for(const dir of [-1,1]){
        const ev=hire.kind==='eco';
        screen(256,72,.48,.14,0,base+(dir===1?.2:.38),dir*(L*.5+.074),dir===1?0:Math.PI)(hire.plate,ev?'#8ee4ae':'#1c4ea5',ev?'#112f30':'#ffffff',44);
        if(cab)screen(256,64,.56,.13,0,H+.127,-.15+dir*.098,dir===1?0:Math.PI)('临江  TAXI','#c6ffe2','#095343',48);
      }
      display=screen(320,110,.27,.091,0,belt+.09,zWs-.46,Math.PI);
    }
    Object.assign(g.userData,{
      rearPivot, rearEye:new THREE.Vector3(-eyeX*.52,T.seatEye+.045,seatZ-.85),
      rearSeat:new THREE.Vector3(-eyeX,base+.36,seatZ-.95),
      rearOutside:{x:-hw-.48,z:(zDoorR+rearEnd)*.5},
      setRear(t){rearPivot.rotation.y=Math.max(0,Math.min(1,t))*.91;},
      meter(text,vacant){
        if(lamp){lamp.material.color.set(vacant?0x9affd1:0xffc858);flag.visible=vacant;}
        if(this._reading!==text){display?.(text,'#092325',vacant?'#8effc6':'#ffd07a',51);this._reading=text;}
      }
    });
    g.userData.meter(cab?'空车':'在线',true);
  }
  Object.assign(g.userData, {
    type: T, typeKey, length: L, width: W, height: H, lamps, steeringWheel: swSpin, doorPivot,
    driverEye: new THREE.Vector3(eyeX, T.seatEye + 0.05, seatZ - 0.1),
    hoodEye: new THREE.Vector3(0, belt + 0.25, zWs + 0.35),
    driverSeat: new THREE.Vector3(eyeX, base + 0.36, seatZ),
    doorOutside: new THREE.Vector3(hw + 0.55, 0, zWs - dl * 0.55),
    setWheels(steer = 0, roll = 0) {
      for (const p of steerPivots) p.rotation.y = -steer;
      for (const w of wheels) w.rotation.x = roll / wr;
      swSpin.rotation.z = steer * 15;
    },
    setDoor(t) { doorT = Math.max(0, Math.min(1, t)); doorPivot.rotation.y = -doorT * 1.05; },
    getDoor: () => doorT,
    setLights(o) {
      const b = lc.setLights(o);
      const on = !!lc.state.head;
      glowMat.opacity = on ? (o && o.headBeam ? 0.8 : 0.5) : 0; poolMat.opacity = on ? (o && o.headBeam ? 0.35 : 0.22) : 0;
      glowMat.visible=glowMat.opacity!==0;poolMat.visible=poolMat.opacity!==0;
      return b;
    },
    updateLights: () => lc.update(),
    updateDash(d) {
      { const k = JSON.stringify({ ...d, speed: Math.round(d.speed || 0), load: Math.round((d.load || 0) * 40), blink: Math.floor(performance.now() / 380) % 2 }); if (k === this._dashKey) return; this._dashKey = k; }   // 内容不变不重绘 / 不上传
      if (!dashCanvas) return;
      const c = dashCanvas.getContext('2d'), w = 256, h = 96;
      c.fillStyle = '#04070b'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#e8f6ff'; c.font = `700 52px ${FONT_NUM}`; c.textAlign = 'center';
      c.fillText(String(Math.round(d.speed || 0)), w * 0.42, 62);
      c.font = `600 15px ${FONT_NUM}`; c.fillStyle = '#7fa6bf'; c.fillText('km/h', w * 0.42, 84);
      c.font = `700 38px ${FONT_NUM}`; c.fillStyle = '#ffc94a'; c.fillText(d.gear || 'P', w * 0.82, 60);
      const blink = Math.floor(performance.now() / 380) % 2 === 0;
      c.font = `700 24px ${FONT_NUM}`;
      c.fillStyle = blink && d.turnL ? '#3f6' : '#123'; c.fillText('◀', w * 0.1, 40);
      c.fillStyle = blink && d.turnR ? '#3f6' : '#123'; c.fillText('▶', w * 0.1, 76);
      if (d.handbrake) { c.fillStyle = '#f44'; c.font = `700 16px ${FONT_NUM}`; c.fillText('(P)', w * 0.66, 88); }
      const rpm = Math.max(0, Math.min(1, d.load || 0));
      c.fillStyle = '#163044'; c.fillRect(w * 0.2, 6, w * 0.6, 6); c.fillStyle = '#3cf'; c.fillRect(w * 0.2, 6, w * 0.6 * rpm, 6);
      dashTex.needsUpdate = true;
    },
    setInteriorVisible(v) { inside.visible = v; },
    /** 召唤淡入：克隆材质后调整透明度（只做一次，结束后恢复不透明） */
    fadeIn(k) {
      if (!g.userData._fadeMats) {
        const list = [];
        g.traverse(o => { if (o.isMesh && !skip.has(o) && o.material && !o.material.transparent) {
          o.material = o.material.clone();
          // The fade clone is private even when the original came from MAT.
          o.material.userData.shared = false;
          o.material.transparent = true; list.push(o.material);
        } });
        g.userData._fadeMats = list;
      }
      for (const m of g.userData._fadeMats) {
        m.opacity = k; m.depthWrite = k > 0.5;
        if(m.transparent !== (k < 0.999)){m.transparent=k < 0.999;m.needsUpdate=true;}
      }
      if (k >= 0.999) g.userData._fadeMats = [] ;
    },
  });
  lc.update(); g.userData.updateDash({ speed: 0, gear: 'P' });
  g.traverse(o => { if (o.isMesh) o.castShadow = o.castShadow || false; });
  return g;
}
