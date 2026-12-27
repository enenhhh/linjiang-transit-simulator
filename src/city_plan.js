// 临江市城市规划数据（手工设计的骨架 + 片区参数）。坐标：x 向东，z 向南，单位米。
// 24km × 24km地图：主城区约18.8km × 16.8km（原14km × 12km核心 + 中环外一圈新城区），外围为绿带、村镇与农田。
import { EXPANSION_DISTRICTS, EXPANSION_SKELETON, EXPANSION_PARKS, EXPANSION_OUTER, EXPANSION_POIS } from './city_expansion.js';
export { EXPANSION_RESERVES } from './city_expansion.js';
import { EXPANSION_BUS_LINES, EXPANSION_BUS_POIS } from './city_expansion_bus.js';
import { METRO_BUS_LINES, METRO_BUS_POIS } from './city_metropolis_bus.js';
import { R3_BUS_LINES, R3_LINE_PATCH } from './city_round3_bus.js';
import { MAIN_AREA, RING_NAME, METRO_DISTRICTS, METRO_DISTRICT_PATCH, METRO_SKELETON, METRO_SKELETON_PATCH, METRO_PARKS, METRO_OUTER } from './city_metropolis.js';
export { MAIN_AREA, RING_NAME };
// 原 14×12 km 核心包络（旧核心的地块/功能区采样顺序仍按它执行）
export const LEGACY_CORE = { minX: -7200, maxX: 7200, minZ: -6300, maxZ: 6900 };

export const CITY_NAME = '临江市';
// 无轨属性必须在线路寻路前可用；选择全程主/次干道的干线（从 4路/41路 挪到 5路/18路，保留 9路），避免无轨进入单车道窄支路。
export const TROLLEY_LINES = ['5路', '9路', '18路'];
export const BOUNDS = { minX: -12000, maxX: 12000, minZ: -12000, maxZ: 12000 };
export const CORE = { minX: -11200, maxX: 11200, minZ: -11200, maxZ: 11200 };

// ---------------- 水系 ----------------
export const RIVERS = [
  { id: 'main', name: '沧澜江', half: 115, ctrl: [[-14000, -1200], [-12500, -1080], [-10600, -900], [-8000, -700], [-6000, -250], [-4200, 0], [-2800, 200], [-1600, 330], [-600, 650], [200, 880], [1000, 800], [1800, 500], [2600, 0], [3400, -450], [4400, -600], [5400, -350], [6600, 300], [8000, 1200], [10600, 1800], [12500, 2140], [14000, 2400]] },
  { id: 'trib', name: '玉带河', half: 38, ctrl: [[-3150, -14000], [-2950, -12300], [-2700, -9600], [-2500, -7000], [-2100, -5200], [-1700, -3700], [-1450, -2400], [-1500, -1200], [-1580, -200], [-1610, 300]] },
];

// ---------------- 骨架道路 ----------------
// pts：控制点；smooth：Catmull-Rom 平滑后按 seg 米切分；bridges：依次跨越水面时的桥名/类型
// ring：闭合；river：沿河偏移生成（{river, off, x0, x1}）
const ell = (cx, cz, rx, rz, n, wob, ph = 0) => {
  const out = [];
  for (let k = 0; k < n; k++) {
    const a = k / n * Math.PI * 2, w = 1 + wob * Math.sin(a * 3 + ph) + wob * 0.6 * Math.sin(a * 5 + 1.7 + ph);
    out.push([Math.round(cx + Math.cos(a) * rx * w), Math.round(cz + Math.sin(a) * rz * w)]);
  }
  return out;
};
export const OLD_CENTER = [-80, -700];
export const OLD_RING = ell(-80, -700, 1150, 900, 28, 0.035);

