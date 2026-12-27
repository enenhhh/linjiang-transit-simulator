// 高层建筑的楼层和用途、酒店及小区检索点。坐标来自城市地块。
const SKYLINE_SITES = [
  [3906, -1486, 'spire', '临江中心', '东环', 108],
  [160, 1317, 'riviera', '滨江广场大酒店', '滨江南', 56],
  [667, -4716, 'railhotel', '高铁站云程酒店', '高铁站', 24],
  [7382, 7136, 'airhotel', '空港新城酒店', '空港新城', 11],
  [2519, -1313, 'tradehotel', '国贸君庭酒店', '国贸', 42],
  [1144, -983, 'easthotel', '东门步行街酒店', '东门', 16],
  [-681, -5562, 'plazahotel', '站前广场西酒店', '站前广场西', 15],
  [338, -7004, 'northhotel', '站北新城酒店', '站北新城', 18],
  [4025, -1319, 'ringhotel', '东环商务酒店', '东环', 20],
  [513, -3449, 'civichotel', '市民中心酒店', '市民中心', 22],
  [3153, -41, 'quayhotel', '滨江东澜庭酒店', '滨江东', 32],
  [6651, -1605, 'parkhotel', '东城花园酒店', '东城', 19],
  [1903, -7052, 'bayhotel', '芙蓉湾酒店', '芙蓉湾西', 13],
];
export function towerScale(site, floor) {
  return site.id === 'spire'
    ? floor >= 88
      ? 0.76
      : floor >= 60
        ? 0.84
        : floor >= 30
          ? 0.92
          : 1
    : floor >= 10
      ? 0.92
      : 1;
}
function floorType(tower, index, floors) {
  if (!index) return 'lobby';
  if (index === floors - 1) return tower ? 'deck' : 'dining';
  if (tower) {
    if (index === 106 || index === 76) return 'dining';
    if (index === 77) return 'hotel';
    if ([29, 59, 87, 104].includes(index)) return 'garden';
    if (index < 77) return index % 5 === 0 ? 'meeting' : 'office';
    if (index === 105) return 'club';
  }
  return index === 1 ? 'meeting' : index % 7 === 0 ? 'club' : 'suite';
}
const FLOOR_LABEL = {
  lobby: '迎宾大堂',
  deck: '天际观景厅',
  dining: '云端餐厅',
  garden: '空中花园',
  hotel: '云际酒店前台',
  meeting: '会议中心',
  office: '商务办公',
  club: '行政酒廊',
  suite: '景观套房',
};
export function installSkyline(city) {
  const lookup = new Map(SKYLINE_SITES.map(lot => [lot[0] * 5e4 + lot[1], lot])),
    sites = [],
    places = [];
  for (const lot of city.buildingLots) {
    if (lot.type === 'residential') {
      if (lot.z > 4800 && lot.x > 4500) continue;
      if (lot.inCompound && lot.v < 0.57 && lot.w >= 22) {
        const floorHeight = 3;
        const floors =
          (lot.v < 0.14 && lot.w >= 26 ? 41 : 28) + (Math.floor(lot.v * 137) % 7) - (lot.h < 55 ? 6 : 0);
        lot.h = Math.max(lot.h, floorHeight * floors);
      } else
        !lot.inCompound &&
          lot.w >= 24 &&
          lot.h >= 48 &&
          lot.v > 0.87 &&
          (lot.h = Math.max(lot.h, 3 * (29 + (Math.floor(lot.v * 109) % 10))));
      continue;
    }
    if (!['office', 'tower', 'hotel'].includes(lot.type)) continue;
    const record = lookup.get(Math.round(lot.x) * 5e4 + Math.round(lot.z));
    if (!record) {
      if (lot.type === 'office' && lot.w >= 30 && lot.d >= 21 && lot.v > 0.88 && lot.z < 4e3 && lot.h >= 55) {
        lot.h = 4 * (40 + (Math.floor(lot.v * 137) % 15));
      }
      continue;
    }
    const [, , id, name, district, floors] = record,
      tower = id === 'spire',
      front = lot.d / 2,
      levels = Array.from({ length: floors }, (unused, index) => {
        const kind = floorType(tower, index, floors);
        return [index + 1 + 'F ' + FLOOR_LABEL[kind], index ? 2.2 + index * 4 : 0.2, kind];
      });
    Object.assign(lot, {
      name,
      customShell: true,
      type: tower ? 'tower' : 'hotel',
      h: levels[floors - 1][1] + (tower ? 27.8 : 6.8),
    });
    const note = tower
        ? '108 层 · 430 米观景厅 · 78 层云际酒店'
        : district + ' · ' + floors + ' 层 · 客房与顶层餐厅',
      aliases = tower
        ? ['最高楼', '临江中心大厦', '摩天楼', '观景台', '108层', '地标', '超高层']
        : ['酒店', '宾馆', '住宿', '旅馆', 'hotel', district + '酒店'];
    sites.push({ ...lot, id, front, levels, tower, note, aliases, highrise: true });
    const entryX = lot.x + Math.sin(lot.rot) * (front + 3),
      entryZ = lot.z + Math.cos(lot.rot) * (front + 3);
    places.push({ id, name, x: entryX, z: entryZ, aliases, kind: note });
    if (tower) {
      places.push({
        id,
        name: '临江云际酒店',
        x: entryX,
        z: entryZ,
        aliases: ['云际酒店', '酒店', '宾馆', '住宿', '旅馆', 'hotel', '东环酒店'],
        kind: '临江中心 · 78 层前台',
      });
    }
  }
  const estates = [
    [3502, 6164, '云栖湾小区', 47],
    [-525, 1764, '锦绣府小区', 45],
    [437, -6761, '站北云庭小区', 45],
    [-8551, 336, '永乐新苑小区', 45],
    [7852, -4921, '紫荆公馆小区', 44],
    [-10055, -3579, '向阳新城小区', 46],
  ];
  for (const [x, z, name, floors] of estates) {
    const compound = city.compounds.find(
      candidate => !candidate.campus && Math.round(candidate.x) === x && Math.round(candidate.z) === z
    );
    if (!compound) continue;
    compound.name = name;
    const angle = compound.rot + [0, Math.PI, Math.PI / 2, -Math.PI / 2][compound.gate],
      distance = (compound.gate < 2 ? compound.d : compound.w) / 2 + 5;
    places.push({
      name: name,
      id: 'estate-' + x,
      estate: true,
      aliases: ['小区', '住宅', '高层住宅', name.slice(0, -2)],
      x: compound.x + distance * Math.sin(angle),
      z: compound.z + distance * Math.cos(angle),
      h: angle + Math.PI,
      kind: '高层住宅 · 最高 ' + floors + ' 层 · 小区正门',
    });
  }
  city.skyline = { sites: sites.sort((left, right) => right.levels.length - left.levels.length), places };
}
