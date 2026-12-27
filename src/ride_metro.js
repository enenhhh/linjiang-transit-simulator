// 模拟乘坐只选择候车位置，不生成或移动列车。与驾驶、列车路径使用同一份快车站表。
import { AIRPORT_LINE, AIRPORT_FAST_NAMES } from './metro/airport10.js';
import { inService, stationLabel } from './metro/service.js';

export function metroRideStops(net, cfg) {
  const line = net.lines.find(l => l.id === cfg.lineId);
  if (!line || ![1, -1].includes(cfg.dir)) return [];
  let stops = line.stations.map(q => net.stations[q.station]);
  if (cfg.fastOnly && line.id === AIRPORT_LINE) stops = stops.filter(s => AIRPORT_FAST_NAMES.includes(s.name));
  return cfg.dir > 0 ? stops : stops.reverse();
}

export function startMetroRide(G, cfg) {
  const { lineId, dir, stationId } = cfg, stops = metroRideStops(G.city.metro, cfg);
  const i = stops.findIndex(s => s.id === stationId);
  if (i < 0 || i === stops.length - 1) throw Error('请选择这个方向可上车的地铁站');
  if (!inService(G.tod)) throw Error('已停运，请改选乘坐时刻');
  const m = G.metroHook, ops = G.metroOps, st = stops[i];
  if (!m || !ops || !G.enterMetroStation(stationId, Math.max(0, st.entrances.findIndex(e => !e.closed))) ||
      G.state.hook !== m || m.sid !== stationId) throw Error('地铁站暂不可用');

  // 中间站按方向分股道。始发站两股道都能发车；优先已分配班次，其次看将换端的进站车。
  // 10 号线终到后回库，下一班通常从运行正线发出，不能把到站清客列车当成始发车。
  const departures = ops.nextArrivals(stationId, lineId, dir);
  const next = (cfg.fastOnly && departures.find(a => a.express)) || departures[0];
  const incoming = i === 0 && lineId !== AIRPORT_LINE && ops.nextArrivals(stationId, lineId, -dir)[0];
  const track = next?.track || incoming?.track || (dir > 0 ? '+' : '-');

  // 岛式站台中央可能是扶梯洞。先验算角色完整碰撞圆，再朝向同层同侧的真实门心。
  const waits = m.sw.st.waitPoints.filter(w => w.lineId === lineId && w.track === track);
  waits.sort((a, b) => Math.abs(a.car - 2) - Math.abs(b.car - 2));
  for (const w of waits) {
    const stand = m.sw.stand(w.x, w.z, w.y, null);
    if (stand?.cell.area !== 'platform' || stand.cell.lineId !== lineId) continue;
    const portal = m.sw.portals.find(p => p.lineId === lineId && p.track === track &&
      p.psd.car === w.car && p.psd.door === w.door);
    if (!portal) continue;
    const h = Math.atan2(portal.psd.x - w.x, portal.psd.z - w.z);
    Object.assign(G.player, { x:w.x, y:stand.y, z:w.z, h, v:0 });
    m.cur = stand.cell;
    if (m._platformCtx()?.track !== track) continue;
    G.xcam.yaw = h;
    // 本局从已过闸开始；沿用进站记账，实际出闸时才计费，正常步行刷闸逻辑不变。
    m._crossGate('unpaid', null);
    G._arrivalTip = `${lineId}号线 · ${stationLabel(st.name)} → ${stops.at(-1).name}　${cfg.fastOnly ? '快慢车共站，认准快车' : '车门开启后走进车厢'}`;
    return;
  }
  throw Error('未找到安全候车点，请换站重试');
}