const SKELETON_BASE = [
  // —— 环路 ——
  { name: '二环路', cls: 'arterial', ring: true, smooth: true, seg: 160, bridges: [['科技大桥', 'arch'], ['西江大桥', 'beam']],
    pts: [[-3380, -500], [-3500, -1600], [-3650, -2600], [-3300, -3500], [-2400, -4050], [-1000, -4200], [600, -4060], [2000, -4100], [3300, -3800], [4200, -3000], [4500, -1900], [4350, -1000],
      [4250, 200], [4500, 1300], [4700, 2600], [4300, 3800], [3200, 4500], [1800, 4700], [300, 4500], [-1200, 4400], [-2600, 4000], [-3500, 3100], [-3800, 2000], [-3600, 1100], [-3500, 700]] },
  { name: RING_NAME, cls: 'expressway', ring: true, smooth: true, seg: 260, outer: true, bridges: [['中环东江大桥', 'beam'], ['中环西江大桥', 'beam']],
    pts: [[-7300, -4600], [-5700, -6500], [-2000, -7050], [2000, -6950], [5600, -6650], [7400, -4700], [7750, -600], [7650, 3000], [6700, 6250], [3000, 6950], [-1500, 7050], [-5500, 6650], [-7450, 4500], [-7750, 1500], [-7600, -1200]] },
  { name: '环城路', cls: 'secondary', ring: true, smooth: true, seg: 110, pts: OLD_RING, style: 'old' },
  // —— 滨江 / 滨河 ——
  { name: '滨江北路', cls: 'arterial', river: { river: 'main', off: -165, x0: -7350, x1: 7250 }, seg: 150, bridges: [['玉带桥', 'beam']] },
  { name: '滨江南路', cls: 'arterial', river: { river: 'main', off: 165, x0: -7300, x1: 7300 }, seg: 150 },
  { name: '玉带河西路', cls: 'secondary', river: { river: 'trib', off: 85, z0: -5600, z1: -260 }, seg: 120 },
  { name: '玉带河东路', cls: 'secondary', river: { river: 'trib', off: -85, z0: -5600, z1: -260 }, seg: 120 },
  // —— 东西向干道 ——
  { name: '学府大道', cls: 'arterial', smooth: true, seg: 170, bridges: [['学府桥', 'beam']], pts: [[-7400, -3950], [-5400, -3800], [-3700, -3720], [-2700, -4250], [-1500, -4650], [-500, -4840], [350, -4860]] },
  { name: '科技大道', cls: 'arterial', smooth: true, seg: 170, pts: [[850, -4860], [2400, -4800], [4200, -4600], [5800, -4330], [7500, -4120]] },
  { name: '中山路', cls: 'arterial', smooth: true, seg: 160, bridges: [['中山桥', 'beam']], pts: [[-7550, -2300], [-5400, -2260], [-3600, -2360], [-2400, -2230], [-1300, -2080], [0, -2020], [1150, -2110], [2600, -2420], [4450, -2520], [5900, -2700], [7650, -2900]] },
  { name: '西城大道', cls: 'arterial', smooth: true, seg: 160, bridges: [['西门桥', 'beam']], pts: [[-7650, -1250], [-5500, -1110], [-4000, -960], [-2600, -860], [-1900, -780], [-1225, -700]] },
  { name: '光明大道', cls: 'arterial', smooth: true, seg: 160, pts: [[1060, -700], [2000, -1000], [3200, -1340], [4460, -1500], [5850, -1600], [7700, -1500]] },
  { name: '世纪大道', cls: 'arterial', smooth: true, seg: 170, pts: [[-7700, 2450], [-5200, 2300], [-3800, 2080], [-2550, 2000], [-900, 1960], [380, 1830], [2250, 1960], [3600, 1760], [4650, 1900], [6150, 1720], [7650, 1820]] },
  { name: '南湖路', cls: 'secondary', smooth: true, seg: 160, pts: [[-7400, 4800], [-5000, 4720], [-2850, 4930], [-700, 5180], [1400, 5260], [2470, 5180]] },
  { name: '东湖路', cls: 'secondary', smooth: true, seg: 160, pts: [[2470, 5180], [3900, 5020], [5200, 4800], [6200, 4720], [7600, 4700]] },
  { name: '市民路', cls: 'secondary', smooth: true, seg: 150, pts: [[-1700, -3460], [-800, -3480], [450, -3480], [1600, -3440], [2600, -3330]] },
  // —— 南北向干道 ——
  { name: '人民大道', cls: 'arterial', smooth: true, seg: 160, pts: [[-60, -1580], [150, -2500], [400, -3150], [450, -3480]] },
  { name: '站前大道', cls: 'arterial', smooth: false, seg: 160, pts: [[600, -4060], [600, -4440], [600, -4815]] },
  { name: '北大街', cls: 'secondary', style: 'old', smooth: false, seg: 120, pts: [[-60, -1580], [-70, -1150], [-80, -700]] },
  { name: '南大街', cls: 'secondary', style: 'old', smooth: false, seg: 120, pts: [[-80, -700], [-90, -250], [-100, 180]] },
  { name: '西大街', cls: 'secondary', style: 'old', smooth: false, seg: 120, pts: [[-1225, -700], [-650, -700], [-80, -700]] },
  { name: '东大街', cls: 'secondary', style: 'old', smooth: false, seg: 120, pts: [[-80, -700], [500, -700], [1060, -700]] },
  { name: '人民南路', cls: 'arterial', smooth: false, seg: 150, pts: [[-100, 180], [-100, 440], [-100, 630]] },
  { name: '中轴大道', cls: 'arterial', boulevard: true, smooth: true, seg: 170, bridges: [['人民大桥', 'cable']], pts: [[-100, 630], [-100, 960], [350, 1800], [1050, 2900], [1800, 4050], [2450, 5150], [2900, 6400], [3150, 7350]] },
  { name: '和平路', cls: 'arterial', smooth: true, seg: 160, bridges: [['和平桥', 'beam']], pts: [[-2400, -2230], [-2500, -860], [-2430, 90], [-2430, 410], [-2550, 2000], [-2700, 3800], [-2950, 5600], [-3000, 7300]] },
  { name: '光明路', cls: 'arterial', smooth: true, seg: 160, pts: [[1700, -2250], [1660, -1050], [1600, 400]] },
  { name: '新华路', cls: 'arterial', boulevard: true, smooth: true, seg: 170, bridges: [['光明桥', 'beam']], pts: [[1600, 400], [1600, 735], [2300, 1960], [3000, 3300], [3700, 4600], [4300, 5800], [4600, 7200]] },
  { name: '建设路', cls: 'arterial', smooth: true, seg: 160, pts: [[2720, -1210], [2800, -2450], [2950, -3850], [3100, -4760], [3300, -7300]] },
  { name: '东风路', cls: 'arterial', smooth: true, seg: 170, bridges: [['东江大桥', 'beam']], pts: [[5650, -7000], [5800, -4380], [5900, -2700], [5850, -1600], [5900, -250], [6000, 120], [6100, 1700], [6200, 3500], [6150, 4720], [6100, 6500]] },
  { name: '青年路', cls: 'secondary', smooth: true, seg: 150, pts: [[-5600, -7000], [-5550, -3800], [-5450, -2260], [-5400, -1110], [-5360, -340]] },
  { name: '西郊路', cls: 'secondary', smooth: true, seg: 150, pts: [[-5300, 20], [-5250, 2310], [-5050, 4720], [-4950, 7200]] },
  { name: '文昌路', cls: 'secondary', smooth: true, seg: 150, pts: [[-850, -4840], [-820, -3480], [-800, -2050], [-740, -1500]] },
  { name: '东环北路', cls: 'secondary', smooth: true, seg: 150, pts: [[1400, -4850], [1500, -3440], [1700, -2250]] },
  { name: '江南路', cls: 'secondary', smooth: true, seg: 150, pts: [[-1250, 640], [-1300, 1960], [-1450, 2600]] },
  { name: '滨湖路', cls: 'secondary', smooth: true, seg: 140, ring: true, pts: [[-1450, 2600], [-700, 2700], [-620, 3400], [-930, 3960], [-1500, 4070], [-2120, 3880], [-2400, 3300], [-2150, 2700]] },
  { name: '会展大道', cls: 'secondary', smooth: true, seg: 150, pts: [[3200, -240], [3350, 1000], [3600, 1760]] },
  // —— 高速与出城道路（外围） ——
  { name: '机场高速', cls: 'highway', outer: true, smooth: true, seg: 300, pts: [[6700, 6250], [7700, 6900], [8550, 7550]] },
  { name: '机场路', cls: 'secondary', outer: true, smooth: false, seg: 200, pts: [[8550, 7550], [8730, 7740], [8900, 7900]] },
  { name: '沿江高速', cls: 'highway', outer: true, smooth: true, seg: 300, pts: [[-7600, -1200], [-8800, -1700], [-10000, -2000]] },
  { name: '沿江高速', cls: 'highway', outer: true, smooth: true, seg: 300, pts: [[7650, 3000], [8800, 3300], [10000, 3500]] },
  { name: '王家路', cls: 'secondary', outer: true, smooth: true, seg: 220, pts: [[-7650, -1250], [-8200, -2600], [-8700, -3200]] },
  { name: '北岗路', cls: 'secondary', outer: true, smooth: true, seg: 220, pts: [[3300, -7300], [3000, -7900], [2600, -8300]] },
  { name: '东湖村路', cls: 'secondary', outer: true, smooth: true, seg: 220, pts: [[7700, -1500], [8300, -1900], [8900, -2600]] },
  { name: '李庄路', cls: 'secondary', outer: true, smooth: true, seg: 220, pts: [[-7700, 2450], [-8300, 2900], [-8800, 3400]] },
  { name: '南郊公路', cls: 'secondary', outer: true, smooth: true, seg: 220, pts: [[3150, 7350], [3100, 7900], [2800, 8400]] },
  { name: '物流园路', cls: 'secondary', outer: true, smooth: true, seg: 220, pts: [[-7400, 4800], [-8100, 5600], [-8500, 6400]] },
  { name: '东郊工业路', cls: 'secondary', outer: true, smooth: true, seg: 220, pts: [[7600, 4700], [8300, 4600], [8900, 4300]] },
  { name: '西郊乡道', cls: 'branch', outer: true, smooth: true, seg: 200, rough: true, pts: [[-8700, -3200], [-9000, -600], [-8900, 1500], [-8800, 3400]] },
  { name: '南郊乡道', cls: 'branch', outer: true, smooth: true, seg: 200, rough: true, pts: [[-3000, 7300], [-1500, 8100], [600, 8300], [2800, 8400]] },
  { name: '北岗乡道', cls: 'branch', outer: true, smooth: true, seg: 200, rough: true, pts: [[-5600, -7000], [-3200, -7900], [-500, -8300], [2600, -8300]] },
  ...EXPANSION_SKELETON,
];
// 主城扩容：按名称修订/删除旧骨架，再追加新骨架
export const SKELETON = [
  ...SKELETON_BASE.filter(r => METRO_SKELETON_PATCH[r.name] !== null).map(r => (METRO_SKELETON_PATCH[r.name] ? { ...r, ...METRO_SKELETON_PATCH[r.name] } : r)),
  ...METRO_SKELETON,
];

