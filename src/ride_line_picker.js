// 模拟乘坐与出车准备共用线路索引。只读原线路与实际配车，不改线路 ID 或城市内部顺序。
import { BUS_TYPE_ORDER, displayBusLines, matchesBusAlias } from './bus_line_order.js';
import { hasBusReverse, loopDirection } from './bus_directions.js';
import { busRideTypesForLine as busFleetForLine, BUS_TYPES } from './vehicles.js';

const labels = { normal: '普通', express: '快线', night: '夜班', tourist: '旅游', community: '社区', bridge: '高峰', brt: 'BRT' };
const clean = s => String(s || '').normalize('NFKC').trim().toLowerCase();
function node(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  if (tag === 'button') el.type = 'button';
  return el;
}

function indexLines(city, lines, getMeta, extrasOnly) {
  const stopName = id => city?.stops[id]?.name || '';
  return lines.map(line => {
    const m = getMeta?.(line);
    const ids = m?.list ?? line.stops ?? [];
    const length = m?.length ?? (line.legs || []).reduce((n, leg) => n + (city?.edges[leg.edge]?.length || 0), 0);
    const fleet = busFleetForLine(line);
    const first = m?.first || stopName(ids[0]), last = m?.last || stopName(ids.at(-1));
    const od = line.loop ? first + ' · ' + (hasBusReverse(line) ? '内环 / 外环' : loopDirection(line)) : first + ' ⇄ ' + last;
    const models = fleet.map(k => BUS_TYPES[k].name).join(' / ');
    // 搜索上下行（含独有站）。纯数字不搜车型，避免输入 12 时命中所有 12 米配车。
    const search = extrasOnly ? '' : clean([line.name, line.role, labels[line.type], od, models,
      ...ids.map(stopName), ...(line.stopsBack || []).map(stopName)].join(' '));
    return { line, fleet, length, od, models, stops: m?.stops ?? ids.length, search };
  });
}

function matchesTerm({ line, search }, q) {
  const name = clean(line.name);
  if (/^\d+$/.test(q)) return name.includes(q);
  if (/^\d+路$/.test(q)) return name === q || matchesBusAlias(line, q);
  return search.includes(q) || matchesBusAlias(line, q);
}

function select(cls, title, options) {
  const el = node('select', cls);
  el.setAttribute('aria-label', title);
  el.add(new Option('全部' + title, ''));
  for (const [value, text] of options) el.add(new Option(text, value));
  return el;
}

function range(cls, title, limit, start) {
  const el = node('label', 'ride-line-range');
  const input = node('input', cls), value = node('span', 'ride-range-value');
  input.type = 'range'; input.min = '0'; input.max = String(limit); input.step = '0.1'; input.value = String(start);
  input.setAttribute('aria-label', '线路' + title + '长度（公里）');
  el.append(node('span', '', title), input, value);
  const update = () => {
    value.textContent = Number(input.value).toFixed(1) + ' km';
    input.setAttribute('aria-valuetext', input.value + ' 公里');
  };
  return { el, input, update };
}

// 出车页已有搜索及分类，用 extrasOnly 叠加配车和里程；筛选时绝不自动换线。
export function createLineFilters({ city, lines, getMeta, onFilter, extrasOnly = false }) {
  const index = indexLines(city, lines, getMeta, extrasOnly);
  const limit = Math.max(1, ...index.map(r => Math.ceil(r.length / 1000)));
  const el = extrasOnly ? node('details', 'ride-line-extra') : node('section', 'ride-line-filters');
  const summary = node('summary');
  const fields = node('div', 'ride-line-fields');
  const query = node('input', 'ride-line-query');
  query.type = 'search'; query.placeholder = '搜线路号、站名或车型';
  query.setAttribute('aria-label', query.placeholder);
  const category = select('ride-line-category', '类别', BUS_TYPE_ORDER
    .filter(t => lines.some(l => l.type === t)).map(t => [t, labels[t]]));
  if (lines.some(l => l.loop)) category.add(new Option('环线', 'loop'));
  const fleet = select('ride-line-fleet', '车型', Object.keys(BUS_TYPES)
    .filter(k => index.some(r => r.fleet.includes(k))).map(k => [k, BUS_TYPES[k].name]));
  const min = range('ride-line-min', '最小', limit, 0), max = range('ride-line-max', '最大', limit, limit);
  const clear = node('button', 'ride-line-reset', '重置');
  if (extrasOnly) {
    el.append(summary);
    fields.append(fleet, clear);
  } else {
    const top = node('div', 'ride-filter-head');
    top.append(node('strong', '', '筛选线路'), clear);
    fields.append(top, query, category, fleet, node('b', 'ride-length-label', '线路长度'));
  }
  fields.append(min.el, max.el);
  el.append(fields);
  const matches = () => {
    const terms = clean(query.value).split(/\s+/).filter(Boolean);
    const type = category.value, key = fleet.value;
    const low = Number(min.input.value) * 1000, high = Number(max.input.value) * 1000;
    return index.filter(r => r.length >= low && r.length <= high &&
      (!type || (type === 'loop' ? r.line.loop : r.line.type === type)) &&
      (!key || r.fleet.includes(key)) && terms.every(q => matchesTerm(r, q))).map(r => r.line);
  };
  function update(notify = true) {
    min.update(); max.update();
    const span = Number(min.input.value) > 0 || Number(max.input.value) < limit;
    const active = span || fleet.value || category.value || query.value;
    clear.disabled = !active;
    if (extrasOnly) {
      const tags = [];
      if (fleet.value) tags.push(BUS_TYPES[fleet.value].name);
      if (span) tags.push(min.input.value + '–' + max.input.value + ' km');
      summary.textContent = tags.join(' · ') || '车型与线路长度';
      el.classList.toggle('has-filters', !!active);
    }
    if (notify) onFilter?.(matches());
  }
  function reset() {
    query.value = category.value = fleet.value = '';
    min.input.value = '0'; max.input.value = String(limit);
    update();
  }
  clear.onclick = reset;
  query.oninput = fleet.onchange = category.onchange = () => update();
  for (const { input } of [min, max]) input.oninput = () => {
    if (Number(min.input.value) > Number(max.input.value))
      input.value = input === min.input ? max.input.value : min.input.value;
    update();
  };
  update(false);
  return { el, matches, reset, fleetKey: () => fleet.value || null, index, query };
}

