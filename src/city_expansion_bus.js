// 外围接驳只追加到旧48条之后；线路ID与旧线走向保持不变。
// 各线均为普通全站停靠；suburb启用外围权重，context按聚落/产业/田野与目的地布站。
// via按同一走廊顺序排列，避免先进入断头支线、再因禁重复边绕回主城。
import { EXPANSION_POIS } from './city_expansion.js';

// 规划POI由city_plan合并；这里只补需要明确首末站名的公交端点别名。
// 与规划坐标共源，不反向依赖city_plan（避免循环导入）。
export const EXPANSION_BUS_POIS = {
  EX_SOUTH_GARDEN_T: { ...EXPANSION_POIS.EX_SOUTH_GARDEN, terminal: '南苑新村公交总站' },
  EX_AIRPORT_METRO_T: { ...EXPANSION_POIS.EX_AIRPORT_METRO, terminal: '空港新城地铁接驳站' },
  EX_AIRPORT_RAIL_T: { ...EXPANSION_POIS.EX_AIRPORT_RAIL, terminal: '机场地铁接驳站' },
};

export const EXPANSION_BUS_LINES = [
  {
    name: '城郊3路', type: 'normal', prof: 'suburb', stopPolicy: 'context', role: '北岗田园—北岗镇—站北新城—高铁枢纽接驳',
    via: ['EX_BEIGANG_T', 'EX_BEIGANG', [2600, -8300], [1700, -8500], [700, -7750],
      'EX_STATION_N', 'EX_HSR_N', [1050, -5200], 'HSR_T'],
  },
  {
    name: '城郊4路', type: 'normal', prof: 'suburb', stopPolicy: 'context', role: '西岭—王家镇—西部科教园—大学城接驳',
    via: ['EX_WANGJIA_T', 'EX_WANGJIA', [-9550, -4250], [-9600, -5000], [-8350, -5000],
      'EX_WEST_UNI', [-8850, -6400], [-7600, -6200], [-6900, -5550], 'UNI_T'],
  },
  {
    name: '城郊5路', type: 'normal', prof: 'suburb', stopPolicy: 'context', role: '南郊田园—南郊新镇—南郊公交总站接驳',
    via: ['EX_NANJIAO_T', 'EX_NANJIAO', 'VIL_S', [3150, 7350], 'NJ_T'],
  },
  {
    name: '城郊6路', type: 'normal', prof: 'suburb', stopPolicy: 'context', role: '空港南村—服务园—空港新城地铁站—东港接驳',
    via: ['EX_AIRPORT_SOUTH_T', 'EX_AIRPORT_SERVICE', [7100, 8750], 'EX_AIRPORT_CITY',
      'EX_AIRPORT_METRO', [6650, 6900], [6100, 6500], [6200, 4720], 'PORT_T'],
  },
  {
    name: '空港接驳线', type: 'normal', prof: 'suburb', stopPolicy: 'context', role: '空港新城高架站—机场高架站地方路全站接驳',
    // 终到机场地铁站前路，航站楼由原机场快线覆盖，两处线路可在机场地方路换乘。
    // 两处道路POI分别距既有高架站约120m、170m，接驳车不进入机场跑道区域。
    via: ['EX_AIRPORT_METRO_T', [8050, 7450], [8550, 7550], [8730, 7740], [8540, 8000], 'EX_AIRPORT_RAIL_T'],
  },
  {
    name: '城郊7路', type: 'normal', prof: 'suburb', stopPolicy: 'context', role: '东湖田园—东湖镇—东城公交总站北绕接驳',
    // 从车辆段北侧进城，不沿东湖村旧路穿越东城车辆段保留地。
    via: ['EX_DONGHU_T', 'EX_DONGHU', [9000, -3900], [7900, -3650], [7650, -2900],
      [6900, -2600], 'DC_T'],
  },
  {
    name: '城郊8路', type: 'normal', prof: 'suburb', stopPolicy: 'context', role: '南苑新村—西南乡村—南湖路公交总站接驳',
    via: ['EX_SOUTH_GARDEN_T', [-350, 9350], [-2000, 8500], [-3000, 7300], 'SW', 'NHL_T'],
  },
];