// ---------------- 片区（按优先级，先命中者生效） ----------------
// ch：片区代码（与渲染/地块共用）；ang：街网方向（度）；sp：[沿 u, 沿 v] 主街距；sub：细分倍数（次级支路）
// wave：[振幅, 波长]；drop：删路概率；deadOK：允许断头路；cls：[主街, 次街]
const C = (cx, cz, r, n = 18) => { const o = []; for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; o.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); } return o; };
export const DISTRICTS = [
  { id: 'oldtown', ch: 'O', name: '老城区', poly: OLD_RING, ang: 4, sp: [125, 105], sub: 1, wave: [9, 260], jitter: 16, drop: 0.24, deadOK: true, cls: ['branch', 'branch'], bend: 0.6 },
  { id: 'oldsouth', ch: 'O', name: '老城南', poly: [[-1430, -160], [-600, 120], [-100, 230], [600, 160], [1150, -150], [1650, 380], [700, 700], [-100, 640], [-1000, 460], [-1440, 300]], ang: 8, sp: [140, 110], sub: 1, wave: [8, 240], jitter: 14, drop: 0.25, deadOK: true, cls: ['branch', 'branch'], bend: 0.5 },
  { id: 'cbd', ch: 'C', name: 'CBD', poly: [[1000, -1900], [2600, -2420], [4450, -2520], [4500, -1900], [4380, -900], [3500, -560], [2600, -110], [1850, 330], [1500, 450], [1150, -150], [1100, -700]], ang: -22, sp: [230, 200], sub: 1, wave: [0, 0], jitter: 0, drop: 0.04, cls: ['secondary', 'branch'] },
  { id: 'civic', ch: 'V', name: '市政中心', poly: [[-800, -2050], [1150, -2110], [1700, -2250], [1500, -3440], [1700, -4100], [-830, -4190]], ang: 2, sp: [320, 260], sub: 2, wave: [0, 0], jitter: 0, drop: 0.05, cls: ['secondary', 'branch'] },
  { id: 'hsr', ch: 'S', name: '高铁新城', poly: [[-830, -4190], [1700, -4100], [2100, -5600], [-900, -5700]], ang: 0, sp: [340, 300], sub: 1, wave: [0, 0], jitter: 0, drop: 0.05, cls: ['secondary', 'branch'] },
  { id: 'uni', ch: 'U', name: '大学城', poly: [[-7000, -6100], [-2700, -6250], [-2150, -4800], [-2700, -4250], [-3700, -3720], [-7000, -3950]], ang: -6, sp: [470, 400], sub: 1, wave: [55, 520], jitter: 10, drop: 0.18, deadOK: true, cls: ['secondary', 'branch'] },
  { id: 'hospital', ch: 'H', name: '医疗片区', poly: [[4500, -1900], [4450, -2520], [5900, -2700], [7200, -2900], [7200, -1500], [5850, -1600], [4460, -1500]], ang: -8, sp: [300, 250], sub: 1, wave: [12, 600], jitter: 6, drop: 0.08, cls: ['secondary', 'branch'] },
  { id: 'devzone', ch: 'I', name: '开发区', poly: [[1700, -4100], [2000, -4100], [3300, -3800], [4200, -3000], [4450, -2520], [5900, -2700], [7200, -2900], [7300, -6300], [2100, -6400], [2100, -5600]], ang: 10, sp: [480, 380], sub: 1, wave: [0, 0], jitter: 4, drop: 0.12, cls: ['secondary', 'secondary'], wide: true },
  { id: 'xc_n', ch: 'R', name: '西城北', poly: [[-7200, -3950], [-3700, -3720], [-3300, -3500], [-3650, -2600], [-3600, -2360], [-7200, -2300]], ang: -4, sp: [290, 240], sub: 1, wave: [22, 700], jitter: 8, drop: 0.12, deadOK: true, cls: ['secondary', 'branch'] },
  { id: 'bc_w', ch: 'R', name: '北城西', poly: [[-3600, -2360], [-3650, -2600], [-3300, -3500], [-2400, -4050], [-1900, -4150], [-1600, -2300]], ang: 18, sp: [270, 230], sub: 1, wave: [20, 650], jitter: 8, drop: 0.12, deadOK: true, cls: ['secondary', 'branch'] },
  { id: 'xc_m', ch: 'R', name: '西城', poly: [[-7200, -2300], [-3600, -2360], [-2400, -2230], [-1550, -2150], [-1500, -760], [-2600, -860], [-4000, -960], [-7200, -1230]], ang: 3, sp: [280, 230], sub: 1, wave: [18, 760], jitter: 9, drop: 0.12, deadOK: true, cls: ['secondary', 'branch'] },
  { id: 'xc_s', ch: 'R', name: '西城南', poly: [[-7200, -1230], [-4000, -960], [-2600, -860], [-1500, -760], [-1500, 400], [-7200, -500]], ang: 9, sp: [260, 220], sub: 1, wave: [16, 640], jitter: 10, drop: 0.14, deadOK: true, cls: ['secondary', 'branch'] },
  { id: 'bc_m', ch: 'R', name: '北城', poly: [[-1600, -2300], [-1900, -4150], [-830, -4190], [-800, -2050], [1150, -2110], [1000, -1500], [-1400, -1350]], ang: -3, sp: [250, 220], sub: 1, wave: [14, 600], jitter: 8, drop: 0.1, deadOK: true, cls: ['secondary', 'branch'] },
  { id: 'bc_e', ch: 'R', name: '北城东', poly: [[1700, -2250], [2600, -2420], [4450, -2520], [4200, -3000], [3300, -3800], [2000, -4100], [1700, -4100], [1500, -3440]], ang: 14, sp: [270, 240], sub: 1, wave: [16, 700], jitter: 8, drop: 0.1, deadOK: true, cls: ['secondary', 'branch'] },
  { id: 'dc', ch: 'R', name: '东城', poly: [[4460, -1500], [5850, -1600], [7200, -1500], [7200, 350], [5500, -380], [4400, -720], [4380, -900]], ang: 22, sp: [280, 230], sub: 1, wave: [14, 620], jitter: 8, drop: 0.12, deadOK: true, cls: ['secondary', 'branch'] },
  // 江南
  { id: 'park_lake', ch: 'P', name: '南湖公园', poly: C(-1500, 3350, 640), ang: 0, sp: [0, 0], none: true },
  { id: 'expo', ch: 'E', name: '会展片区', poly: [[2700, 1000], [3500, -200], [4300, -450], [4650, 1850], [2600, 1750]], ang: -28, sp: [420, 380], sub: 1, wave: [0, 0], jitter: 0, drop: 0.05, cls: ['secondary', 'secondary'] },
  { id: 'amuse', ch: 'A', name: '滨江游乐带', poly: [[-3420, 220], [-2500, 380], [-1650, 460], [-700, 760], [-700, 1500], [-3550, 1500]], ang: 6, sp: [520, 420], sub: 1, wave: [30, 500], jitter: 0, drop: 0.2, deadOK: true, cls: ['branch', 'branch'] },
  { id: 'culture', ch: 'M', name: '滨江文化带', poly: [[-700, 760], [200, 980], [1000, 940], [1800, 690], [2600, 200], [3500, -200], [2700, 1000], [2600, 1750], [380, 1830], [-700, 1500]], ang: 24, sp: [330, 300], sub: 1, wave: [0, 0], jitter: 0, drop: 0.08, cls: ['secondary', 'branch'] },
  { id: 'sport', ch: 'T', name: '体育中心', poly: [[2560, 4560], [3350, 4560], [3420, 5150], [2600, 5250]], ang: 29, sp: [0, 0], none: true },
  { id: 'xq_n', ch: 'N', name: '江南新区', poly: [[-700, 1500], [380, 1830], [2600, 1750], [4650, 1900], [4700, 2600], [4300, 3800], [3200, 4500], [1800, 4700], [300, 4500], [-600, 4300], [-700, 2600]], ang: 29, sp: [420, 340], sub: 2, wave: [0, 0], jitter: 0, drop: 0.16, cls: ['secondary', 'branch'], boulevard: true },
  { id: 'xq_s', ch: 'N', name: '新区南', poly: [[300, 4500], [1800, 4700], [3200, 4500], [4300, 3800], [4900, 4400], [5300, 6600], [600, 6800], [-300, 5300]], ang: 29, sp: [440, 360], sub: 2, wave: [0, 0], jitter: 0, drop: 0.2, cls: ['secondary', 'branch'], boulevard: true },
  { id: 'logi', ch: 'I', name: '西南物流区', poly: [[-7300, 4750], [-4300, 4730], [-4000, 6800], [-7200, 6600]], ang: -4, sp: [480, 400], sub: 1, wave: [0, 0], jitter: 4, drop: 0.12, cls: ['secondary', 'secondary'], wide: true },
  { id: 'port', ch: 'I', name: '东港工业区', poly: [[4700, 2600], [7300, 1850], [7400, 6400], [5300, 6600], [4900, 4400], [4300, 3800]], ang: 16, sp: [500, 400], sub: 1, wave: [0, 0], jitter: 4, drop: 0.12, cls: ['secondary', 'secondary'], wide: true },
  { id: 'nc_n', ch: 'R', name: '南城北', poly: [[-7200, -480], [-3440, 220], [-3600, 1100], [-3800, 2080], [-7200, 2420]], ang: -8, sp: [270, 230], sub: 1, wave: [18, 680], jitter: 9, drop: 0.13, deadOK: true, cls: ['secondary', 'branch'] },
  { id: 'nc_m', ch: 'R', name: '南城', poly: [[-3550, 1500], [-700, 1500], [-700, 2600], [-600, 4300], [-1200, 4400], [-2600, 4000], [-3500, 3100], [-3800, 2080]], ang: 6, sp: [260, 220], sub: 1, wave: [16, 600], jitter: 9, drop: 0.12, deadOK: true, cls: ['secondary', 'branch'] },
  { id: 'nc_s', ch: 'R', name: '南城外', poly: [[-7200, 2420], [-3800, 2080], [-3500, 3100], [-2600, 4000], [-1200, 4400], [-300, 5300], [600, 6800], [-4000, 6800], [-4300, 4730], [-7300, 4750]], ang: -10, sp: [300, 250], sub: 1, wave: [26, 760], jitter: 10, drop: 0.15, deadOK: true, cls: ['secondary', 'branch'] },
  { id: 'dn', ch: 'R', name: '东南片区', poly: [[4300, -450], [5500, -260], [7300, 350], [7300, 1850], [4700, 2600], [4650, 1900]], ang: 24, sp: [290, 240], sub: 1, wave: [14, 640], jitter: 8, drop: 0.12, deadOK: true, cls: ['secondary', 'branch'] },
  ...EXPANSION_DISTRICTS.map(d => (METRO_DISTRICT_PATCH[d.id] ? { ...d, ...METRO_DISTRICT_PATCH[d.id] } : d)),
  ...METRO_DISTRICTS,
];

