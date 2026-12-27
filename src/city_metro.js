// 地铁规划数据：线路走向（平滑曲线）、纵断面（地下 / 地面过渡 / 高架）、车站、出入口、风亭、车辆段
// 渲染只画地面以上部分（出入口、风亭、敞口段、高架桥与高架站）；地下线路仅作数据（供后续乘坐/驾驶）
import { smoothPolyline } from './city_water.js';

const UG = -15, DEEP = -25, EL = 12, DP = 0.6;   // 轨面标高：地下站 / 深埋换乘站 / 高架站 / 车辆段（地面）
const GRADE = 0.035;      // 洞口坡道（地下 ↔ 高架/车辆段）坡度：困难地段 35‰（GB 50157 允许）
const GRADE_UG = 0.028;   // 地下区间坡度上限（竖曲线平滑后 ≤ 30‰）
const ST_FLAT = 125;      // 车站主体平坡半长：站台 120 m + 两端设备区，共约 250 m
const VC_WIN = 170;       // 竖曲线平滑窗长：R ≈ 窗长 / 坡度差 ≥ 170 / 0.056 ≈ 3000 m
const SAG = 3;            // 同标高区间 V 形排水坡下凹深度
const TAIL = 120;         // 终点站尾轨：站台中心以外 120 m（含 50 m 安全线）
const TERM_STRAIGHT = [60, 120, 200, 280, 340];   // 终点站站前（交叉渡线）直线段控制点（距站台中心）
const R_PLAT = 1000;      // 站台所在曲线半径低于此值时，插入共线控制点使站台段为直线
const TUN_OD = 6.2, TUN_C = 1.55;   // 盾构外径；隧道中心高于轨面
const RIVER_BANK = 12;    // 河岸外缓坡缓冲
const VC_SAG = 1.3;       // 竖曲线平滑可能抬高锥底的余量
// 车站：[名称, x, z, 'U' 地下 | 'E' 高架 | 'D' 车辆段入段线终点]
export const METRO_LINES = [
  { id: 1, name: '1号线', color: '#e53935', stackOrder: 0, role: '江北东西主轴：王家镇—西城—老城—CBD—东城',
    st: [['王家镇', -9350, -3400, 'U'], ['西环路', -8220, -2600, 'U'], ['西城', -6450, -1320, 'U'], ['青年路', -5350, -1180, 'U'], ['凤凰山', -4100, -1010, 'U'], ['和平路', -2560, -900, 'U'], ['西门', -1300, -760, 'U'], ['鼓楼', -110, -760, 'U'],
      ['东门', 1150, -790, 'U'], ['国贸', 2650, -1280, 'U'], ['东环', 4000, -1470, 'U'], ['市一医院', 5300, -1700, 'U'], ['东城', 6550, -1760, 'U'], ['东城车辆段', 8550, -2350, 'D']], depot: { name: '东城车辆段', rot: -0.3 } },
  { id: 2, name: '2号线', color: '#1e88e5', stackOrder: 0, role: '南北主轴：北环—站北新城—高铁站—市政府—老城—过江—江南新区',
    st: [['北环', 720, -8230, 'U'], ['站北新城', 560, -6800, 'U'], ['高铁站', 760, -4700, 'U'], ['市民中心', 600, -3500, 'U'], ['北城', 210, -2420, 'U'], ['北门', -60, -1500, 'U'], ['鼓楼', -110, -760, 'U'], ['南门', -170, 330, 'U'],
      ['滨江南', -60, 1180, 'U'], ['世纪大道', 520, 1980, 'U'], ['万象城', 980, 2900, 'U'], ['中央公园', 1580, 3680, 'U'], ['奥体中心', 2320, 4700, 'U'], ['南郊', 2650, 5950, 'U'], ['南郊车辆段', 1900, 7950, 'D']], depot: { name: '南郊车辆段', rot: 0.25 } },
  { id: 3, name: '3号线', color: '#43a047', stackOrder: 1, infill: ['香山花园'], role: '半环线：科教园—大学城—北城—CBD—过江—会展—江南—西南新区',
    st: [['科教园', -8350, -5020, 'U'], ['学府西', -6700, -3900, 'U'], ['理工大学', -5150, -4250, 'U'], ['学府桥', -3300, -4150, 'U'], ['北城西', -2350, -3350, 'U'], ['文昌路', -950, -3330, 'U'], ['市民中心', 600, -3500, 'U'], ['东环北路', 1620, -3220, 'U'],
      ['中山路', 2950, -2600, 'U'], ['国贸', 2650, -1280, 'U'], ['滨江东', 3150, -100, 'U'], ['会展中心', 3150, 1150, 'U'], ['新华路', 2700, 2350, 'U'], ['中央公园', 1580, 3680, 'U'], ['南湖东', -350, 3600, 'U'], ['南城', -2300, 2700, 'U'], ['南湖', -2820, 4860, 'U'], ['香山花园', -2942, 6133, 'U'], ['西南新区', -3020, 7240, 'U']],
    yard: { name: '西南新区停车场', at: '西南新区', tracks: 4 } },
  { id: 4, name: '4号线', color: '#fb8c00', stackOrder: 1, infill: ['安居后路', '物流南路'], role: '机场快线：高铁站—开发区—东城—东港—空港新城（高架）—机场（高架）',
    st: [['高铁站', 760, -4700, 'U'], ['科技大道', 2900, -4650, 'U'], ['北城东', 4150, -3250, 'U'], ['市一医院', 5300, -1700, 'U'], ['东江', 6050, -500, 'U'], ['安居后路', 6093, 477, 'U'], ['世纪东', 6000, 1700, 'U'], ['东港', 6000, 3550, 'U'], ['物流南路', 6340, 5230, 'U'],
      ['空港新城', 7350, 7200, 'E'], ['机场', 8640, 8120, 'E']], express: true,
    yard: { name: '高铁站停车场', at: '高铁站', tracks: 4 } },
  { id: 5, name: '5号线', color: '#8e24aa', stackOrder: 2, infill: ['稻香南路'], role: '江南沿江线：江湾新城—西郊—欢乐谷—滨江南—会展—东郊',
    st: [['江湾新城', -8600, 950, 'U'], ['西江', -6950, 750, 'U'], ['西郊', -5300, 600, 'U'], ['稻香南路', -4000, 450, 'U'], ['和平南路', -2600, 660, 'U'], ['欢乐谷', -1450, 860, 'U'], ['滨江南', -60, 1180, 'U'], ['大剧院', 1150, 1120, 'U'], ['光明桥', 2100, 1050, 'U'],
      ['会展中心', 3150, 1150, 'U'], ['科技大桥', 4500, 600, 'U'], ['世纪东', 6000, 1700, 'U'], ['东江南岸', 7400, 1850, 'U'], ['东郊', 8780, 2390, 'U']],
    yard: { name: '东郊停车场', at: '东郊', tracks: 4 } },
  // 江南横线：一期南湖—东港与西延贯通运营。共享原车站名称、坐标，保留原 1–5 号线全部车站 ID。
  { id: 6, name: '6号线', color: '#008678', stackOrder: 3, keepFeederNames: true, role: '江南横线：西江—南湖—奥体中心—东港',
    st: [['西江', -6950, 750, 'U'], ['书香花园', -6342, 2362, 'U'], ['枫林花园', -6262, 3631, 'U'], ['丹桂小区', -5079, 4528, 'U'], ['桃园里', -3768, 4832, 'U'],
      ['南湖', -2820, 4860, 'U'], ['碧水家园', -1250, 5137, 'U'], ['江山湾', -114, 5228, 'U'], ['天元南大道', 971, 5266, 'U'], ['奥体中心', 2320, 4700, 'U'],
      ['百合华庭东', 3727, 4688, 'U'], ['创新南路', 4620, 3430, 'U'], ['东港', 6000, 3550, 'U']],
    yard: { name: '东港西停车场', at: '东港', tracks: 4 } },
  // 西环联络线：与 3 号线在理工大学、西南新区形成换乘环；本线为双向全停，两端站前折返。
  // 共享车站沿用原名称、坐标和 ID，新站追加在 6 号线后，不改既有接驳公交名称。
  { id: 7, name: '7号线', color: '#c0256d', stackOrder: 4, keepFeederNames: true, role: '西环联络线：站北新城—理工大学—西郊—西南新区—宝塔路',
    st: [['站北新城', 560, -6800, 'U'], ['站前广场西', -710, -5580, 'U'], ['学府大道', -1390, -4880, 'U'], ['弘毅道', -2460, -4930, 'U'], ['大学城东', -3860, -5080, 'U'],
      ['理工大学', -5150, -4250, 'U'], ['锦江里', -5449, -2483, 'U'], ['青年路', -5350, -1180, 'U'], ['西郊', -5300, 600, 'U'], ['清风新村', -4849, 2020, 'U'],
      ['和园苑东', -4710, 3368, 'U'], ['丹桂小区', -5079, 4528, 'U'], ['仓储东路', -5004, 6095, 'U'], ['明珠花园', -4360, 6990, 'U'], ['西南新区', -3020, 7240, 'U'],
      ['南苑北', -1490, 7900, 'U'], ['宝塔路', 340, 7700, 'U']],
    yard: { name: '宝塔路停车场', at: '宝塔路', tracks: 4 } },
  // 东北就业走廊，跨江后接 5 号线；不占用东城车辆段的入段线。
  { id: 8, name: '8号线', color: '#4357be', stackOrder: 5, keepFeederNames: true, role: '东北联络线：北环—北岗新城—科创北—开发区—东城—东江南岸',
    st: [['北环', 720, -8230, 'U'], ['北岗镇', 2150, -8270, 'U'], ['北岗新城', 3820, -7950, 'U'], ['凤凰华庭', 5090, -6960, 'U'],
      ['科创北', 6730, -6500, 'U'], ['开发区', 6440, -4650, 'U'], ['汽配城', 6510, -3130, 'U'], ['东城', 6550, -1760, 'U'],
      ['海德小区', 7600, -580, 'U'], ['滨江北路', 7700, 785, 'U'], ['东江南岸', 7400, 1850, 'U']],
    yard: { name: '北岗停车场', at: '北环', tracks: 4 } },
  // 西部外弧线：从学苑到西城，过江串联李庄和物流园后向东接 7 号线。两端折返，非环行。
  // 医科大学 A 口斜井正落在默认 38 m 闸线上。外移主闸线，梯底单设一组出入口闸机。
  { id: 9, name: '9号线', minPaidHalf: { '医科大学': 46 }, color: '#a56213', stackOrder: 6, keepFeederNames: true, role: '西部外弧线：玉带—科教园—王家镇—江湾新城—李庄—物流园—仓储东路',
    st: [['玉带', -3348, -7838, 'U'], ['晓风新村', -4805, -7336, 'U'], ['书山西路', -6500, -6730, 'U'], ['医科大学', -7100, -5660, 'U'],
      ['科教园', -8350, -5020, 'U'], ['王家镇', -9350, -3400, 'U'], ['西城西', -8940, -1750, 'U'], ['金水路', -8920, -250, 'U'],
      ['江湾新城', -8600, 950, 'U'], ['天悦公馆', -8790, 2320, 'U'], ['李庄', -8750, 3500, 'U'], ['物流港', -8620, 5010, 'U'],
      ['物流园', -8350, 6300, 'U'], ['阳光新村', -7140, 6810, 'U'], ['保税区东', -6110, 6310, 'U'], ['仓储东路', -5004, 6095, 'U']],
    yard: { name: '玉带停车场', at: '玉带', tracks: 4 } },
  { id: 10, name: '10号线', color: '#127c91', stackOrder: 7, maxSpeed: 100, keepFeederNames: true,
    role: '西站机场线 · 科教园—临江西站—江南新区—机场',
    st: [['科教园', -8350, -5020, 'U'], ['学府西路', -8370, -3780, 'U'], ['西环路', -8220, -2600, 'U'], ['晨光南', -8040, -1510, 'U'],
      ['滨江西', -7600, -290, 'U'], ['西江', -6950, 750, 'U'], ['北辰里', -5890, 1430, 'U'], ['清风新村', -4849, 2020, 'U'],
      ['二环西', -3600, 2400, 'U'], ['南城', -2300, 2700, 'U'], ['长青苑', -1200, 2600, 'U'], ['百合西大道', -80, 2790, 'U'],
      ['万象城', 980, 2900, 'U'], ['清泉东路', 1930, 2940, 'U'], ['浣花东路', 2900, 3500, 'U'], ['百合华庭东', 3727, 4688, 'U'],
      ['新区南', 4560, 5670, 'U'], ['润园府', 5440, 6660, 'U'], ['翡翠名苑', 6390, 7470, 'U'], ['空港新城南', 7490, 7940, 'U'],
      ['机场航站楼', 8746, 8101, 'U']],
    yard: { name: '科教园停车场', at: '科教园', tracks: 5 } },
];
// 既有车站的 ID、出入口索引和接驳站名保持原序。新站按线路顺序追加。
const coreStops = new Set();
for (const [id,after,name,x,z] of [
  [1,'凤凰山','玉湖新村',-3330,-953],[1,'东门','步行街东',1903,-1026],
  [3,'文昌路','市民中心西',-176,-3433],[3,'东环北路','双溪西路',2435,-3165],
  [3,'中央公园','兰亭湾南',614,3806],[3,'南城','和平路南段',-2946,3759],
  [5,'欢乐谷','滨江南路',-759,1038]
]) {
  const line=METRO_LINES.find(l=>l.id===id);
  line.st.splice(line.st.findIndex(q=>q[0]===after)+1,0,[name,x,z,'U']);
  (line.infill??=[]).push(name); coreStops.add(name);
}
for (const [id,color,role,route] of [
  [11,'#004585','城北东西线',['锦江里',['莲花新村',-4380,-2330],['双溪路',-3300,-2210],['怡景苑',-2210,-2150],['青松路',-1040,-2260],'北城',['金融中心',1020,-2150],['财富广场',1870,-1910],'中山路','北城东']],
  [12,'#cf3d20','商务区过江线',['科技大道',['科技西街',2070,-4100],'东环北路','财富广场','步行街东',['世贸中心',1990,-120],'光明桥',['江南路',1710,2010],'万象城']],
  [13,'#7736b3','城西南北线',['弘毅道',['弘毅南路',-2410,-4140],'北城西','怡景苑','和平路','和平南路',['江南西路',-2390,1650],'南城']]
]) {
  const st=route.map(q=>typeof q==='string'?METRO_LINES.flatMap(l=>l.st).find(t=>t[0]===q).slice():[...q,'U']);
  METRO_LINES.push({id,name:id+'号线',color,role,st,stackOrder:id-3,maxSpeed:80,keepFeederNames:true,
    yard:{name:route[0]+'停车场',at:route[0],tracks:4}});
}
const LV = { U: UG, E: EL, D: DP };

