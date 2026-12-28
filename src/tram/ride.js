// 模拟乘坐的电车选项与地图联动。
import { T1, stops, pos, endIndex } from './ops.js';
import { tramStationInfo, tramBusRefs } from './public_info.js';

export const TRAM_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 2h14M9 2l4 4M6 19l-2 3m14-3 2 3M4 13h16M8 16h1m6 0h1"/><rect x="4" y="6" width="16" height="13" rx="3"/></svg>';
export function tramRideSetup(ui, { h: element, draw, scrollHint }) {
  const cfg = { mode: 'tram', role: 'ride', index: 0, dir: 1, hour: 8 },
    panel = element('div', 'ride-setup-opts rm-options t1-options'),
    info = element('div', 'rm-info');
  info.setAttribute('aria-live', 'polite');
  const path = T1.path.map(([x, z]) => ({ x: x, z: z })),
    stationPoints = stops.map((stop, index) => ({ ...pos(stop.s), i: index, name: stop.name })),
    title = element('div', 't1-line-title', '<b>T1</b>江南文体线 <small>19 站　·　10.94 km</small>'),
    directions = element('div', 'rm-dirs');
  directions.setAttribute('role', 'group');
  directions.setAttribute('aria-label', '乘坐方向');
  for (const dir of [1, -1]) {
    const button = element('button', '', '开往 ' + stops[endIndex(dir)].name);
    button.dataset.dir = dir;
    button.onclick = () => {
      cfg.dir = dir;
      draw();
    };
    directions.append(button);
  }
  const stationLabel = element('label', 'ride-opt-label ride-board-label', '上车站点'),
    stationSelect = element('select', 'ride-board-select t1-station');
  stationSelect.setAttribute('aria-label', '有轨电车上车站点');
  stationSelect.onchange = () => {
    cfg.index = +stationSelect.value;
    draw();
  };
  stationLabel.append(stationSelect);
  const hourLabel = element('label', 'ride-opt-label ride-board-label', '乘坐时刻'),
    hourSelect = element('select', 'ride-board-select t1-hour');
  hourSelect.setAttribute('aria-label', '有轨电车乘坐时刻');
  for (const hour of [6, 8, 10, 12, 15, 17, 18, 20, 22])
    hourSelect.add(new Option(String(hour).padStart(2, '0') + ':00', hour));
  hourSelect.value = cfg.hour;
  hourSelect.onchange = () => {
    cfg.hour = +hourSelect.value;
    draw();
  };
  hourLabel.append(hourSelect);
  const fields = element('div', 't1-ride-fields');
  fields.append(stationLabel, hourLabel);
  panel.append(
    title,
    element('div', 'ride-opt-label', '乘坐方向'),
    directions,
    fields,
    element('div', 'seg-desc', '直接进入车厢，可走动、就座或在开门后下车。')
  );
  scrollHint(panel);
  let lastDirection = 0;
  function refresh(map) {
    const end = endIndex(cfg.dir);
    if (cfg.index === end) {
      cfg.index = endIndex(-cfg.dir);
    }
    if (lastDirection !== cfg.dir) {
      lastDirection = cfg.dir;
      for (const button of directions.children)
        button.setAttribute('aria-pressed', String(+button.dataset.dir === cfg.dir));
      const ordered = cfg.dir > 0 ? stationPoints : stationPoints.slice().reverse();
      stationSelect.replaceChildren(
        ...ordered
          .slice(0, -1)
          .map(({ name: name, i: index }, position) => new Option(position + 1 + '. ' + name, index))
      );
    }
    stationSelect.value = cfg.index;
    const station = stops[cfg.index],
      access = tramStationInfo(ui.city,cfg.index),
      walk = tramBusRefs({bus:access?.walks})[0],
      metroWalk=access?.metroWalks?.[0],
      nearMetro = access?.metro?.[0],
      nearBus = tramBusRefs(access)[0],
      description = element('b');
    description.textContent =
      station.name + ' → ' + stops[end].name + '　·　' + Math.abs(end - cfg.index) + ' 站';
    const connections = element('span');
    connections.textContent = metroWalk
      ? '步行接驳地铁 ' + metroWalk.name + ' ' + metroWalk.label + ' · ' + metroWalk.lines.join(' / ') + '号线 · ' + Math.round(metroWalk.m) + ' m'
      : walk
      ? '步行接驳公交 ' + walk.name + ' · ' + walk.lines.join(' / ') + ' · ' + Math.round(walk.m) + ' m'
      : nearMetro ? '周边地铁 ' + nearMetro.name + ' ' + nearMetro.label + ' · ' + nearMetro.m + ' m（直线）'
      : nearBus ? '周边公交 ' + nearBus.name + ' · ' + nearBus.lines.join(' / ') + ' · ' + nearBus.m + ' m（直线）' : '';
    info.replaceChildren(description, ...(connections.textContent ? [connections] : []), element('span', '', '点选线路上的站点可更换上车站。'));
    panel._scrollTipUpd?.();
    if (map) {
      map.onTap = hit => {
        if (!(hit != null && hit.tramStation)) return;
        const index = hit.tramStation.i;
        if (index === end) {
          ui.toast('这是本方向终点，请先换向', 'warn');
          return;
        }
        cfg.index = index;
        draw();
      };
      map.draw({
        selectedIds: [],
        fitPoints: path,
        metro: false,
        tram: { points: path, stations: stationPoints, index: cfg.index, dir: cfg.dir },
      });
    }
  }
  return { cfg, panel, info, render: refresh };
}