// ---------------- 公园 ----------------
export const PARKS = [
  { name: '南湖公园', x: -1500, z: 3350, r: 600, lake: true },
  { name: '凤凰山公园', x: -3000, z: -1450, r: 430 },
  { name: '人民公园', x: -560, z: -1150, r: 150 },
  { name: '中央公园', x: 2150, z: 3150, r: 300 },
  { name: '滨江公园', x: 2300, z: 1250, r: 210 },
  { name: '森林公园', x: -6100, z: -5300, r: 520 },
  { name: '湿地公园', x: 6600, z: 900, r: 260 },
  ...EXPANSION_PARKS,
  ...METRO_PARKS,
];

// ---------------- 地标（rot：局部 b 轴=南向时为 0；plaza 为保留用地 a×b） ----------------
export const LANDMARKS = [
  { id: 'hsr', name: '高铁站', kind: 'hsr', x: 600, z: -4960, rot: 0, w: 240, d: 110, h: 34, res: [[-205, 205], [-240, 140]], stop: ['高铁站', '高铁站南广场', '高铁站东'], zone: 'station' },
  { id: 'gov', name: '市政府', kind: 'gov', x: 450, z: -3650, rot: 0, w: 150, d: 60, h: 48, res: [[-155, 155], [-135, 135]], stop: ['市政府', '市民广场', '市政府东门'], zone: 'cbd' },
  { id: 'tv', name: '电视塔', kind: 'tvtower', x: -3000, z: -1450, rot: 0, w: 40, d: 40, h: 268, res: [[-80, 80], [-80, 80]], stop: ['电视塔', '凤凰山公园', '电视塔东'], zone: 'park' },
  { id: 'stadium', name: '体育中心', kind: 'stadium', x: 2980, z: 4880, rot: -0.5, w: 260, d: 210, h: 42, res: [[-155, 155], [-130, 130]], stop: ['体育中心', '体育中心南门', '奥体西'], zone: 'park' },
  { id: 'expo', name: '会展中心', kind: 'expo', x: 3900, z: 760, rot: 0.35, w: 330, d: 150, h: 30, res: [[-200, 200], [-120, 120]], stop: ['会展中心', '国际博览城', '会展中心东'], zone: 'mall' },
  { id: 'opera', name: '大剧院', kind: 'opera', x: 820, z: 1300, rot: 0.32, w: 190, d: 120, h: 40, res: [[-135, 135], [-100, 100]], stop: ['大剧院', '文化中心', '城市博物馆'], zone: 'mall' },
  { id: 'wheel', name: '欢乐谷', kind: 'wheel', x: -2000, z: 880, rot: -0.1, w: 120, d: 60, h: 98, res: [[-80, 80], [-50, 50]], stop: ['欢乐谷', '摩天轮', '滨江游乐园'], zone: 'park' },
  { id: 'pagoda', name: '文峰塔', kind: 'pagoda', x: 520, z: 430, rot: 0, w: 26, d: 26, h: 52, res: [[-40, 40], [-40, 40]], stop: ['文峰塔', '古塔公园'], zone: 'park' },
  { id: 'gate', name: '南门城楼', kind: 'gate', onRoad: '南大街', x: -95, z: 70, rot: 0, w: 52, d: 16, h: 22, res: [[-60, 60], [-14, 14]], stop: ['南门城楼', '老城南门'], zone: 'residential' },
  { id: 'hosp', name: '市第一医院', kind: 'hospital', x: 5250, z: -2120, rot: 0, w: 150, d: 90, h: 70, res: [[-135, 135], [-115, 115]], stop: ['市第一医院', '第一医院北门', '急救中心'], zone: 'hospital' },
  { id: 'uni', name: '理工大学', kind: 'univ', x: -4700, z: -4700, rot: 0, w: 120, d: 60, h: 62, res: [[-125, 125], [-155, 155]], stop: ['理工大学', '大学城北', '理工大学东门'], zone: 'school' },
  { id: 'mall', name: '万象城', kind: 'mall', x: 1180, z: 2520, rot: 0.5, w: 210, d: 140, h: 36, res: [[-135, 135], [-105, 105]], stop: ['万象城', '万象城北', '新区商业中心'], zone: 'mall' },
  { id: 'mall2', name: '国贸中心', kind: 'mall', x: 3050, z: -1700, rot: -0.38, w: 190, d: 120, h: 32, res: [[-135, 135], [-105, 105]], stop: ['国贸中心', '国贸'], zone: 'mall' },
  { id: 'hosp2', name: '江南医院', kind: 'hospital', x: -2120, z: 2400, rot: 0.1, w: 120, d: 80, h: 52, res: [[-135, 135], [-115, 115]], stop: ['江南医院', '江南医院东门'], zone: 'hospital' },
  { id: 'uni2', name: '师范大学', kind: 'univ', x: -5800, z: -3150, rot: 0.06, w: 110, d: 56, h: 48, res: [[-125, 125], [-155, 155]], stop: ['师范大学', '师大南门'], zone: 'school' },
  { id: 'lake', name: '南湖公园', kind: 'lakepark', x: -1500, z: 3350, w: 0, d: 0, h: 0, stop: ['南湖公园', '湖心岛', '南湖西岸'], zone: 'park' },
];