const segDist = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};

export function buildMetro(city, water, raster, plannedEntrances = false) {
  const roadDist = (x, z, r = 60) => {
    let m = Infinity;
    for (const e of city.edgesNear(x, z, Math.max(r, 400))) {
      const A = city.nodes[e.a], B = city.nodes[e.b];
      const d = segDist(x, z, A.x, A.z, B.x, B.z) - city.edgeHalfWidth(e) - (e.sw || 0);
      if (d < m) m = d;
    }
    return m;
  };
  // 车道（不含人行道）距离
  const laneDist = (x, z) => {
    let m = Infinity;
    for (const e of city.edgesNear(x, z, 400)) {
      const A = city.nodes[e.a], B = city.nodes[e.b];
      const d = segDist(x, z, A.x, A.z, B.x, B.z) - city.edgeHalfWidth(e);
      if (d < m) m = d;
    }
    for (const n of city.nodesNear(x, z, 120)) { const d = Math.hypot(city.nodes[n].x - x, city.nodes[n].z - z) - city.nodeRadius(n); if (d < m) m = d; }
    return m;
  };
  const stations = [], byName = new Map(), lines = [], reserves = [], issues = [];
  // 既有线路插站不占用老站的 ID，也不重命名已有的接驳公交站。
  const infill = new Set(METRO_LINES.flatMap(l => l.infill || []));
  // ---- 1) 平面线形：车站控制点 + 站台直线段（小半径站与终点站插入共线控制点），终点站加站后尾轨 ----
  const AL = METRO_LINES.map(L => {
    // 站台段曲线半径复核：新线形下仍 < R_PLAT 的车站强制拉直后重算
    const force = new Set();
    let A = alignLine(L, force);
    for (let it = 0; it < 3; it++) {
      let more = false;
      L.st.forEach((st, k) => { if (st[3] === 'D' || force.has(k)) return; if (platRadius(A.pts, A.stS[k]) < R_PLAT) { force.add(k); more = true; } });
      if (!more) break;
      A = alignLine(L, force);
    }
    return A;
  });
  // ---- 2) 车站轨面标高：换乘站一条线深埋（叠层十字/T 形换乘），过江段按河床覆土压低 ----
  const levels = AL.map(A => A.L.st.map(st => A.L.id === 10 ? -31 : LV[st[3]]));
  const xfer = new Map();
  AL.forEach((A, li) => A.L.st.forEach((st, k) => { if (st[3] !== 'U') return; if (!xfer.has(st[0])) xfer.set(st[0], []); xfer.get(st[0]).push({ li, k }); }));
  // 工程深埋顺序仅用于确定换乘层位，与是否运营无关。
  const NEED = ST_FLAT * 2 + VC_WIN + (UG - DEEP) / GRADE_UG;   // 相邻站间距下限（一端深埋、一端常规）
  const feasible = (li, k) => { const A = AL[li]; return [k - 1, k + 1].every(j => j < 0 || j >= A.stS.length || Math.abs(A.stS[j] - A.stS[k]) >= NEED); };
  for (const [name, arr] of xfer) {
    if (arr.length < 2) continue;
    const cand = arr.slice().sort((p, q) => (AL[q.li].L.stackOrder - AL[p.li].L.stackOrder) || (AL[q.li].L.id - AL[p.li].L.id));
    const old = cand.filter(c => AL[c.li].L.id !== 10);
    const extension = cand.find(c => AL[c.li].L.id === 10);
    if (extension) {
      levels[extension.li][extension.k] = old.length >= 2 ? -37 : -34;
      if (old.length < 2) continue;
    }
    const pick = old.find(c => feasible(c.li, c.k)) || old[0];
    if (!feasible(pick.li, pick.k)) issues.push({ line: AL[pick.li].L.name, kind: '深埋换乘站站间距不足', station: name, x: 0, z: 0 });
    levels[pick.li][pick.k] = DEEP;
  }
  // 河床（无水深数据：主江按 -8 m、支流按 -6 m 估计）；拱顶覆土 ≥ 1 倍洞径 → 轨面上限
  const riverCap = (x, z) => {
    const d = water.dist(x, z); if (d > RIVER_BANK) return Infinity;
    const nr = water.nearest(x, z), bed = nr && nr.river.half > 80 ? -8 : -6;
    return bed - TUN_OD - (TUN_C + TUN_OD / 2) - VC_SAG;
  };
  for (let li = 0; li < AL.length; li++) {
    const A = AL[li], P = A.pts;
    A.cap = P.map(p => riverCap(p.x, p.z));
    // 车站平坡段内若受河床控制，压低该站
    for (let pass = 0; pass < 2; pass++) {
      const cone = coneMin(P, A.cap, GRADE_UG);
      A.L.st.forEach((st, k) => {
        if (st[3] !== 'U') return;
        let need = Infinity; for (const p of P) if (Math.abs(p.s - A.stS[k]) <= ST_FLAT + VC_WIN / 2 + 5) need = Math.min(need, cone[p.i]);
        if (need < levels[li][k]) levels[li][k] = Math.floor(need);
      });
    }
  }
  // 换乘站两线竖向净距（轨面差 ≥ 9 m）复核
  for (const [, arr] of xfer) if (arr.length > 1) {
    const ys = arr.map(c => levels[c.li][c.k]), lo = Math.min(...ys), hi = Math.max(...ys);
    if (hi - lo < 9) { const c = arr[ys.indexOf(lo)]; levels[c.li][c.k] = hi - 10; }
  }
  // ---- 3) 纵断面 ----
  for (let li = 0; li < AL.length; li++) {
    const A = AL[li], L = A.L, pts = A.pts, stS = A.stS, ys = levels[li];
    const pin = new Uint8Array(pts.length);
    const y = new Float64Array(pts.length);
    const ramps = [];
    for (let k = 0; k < stS.length - 1; k++) {
      const ka = L.st[k][3], kb = L.st[k + 1][3];
      if (ka === 'U' && kb === 'U') continue;
      if (ys[k] === ys[k + 1]) continue;
      // 地下 ↔ 高架/车辆段：洞口坡道（困难地段 35‰），位置搜索使敞口/低净空段不压路、不入水
      const a = stS[k] + ST_FLAT + VC_WIN / 2, b = stS[k + 1] - (kb === 'D' ? 10 : ST_FLAT + VC_WIN / 2), Lr = Math.abs(ys[k + 1] - ys[k]) / GRADE;
      const yr = (s1, ss) => ys[k] + (ys[k + 1] - ys[k]) * Math.max(0, Math.min(1, (ss - s1) / Lr));
      let best = null;
      for (let s1 = a; s1 <= Math.max(a, b - Lr); s1 += 15) {
        let cost = 0;
        for (const p of pts) {
          if (p.s < a - 75 || p.s > b + 75) continue;
          if ((p.s | 0) % 10 > 5) continue;
          const yy = yr(s1, p.s);
          if (yy <= -6.6 || yy >= 7.5) continue;
          if (laneDist(p.x, p.z) < 7) cost += 10;
          if (water.dist(p.x, p.z) < 8) cost += 10;
          if (raster.ch(p.x, p.z) !== 'X') cost += 0.3;
        }
        if (!best || cost < best.cost) best = { s1, cost };
      }
      ramps.push({ k, s1: best.s1, Lr, y0: ys[k], y1: ys[k + 1] });
    }
    const F = ST_FLAT + VC_WIN / 2;   // 期望平坡半长（平滑后车站主体段仍为平坡）
    const yAt = (ss) => {
      if (ss <= stS[0]) return ys[0];
      let k = 0; while (k < stS.length - 1 && stS[k + 1] < ss) k++;
      if (k >= stS.length - 1) return ys[ys.length - 1];
      const r = ramps.find(q => q.k === k);
      if (r) return r.y0 + (r.y1 - r.y0) * Math.max(0, Math.min(1, (ss - r.s1) / r.Lr));
      const ya = ys[k], yb = ys[k + 1];
      if (L.st[k][3] !== 'U' || L.st[k + 1][3] !== 'U') return ya;
      const a = stS[k] + F, b = stS[k + 1] - F;
      if (ss <= a) return ya; if (ss >= b) return yb;
      const t = (ss - a) / (b - a);
      if (Math.abs(ya - yb) < 0.5) {   // 同标高：V 形排水坡，最低点下凹 3 m
        const D = Math.min(SAG, GRADE_UG * (b - a) / 2);
        return ya - D * (1 - Math.abs(2 * t - 1));
      }
      if ((ya - yb) / (b - a) > GRADE_UG + 1e-6 || (yb - ya) / (b - a) > GRADE_UG + 1e-6) issues.push({ line: L.name, kind: '区间坡度超限', s: Math.round(ss), x: 0, z: 0 });
      return ya + (yb - ya) * t;   // 异标高：单面坡（流向低端车站排水）
    };
    pts.forEach((p, i) => {
      y[i] = yAt(p.s);
      for (let k = 0; k < stS.length; k++) if (L.st[k][3] !== 'D' && Math.abs(p.s - stS[k]) <= ST_FLAT) { pin[i] = 1; y[i] = ys[k]; }
      if (p.s < stS[0] || (L.st[stS.length - 1][3] !== 'D' && p.s > stS[stS.length - 1])) pin[i] = 1;   // 尾轨平坡
    });
    // 河床覆土上限（锥形包络，坡度 ≤ GRADE_UG）
    const cone = coneMin(pts, A.cap, GRADE_UG);
    pts.forEach((p, i) => { if (!pin[i] && cone[i] < y[i]) y[i] = cone[i]; else if (pin[i] && cone[i] < y[i] - 0.01) issues.push({ line: L.name, kind: '车站覆土不足', s: Math.round(p.s), x: Math.round(p.x), z: Math.round(p.z) }); });
    // 竖曲线：滑动平均（窗长 VC_WIN），车站平坡段固定
    const W = Math.round(VC_WIN / 10), pre = new Float64Array(pts.length + 1);
    for (let i = 0; i < pts.length; i++) pre[i + 1] = pre[i] + y[i];
    const ysm = y.slice();
    for (let i = 0; i < pts.length; i++) {
      if (pin[i]) continue;
      const i0 = i - W, i1 = i + W;
      let sum = pre[Math.min(pts.length, i1 + 1)] - pre[Math.max(0, i0)];
      if (i0 < 0) sum += -i0 * y[0];
      if (i1 >= pts.length) sum += (i1 - pts.length + 1) * y[pts.length - 1];
      ysm[i] = sum / (2 * W + 1);
    }
    pts.forEach((p, i) => { p.y = +ysm[i].toFixed(3); });
    A.levels = ys;
  }
  for (let li = 0; li < AL.length; li++) {
    const { L, pts, stS, levels: ys } = AL[li], len = pts[pts.length - 1].s;
    for (let i = 0; i < pts.length; i++) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; pts[i].h = Math.atan2(b.x - a.x, b.z - a.z); delete pts[i].i; }
    // 最小曲线半径
    let minR = Infinity;
    for (let i = 4; i < pts.length - 4; i += 4) {
      const a = pts[i - 4], b = pts[i], c = pts[i + 4];
      const ab = Math.hypot(b.x - a.x, b.z - a.z), bc = Math.hypot(c.x - b.x, c.z - b.z), ca = Math.hypot(a.x - c.x, a.z - c.z);
      const area2 = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
      if (area2 > 1e-6) minR = Math.min(minR, ab * bc * ca / (2 * area2));
    }
    // 修复轮 3（S16）：3、4、5 号线没有车辆段（地面车辆段要 460 × 150 m 的用地，得改用地栅格并重新生成路网，这一轮不动）。
    // 给它们各配一处“停车场”：就是终点站后面的尽端存车线（运营里收车的列车本来就停在那里，ops.js 的 'stabled'），
    // 现在有了名字，线路信息里会写出来。大修仍回 1、2 号线的车辆段。
    // 修复轮 3（S17）：4 号线是“快线”——最高 100 km/h，沿途站站停，不是跳站的大站快车；界面上写成“快线 · 站站停”。
    const line = { id: L.id, name: L.name, color: L.color, status: 'operating', role: L.role, express: !!L.express, maxSpeed: L.maxSpeed, yard: L.yard ? { ...L.yard } : null, track: pts, length: len, minRadius: Math.round(minR), stations: [], depot: null, tail: { start: stS[0] > 1, end: L.st[L.st.length - 1][3] !== 'D' } };
    L.st.forEach((st, k) => {
      const [name, x0, z0, kind] = st;
      if (kind === 'D') { const p = pts[pts.length - 1]; line.depot = { ...L.depot, name, x: p.x, z: p.z, h: p.h, w: 460, d: 150, s: +stS[k].toFixed(1) }; return; }
      let S = byName.get(name);
      const p = pts.reduce((m, q) => (Math.abs(q.s - stS[k]) < Math.abs(m.s - stS[k]) ? q : m), pts[0]);
      if (!S) {
        S = { id: stations.length, createdOnLine: L.id, name, x: p.x, z: p.z, h: p.h, kind: kind === 'E' ? 'elevated' : 'underground', y: kind === 'E' ? EL : UG, railY: {}, lines: [], platform: { len: 120, type: kind === 'E' ? 'side' : 'island' }, entrances: [], vents: [] };
        if (L.keepFeederNames || infill.has(name)) S.keepFeederName = true;   // 新站接入已有公交站；既有换乘站沿用原设置
        stations.push(S); byName.set(name, S);
      }
      if (L.minPaidHalf?.[name]) (S.minPaidHalf ??= {})[L.id] = L.minPaidHalf[name];
      S.lines.push(L.id);
      S.railY[L.id] = ys[k];
      (S.lineKinds ??= {})[L.id] = kind === 'E' ? 'elevated' : 'underground';
      S.y = Math.max(...Object.values(S.railY));
      line.stations.push({ station: S.id, s: +stS[k].toFixed(1), y: ys[k] });
    });
    lines.push(line);
  }
  // 跑图顺序只看 line.stations；全局 ID 则先保留原网及新线，再追加区间加站。
  // 此时尚未创建出入口、公交换乘、存档引用或站内图，仅需重映射线路内的 ID。
  if (infill.size) {
    const remap = [];
    const rank=s=>coreStops.has(s.name)||s.createdOnLine>10 ? 3 : s.createdOnLine===10 ? 2 : Number(infill.has(s.name));
    stations.sort((a,b)=>rank(a)-rank(b));
    stations.forEach((s, id) => { remap[s.id] = id; s.id = id; });
    for (const l of lines) for (const q of l.stations) q.station = remap[q.station];
  }
  // ---- 出入口与风亭（地下站）；高架站出入口为楼梯塔 ----
  const allEnt = [];
  const freeSpot = (x, z, rad, rr = rad) => water.dist(x, z) > 20 + rad && roadDist(x, z) > rr && !allEnt.some(o => Math.hypot(o.x - x, o.z - z) < 14) && !city.landmarks.some(l => l.res && Math.abs(l.x - x) < 260 && Math.abs(l.z - z) < 260 && inLm(l, x, z, rad + 4));
  // 出入口亭地面占位（亭局部 a∈[-5.4,5.0]、b∈±2.75，另含 +f 端 1.5 m 进出空间）：不压人行道 / 车行道，不入水，不压地标保留区
  const kioskGround = (x, z, h, EL) => {
    const fx = Math.sin(h), fz = Math.cos(h), rx = -fz, rz = fx;
    const rd = (x, z) => { let m = Infinity; for (const [ax, az, bx, bz, w] of EL) { const d = segDist(x, z, ax, az, bx, bz) - w; if (d < m) m = d; } return m; };
    if (rd(x, z) < 2.4) return false;
    for (const [a, b] of [[-5.5, -2.75], [-5.5, 2.75], [6.5, -2.75], [6.5, 2.75], [0, -2.75], [0, 2.75]]) if (rd(x + fx * a + rx * b, z + fz * a + rz * b) < 0.05) return false;
    if (!(water.dist(x, z) > 25.2)) return false;
    return !city.landmarks.some(l => l.res && Math.abs(l.x - x) < 260 && Math.abs(l.z - z) < 260 && inLm(l, x, z, 9.2));
  };
  const kioskCands = (S) => {
    const out = [], near = city.edgesNear(S.x, S.z, 800).filter(f => { const A = city.nodes[f.a], B = city.nodes[f.b]; return segDist(S.x, S.z, A.x, A.z, B.x, B.z) < 320; });
    // 车站附近道路（含人行道宽）线段表，供占位检查
    const EL = near.map(f => { const A = city.nodes[f.a], B = city.nodes[f.b]; return [A.x, A.z, B.x, B.z, city.edgeHalfWidth(f) + (f.sw || 0)]; });
    for (const e of near) {
      if (e.closed || e.bridge || !(e.sw > 0)) continue;
      const A = city.nodes[e.a], B = city.nodes[e.b], nx = -e.dir.z, nz = e.dir.x, off = city.edgeHalfWidth(e) + e.sw + 3.0, h0 = Math.atan2(e.dir.x, e.dir.z);
      if (segDist(S.x, S.z, A.x, A.z, B.x, B.z) > 300) continue;
      const t0 = city.nodeRadius(e.a) + 9, t1 = e.length - city.nodeRadius(e.b) - 9;
      for (let t = t0; t <= t1; t += 7) {
        const qx = A.x + e.dir.x * t, qz = A.z + e.dir.z * t;
        for (const sg of [1, -1]) {
          const x = qx + nx * sg * off, z = qz + nz * sg * off, d = Math.hypot(x - S.x, z - S.z);
          if (d > 280) continue;
          for (const flip of [0, 1]) {
            const h = flip ? h0 + Math.PI : h0;
            if (!kioskGround(x, z, h, EL)) continue;
            out.push({ x: +x.toFixed(2), z: +z.toFixed(2), h: Math.atan2(Math.sin(h), Math.cos(h)), face: flip ? -sg : sg, edge: e.id, d });
          }
        }
      }
    }
    return out.sort((a, b) => a.d - b.d);
  };
  for (const S of stations) {
    const fx = Math.sin(S.h), fz = Math.cos(S.h), rx = -fz, rz = fx;
    const cands = [];
    for (const along of [-48, 48, -20, 20]) for (const side of [-1, 1]) {
      const px = S.x + fx * along + rx * side * 18, pz = S.z + fz * along + rz * side * 18;
      // 投影到最近的有人行道道路
      let best = null, bd = 260;
      for (const e of city.edgesNear(px, pz, 400)) {
        if (e.closed || e.bridge || !(e.sw > 0)) continue;
        const A = city.nodes[e.a], B = city.nodes[e.b];
        const dx = B.x - A.x, dz = B.z - A.z, L2 = dx * dx + dz * dz, t = Math.max(0.15, Math.min(0.85, ((px - A.x) * dx + (pz - A.z) * dz) / L2));
        const qx = A.x + dx * t, qz = A.z + dz * t, d = Math.hypot(px - qx, pz - qz);
        if (d < bd) { bd = d; best = { e, qx, qz, t }; }
      }
      if (!best) continue;
      const e = best.e, nx = -e.dir.z, nz = e.dir.x;
      const sg = ((px - best.qx) * nx + (pz - best.qz) * nz) >= 0 ? 1 : -1;
      const off = city.edgeHalfWidth(e) + e.sw + 3.0;
      const x = best.qx + nx * sg * off, z = best.qz + nz * sg * off;
      cands.push({ x, z, h: Math.atan2(e.dir.x, e.dir.z), face: sg, edge: e.id, d: Math.hypot(x - S.x, z - S.z) });
    }
    cands.sort((a, b) => a.d - b.d);
    const labels = 'ABCDEFGH';
    // 高架站只建楼梯塔，不把新增街道旁的候选点误作地下站亭。
    // 原外围无道路时未触发；空港补路后地下亭会引用不存在的地下站主体。
    for (const c of (S.kind === 'elevated' ? [] : cands)) {
      if (S.entrances.length >= 4) break;
      if (c.d > 300) continue;
      if (!freeSpot(c.x, c.z, 5.2, 2.4)) continue;
      const ent = { x: c.x, z: c.z, h: c.h, face: c.face, label: labels[S.entrances.length] + '口', edge: c.edge };
      S.entrances.push(ent); allEnt.push(ent);
      reserves.push({ x: c.x, z: c.z, r: 9 });
    }
    if (S.kind === 'elevated') for (const [along, side] of [[-35, 1], [35, -1], [-35, -1], [35, 1]]) {
      if (S.entrances.filter(e => e.stair).length >= 2) break;
      const x = S.x + fx * along + rx * side * 15, z = S.z + fz * along + rz * side * 15;
      if (!freeSpot(x, z, 5, 3)) continue;
      const ent = { x, z, h: S.h + Math.PI / 2, face: side, label: 'ABCDEFGH'[S.entrances.length] + '口', stair: true };
      S.entrances.push(ent); allEnt.push(ent); reserves.push({ x, z, r: 9 });
    }
    // 候选出入口位置（地下站）：附近有人行道的道路两侧、人行道外侧 3 m，沿路每 7 m 一个，两种楼梯朝向。
    // 由 metro/layout.js 的 refineEntrances() 结合车站结构（站厅范围、站台楼扶梯开孔、主体、其它斜井）筛选，替换几何上无法布置的出入口
    if (S.kind === 'underground' && !plannedEntrances) {
      const candidates = kioskCands(S);
      // Airport terminal approaches use the forecourt, not a roadside kiosk constraint.
      if (S.name === '机场航站楼') for (const a of [-85,85,-55,55,-110,110]) for (const b of [16,-16,27,-27,50,-50]) {
        const x=S.x+fx*a+rx*b, z=S.z+fz*a+rz*b;
        if (!freeSpot(x,z,8,4) || !kioskGround(x,z,S.h,[])) continue;
        candidates.push({x,z,h:S.h+(a>0?Math.PI:0),face:1,d:Math.hypot(a,b)});
      }
      Object.defineProperty(S, '_cands', { value: candidates, enumerable:false, configurable:true });
    }
    if (S.kind === 'underground') for (const along of [-75, 75]) {
      for (const side of [1, -1]) {
        let ok = false;
        for (const lat of [34, 50, 70]) {
          const x = S.x + fx * along + rx * side * lat, z = S.z + fz * along + rz * side * lat;
          if (freeSpot(x, z, 7.5)) { S.vents.push({ x, z, h: S.h }); reserves.push({ x, z, r: 11 }); allEnt.push({ x, z }); ok = true; break; }
        }
        if (ok) break;
      }
    }
  }
  // ---- 地面以上结构的保留走廊（地块避让）与桥墩位置 ----
  for (const line of lines) {
    const T = line.track;
    line.piers = [];
    let lastPier = -1e9;
    for (let i = 0; i < T.length; i++) {
      const p = T[i];
      if (p.y > -6.5) { if (i % 3 === 0) reserves.push({ x: p.x, z: p.z, r: p.y > 7.5 ? 9 : 11, corridor: true, y: p.y }); }
      // 敞口段/低矮段不得与道路相交
      if (p.y > -6 && p.y < 7.5 && laneDist(p.x, p.z) < 6) issues.push({ line: line.name, s: Math.round(p.s), y: p.y, x: Math.round(p.x), z: Math.round(p.z), kind: '低净空段压路' });
      // 桥墩：高架段每 ~30m，避开车行道
      if (p.y >= 4 && p.s - lastPier >= 30) {
        if (laneDist(p.x, p.z) > 2.2 && water.dist(p.x, p.z) > 4) { line.piers.push({ x: p.x, z: p.z, y: p.y, h: p.h }); lastPier = p.s; }
        else if (p.s - lastPier > 75) issues.push({ line: line.name, s: Math.round(p.s), kind: '跨度过大', x: Math.round(p.x), z: Math.round(p.z) });
      }
    }
    // 洞口（y 由负转正前 -6..0 段起点）
    line.portals = [];
    for (let i = 1; i < T.length; i++) if ((T[i - 1].y < -6) !== (T[i].y < -6)) line.portals.push({ x: T[i].x, z: T[i].z, h: T[i].h, s: T[i].s, dir: T[i].y > T[i - 1].y ? 1 : -1 });
    if (line.depot) reserves.push({ x: line.depot.x, z: line.depot.z, r: 230, depot: true });
  }
  for (const S of stations) if (S.kind === 'elevated') reserves.push({ x: S.x, z: S.z, r: 40 });
  const M = { lines, stations, reserves, issues, laneDist, roadDist };
  // 供 refineEntrances（metro/layout.js）使用：出入口亭 / 风亭地面条件（不含间距）
  Object.defineProperty(M, '_kioskGround', { value: (x, z, h) => { const EL = city.edgesNear(x, z, 400).filter(f => { const A = city.nodes[f.a], B = city.nodes[f.b]; return segDist(x, z, A.x, A.z, B.x, B.z) < 60; }).map(f => { const A = city.nodes[f.a], B = city.nodes[f.b]; return [A.x, A.z, B.x, B.z, city.edgeHalfWidth(f) + (f.sw || 0)]; }); return kioskGround(x, z, h, EL); }, enumerable: false });
  Object.defineProperty(M, '_ventGround', { value: (x, z) => water.dist(x, z) > 27.5 && roadDist(x, z) > 7.5 && !city.landmarks.some(l => l.res && Math.abs(l.x - x) < 260 && Math.abs(l.z - z) < 260 && inLm(l, x, z, 11.5)), enumerable: false });
  return M;
}

