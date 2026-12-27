// 车站导向，和站名、停靠序列分开。每站最多报两个去处，先枢纽、地标，
// 再街区和道路。使用地面公交站所指的地名（如望江新村东→望江新村），
// 不是把随机生成的站牌方位、路口名或地铁站名当目的地念出来。
// tests/metro-destination-pa.test.mjs 用实际地标 / 公园 / 在营站点 / 路网核对地点。
import { SIGHT_COPY } from '../sight_copy.js';
import { stationLabel } from './service.js';
import { METRO_PA_APPROACH_METRES } from './passenger_info.js';

const PLACES = {
  王家镇: ['王家大道', '安顺西街'],
  西环路: ['王家北路', '平湖巷'],
  西城: ['西城公交总站', '南苑新村'],
  青年路: ['荷塘苑', '振兴路'],
  凤凰山: ['望江街', '华安街'],
  和平路: ['凤凰山公园', '锦江花园'],
  西门: ['老街', '书院门'],
  鼓楼: ['老码头', '人民公园'],
  东门: ['步行街', '状元坊'],
  国贸: ['时代广场', '财富广场'],
  东环: ['世贸中心', '金融街'],
  市一医院: ['市第一医院', '杏林街'],
  东城: ['东城公交总站', '康复路'],
  北环: ['北环公交总站', '站北大道'],
  站北新城: ['高铁站北广场', '站北大道'],
  高铁站: ['高铁南广场', '高铁站公交枢纽'],
  市民中心: ['市政府', '市府路'],
  北城: ['市图书馆', '人民大道'],
  北门: ['城隍庙'],
  南门: ['南门城楼', '文峰塔'],
  滨江南: ['滨江广场', '剧院路'],
  世纪大道: ['海棠华庭', '香樟公馆'],
  万象城: ['中轴大道', '香樟大道'],
  中央公园: ['香樟公馆', '百合华庭'],
  奥体中心: ['体育中心', '御景华庭'],
  南郊: ['南郊公交总站', '星河名苑'],
  科教园: ['西部科教园社区', '西部学府路'],
  学府西: ['学府大道', '翠柏路'],
  理工大学: ['笃行道', '致远东路'],
  学府桥: ['大学城北', '北城西公交总站'],
  北城西: ['康乐苑', '长青小区'],
  文昌路: ['科技馆', '市图书馆'],
  东环北路: ['中和路', '市府南路'],
  中山路: ['国贸大厦', '建设路'],
  滨江东: ['会展大道', '博物东路'],
  会展中心: ['博览中心', '会展中心公交总站'],
  新华路: ['绿城公馆', '芙蓉湾'],
  南湖东: ['玉泉新村', '香樟路'],
  南城: ['江南医院', '盛世里'],
  南湖: ['北辰花园', '晨光小区'],
  西南新区: ['紫薇里', '蓝田路'],
  科技大道: ['创业园'],
  北城东: ['北城东公交总站', '汽配城'],
  东江: ['康乐小区', '东方花园'],
  世纪东: ['怡景小区', '幸福小区'],
  东港: ['产业园', '汽配城'],
  空港新城: ['空港新城东门', '空港迎宾路'],
  江湾新城: ['江湾公园', '江湾新城公交总站'],
  西江: ['望江新村'],
  西郊: ['东方花园', '龙湖里'],
  和平南路: ['水上乐园', '游园路'],
  欢乐谷: ['摩天轮', '欢乐东路'],
  大剧院: ['图书城', '文化街'],
  光明桥: ['滨江公园', '博物西路'],
  科技大桥: ['会展中心', '博览东路'],
  东江南岸: ['御景华庭', '世纪大道'],
  东郊: ['东郊公交总站', '世纪东路'],
  书香花园: ['世纪大道', '清风东巷'],
  枫林花园: ['荣华东路', '育才中路'],
  丹桂小区: ['南湖路公交总站', '电子城'],
  桃园里: ['玉泉家园', '南湖路'],
  碧水家园: ['望江新村', '燕归东街'],
  江山湾: ['绿城公馆', '观澜前大道'],
  天元南大道: ['天骄公馆', '南湖路'],
  百合华庭东: ['梧桐府', '玉兰名苑'],
  创新南路: ['锦绣府', '观澜路'],
  站前广场西: ['通达路', '高铁东路'],
  学府大道: ['晨光苑'],
  弘毅道: ['金桂小区', '学海路'],
  大学城东: ['医科大学', '博雅路'],
  锦江里: ['师范大学', '紫薇花园'],
  清风新村: ['海德苑', '水岸小区'],
  和园苑东: ['碧水新村', '新民前路'],
  仓储东路: ['创业园', '西郊路'],
  明珠花园: ['永宁街', '青莲巷'],
  南苑北: ['南苑北公交总站', '金桂小区'],
  宝塔路: ['怡景苑', '福泽苑'],
  北岗镇: ['北岗镇社区', '光华后路'],
  北岗新城: ['北岗新城公交总站', '海棠华庭'],
  凤凰华庭: ['百合华庭', '观海路'],
  科创北: ['科创北公交总站', '仓储中路'],
  开发区: ['开发区公交总站', '工贸大道'],
  汽配城: ['码头大道', '漱石路'],
  海德小区: ['怀远街', '蓬莱路'],
  滨江北路: ['友谊后路', '和顺后路'],
  玉带: ['玉带公交总站', '春晖里'],
  晓风新村: ['北郊森林公园', '北环路'],
  书山西路: ['学海南路', '至善西路'],
  医科大学: ['医科大学南门', '学海西路'],
  西城西: ['西城西公交总站', '金域家园'],
  金水路: ['西环路', '黄龙东街'],
  天悦公馆: ['江湾新城公交总站', '玉泉路'],
  李庄: ['李庄公交总站', '向阳家园'],
  物流港: ['新材后路', '兴业新路'],
  物流园: ['物流园公交总站', '新材料园'],
  阳光新村: ['文昌街', '光明巷'],
  保税区东: ['集装箱码头', '创新东路'],
  香山花园: ['丽景花园', '和平路'],
  安居后路: ['湿地公园', '东风路'],
  物流南路: ['高新园', '产业园'],
  稻香南路: ['滨江南路', '嘉禾南路'],
  学府西路: ['王家镇南', '朝晖东路'],
  晨光南: ['西江湿地公园', '碧水新村'],
  滨江西: ['玉兰名苑', '幸福北路'],
  北辰里: ['丽景里', '新民北路'],
  二环西: ['南苑家园', '育才北路'],
  长青苑: ['南湖公园', '芙蓉湾'],
  百合西大道: ['润园府', '梧桐路'],
  清泉东路: ['中央公园', '芙蓉湾西门'],
  浣花东路: ['海棠华庭', '玉兰路'],
  新区南: ['新区南公交总站', '江山湾西门'],
  润园府: ['明珠东街', '墨池路'],
  翡翠名苑: ['空港新城西门', '银湖路'],
  空港新城南: ['空港新城社区', '空港站前路'],
};

