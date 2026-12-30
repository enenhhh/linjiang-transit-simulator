import { stopZones, stopDirection } from '../stop_zones.js';
import { loopDirection } from '../bus_directions.js';
// HUD / 手机里的 HTML 片段
import { esc } from './util.js';
import { keyOf } from '../keymap.js';

const K = (k) => `<kbd>${k}</kbd>`;

export function helpHTML(touch) {
  if (touch) return `<h3>触屏操作</h3><div class="cols">
    <div>步行和骑行用摇杆，驾驶轿车转动方向盘，按中心鸣笛</div><div>拖动画面：转动视角</div>
    <div>右下按钮：当前可做的事（上车、扫码、进入驾驶…）</div><div>驾驶时：右侧油门 / 刹车踏板</div>
    <div>单车：点「推行」下车，仍计费；点「继续骑行」重新上车，点「还车」结束行程</div>
    <div>地铁：按住「快进」或「快速等待」，松开恢复正常速度</div>
    <div>城市通 → 出行：召唤车辆、附近单车、公交候车</div><div>❚❚ 暂停 / 设置 / 返回主菜单</div></div>
    <p style="text-align:center;color:#9fb6cc">点说明面板关闭</p>`;
  return `<h3>步行</h3><div class="cols">
    <div>${K('W')}${K('A')}${K('S')}${K('D')} 走动（相对视角）</div><div>${K('Shift')} 奔跑 · ${K('Ctrl')} 慢走</div>
    <div>鼠标拖动 转视角 · 滚轮 远近</div><div>${K('V')} 第一 / 第三人称</div>
    <div>${K('E')} 互动：上车 / 扫码骑车 / 进入驾驶 / 进站</div><div>${K('G')} 召唤车辆（停到最近路边）</div>
    <div>${K('1')}–${K('6')} 在站台选择等候线路，${K('0')} 任意线路</div><div>${K('M')} 城市通 · ${K('Esc')} 暂停 · ${K('F1')} 本说明（步行时 ${K('H')} 也可以）</div></div>
    <h3>骑共享单车</h3><div class="cols">
    <div>${K('W')} 踩踏 · ${K('Shift')} 冲刺 · ${K('S')} / ${K('Space')} 刹车</div><div>${K('A')}${K('D')} 车把</div>
    <div>${K('E')} 在停放点还车（停放点外：再按一次确认停放）</div><div>${K('F')} 下车推行 / 继续骑行（不结束行程）</div></div>
    <h3>驾驶</h3><div class="cols">
    <div>${K('W')} 油门 · ${K('S')} 刹车（停稳后按住 ${K('S')} 自动挂倒挡）</div><div>${K('A')}${K('D')} 转向 · ${K('Space')} 手刹</div>
    <div>${K('R')} D/R 切换 · ${K('N')} 空挡 · ${K('P')} 驻车</div><div>${K('Q')} / ${K('E')} 左 / 右转向灯 · ${K('Z')} 双闪</div>
    <div>${K('H')} 喇叭（按住）· ${K('L')} 大灯 · ${K('K')} 远光 · ${K('F1')} 本说明</div><div>${K('C')} 追尾 / 引擎盖 / 驾驶位视角 · ${K('F')} 下车</div></div>
    <h3>乘公交</h3><div class="cols">
    <div>站台上等车，车停稳开门后到前门 ${K('E')} 刷卡上车</div><div>车内 ${K('WASD')} 走动 · 靠近座位 ${K('E')} 坐下 / 起身</div>
    <div>${K('B')} 按下车铃，下一站停车</div><div>到站开门后到后门 ${K('E')} 下车</div></div>
    <p style="text-align:center;color:#9fb6cc">按 ${K('F1')} 或 ${K('Esc')} 关闭</p>`;
}

const fmtD = (d) => !isFinite(d) ? '—' : d < 1000 ? Math.round(d / 10) * 10 + ' m' : (d / 1000).toFixed(1) + ' km';
export const fmtEta = (e) => e.recall ? '刚起步 · 可招手' : e.here ? '已到站' : e.called ? '加班车 · 约 ' + Math.max(1, Math.ceil(e.sec)) + ' 秒' : e.min == null ? (e.off ? `未运营 ${e.hours || ''}` : '暂无车辆') : e.min <= 0 ? '即将到站' : `约 ${e.min} 分钟`;