// ---------------- 机场 ----------------
export const AIRPORT = { terminal: { x: 9050, z: 8040 }, runway: { x: 9520, z: 8580, rot: 0.6, len: 1400 } };

// ---------------- 外围功能区 ----------------
export const OUTER = [
  { x: 9150, z: 8200, r: 420, type: 'station', sub: 'airport', names: ['机场航站楼', '机场'] },
  { x: -8500, z: 6600, r: 420, type: 'industrial', sub: 'logistics', names: ['物流园', '保税仓'] },
  { x: 8900, z: 4300, r: 380, type: 'industrial', sub: 'factory', names: ['东郊工业区', '东郊加油站'] },
  { x: -8800, z: -3300, r: 330, type: 'residential', sub: 'village', names: ['王家村', '王家村口'] },
  { x: -8900, z: 3500, r: 330, type: 'residential', sub: 'village', names: ['李庄', '李庄小学'] },
  { x: 2700, z: 8500, r: 380, type: 'residential', sub: 'village', names: ['南郊镇', '南郊镇政府'] },
  { x: 2500, z: -8400, r: 330, type: 'residential', sub: 'village', names: ['北岗村', '北岗村口'] },
  { x: 9000, z: -2700, r: 330, type: 'residential', sub: 'village', names: ['东湖村', '东湖村口'] },
  ...EXPANSION_OUTER,
  ...METRO_OUTER,
];