const SIGHTS = {
  和平路: 'tv', 南门: 'gate', 奥体中心: 'stadium', 理工大学: 'uni', 锦江里: 'uni2',
  欢乐谷: 'wheel', 大剧院: 'opera', 科技大桥: 'expo', 长青苑: 'lake', 万象城: 'mall',
};
const open = (s, label) => s?.entrances?.some(e => e.label === label && !e.closed);

// 仅按实际枢纽的已验证出口播报，不将公交地名当作换乘，也不为普通目的地猜出口。
export function metroGuide(city, station, dir = 1) {
  const sid = station.id, places = PLACES[station.name] || [];
  const hub = city?.transferHubs?.find(h => h.sid === sid || h.metroServices?.some(m => m.station === sid));
  const label = hub?.metroServices?.find(m => m.station === sid)?.exit || hub?.exit;
  const exit = label && open(station, label) ? label : '';
  const airport = hub?.id === 'airport-terminal';
  const street = station.streetTransfer;
  const other = street && city?.metro?.stations.find(s => s.name === street.to && s.lines.includes(street.line));
  const outside = other?.streetTransfer?.to === station.name && open(station, street.label) && open(other, other.streetTransfer.label)
    ? street : null;
  const destinations = hub && hub.name !== station.name && !airport ? [hub.name, ...places].slice(0, 2) : places;
  // 南门附近有两处独立地标。往返各讲一处，不在同一区间连播两段。
  const sightId = station.name === '南门' && dir < 0 ? 'pagoda' : SIGHTS[station.name];
  return { destinations, exit, airport, outside, sight:SIGHT_COPY[sightId] || '', hub:hub?.name };
}

const lineLabel = l => String(l).endsWith('号线') ? l : l + '号线';
const exchange = ids => ids?.length ? '，站内可换乘' + ids.map(lineLabel).join('、') : '';
const door = side => side ? '，开' + (side === 'left' ? '左' : '右') + '侧门' : '';

export function metroDepartText(line, dest, next, side, transfers, first = false, service = '') {
  return (first ? '欢迎乘坐' + lineLabel(line) + '。' : '') + '本次' + (service || '列车') + '开往' + dest +
    '，下一站，' + next + door(side) + exchange(transfers) + '。';
}

export function metroApproachText(name, side, transfers, guide, terminal = false) {
  const { destinations, airport, outside, exit } = guide || {};
  let text = (terminal ? '前方终点站，' + stationLabel(name) : stationLabel(name) + '即将到达') +
    door(side) + exchange(transfers) + '。';
  if (destinations?.length) text += terminal ? '本站可前往' + destinations.join('、') + '。'
    : '前往' + destinations.join('、') + '的乘客，请准备下车。';
  else if (!terminal) text += '下车的乘客，请提前做好准备。';
  if (outside && airport && exit === outside.label) {
    text += '前往航站楼或转乘' + lineLabel(outside.line) + '请从' + exit + '出站。转乘需重新进站。';
  } else {
    if (exit) text += (airport ? '前往航站楼' : name === '高铁站' ? '乘高铁' : '乘火车') + '请走' + exit + '。';
    if (outside) text += '转乘' + lineLabel(outside.line) + '请从' + outside.label + '出站，重新进站。';
  }
  if (terminal) text += '请带好随身物品，全部下车。';
  return text;
}

// 使用同一 PIS 停站记录和仿真钟，不另起 setTimeout，也不改 LCD 的阶段。
// 只等本次离站广播的空档。100 km/h 下离进站预报再留约 11 秒，
// 短区间、越站、换端、快进或忙碌过久直接舍弃；绝不排到下一站。
export function pendingSight(pa, guide) {
  return pa.kind === 'depart' && guide.sight ? { pa, text:guide.sight } : null;
}
export function updateSight(cue, train, now, busy, speak) {
  const { pa, text } = cue;
  if (train.pis !== pa || train.path !== pa.path || train.stopIdx !== pa.index ||
      train.withdraw || train.closingService || train.state !== 'run' ||
      now - pa.start > 30 || pa.stop.d - train.d < METRO_PA_APPROACH_METRES + 310) return null;
  if (now - pa.start < 14 || busy) return cue;
  speak(text);
  return null;
}
