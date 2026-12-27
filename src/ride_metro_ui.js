import { TRAM_ICON, tramRideSetup } from './tram/ride.js';
import { AIRPORT_LINE, AIRPORT_FAST_NAMES } from './metro/airport10.js';
import { metroDisplayStop } from './metro/public_info.js';
import { inService } from './metro/service.js';
import { fmtHM } from './transit_plan.js';
import { metroRideStops } from './ride_metro.js';

// 保留公交选项原节点（含选中的司机、站点及筛选条件），两种乘坐共用地图和开始按钮。
export function metroRideSetup(ui, { h: t, ico, head, opts, mapInfo, draw, scrollHint }) {
  const net = ui.city.metro;
  if (!net?.lines?.length) return null;
  const now = +ui.settings.timeOfDay,
    open = Number.isFinite(now) && inService(now),
    cfg = {
      mode: 'metro',
      lineId:
        net.lines.find(I => {
          return I.id === ui.settings.metro?.lineId;
        })?.id ?? net.lines[0].id,
      dir: 1,
      stationId: null,
      fastOnly: false,
      hour: open ? now : 8,
    },
    tabs = t('div', 'ride-kind');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', '乘坐方式');
  const panel = t('div', 'ride-setup-opts rm-options'),
    info = t('div', 'rm-info');
  info.setAttribute('aria-live', 'polite');
  const metro = {
      cfg,
      panel,
      info,
      render,
    },
    bus = {
      panel: opts,
      info: mapInfo,
    },
    A = [
      ['bus', '公交', bus],
      ['metro', '地铁', metro],
    ];
  if (ui.city.tram) {
    A.push([
      'tram',
      '有轨电车',
      tramRideSetup(ui, {
        h: t,
        draw,
        scrollHint,
      }),
    ]);
  }
  let y = bus;
  const x = {
    get active() {
      return y !== bus;
    },
    get cfg() {
      return y.cfg;
    },
    draw(I) {
      y.render(I);
    },
  };
  for (const [id, q, B] of A) {
    const D = t('button', '', (id === 'tram' ? TRAM_ICON : ico(id)) + '<span>' + q + '</span>');
    D.dataset.kind = id;
    D.setAttribute('aria-pressed', String(id === 'bus'));
    D.onclick = () => {
      if (y !== B) {
        for (const R of tabs.children) R.setAttribute('aria-pressed', String(R === D));
        y.panel.replaceWith(B.panel);
        y.info.replaceWith(B.info);
        y = B;
        y.panel.parentElement.scrollTop = 0;
        y.info.parentElement.scrollTop = 0;
        draw();
      }
    };
    tabs.append(D);
  }
  head.append(tabs);
  const chips = t('div', 'rm-lines'),
    group = (el, label) => (el.setAttribute('role', 'group'), el.setAttribute('aria-label', label), el);
  panel.append(t('div', 'ride-opt-label', '线路'), group(chips, '地铁线路'));
  for (const I of net.lines) {
    const q = t('button', '', I.name);
    q.dataset.lineId = I.id;
    q.style.setProperty('--rail', I.color);
    q.onclick = () => {
      if (cfg.lineId !== I.id) {
        cfg.lineId = I.id;
        cfg.fastOnly = false;
        cfg.stationId = null;
        draw();
      }
    };
    chips.append(q);
  }
  const dirs = group(t('div', 'rm-dirs'), '乘坐方向');
  for (const I of [1, -1]) {
    const q = t('button');
    q.dataset.dir = I;
    q.onclick = () => {
      cfg.dir = I;
      draw();
    };
    dirs.append(q);
  }
  const board = t('label', 'ride-opt-label ride-board-label', '上车站点'),
    select = t('select', 'ride-board-select rm-station');
  select.setAttribute('aria-label', '地铁上车站点');
  select.onchange = () => {
    cfg.stationId = +select.value;
    draw();
  };
  board.append(select);
  const fast = t('label', 'metro-chk rm-fast'),
    check = t('input');
  check.type = 'checkbox';
  check.onchange = () => {
    cfg.fastOnly = check.checked;
    draw();
  };
  fast.append(check, t('span', '', '只看快车停靠站'));
  panel.append(t('div', 'ride-opt-label', '乘坐方向'), dirs, board, fast);
  const hours = [8, 12, 20];
  if (open && !hours.includes(now)) {
    hours.unshift(now);
  }
  panel.append(
    ui._seg(
      '乘坐时刻 · 仅本局',
      hours.map(hour => [hour, fmtHM(hour)]),
      () => cfg.hour,
      I => {
        cfg.hour = I;
        draw();
      },
      I => (open ? (I >= 22 ? '临近末班，建议改选白天候车。' : '') : '设置时刻已停运，不会改动世界设置。')
    )
  );
  scrollHint(panel);
  return x;
  function render(view) {
    const stops = metroRideStops(net, cfg),
      boardable = stops.slice(0, -1),
      st = boardable.find(U => U.id === cfg.stationId) || boardable[0];
    cfg.stationId = st.id;
    const air = cfg.lineId === AIRPORT_LINE;
    for (const U of chips.children)
      U.setAttribute('aria-pressed', String(+U.dataset.lineId === cfg.lineId));
    for (const U of dirs.children) {
      const active = +U.dataset.dir === cfg.dir;
      U.setAttribute('aria-pressed', String(active));
      U.textContent = '开往 ' + (active ? stops.at(-1) : stops[0]).name;
    }
    select.replaceChildren(
      ...boardable.map((U, Y) => {
        const transfer = U.lines.filter(t0 => t0 !== cfg.lineId),
          extra = transfer.length ? ' · 换乘 ' + transfer.join('/') + ' 号线' : '';
        return new Option(`${Y + 1}. ${metroDisplayStop(U.name)}${extra}`, String(U.id));
      })
    );
    select.value = String(st.id);
    fast.hidden = !air;
    check.checked = cfg.fastOnly;
    const hint = air
        ? AIRPORT_FAST_NAMES.includes(st.name)
          ? '快车、普通车共用站台，留意到站屏。'
          : '本站仅停普通车。'
        : '到站开门后，走进车厢上车。',
      caption = t('b');
    caption.textContent = `${cfg.lineId}号线 · ${metroDisplayStop(st.name, {
      short: true,
    })} → ${stops.at(-1).name}`;
    const note = t('span');
    note.textContent = fmtHM(cfg.hour) + ' 站台候车 · ' + hint;
    info.replaceChildren(
      caption,
      note,
      t('span', '', ui.touchUI ? '按住「快速等待」可快进。' : '按住 T 或「快速等待」可快进。')
    );
    panel._scrollTipUpd?.();
    if (view) {
      view.onTap = hit => {
        const Y = hit?.station;
        if (!(!Y || !Y.lines.includes(cfg.lineId))) {
          if (Y.id === stops.at(-1).id) {
            ui.toast('这是本方向终点，请先换向', 'warn');
            return;
          }
          if (!boardable.some($ => $.id === Y.id)) {
            ui.toast('本站快车不停靠', 'warn');
            return;
          }
          cfg.stationId = Y.id;
          draw();
        }
      };
      view.draw({
        selectedIds: [],
        fitPoints: stops,
        metro: {
          highlight: [cfg.lineId],
          station: st.id,
        },
        markers: [
          {
            x: st.x,
            z: st.z,
            color: '#ffbf42',
          },
        ],
      });
    }
  }
}
