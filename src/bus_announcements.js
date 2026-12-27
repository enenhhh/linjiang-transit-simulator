// 公交乘客广播：模板只接收已核实的运营上下文，不读 UI、计分或车辆模型。
// 文本和语音用同一份站名。站名必须来自完整站序，不能用车内窄屏的缩写。
import { loopDirection } from './bus_directions.js';
import { tourProgram } from './tour_guide.js';
import { SIGHT_COPY } from './sight_copy.js';
import { lineInService } from './bus_fit.js';
import { inService as metroInService } from './metro/service.js';

const clean = v => (typeof v === 'string' ? v : v?.name || '').trim();
const unique = names => [...new Set((names || []).map(clean).filter(Boolean))];
const join = (...parts) => parts.filter(Boolean).join('');

// 保留地标导向，只在没有更重要的换乘信息时使用；不把地铁站名猜成换乘关系。
const FEATURES = [
  ['高铁站', '前往高铁站的乘客请在本站下车。'],
  ['南门城楼', SIGHT_COPY.gate],
  ['老城南门', SIGHT_COPY.gate],
  ['文峰塔', SIGHT_COPY.pagoda],
  ['古塔公园', SIGHT_COPY.pagoda],
  ['电视塔', SIGHT_COPY.tv],
  ['凤凰山公园', SIGHT_COPY.tv],
  ['欢乐谷', SIGHT_COPY.wheel],
  ['滨江游乐园', SIGHT_COPY.wheel],
  ['摩天轮', SIGHT_COPY.wheel],
  ['大剧院', SIGHT_COPY.opera],
  ['文化中心', SIGHT_COPY.opera],
  ['城市博物馆', SIGHT_COPY.opera],
  ['会展中心', '展会期间，可认准展厅入口旁的高塔。'],
  ['国际博览城', SIGHT_COPY.expo],
  ['体育中心', SIGHT_COPY.stadium],
  ['奥体西', SIGHT_COPY.stadium],
  ['南湖公园', SIGHT_COPY.lake],
  ['湖心岛', SIGHT_COPY.lake],
];

export function stopFeature(stop) {
  const s = clean(stop);
  return FEATURES.find(([needle]) => s.includes(needle))?.[1] || '';
}

export function busServiceIntro(line = {}) {
  if (line.prof === 'airport' || line.tier === 'airport') return '请留意航站楼信息。';
  if (line.type === 'express' || line.pilotExpress) return '本车大站停靠。';
  if (line.type === 'night') return '夜间下车，请注意脚下安全。';
  if (line.type === 'brt') return '本车为快速公交。';
  if (line.type === 'tourist') return tourProgram(line)?.welcome || '祝您旅途愉快。';
  return '';
}

/**
 * 只列本站可上车的线路，不跨马路猜测、不把终到清客方向当换乘。
 * 地铁只用 city_bus 命名阶段建立的显式关联，0 是有效车站编号。
 * 运营窗口是计划值；宁可不报末班余车，也不承诺一定能赶上。
 */
export function busTransfers(city, stopId, currentLineId, hour) {
  const stop = city?.stops?.[stopId];
  if (!stop) return [];
  const names = [], metro = city.metro;
  const station = stop.metro != null && metro?.stations?.[stop.metro];
  if (station && metroInService(hour) && station.entrances?.some(e => !e.closed)) {
    for (const id of station.lines || []) {
      const rail = metro.lines.find(l => l.id === id);
      if (rail?.name) names.push('地铁' + rail.name);
    }
  }
  for (const id of stop.lines || []) {
    const line = city.lines?.[id];
    if (!line || id === currentLineId || !lineInService(line, hour)) continue;
    if (![line.stops, line.stopsBack].some(seq => seq?.some((sid, i) =>
      sid === stopId && (line.loop || i + 1 < seq.length)))) continue;
    names.push(line.name);
  }
  return unique(names);
}

// 低速至少留出 85 米，高速最多提前 180 米；从“即将到站”到开门大致有 10 秒。
export function busApproachDistance(speed) { return Math.max(85, Math.min(180, (Number(speed) || 0) * 10)); }
export function clearedBusStop(start, s, loop, length) {
  let d = s - start;
  if (loop && length > 0 && d < -length / 2) d += length;
  return d >= 28;
}