// 站牌、手机和键盘必须选中同一行，不能按动态 ETA 排序让按键在两帧之间换线。
export function platformRows(G, stop) {
  const etas = G.stopEta(stop.id);
  const layout = G.city && stop.lines && stopZones(G.city, stop);
  if (!layout?.split) return { rows: etas, layout, zone: layout?.zones[0] };
  const q = G.state?.zoneTab;
  const along = G.player ? (G.player.x - stop.x) * Math.sin(stop.h) + (G.player.z - stop.z) * Math.cos(stop.h) : 0;
  const active = q?.id === stop.id && layout.zones[q.index];
  const zone = active || (etas.length === 1 && layout.byLine.get(etas[0].lineId)) || layout.zones.reduce((a,b) => Math.abs(b.along - along) < Math.abs(a.along - along) ? b : a);
  const rows = zone.lines.map(id => etas.find(e => e.lineId === id)).filter(Boolean);
  return { rows, layout, zone };
}

/** 站台候车面板（HUD 右侧与手机共用的数据） */
export function stopPanelHTML(G, stop, d) {
  const { rows, layout, zone } = platformRows(G, stop);
  const w = G.busWait && G.busWait.stopId === stop.id ? G.busWait : null;
  const tabs = layout?.split ? `<div class="xp-zone-tabs">${layout.zones.map(z =>
    `<button data-a="zoneTab" data-id="${z.index}" aria-pressed="${z === zone}" style="--zc:${z.color}">${z.unload ? z.code + '·下客' : z.label + ' ' + z.lines.length + '线'}</button>`
  ).join('')}</div>` : '';
  const cards = rows.map((e,i) => {
    const on = w?.lines?.has(e.lineId);
    const { drop, destination } = stopDirection(stop, e.line, G.city?.stops);
    const dest = drop ? '终点' : e.line.loop ? loopDirection(e.line, e.line.stopsBack?.includes(stop.id)) : destination;
    const attr = drop ? 'aria-disabled="true"' : `data-a="waitLine" data-id="${e.lineId}"`;
    return `<button class="row${on ? ' on' : ''}" ${attr}>${G.touch || drop ? '' : `<kbd>${i + 1}</kbd>`}<i style="--c:${e.line.color || '#29d3ff'}"></i><b>${esc(e.line.name)}</b><small>${esc(dest)}</small><span>${drop ? '只下客' : fmtEta(e)}</span></button>`;
  }).join('');
  const waiting = w?.lines && [...w.lines].map(id => [layout?.byLine.get(id)?.label,G.city.lines[id]?.name].filter(Boolean).join(' ')).join('、');
  const status = zone?.unload ? '本站台只下客，返程请看对向站牌' :
    waiting ? '等候：' + waiting : G.touch ? '点选线路，在对应站牌前门上车' : '数字键选线 · 0 任意线路 · 前门上车';
  return `<div class="xp-card xp-stop-card"><h3>🚏 ${esc(stop.name)}<em>${Math.round(d)} m</em></h3>${tabs}${cards}<div class="${waiting ? 'hl' : 'note'}">${esc(status)}</div></div>`;
}

