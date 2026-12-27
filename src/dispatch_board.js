import './dispatch_board.css';
import { mountFlowTab } from './dispatch_board_flow.js';
import { BusDepotOperations, BUS_DAY } from './bus_depot_ops.js';
import { BUS_TYPES, busTypeForLine, busFleetForLine } from './vehicles.js';
import { displayBusLines, matchesBusAlias } from './bus_line_order.js';
import { loopDirection } from './bus_directions.js';
import { wrapForBus } from './bus_liveries.js';

// A dispatch board is a read-only snapshot. In the garage there is no running city:
// ask the same scheduler as Traffic, never spawn buses or advance the world clock.
const PAGE = 36;
const GROUPS = [
  ['all', '全部'], ['service', '运营中'], ['turn', '终点 / 折返'], ['out', '出场 / 待发'],
  ['in', '回场'], ['break', '场内待班'], ['off', '未出勤'], ['done', '收班'], ['reserve', '备用'],
];
const phaseGroup = {
  'driver-walk':'out', 'yard-out':'out', 'deadhead-out':'out', ready:'out', 'blocked-out':'out',
  turnaround:'turn', 'terminal-dropoff':'turn',
  'deadhead-in':'in', 'yard-in':'in', 'yard-dropoff':'in', 'blocked-return':'in',
};
const esc = value => String(value ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'})[c]);
const pad = value => String(value).padStart(2, '0');
function clock(t, day) {
  if (!Number.isFinite(t)) return '—';
  const d = Math.floor(t / BUS_DAY), m = Math.floor((t - d * BUS_DAY) / 60);
  const prefix = day == null || d === day ? '' : d < day ? '前一日 ' : '次日 ';
  return prefix + pad(Math.floor(m / 60)) + ':' + pad(m % 60);
}
function direction(plan) {
  if (!plan) return '';
  return [plan.start?.name, loopDirection(plan.line, plan.rev) || plan.end?.name].filter(Boolean).join(' → ');
}
function searchKey(value) {
  return String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, '').toLowerCase();
}
function options(records) {
  return records.map(item => `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('');
}

export function showDispatchBoard({city, settings, traffic, hour, source, onClose}) {
  if (document.querySelector('.ops-board[open]')) return;
  const isSnapshot = traffic?._ops?.clock.value != null;
  const lines = displayBusLines(city.lines);
  const depots = city.busDepots || city.depots || [];
  const lineById = new Map(lines.map(line => [line.id, line]));
  const order = new Map(lines.map((line, i) => [line.id, i]));
  // 站名供检索，实际共站线路只认同一站台对；同名不同路段不能互相列为共站。
  const endsByLine = new Map(lines.map(line => {
    const ends = new Set();
    for (const ids of [line.stops, line.stopsBack]) {
      if (!ids?.length) continue;
      ends.add(ids[0]);
      if (!line.loop) ends.add(ids.at(-1));
    }
    return [line.id, [...ends].map(id => city.stops[id]).filter(Boolean)];
  }));
  const lookupEnds = new Map(lines.map(line =>
    [line.id, [...new Set(endsByLine.get(line.id).map(st => searchKey(st.name)))].join('|')]));
  function hubDetails(line) {
    if (!line || !city.busTerminalHubs) return '';
    const shown = new Set(), parts = [];
    for (const st of endsByLine.get(line.id) || []) {
      const hub = city.busTerminalHubs.get(st.terminalHub);
      if (!hub || !hub.lines.includes(line.id) || shown.has(hub)) continue;
      shown.add(hub);
      const others = displayBusLines(hub.lines.filter(id => id !== line.id).map(id => lineById.get(id)).filter(Boolean));
      const road = city.edges[st.edge]?.name;
      if (others.length) parts.push(esc(hub.name) + (road ? '（'+esc(road)+'）' : '') + '：' + others.map(o => esc(o.name)).join('、'));
    }
    return parts.length ? '<p class="ops-hubs">共用首末站 · '+parts.join('<br>')+'</p>' : '';
  }
  const groups = isSnapshot ? [['all','全部'], ['live','现场车辆'], ...GROUPS.slice(1)] : GROUPS;
  const startTime = isSnapshot ? traffic._ops.now : Math.round((hour ?? settings.timeOfDay ?? 8)*60) % 1440 * 60;
  const board = document.createElement('dialog');
  board.className = 'ops-board';
  board.setAttribute('aria-labelledby', 'ops-heading');
  board.innerHTML = `
    <div class="ops-shell">
      <header class="ops-header">
        <h2 id="ops-heading">运营调度</h2>
        <span class="ops-mode">${isSnapshot?'暂停快照':'计划推演'}</span>
        <span class="ops-totals"></span>
        <div class="ops-clock">${isSnapshot
          ? `<strong>第 ${Math.floor(startTime/BUS_DAY)+1} 天 · ${clock(startTime)}</strong>`
          : `<select class="ops-day" aria-label="排班日"><option value="0">今日</option><option value="1">明日</option><option value="2">后日</option></select>
             <input type="time" class="ops-time" aria-label="推演时刻" value="${clock(startTime)}" required>`}
        </div>
        <button type="button" class="ops-flow-toggle" aria-controls="ops-flow-panel" aria-pressed="false">客流观测</button>
        <button type="button" class="ops-close" aria-label="关闭运营调度" autofocus>×</button>
      </header>
      <section class="ops-flow" id="ops-flow-panel" aria-label="客流统计" hidden></section>
      <section class="ops-filter" aria-label="筛选车辆">
        <input type="search" class="ops-search" aria-label="搜索线路、首末站、车号、司机" placeholder="线路 / 首末站 / 车号 / 司机" enterkeyhint="search" autocomplete="off">
        <select class="ops-line" aria-label="线路"><option value="">全部线路</option>${options(lines)}</select>
        <select class="ops-depot" aria-label="车辆停放场"><option value="">全部停放场</option>${options(depots)}</select>
        <button type="button" class="ops-reset">重置</button>
      </section>
      <nav class="ops-groups" aria-label="运营状态">${groups.map(([key,label]) =>
        `<button type="button" data-group="${key}">${label} <b></b></button>`).join('')}</nav>
      <div class="ops-body">
        <section class="ops-roster" aria-label="全市车队">
          <div class="ops-list"><p class="ops-message" role="status">正在核对全市排班…</p></div>
          <div class="ops-pages">
            <button type="button" class="ops-view" aria-pressed="false">按发车</button>
            <span class="ops-count" aria-live="polite"></span>
            <button type="button" class="ops-prev" aria-label="上一页" disabled>‹</button>
            <span class="ops-page"></span>
            <button type="button" class="ops-next" aria-label="下一页" disabled>›</button>
          </div>
        </section>
        <section class="ops-sheet" aria-label="车辆排班详情">
          <button type="button" class="ops-back">‹ 返回车队</button>
          <article class="ops-detail"></article>
        </section>
      </div>
    </div>`;
  const q = selector => board.querySelector(selector);
  const list = q('.ops-list'), detail = q('.ops-detail');
  const find = q('.ops-search'), lineFilter = q('.ops-line'), depotFilter = q('.ops-depot');
  const groupButtons = [...q('.ops-groups').children];
  let ops, rows = [], filtered = [], day, now, page = 0, group = 'all', selected = '', byTime = false;
  const narrow = matchMedia('(max-width: 680px)');
  const time = t => clock(t, day);

  function refresh() {
    now = isSnapshot ? startTime : Number(q('.ops-day').value)*BUS_DAY + q('.ops-time').valueAsNumber / 1000;
    if (!Number.isFinite(now)) return;
    day = Math.floor(now/BUS_DAY);
    const roster = isSnapshot
      ? ops.dispatchRows(now, traffic._opsLive, traffic._opsFinished, traffic._opsExtras, traffic._opsActualParked)
      : ops.dispatchRows(now);
    const drivers = new Set();
    let trips = 0;
    rows = roster.map(r => {
      const line = r.current?.line ?? r.active?.plan.line ?? lineById.get(r.lineId) ?? r.next?.plan.line;
      const shifts = r.shifts || [];
      if (r.driverId) drivers.add(r.driverId);
      for (const shift of shifts) if (shift.driverId) drivers.add(shift.driverId);
      trips += r.trips.length;
      const lookup = [r.fleetId, r.driverId, r.driverName, r.depot?.name, lookupEnds.get(line?.id),
        ...shifts.flatMap(s => [s.driverId, s.driverName])].map(searchKey).join('|');
      return { ...r, line, lookup, group:phaseGroup[r.status] || r.status, live:isSnapshot && !!(r.current || r.actualParked) };
    });
    rows.sort((a,b) => Number(!!b.current) - Number(!!a.current) || Number(b.live) - Number(a.live) ||
      (order.get(a.line?.id) ?? Infinity) - (order.get(b.line?.id) ?? Infinity) ||
      Number(!!b.active) - Number(!!a.active) || Number(a.fleetId) - Number(b.fleetId));
    q('.ops-totals').textContent = `${lines.length} 条线路 · ${drivers.size} 名司机 · ${trips} 班次`;
    filter();
  }

  function filter() {
    const s = searchKey(find.value);
    const exactLine = s && lines.find(l => searchKey(l.name) === s || matchesBusAlias(l,s));
    const counts = { all:0, live:0 };
    filtered = [];
    for (const r of rows) {
      if (lineFilter.value && String(r.line?.id)!==lineFilter.value ||
          depotFilter.value && String(r.depot?.id)!==depotFilter.value) continue;
      if (s && (exactLine ? exactLine.id !== r.line?.id : !r.lookup.includes(s) && !searchKey(r.line?.name).includes(s))) continue;
      counts.all++;
      counts[r.group] = (counts[r.group] || 0) + 1;
      if (r.live) counts.live++;
      if (group !== 'all' && group !== r.group && !(group === 'live' && r.live)) continue;
      // Expand runs only for the timetable view; browsing bus IDs stays O(fleet).
      if (byTime) {
        for (const trip of r.trips) filtered.push({row:r, trip});
      } else filtered.push({row:r});
    }
    for (const button of groupButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.group === group));
      button.firstElementChild.textContent = counts[button.dataset.group] || 0;
    }
    let index;
    if (byTime) {
      filtered.sort((a,b)=>a.trip.departure-b.trip.departure);
      index = filtered.findIndex(item=>item.trip.departure>=now);
      if (index < 0) index = filtered.length-1;
    } else {
      index = filtered.findIndex(item=>item.row.fleetId===selected);
    }
    showPage(index<0 ? 0 : Math.floor(index/PAGE), filtered[index]);
  }

  function showPage(index, focus) {
    const pages = Math.max(1, Math.ceil(filtered.length/PAGE));
    page = Math.max(0, Math.min(index, pages-1));
    const slice = filtered.slice(page*PAGE, (page+1)*PAGE);
    q('.ops-prev').disabled = page === 0;
    q('.ops-next').disabled = page === pages-1;
    q('.ops-page').textContent = `${page+1} / ${pages}`;
    q('.ops-count').textContent = `共 ${filtered.length} ${byTime?'班':'辆'}`;
    list.innerHTML = slice.map(({row:r, trip},i) => {
      if (trip) {
        return `<button class="ops-row ops-run" type="button" data-index="${i}" data-fleet="${esc(r.fleetId)}" data-key="${esc(trip.key)}">
          <span class="ops-mainline"><b class="ops-route">${esc(trip.plan.line.name)}</b><strong>${time(trip.departure)}</strong>
            <em>计划发车</em></span>
          <span class="ops-minor"><span>${esc(direction(trip.plan))}</span><span>${esc(r.fleetId)} · ${esc(trip.driverName)}</span></span>
        </button>`;
      }
      const driver = r.driverName || '未排班';
      const notice = r.current?.opsTrip || r.active;
      const next = notice && now < notice.departure ? `发车 ${time(notice.departure)}` :
        r.next ? `下一班 ${time(r.next.departure)}` : `${r.trips.length} 班次`;
      return `<button class="ops-row" type="button" data-index="${i}" data-fleet="${esc(r.fleetId)}" data-phase="${esc(r.group)}">
        <span class="ops-mainline"><b class="ops-route">${esc(r.line?.name || '机动')}</b>
          <strong>${esc(r.fleetId)}</strong>${r.live?'<small>现场</small>':''}<em>${esc(r.phaseLabel)}</em></span>
        <span class="ops-minor"><span>${esc(driver)} · ${esc(r.depot?.name)}</span><span>${next}</span></span>
      </button>`;
    }).join('') || `<p class="ops-message">${byTime ? '所选车辆没有计划班次' : '没有匹配的车辆'}<br>可更换筛选条件或重置。</p>`;
    list.scrollTop = 0;
    select(focus || slice[0]);
    if (focus) list.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'nearest'});
  }

  function select({row, trip} = {}) {
    selected = row?.fleetId ?? '';
    for (const button of list.querySelectorAll('[data-fleet]')) {
      button.setAttribute('aria-pressed', String(button.dataset.fleet === String(selected) && (!trip || button.dataset.key === String(trip.key))));
    }
    if (!row) {
      board.classList.remove('ops-reading');
      detail.innerHTML = '';
      return;
    }
    const {vehicle, active, next, current, trips, shifts = []} = row;
    const type = BUS_TYPES[vehicle.typeKey];
    const bay = row.bayIndex >= 0 && row.bayIndex != null ? ` · ${row.bayIndex+1} 号位` : '';
    const running = current?.opsTrip || active || next;
    // An observed vehicle can keep its assignment through a delay.
    // Its original duty sheet below remains unchanged.
    const late = row.live && running?.lateBy > 0 && Number.isFinite(running.plannedDeparture)
      ? `<div class="ops-late">原计划 ${time(running.plannedDeparture)}，调整至 ${time(running.departure)} 发车 · 推迟 ${Math.ceil(running.lateBy / 60)} 分钟</div>` : '';
    const recorded = row.actualParked ? `现场记录 · ${time(traffic._opsActualParked?.get(row.fleetId)?.t)} 归位` :
      current ? `现场快照 · ${Number.isFinite(current.v) ? Math.round(Math.abs(current.v)*3.6)+' km/h' : '已定位'}` : '按计划推算';
    const phase = current?.driverOnboard === false ? '司机未上车' : '';
    const sourceLabel = phase ? recorded+' · '+phase : recorded;
    const shiftHTML = shifts.map(shift =>
      `<div class="ops-shift"><b>${esc(shift.shiftLabel)}</b><span>${esc(shift.driverName)} <small>${esc(shift.driverId)}</small></span>
       <span>${time(shift.start)}–${time(shift.end)} · ${shift.tripCount} 班</span></div>`).join('');
    const tripHTML = trips.map((t,i) => {
      const leg = t.hasPrior ? '折返' : '出场';
      const mark = t.key === trip?.key ? '所选' : t.key === (current?.opsTrip || active)?.key ? '当前' : t.key === next?.key ? '下一班' : '';
      const paired = trips[i+1]?.hasPrior;
      const returnTime = !paired && !t.next ? ` · 预计 ${time(t.parked)} 归位` : '';
      return `<li class="ops-trip${mark ? ' ops-upcoming' : ''}">
        <strong>${Math.floor(t.departure/BUS_DAY) === day ? '' : `<small>${t.departure < day*BUS_DAY ? '前一日' : '次日'}</small>`}${clock(t.departure)}${mark ? `<small>${mark}</small>` : ''}</strong>
        <div><b>${esc(direction(t.plan))}</b>
          <span>${esc(t.driverName)} · ${leg} ${time(t.rollout)}${returnTime}</span></div>
      </li>`;
    }).join('');
    detail.innerHTML = `
      <header><b class="ops-route">${esc(row.line?.name || '机动')}</b><strong>${esc(row.fleetId)}</strong>
        <span class="ops-data-source${row.live ? ' ops-live' : ''}">${sourceLabel}</span></header>
      <p>${row.actualParked ? '已停放' : '停放场'} · ${esc(row.depot?.name)}${bay} · ${esc(type?.name || vehicle.typeKey)} · ${esc(wrapForBus(type, vehicle.wrapId).name)}</p>
      <div class="ops-forecast"><b>${esc(row.phaseLabel)}</b>${running ? `<span>${active ? '本班' : '下一班'} ${time(running.departure)}　${esc(direction(running.plan))}</span>` : ''}</div>
      ${late || (row.live && row.overdueLabel ? `<div class="ops-late">${esc(row.overdueLabel)}</div>` : '')}
      ${trip ? `<p class="ops-chosen">所选班次 ${time(trip.departure)} · ${esc(trip.driverName)}${trip.key===running?.key ? '' : ' · '+esc(direction(trip.plan))}<br>
        ${trip.hasPrior ? `${time(trip.rollout)} 折返调头` : `${time(trip.walkStart)} 离开休息室 · ${time(trip.rollout)} 出场`}</p>` : ''}
      ${hubDetails(row.line)}
      <h3>司机排班<span>${row.day < day ? '前一运营日' : row.day > day ? '下一运营日' : '本运营日'}</span></h3>
      ${shiftHTML || (row.driverId
        ? `<div class="ops-shift"><b>${esc(row.shiftLabel)}</b><span>${esc(row.driverName)} <small>${esc(row.driverId)}</small></span>
           <span>${trips.length ? `临时加班 · ${trips.length} 班` : '无固定班次'}</span></div>`
        : '<p>无固定班次</p>')}
      <h3>计划发车<span>共 ${trips.length} 班</span></h3>
      <ol>${tripHTML}</ol>`;
    detail.scrollTop = 0;
  }

  function close() {
    board.remove();
    ops?.releaseDispatchCache?.();
    onClose?.();
    if (source?.isConnected) source.focus({ preventScroll:true });
  }
  function back() {
    board.classList.remove('ops-reading');
    list.querySelector('[aria-pressed="true"]')?.focus({ preventScroll:true });
  }
  board.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape' && !e.isComposing) {
      e.preventDefault();
      if (narrow.matches && board.classList.contains('ops-reading')) back();
      else close();
    }
  });
  board.addEventListener('keyup', e => e.stopPropagation());
  board.addEventListener('cancel', e => { e.preventDefault(); close(); });
  q('.ops-close').onclick = close;
  mountFlowTab(board, city);
  q('.ops-back').onclick = back;
  function setView(value) {
    byTime = value;
    q('.ops-view').textContent = byTime ? '按车辆' : '按发车';
    q('.ops-view').setAttribute('aria-pressed', String(byTime));
  }
  q('.ops-view').onclick = () => { setView(!byTime); filter(); };
  q('.ops-prev').onclick = () => showPage(page-1);
  q('.ops-next').onclick = () => showPage(page+1);
  q('.ops-reset').onclick = () => {
    find.value = lineFilter.value = depotFilter.value = selected = '';
    group = 'all';
    setView(false);
    q('.ops-groups').scrollLeft = 0;
    filter();
  };
  q('.ops-groups').onclick = e => {
    const button = e.target.closest('[data-group]');
    if (!button) return;
    group = button.dataset.group;
    button.scrollIntoView({ block:'nearest', inline:'nearest' });
    selected = '';
    filter();
  };
  list.onclick = e => {
    const button = e.target.closest('[data-index]');
    if (!button) return;
    select(filtered[page*PAGE + Number(button.dataset.index)]);
    if (narrow.matches) {
      board.classList.add('ops-reading');
      q('.ops-back').focus({ preventScroll:true });
    }
  };
  lineFilter.onchange = depotFilter.onchange = find.oninput = () => { selected=''; filter(); };
  find.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) find.blur(); };
  if (!isSnapshot) {
    q('.ops-time').onchange = q('.ops-day').onchange = () => {
      if (!q('.ops-time').value) q('.ops-time').value=clock(startTime);
      if (ops) refresh();
    };
  }

  document.body.appendChild(board);
  if (board.showModal) board.showModal();
  else board.setAttribute('open','');
  // Show the shell before computing a full city plan on slower phones. Keep no
  // second scheduler resident after closing, and do no per-frame roster scans.
  requestAnimationFrame(() => setTimeout(() => {
    if (!board.isConnected) return;
    try {
      ops = isSnapshot ? traffic._ops : new BusDepotOperations(city, depots,
        {BUS_TYPES, busTypeForLine, busFleetForLine}, Math.max(1, Math.min(4, settings.timeScale || 4)));
      refresh();
    } catch (error) {
      list.innerHTML = '<p class="ops-message" role="alert">无法读取排班，请关闭后重试。</p>';
      console.error('运营调度', error);
    }
  }, 0));
}