function inLm(l, x, z, pad) {
  const c = Math.cos(l.rot || 0), s = Math.sin(l.rot || 0), dx = x - l.x, dz = z - l.z, a = dx * c - dz * s, b = dx * s + dz * c;
  return a > l.res[0][0] - pad && a < l.res[0][1] + pad && b > l.res[1][0] - pad && b < l.res[1][1] + pad;
}

// 平面线形：车站控制点；站台曲线半径 < R_PLAT 或终点站时插入共线控制点；终点站（无车辆段一端）加尾轨
function alignLine(L, force = new Set()) {
  const st = L.st, n = st.length;
  const base = smoothPolyline(st.map(q => [q[1], q[2]]), 5);
  let s = 0; base.forEach((p, i) => { if (i) s += Math.hypot(p.x - base[i - 1].x, p.z - base[i - 1].z); p.s = s; });
  const near = (x, z) => { let bi = 0, bd = Infinity; base.forEach((p, i) => { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; bi = i; } }); return bi; };
  const rad = (i) => {
    const a = base[Math.max(0, i - 6)], b = base[i], c = base[Math.min(base.length - 1, i + 6)];
    const ab = Math.hypot(b.x - a.x, b.z - a.z), bc = Math.hypot(c.x - b.x, c.z - b.z), ca = Math.hypot(a.x - c.x, a.z - c.z);
    const A2 = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    return A2 < 1e-6 ? 1e9 : ab * bc * ca / (2 * A2);
  };
  const lastSt = st[n - 1][3] === 'D' ? n - 2 : n - 1;
  const knots = [];   // {x, z, tx, tz}：位置 + 单位切向
  const tanAt = (i) => { const a = base[Math.max(0, i - 1)], b = base[Math.min(base.length - 1, i + 1)], Lt = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / Lt, (b.z - a.z) / Lt]; };
  for (let k = 0; k < n; k++) {
    const [, x, z, kind] = st[k];
    const i = near(x, z), [tx, tz] = tanAt(i);
    if (kind === 'D') { knots.push({ x, z, tx, tz }); continue; }
    let mr = Infinity; for (let j = Math.max(6, i - 13); j <= Math.min(base.length - 7, i + 13); j++) mr = Math.min(mr, rad(j));
    let back = [], fwd = [];
    if (k === 0) { back = [TAIL]; fwd = [TERM_STRAIGHT[TERM_STRAIGHT.length - 2]]; }
    else if (k === lastSt) { back = [TERM_STRAIGHT[TERM_STRAIGHT.length - 2]]; fwd = st[n - 1][3] === 'D' ? [100] : [TAIL]; }
    else if (mr < R_PLAT || force.has(k)) { back = [100]; fwd = [100]; }
    for (const d of back) knots.push({ x: x - tx * d, z: z - tz * d, tx, tz });
    knots.push({ x, z, tx, tz });
    for (const d of fwd) knots.push({ x: x + tx * d, z: z + tz * d, tx, tz });
  }
  // 三次 Hermite（切向模长 = 弦长），保证切向连续；共线控制点之间为严格直线
  const pts = [];
  for (let j = 0; j + 1 < knots.length; j++) {
    const A = knots[j], B = knots[j + 1], c = Math.hypot(B.x - A.x, B.z - A.z), m = Math.max(1, Math.ceil(c / 5));
    for (let q = 0; q < m; q++) {
      const t = q / m, t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
      pts.push({ x: h00 * A.x + h10 * A.tx * c + h01 * B.x + h11 * B.tx * c, z: h00 * A.z + h10 * A.tz * c + h01 * B.z + h11 * B.tz * c });
    }
  }
  pts.push({ x: knots[knots.length - 1].x, z: knots[knots.length - 1].z });
  s = 0; pts.forEach((p, i) => { if (i) s += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z); p.s = s; p.i = i; });
  const stS = st.map(q => { let bi = 0, bd = Infinity; pts.forEach((p, i) => { const d = Math.hypot(p.x - q[1], p.z - q[2]); if (d < bd) { bd = d; bi = i; } }); return pts[bi].s; });
  return { L, pts, stS };
}

// 上限锥形包络：out[i] = min_j (cap[j] + g·|s_i − s_j|)
function coneMin(pts, cap, g) {
  const n = pts.length, out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = cap[i];
  for (let i = 1; i < n; i++) out[i] = Math.min(out[i], out[i - 1] + g * (pts[i].s - pts[i - 1].s));
  for (let i = n - 2; i >= 0; i--) out[i] = Math.min(out[i], out[i + 1] + g * (pts[i + 1].s - pts[i].s));
  return out;
}

// 站台段（±60 m）最小曲线半径
function platRadius(pts, s0) {
  let mr = Infinity;
  for (let i = 6; i < pts.length - 6; i++) {
    if (Math.abs(pts[i].s - s0) > 60) continue;
    const a = pts[i - 6], b = pts[i], c = pts[i + 6];
    const ab = Math.hypot(b.x - a.x, b.z - a.z), bc = Math.hypot(c.x - b.x, c.z - b.z), ca = Math.hypot(a.x - c.x, a.z - c.z);
    const A2 = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    if (A2 > 1e-6) mr = Math.min(mr, ab * bc * ca / (2 * A2));
  }
  return mr;
}