const std = {
  welcome: a => join('欢迎乘坐' + a.lineName + (a.tour ? '路，' + a.tour.short + '观光巴士。' : '。'),
    a.loop ? '本线路为环线。' : a.direction, a.next, a.service),
  approach: a => !a.stopName ? '' : join(a.route, a.terminal ? '前方终点站，' : '前方到站，',
    a.stopName + '。', a.terminal ? '请带好随身物品。' : a.drop ? '前往' + a.drop + '的乘客，请提前按铃。' : '下车请提前按铃。'),
  arrive: a => !a.stopName ? '' : join(a.stopName + '到了。', a.rail, a.connection || (!a.rail && a.feature) || '请注意脚下安全。'),
  exterior: a => join('车辆进站，请注意安全。', a.boardingRoute, a.tour ? '，' + a.tour.short + '观光巴士' : '', a.boardingDirection, '请您有序上车。'),
  depart: a => join(a.next, '车辆起步，请站稳扶好。'),
  terminal: a => !a.stopName ? '' : join('终点站，' + a.stopName + '到了。', a.rail, a.connection, '请带好随身物品，全部下车。', a.tour?.farewell),
  closing: () => '关门，请注意。',
};

const brief = {
  welcome: a => join(a.lineName + (a.loop ? '环线。' : '。'), a.next || a.direction),
  approach: a => !a.stopName ? '' : (a.terminal ? '终点站，' : '即将到站，') + a.stopName + '。',
  arrive: a => !a.stopName ? '' : join(a.stopName + '到了。', a.connection),
  exterior: a => join(a.boardingRoute, a.boardingDirection, '请有序上车。'),
  depart: a => a.next || '请站稳扶好。',
  terminal: a => !a.stopName ? '' : join('终点站，' + a.stopName + '到了。', a.connection),
  closing: () => '请注意关门。',
};

export const BUS_TEMPLATES = Object.freeze({ standard: Object.freeze(std), brief: Object.freeze(brief) });

/** 字幕、语音与预览共用；只在事件到达时构建，不在每帧扫描线网。 */
export function busAnnouncementInfo(kind, data = {}) {
  const style = data.style === 'brief' ? 'brief' : 'standard';
  const line = data.line || {}, loop = !!line.loop;
  const lineName = clean(data.lineName) || clean(line) || '城市公交';
  const stopName = clean(data.stop) || clean(data.stopName);
  const next = clean(data.nextStop), dest = clean(data.destination) || clean(data.dest);
  const terminal = kind === 'terminal' || !!data.terminal;
  const all = unique(data.transfers).filter(name => name !== lineName);
  const transfers = all.slice(0, style === 'brief' ? 2 : 3);
  const meta = { kind, style, channel: kind === 'exterior' ? 'exterior' : 'cabin',
    lineName, stopName: stopName || next, terminal, transfers };
  const tour = tourProgram(line);
  const context = {
    tour, drop: tour?.places.find(p => p.stop === stopName)?.drop,
    rail: data.stop?.railName ? '前往' + data.stop.railName + '的乘客请在本站下车。' : '',
    ...meta, loop, service: busServiceIntro(line), feature: tour ? '' : stopFeature(stopName),
    route: data.lineName ? lineName + '，' : '',
    direction: dest && !loop ? '本车开往' + dest + '方向。' : '',
    boardingRoute: /(?:路|线|公交|巴士)$/.test(lineName) ? lineName : lineName + '路',
    boardingDirection: loop ? '，' + loopDirection(line, !!data.rev) + '。' : dest ? '开往' + dest + '方向。' : '。',
    next: next ? '下一站，' + next + '。' : '',
    connection: transfers.length ? (style === 'brief' ? '换乘' : '本站可换乘') + transfers.join('、') +
      (all.length > transfers.length ? '等线路。' : '。') : '',
  };
  const render = Object.hasOwn(BUS_TEMPLATES[style], kind) ? BUS_TEMPLATES[style][kind] : null;
  return { text: render ? render(context) : '', meta };
}

export function busAnnouncement(kind, data = {}) {
  return busAnnouncementInfo(kind, data).text;
}