// 支路名称词库（按片区）
export const STREET_WORDS = {
  O: ['鼓楼', '打铜', '书院', '县前', '府学', '染坊', '米市', '钟楼', '状元', '城隍', '文庙', '青石', '柳巷', '花牌', '盐仓', '竹竿', '铁匠', '布政', '仓前', '水井', '槐树', '会馆', '当铺', '箭道', '马市', '织锦', '银杏', '石板', '小河', '粮道', '学前', '狮子', '凤凰', '牌坊', '天官', '贡院'],
  C: ['金融', '国贸', '财富', '时代', '环球', '华府', '星光', '中央', '汇金', '金汇', '世贸', '万达', '鼎盛', '金茂'],
  V: ['市府', '民主', '人和', '政通', '广场', '会堂', '文汇'],
  S: ['站北', '站南', '站东', '站西', '高铁', '迎宾', '通达'],
  U: ['求是', '明德', '格致', '博雅', '致远', '弘毅', '笃行', '学海', '书山', '至善'],
  N: ['锦绣', '紫荆', '海棠', '芙蓉', '玉兰', '梧桐', '香樟', '百合', '金桂', '兰亭', '观澜', '润泽', '天元', '凌云', '星河', '云栖'],
  I: ['兴业', '创新', '智造', '高新', '物流', '工贸', '科创', '新材', '港湾', '码头', '仓储', '汽配'],
  H: ['康复', '仁和', '杏林', '济世', '安康', '长寿'],
  E: ['会展', '博览', '国际', '开元'],
  M: ['文化', '艺术', '博物', '剧院', '书香'],
  A: ['欢乐', '游园', '滨江', '湾畔'],
  P: ['湖滨', '湖心'],
  T: ['奥体', '健康'],
  R: ['向阳', '友谊', '幸福', '和顺', '康乐', '安居', '长青', '永安', '朝阳', '红旗', '新民', '团结', '胜利', '前进', '民主', '振兴', '丰收', '东升', '育才', '先锋', '光华', '清平', '白云', '碧波', '青松', '翠柏', '春晖', '秋实', '茶园', '桂花', '杏林', '月湖', '凤鸣', '龙泉', '石桥', '双溪', '望江', '樱花', '枫林', '荷塘', '嘉禾', '稻香'],
};
export const STREET_SUFFIX = { O: ['巷', '街', '弄', '巷'], C: ['路', '街'], V: ['路', '街'], S: ['路'], U: ['路', '道'], N: ['大道', '路', '路'], I: ['路', '大道'], H: ['路', '街'], E: ['路'], M: ['路', '街'], A: ['路'], P: ['路'], T: ['路'], R: ['路', '街', '路'] };

// 片区站名池（不得含数字）
export const PLACE_NAMES = {
  R: ['向阳', '友谊', '幸福', '翠竹', '桃园', '金桂', '和平', '丽景', '康乐', '安居', '书香', '长青', '绿洲', '明珠', '怡景', '碧水', '枫林', '荷塘', '望江', '嘉和', '福泽', '瑞景', '春晖', '杏林', '玉泉', '锦江', '水岸', '阳光', '紫薇', '海德', '清风', '朗诗', '蓝湾', '金域', '盛世', '和园', '景苑', '龙湖', '丹桂', '玉湖', '东方', '西岭', '南苑', '北辰', '晨光', '晓风', '槐荫', '柳岸', '莲花', '香山'],
  RS: ['新村', '花园', '小区', '家园', '里', '苑'],
  N: ['锦绣', '紫荆', '海棠', '芙蓉', '玉兰', '梧桐', '香樟', '百合', '兰亭', '观澜', '润园', '天悦', '御景', '云栖', '星河', '悦府', '天骄', '凤凰', '江山', '翡翠', '万科', '绿城'],
  NS: ['府', '湾', '公馆', '名苑', '华庭'],
  I: ['开发区', '高新园', '物流港', '智造园', '电子城', '新材料园', '汽配城', '保税区', '创业园', '产业园', '科创园', '东港码头', '集装箱码头', '工业园'],
  U: ['大学城', '理工大学', '师范大学', '医科大学', '大学城北', '图书馆', '大学城南', '科教园', '大学城西'],
  O: ['鼓楼', '老城区', '府前街', '书院门', '县前街', '文庙', '城隍庙', '米市口', '钟楼', '老街', '状元坊', '南门口', '西门口', '东门口', '北门口', '贡院', '天官坊', '牌坊街', '老码头', '钟鼓楼'],
  C: ['金融中心', '国贸大厦', '中心大厦', '财富广场', '时代广场', '环球中心', '步行街', '星光天地', '金融街', '世贸中心', '万达广场', '金茂大厦'],
  V: ['市民中心', '会议中心', '档案馆', '市图书馆', '科技馆', '规划馆'],
  S: ['高铁新城', '站前广场', '高铁北', '迎宾'],
  H: ['仁和医院', '中医院', '妇幼保健院', '康复中心', '疾控中心', '医学院'],
  E: ['博览中心', '会展北', '国际会议中心'],
  M: ['美术馆', '音乐厅', '科学馆', '滨江广场', '图书城'],
  A: ['游乐园', '滨江公园', '水上乐园', '欢乐谷北'],
  T: ['奥体中心', '游泳馆', '体育场'],
  P: ['湖滨'],
};

