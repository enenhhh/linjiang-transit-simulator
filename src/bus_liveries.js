// 临江公交的本地广告与公益彩绘。线路色仍用于路牌、LCD 和地图；这里只改车身。
// id 是本机存档的一部分。未指定涂装的老存档沿用随线配车，失效值按随线处理。
// 新一批街头广告：短文案只放在连续长裙板；短版留给名称和图案。
// service 指定首发线路，用于车库默认配车和 AI 车队；不靠数组下标，以免更新后串线。
export const CITY_WRAPS = [
  { id:'dental',   name:'临江口腔医院', kind:'医疗', color:'#007797', accent:'#62e2d2', service:'12路',  caption:'口腔门诊 · 周末照常开诊' },
  { id:'lantern',  name:'临江非遗',     kind:'文化', color:'#ac1b21', accent:'#ffcb62', service:'10路',  caption:'竹编花灯 · 非遗工坊' },
  { id:'rice',     name:'临江米酒',     kind:'广告', color:'#692942', accent:'#ecc584', service:'21路',  caption:'江岸酒坊 · 仅限成年人' },
  { id:'milk',     name:'北岸鲜奶',     kind:'广告', color:'#1954ab', accent:'#fffdf0', service:'6路',   caption:'牧场直送 · 鲜奶到家' },
  { id:'lotus',    name:'荷塘茶社',     kind:'广告', color:'#055c47', accent:'#ffadbb', service:'15路',  caption:'春茶上市 · 临水小坐' },
  { id:'bread',    name:'麦田烘焙',     kind:'广告', color:'#973e12', accent:'#ffcd45', service:'40路',  caption:'每天现烤 · 街角面包房' },
  { id:'aquarium', name:'蓝湾海洋馆',   kind:'场馆', color:'#1238a4', accent:'#44e4ec', service:'8路',   caption:'海底隧道 · 鲸影长廊' },
  { id:'opera',    name:'竹影剧场',     kind:'文化', color:'#301e52', accent:'#ffc96e', service:'28路',  caption:'周末好戏 · 戏曲专场' },
  { id:'cycle',    name:'环江骑行节',   kind:'活动', color:'#173736', accent:'#c2f43a', service:'13路',  caption:'城市骑游 · 沿江出发' },
  { id:'courier',  name:'飞鱼速运',     kind:'广告', color:'#242a5c', accent:'#ff672e', service:'142路', caption:'同城寄件 · 上门取件' },
  { id:'home',     name:'云杉家居',     kind:'广告', color:'#88503e', accent:'#ffdfab', service:'35路',  caption:'家具 · 灯饰 · 软装' },
  { id:'mall',     name:'城南百货',     kind:'广告', color:'#ab125a', accent:'#ffd86c', service:'31路',  caption:'生活好物 · 周末市集' },
];
export const BUS_WRAPS = [
  { id:'plain', name:'原厂线路色' },
  { id:'river', name:'临江文旅', kind:'主题', color:'#11685f', accent:'#facd83' },
  { id:'star', name:'星光天地', kind:'广告', color:'#4832a2', accent:'#ffc576' },
  { id:'soda', name:'橙夏汽水', kind:'广告', color:'#f05b19', accent:'#ffdc74' },
  { id:'books', name:'临江书房', kind:'公益', color:'#244e81', accent:'#ffe6b3' },
  { id:'tram', name:'临江电车', kind:'复古', color:'#a92224', accent:'#fff1bc' },
  { id:'aero', name:'临江航空', kind:'广告', color:'#155699', accent:'#5fdbed' },
  ...CITY_WRAPS,
];
// 游线的铛铛车不贴广告，两种专用漆保留黄铜边和木雕；切回双层车保留原涂装。
export const COACH_WRAPS = [
  { id:'coach-green', name:'复古墨绿', color:'#09513d', accent:'#ffdb84' },
  { id:'coach-red', name:'复古酒红', color:'#861f25', accent:'#ffdb84' },
];
export const randomCoach = () => COACH_WRAPS[Math.random() < .5 ? 0 : 1].id;
const coaches = new Map(COACH_WRAPS.map(w => [w.id, w]));
const byId = new Map(BUS_WRAPS.map(w => [w.id, w]));
export const busWrap = id => byId.get(id) || BUS_WRAPS[0];
const communityFinish = {id:'plain',name:'米白色',color:'#f5e6cf'};
export const wrapForBus = (type,id) => type?.key === 'city_electric_6m' && (!id || id==='plain')
  ? communityFinish : type?.heritage ? (coaches.get(id) || COACH_WRAPS[0]) : busWrap(id);
export const wrapKey = (line,type) => type?.heritage ? 'coach:'+line?.id : line?.id;
export const wrapChoice = (settings, line, type) => {
  const key = settings?.wrapByLine?.[wrapKey(line,type)];
  return (type?.heritage ? coaches : byId).has(key) ? key : 'auto';
};
// 少量酒坊涂装仅在 21 路自动出现，不进入随机通用池、游线或铛铛车。
const dedicated = new Map(CITY_WRAPS.map(w => [w.service, w.id]));
const local = ['star','river','books','soda', ...CITY_WRAPS.filter(w=>w.id!=='rice').map(w=>w.id)];
function hash(s) {
  let n = 2166136261;
  for (const c of s) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return (n ^ (n >>> 16)) >>> 0;
}
function signature(line) {
  if (!line) return;
  if (line.trolley) return 'tram';
  if (line.type === 'tourist' || line.name === '1路') return 'river';
  if (line.tier === 'airport' || /机场|空港/.test(line.name) || line.name === 'B4') return 'aero';
  if (line.name === '2路' || line.name === 'B1') return 'star';
  if (line.name === '3路') return 'soda';
  if (line.name === '社区7') return 'books';
  return dedicated.get(line.name);
}
export function fleetServiceFamily(line) { return signature(line) || "general"; }
export function playerBusWrap(settings, line, type, draw) {
  const id = wrapChoice(settings, line, type);
  if (id !== 'auto') return id;
  if (type?.key === 'city_electric_6m') return 'plain';
  if (type?.heritage) return coaches.has(draw) ? draw : randomCoach();
  const special = signature(line);
  if (special) return special;
  const n = hash(String(line?.name || ''));
  return n % 4 === 1 ? local[(n >>> 10) % local.length] : 'plain';
}
// 只在创建逻辑车辆时选一次，不能在 LOD 切换、回收复用、反向运营时重抽；不消耗交通的随机序列。
export function fleetBusWrap(line, vehicleId, type) {
  const n = hash(line.name + ':' + vehicleId), special = signature(line);
  if (type?.heritage) return COACH_WRAPS[n % 2].id;
  if (special && n % 100 < (dedicated.has(line.name) ? 50 : 67)) return special;
  if (n % 100 >= 34) return 'plain';
  return local[(n >>> 10) % local.length];
}

export const bodyPaint = (type, color, id) => wrapForBus(type,id).color ?? color ?? 0x1a8f4c;