/** 手机“出行”页 */
export function servicesHTML(G) {
  const p = G.location();
  const car = G.car;
  const drv = G.state && G.state.name === 'driving';
  const carLine = car ? `<p>${esc(car.T.name)} · ${drv ? '驾驶中' : '已停放 · 距你 ' + fmtD(Math.hypot(car.phys.x - p.x, car.phys.z - p.z))}</p>` : '<p>车辆会出现在离你最近、可以安全临时停车的路边车道上，顺行方向。</p>';
  const busy = G.taxi?.driver || G.taxi?.order || drv || (G.state && (G.state.name === 'busPassenger' || G.state.name === 'metroPassenger'));
  const cards = [];
  if(G.taxi)cards.push(G.taxi.serviceCard());
  cards.push(`<div class="tp-svc-card"><h4>🚗 召唤车辆<em>${car ? '再次召唤会收回旧车' : ''}</em></h4>${carLine}
    <div class="tp-svc-row"><button class="tp-svc-btn" data-svc="summon" data-type="sedan"${busy ? ' disabled' : ''}>轿车</button><button class="tp-svc-btn" data-svc="summon" data-type="suv"${busy ? ' disabled' : ''}>SUV</button>${car && !drv ? '<button class="tp-svc-btn" data-svc="recall">收回</button>' : ''}</div></div>`);
  const docks = G.docks.docksNear(p.x, p.z, 700).map(d => ({ d, dist: Math.hypot(d.x - p.x, d.z - p.z) })).sort((a, b) => a.dist - b.dist).slice(0, 4);
  const bike = G.state && G.state.name === 'cycling' ? G.state.tripText() : '';
  cards.push(`<div class="tp-svc-card"><h4>🚲 共享单车<em>1.5 元 / 30 分钟</em></h4>${bike ? `<p class="hl">${esc(bike)}</p>` : ''}
    <div class="tp-svc-list">${docks.map(({ d, dist }) => `<div class="tp-svc-item"><i style="--c:${d.color ? '#1e88e5' : '#f2b705'}"></i><b>${esc(dockName(G, d))}</b><span>${d.n} 辆 · ${fmtD(dist)}</span></div>`).join('') || '<p>附近 700 m 内没有停放点</p>'}</div></div>`);
  const ns = G.wq.nearestStop(p.x, p.z, 60, p.y);
  if (ns) {
    const walk = ns.d > 25;
    const layout = G.city && ns.stop.lines && stopZones(G.city, ns.stop);
    const etas = G.stopEta(ns.stop.id), w = G.busWait && G.busWait.stopId === ns.stop.id ? G.busWait : null;
    const notice = w?.notice?.until > G.time ? '<p class="hl" role="status">'+esc(w.notice.text)+'</p>' : '';
    const callKey = esc(keyOf('explore','time',G.settings?.keyBinds));
    cards.push(`<div class="tp-svc-card"><h4>🚏 ${esc(ns.stop.name)}<em>${Math.ceil(ns.d) + ' m'}</em></h4>
      <div class="tp-svc-list">${etas.map(e => `<button class="tp-svc-item${w && w.lines && w.lines.has(e.lineId) ? ' is-on' : ''}" ${layout?.drop.has(e.lineId) ? 'disabled' : 'data-svc="wait"'} data-line="${e.lineId}"><i style="--c:${e.line.color}"></i><b>${esc(e.line.name)}</b><span>${layout?.drop.has(e.lineId) ? '只下客' : ((layout?.byLine.get(e.lineId)?.label || '') + ' ' + (walk ? '步行到站' : fmtEta(e)))}</span></button>`).join('')}</div>
      <div class="tp-svc-row"><button ${layout?.boardable === 0 ? 'disabled' : ''} class="tp-svc-btn${w && !w.lines ? ' is-on' : ''}" data-svc="wait" data-line="any">${layout?.boardable === 0 ? '本站台只下客' : walk ? '步行到站' : '等候任意线路'}</button>${!walk && w ? '<button class="tp-svc-btn" data-svc="unwait">取消候车</button><button class="tp-svc-btn" data-svc="callBus">呼叫加开一班 ('+callKey+')</button>' : ''}</div>${notice}</div>`);
  } else {
    const n2 = G.wq.nearestStop(p.x, p.z, 600, p.y);
    cards.push(`<div class="tp-svc-card"><h4>🚏 公交候车</h4><p>${n2 ? `最近站点 ${esc(n2.stop.name)} · ${fmtD(n2.d)}，走到站台后可选择等候线路` : '附近没有公交站'}</p></div>`);
  }
  return cards.join('');
}
export function dockName(G, d) {
  if (d._name) return d._name;
  const st = G.wq.nearestStop(d.x, d.z, 80);
  d._name = st ? st.stop.name + (d.src === 'metro' ? '地铁口' : '') + '停放点' : d.src === 'metro' ? '地铁口停放点' : '路口停放点';
  return d._name;
}