// ---------------- 公交：地点（线路端点/途经） ----------------
// 线路端点会建成「公交总站」，名称取 terminal
export const POIS = {
  XC_T: { x: -6900, z: -1210, terminal: '西城公交总站' },
  DC_T: { x: 7000, z: -1520, terminal: '东城公交总站' },
  HSR: { x: 600, z: -4700 },
  HSR_T: { x: 900, z: -4860, terminal: '高铁站公交枢纽' },
  GOV: { x: 450, z: -3480 },
  GULOU: { x: -80, z: -700 },
  OLD_N: { x: -60, z: -1580 },
  OLD_S: { x: -100, z: 300 },
  OLD_W: { x: -1225, z: -700 },
  OLD_E: { x: 1060, z: -700 },
  PAGODA: { x: 520, z: 620 },
  CBD: { x: 2720, z: -1210 },
  CBD_N: { x: 2800, z: -2430 },
  CBD_S: { x: 2500, z: -150 },
  MALL2: { x: 3200, z: -1350 },
  HOSP: { x: 5250, z: -1580 },
  DEV: { x: 4500, z: -4600 },
  DEV_T: { x: 6500, z: -5000, terminal: '开发区公交总站' },
  DEV_N: { x: 3150, z: -5800 },
  UNI: { x: -4700, z: -3800 },
  UNI_T: { x: -6400, z: -4800, terminal: '大学城公交总站' },
  UNI2: { x: -5600, z: -3800 },
  BC_W: { x: -2700, z: -3000 },
  BC_W_T: { x: -3300, z: -3500, terminal: '北城西公交总站' },
  BC_E: { x: 3000, z: -3300 },
  BC_E_T: { x: 4200, z: -3000, terminal: '北城东公交总站' },
  TV: { x: -3000, z: -900 },
  XC_N: { x: -5450, z: -2260 },
  XC_S: { x: -4200, z: -300 },
  BRIDGE_W: { x: -2430, z: 420 },
  AMUSE: { x: -2000, z: 470 },
  OPERA: { x: 380, z: 1000 },
  MALL: { x: 900, z: 2400 },
  CPARK: { x: 2300, z: 3000 },
  STADIUM: { x: 2500, z: 5150 },
  NJ_T: { x: 2950, z: 6400, terminal: '南郊公交总站' },
  XQ_E: { x: 3700, z: 4600 },
  EXPO: { x: 3350, z: 1000 },
  EXPO_T: { x: 3600, z: 1760, terminal: '会展中心公交总站' },
  DN: { x: 6100, z: 1700 },
  PORT: { x: 6150, z: 4720 },
  PORT_T: { x: 7200, z: 4700, terminal: '东港公交总站' },
  NC: { x: -2550, z: 2000 },
  NC_T: { x: -5200, z: 2310, terminal: '南城公交总站' },
  NC_W_T: { x: -7000, z: 2440, terminal: '南城西公交总站' },
  LAKE: { x: -1450, z: 2600 },
  LAKE_S: { x: -1500, z: 4070 },
  NHL: { x: -700, z: 5180 },
  NHL_T: { x: -4950, z: 4720, terminal: '南湖路公交总站' },
  SW: { x: -2950, z: 5600 },
  XQ_S_T: { x: 4300, z: 5800, terminal: '新区南公交总站' },
  WC: { x: -800, z: -2050 },
  WC_N: { x: -820, z: -3480 },
  JC: { x: 1700, z: -2250 },
  KJ: { x: 4400, z: -1000 },
  DFN: { x: 6200, z: 3500 },
  BJN: { x: 1600, z: 735 },
  JN: { x: -1300, z: 1960 },
  XN: { x: 2300, z: 1960 },
  GM: { x: 1600, z: 400 },
  AIRPORT: { x: 8900, z: 7900, terminal: '机场' },
  VIL_W: { x: -8700, z: -3200 },
  VIL_SW: { x: -8800, z: 3400 },
  VIL_S: { x: 2800, z: 8400 },
  VIL_N: { x: 2600, z: -8300 },
  ...EXPANSION_POIS,
  ...EXPANSION_BUS_POIS,
  ...METRO_BUS_POIS,
};