function badge(line) {
  const b = node('span', 'ln-badge', line.name);
  b.style.setProperty('--c', line.color || '#2f689d');
  return b;
}

export function createRideLinePicker({ city, lines, getSelected, onSelect, getMeta }) {
  const el = node('div', 'ride-line-picker');
  const open = node('button', 'ride-line-open');
  open.setAttribute('aria-label', '选择公交线路');
  open.setAttribute('aria-haspopup', 'dialog');
  open.setAttribute('aria-expanded', 'false');
  const dialog = node('dialog', 'ride-line-dialog interactive');
  dialog.setAttribute('aria-label', '选择公交线路');
  const head = node('header', 'ride-picker-head');
  const count = node('span', 'ride-line-count');
  count.setAttribute('role', 'status');
  const close = node('button', 'ride-line-close', '×');
  close.setAttribute('aria-label', '关闭线路选择');
  head.append(node('strong', '', '选择公交线路'), count, close);
  const list = node('div', 'ride-line-list');
  const filters = createLineFilters({ city, lines: displayBusLines(lines), getMeta, onFilter: render });
  const byLine = new Map(filters.index.map(r => [r.line, r]));
  dialog.append(head, filters.el, list);
  el.append(open, dialog);
  function rowFor(line) {
    const r = byLine.get(line);
    if (!r.row) {
      const row = node('button', 'ride-line-option');
      row.dataset.lineId = line.id;
      const detail = node('span', 'ride-line-detail');
      detail.append(node('b', '', r.od), node('small', '', r.models));
      const numbers = node('span', 'ride-line-stats');
      numbers.append(node('b', '', (r.length / 1000).toFixed(1) + ' km'), node('small', '', r.stops + ' 站'));
      row.append(badge(line), detail, numbers);
      row.onclick = () => { dialog.close(); onSelect(line.id, filters.fleetKey()); };
      r.row = row;
    }
    r.row.setAttribute('aria-pressed', String(line.id === getSelected()));
    return r.row;
  }
  // 仅在用户打开列表时构建轻量文字行；拖动滑块时复用，不造地图或预览车辆。
  function render(matches) {
    count.textContent = matches.length + ' / ' + lines.length + ' 条';
    list.replaceChildren(...matches.map(rowFor));
    if (!matches.length) {
      const empty = node('div', 'ride-no-lines', '没有符合条件的线路');
      const reset = node('button', 'ride-clear-all', '清空筛选');
      reset.onclick = filters.reset;
      empty.append(reset); list.append(empty);
    }
    list.scrollTop = 0;
  }
  function refresh() {
    const selected = filters.index.find(r => r.line.id === getSelected()) || filters.index[0];
    open.disabled = !selected;
    if (!selected) { open.textContent = '暂无线路'; return; }
    open.replaceChildren(badge(selected.line), node('span', 'ride-line-od', selected.od), node('strong', '', '换线 ›'));
  }
  open.onclick = () => {
    render(filters.matches());
    dialog.showModal();
    open.setAttribute('aria-expanded', 'true');
    const selected = list.querySelector('[aria-pressed="true"]');
    if (selected) list.scrollTop = selected.offsetTop - (list.clientHeight - selected.clientHeight) / 2;
    if (matchMedia('(pointer:fine)').matches) filters.query.focus({ preventScroll: true });
  };
  close.onclick = () => dialog.close();
  dialog.onclose = () => open.setAttribute('aria-expanded', 'false');
  dialog.onclick = e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX >= r.right || e.clientY < r.top || e.clientY >= r.bottom) dialog.close();
  };
  filters.query.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') list.querySelector('.ride-line-option')?.focus();
    if (e.key === 'Enter') {
      const rows = list.querySelectorAll('.ride-line-option');
      if (rows.length === 1) rows[0].click();
      else filters.query.blur();
    }
  };
  list.onkeydown = e => {
    const row = e.target.closest('.ride-line-option');
    if (!row || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    (e.key === 'ArrowUp' ? row.previousElementSibling || filters.query : row.nextElementSibling)?.focus();
  };
  refresh();
  return { el, refresh };
}