// 线路：via 依次经过的地点；loop 环线；type/prof 同原定义；role 线路定位（文档用）
export const BUS_LINES = [
  { name: '1路', type: 'normal', role: '东西干线（江北）', via: ['XC_T', 'TV', 'OLD_W', 'GULOU', 'OLD_E', 'MALL2', 'KJ', 'HOSP', 'DC_T'] },
  { name: '2路', type: 'normal', role: '南北干线（跨江）', via: ['HSR_T', 'HSR', 'GOV', 'OLD_N', 'GULOU', 'OLD_S', 'OPERA', 'MALL', 'STADIUM', 'NJ_T'] },
  { name: '3路', type: 'normal', role: '西北—东南对角线', via: ['UNI_T', 'UNI', 'BC_W', 'WC_N', 'GOV', 'JC', 'CBD', 'KJ', 'EXPO', 'EXPO_T'] },
  { name: '4路', type: 'normal', role: '滨江北岸线', via: ['XC_S', 'BRIDGE_W', 'OLD_S', 'PAGODA', 'GM', 'CBD_S', 'KJ'] },
  { name: '5路', type: 'normal', role: '江南东西干线', via: ['NC_W_T', 'NC_T', 'NC', 'JN', 'OPERA', 'XN', 'EXPO_T', 'DN', 'PORT_T'] },
  { name: '6路', type: 'normal', role: '江北北部东西线', via: ['XC_N', 'BC_W', 'WC', 'JC', 'CBD_N', 'BC_E_T'] },
  { name: '7路', type: 'normal', role: '高铁—开发区—东城', via: ['HSR_T', 'DEV', 'DEV_T', 'HOSP', 'DC_T'] },
  { name: '8路', type: 'normal', role: '跨江西线', via: ['UNI_T', 'XC_N', 'TV', 'BRIDGE_W', 'AMUSE', 'NC', 'LAKE', 'NHL_T'] },
  { name: '9路', type: 'normal', role: '江南纵线', via: ['LAKE_S', 'LAKE', 'JN', 'BJN', 'GM', 'OLD_E', 'CBD'] },
  { name: '10路', type: 'normal', role: '老城环线', loop: true, via: ['OLD_N', 'OLD_E', 'OLD_S', 'OLD_W'] },
  { name: '11路', type: 'normal', role: '二环北半环', via: ['NC_T', 'XC_S', 'BC_W_T', 'WC_N', 'HSR_T', 'BC_E_T', 'KJ'] },
  { name: '12路', type: 'normal', role: '医院专线', via: ['DC_T', 'HOSP', 'BC_E', 'JC', 'WC', 'OLD_N', 'OLD_W', 'XC_S'] },
  { name: '13路', type: 'normal', role: '二环南半环', via: ['XQ_S_T', 'XQ_E', 'STADIUM', 'SW', 'NC', 'NC_T'] },
  { name: '15路', type: 'normal', role: '江南南部线', via: ['NHL_T', 'SW', 'NHL', 'STADIUM', 'XQ_E', 'PORT', 'PORT_T'] },
  { name: '16路', type: 'normal', role: '北城—新区跨江线', via: ['BC_E_T', 'BC_E', 'CBD_N', 'CBD', 'CBD_S', 'GM', 'BJN', 'CPARK', 'XQ_E', 'XQ_S_T'] },
  { name: '18路', type: 'normal', role: '西部纵线', via: ['UNI_T', 'UNI2', 'XC_N', 'XC_S', 'NC_T', 'NHL_T'] },
  { name: '21路', type: 'normal', role: '开发区—老城', via: ['DEV_N', 'DEV', 'BC_E', 'JC', 'OLD_N', 'GULOU'] },
  { name: '23路', type: 'normal', role: '东部纵线', via: ['DEV_T', 'HOSP', 'KJ', [4500, 600], 'DN', 'DFN', 'PORT_T'] },   // 修复轮 1：经地铁科技大桥站
  { name: '25路', type: 'normal', role: '高铁—大学城', via: ['HSR_T', 'HSR', 'WC_N', 'BC_W', 'UNI', 'UNI_T'] },
  { name: '28路', type: 'normal', role: '滨江南岸线', via: ['NC_W_T', 'AMUSE', 'OPERA', 'BJN', 'EXPO', 'DN'] },
  { name: '31路', type: 'normal', role: '新区—南湖', via: ['NJ_T', 'STADIUM', 'CPARK', 'MALL', 'JN', 'LAKE', 'NC'] },
  { name: '32路', type: 'normal', role: '西城西部纵线', via: [[-6300, -3700], [-6250, -2300], [-6350, -1200], [-6300, -500]] },
  { name: '33路', type: 'normal', role: '南城西部纵线', via: [[-6400, 250], [-6300, 1400], [-6200, 2450], [-6300, 3600], [-5900, 4700]] },
  { name: '35路', type: 'normal', role: '新区南部东西线', via: [[-200, 5300], [700, 5900], [1800, 6150], [3100, 5900], [4200, 6300]] },
  { name: '36路', type: 'normal', role: '东城东部纵线', via: [[6900, -2600], [6800, -1500], [6750, -400], [6000, 120], [6700, 1200], [6800, 2400]] },
  { name: '37路', type: 'normal', role: '南城南部线', via: [[-5500, 3200], [-4300, 3600], [-3300, 4300], [-2950, 5600], [-1800, 6200]] },
  { name: '38路', type: 'normal', role: '新区西纵线', via: [[-300, 1900], [-200, 2900], [-350, 3600], [200, 4900], [-200, 5300]] },   // 修复轮 1：经地铁南湖东站
  { name: '39路', type: 'normal', role: '大学城南北线', via: [[-3500, -5800], [-3900, -4900], [-4400, -4200], [-4700, -3800], [-5150, -4250]] },   // 修复轮 1：延伸到地铁理工大学站
  { name: '社区13', type: 'community', role: '东南片区微循环', loop: true, via: [[6500, 900], [5600, 1300], [5300, 600], [6200, 400]] },
  { name: '社区15', type: 'community', role: '北城西微循环', loop: true, via: [[-2900, -3200], [-2100, -2700], [-2700, -2500], [-3300, -2900]] },
  { name: '40路', type: 'normal', role: '高铁新城—北城西', via: [[-500, -5300], [-1300, -4600], [-2200, -3800], [-2800, -3100]] },
  { name: '41路', type: 'normal', role: '南城中部东西线', via: [[-5500, 1300], [-4200, 1250], [-3300, 1200], [-2000, 1700], [-700, 2500], [400, 2900]] },
  { name: '快1', type: 'express', role: '东西大站快车', via: ['XC_T', 'XC_N', 'WC', 'JC', 'CBD_N', 'HOSP', 'DC_T'] },
  { name: '快2', type: 'express', role: '高铁—新区大站快车', via: ['HSR_T', 'GOV', 'JC', 'CBD', 'GM', 'CPARK', 'NJ_T'] },
  { name: '快3', type: 'express', role: '大学城—会展大站快车', via: ['UNI_T', 'BC_W', 'GULOU', 'OPERA', 'XN', 'EXPO_T'] },
  { name: 'N1', type: 'night', role: '夜班东西线', via: ['XC_T', 'OLD_W', 'GULOU', 'CBD', 'HOSP', 'DC_T'] },
  { name: 'N2', type: 'night', role: '夜班南北线', via: ['HSR_T', 'GOV', 'GULOU', 'OPERA', 'MALL', 'NJ_T'] },
  { name: '游1', type: 'tourist', role: '古城滨江游览环线', loop: true, via: ['GULOU', 'OLD_E', 'PAGODA', 'OPERA', 'AMUSE', 'BRIDGE_W', 'TV', 'OLD_W'] },
  { name: '游2', type: 'tourist', role: '新区地标游览环线', loop: true, via: ['OPERA', 'MALL', 'CPARK', 'STADIUM', 'XQ_E', 'EXPO', 'BJN'] },
  { name: '社区3', type: 'community', role: '老城微循环', loop: true, via: ['GULOU', 'OLD_N', 'OLD_W'] },
  { name: '社区5', type: 'community', role: '南城微循环', loop: true, via: ['NC', 'JN', 'LAKE'] },
  { name: '社区7', type: 'community', role: '新区微循环', loop: true, via: ['CPARK', 'XQ_E', 'XN'] },
  { name: '社区9', type: 'community', role: '北城微循环', loop: true, via: ['WC', 'WC_N', 'BC_W'] },
  { name: '高峰快线', type: 'bridge', role: '北城西—CBD 通勤', via: ['BC_W_T', 'WC', 'JC', 'CBD'] },
  { name: '高峰快线2', type: 'bridge', role: '新区南—CBD 通勤', via: ['XQ_S_T', 'CPARK', 'GM', 'CBD'] },
  { name: '机场快线', type: 'express', prof: 'airport', role: 'CBD—机场', via: ['CBD', 'KJ', 'DN', 'DFN', 'AIRPORT'] },
  { name: '城郊专线', type: 'normal', prof: 'suburb', role: '西郊村镇', via: ['XC_T', 'VIL_W', 'VIL_SW', 'NC_W_T'] },
  { name: '城郊2路', type: 'normal', prof: 'suburb', role: '南郊镇', via: ['NJ_T', 'VIL_S', 'SW'] },
  ...EXPANSION_BUS_LINES,
  ...METRO_BUS_LINES,
].map(d => (R3_LINE_PATCH[d.name] ? { ...d, ...R3_LINE_PATCH[d.name] } : d))   // 修复轮 3（S19）：改走向，线路编号不变
  .concat(R3_BUS_LINES);                                                       // 修复轮 3：新线追加在最后
