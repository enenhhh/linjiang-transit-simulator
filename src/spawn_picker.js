import { visitDestinations } from './explore/visit_sites.js';
import './spawn_picker.css';
import { HALL_STARTS } from './hub_layout.js';
import { CityMapView } from './menu_map.js';
import { metroDisplayStop } from './metro/public_info.js';
import { WorldQuery } from './explore/world_query.js';
import { MAX_SPAWN_SNAP, resolveSpawn, prepareSpawn } from './explore/spawn.js';
import { esc } from './explore/util.js';

const norm = text => text.normalize('NFKC').replace(/\s/g,'').toLowerCase();
const frame = () => new Promise(resolve => requestAnimationFrame(resolve));

// 只做位置预览；不分配第二套车流、列车或 3D 场景。
export function showSpawnMap({ city, source, onStart, onCancel }) {
  if (document.querySelector('.spawn-picker[open]')) return;
  const root = document.createElement('dialog');
  root.className = 'spawn-picker';
  root.setAttribute('aria-labelledby', 'spawn-title');
  root.innerHTML = `
    <header><button type="button" data-sp="back" autofocus>‹ 返回</button>
      <h2 id="spawn-title">选择漫游起点</h2><button type="button" data-sp="default">默认起点</button></header>
    <section class="sp-core">
      <div class="sp-map">
        <canvas aria-label="临江市地图，轻点选位置，拖动平移，双指或滚轮缩放"></canvas>
        <div class="sp-zoom"><button data-sp="plus" aria-label="放大地图">＋</button>
          <button data-sp="minus" aria-label="缩小地图">−</button><button data-sp="city">全城</button></div>
        <div class="sp-exits" aria-label="选择出入口"></div>
      </div>
      <aside><input type="search" placeholder="搜地标、酒店、小区或车站" aria-label="搜索地点" enterkeyhint="search" autocomplete="off">
        <div class="sp-filters"><button data-sp="all" aria-pressed="true">常用</button>
          <button data-sp="ten" aria-pressed="false">10号线</button>
          <select aria-label="筛选线路或站点类型"><option value="">更多</option>
            <option value="visit">可登楼地标</option><option value="hotel">酒店住宿</option><option value="estate">高层小区</option><option value="metro">地铁站</option><option value="bus">公交站</option><option value="depot">场站</option>
            ${city.metro.lines.map(Y => '<option value="' + Y.id + '">' + Y.id + '号线</option>').join('')}</select></div>
        <div class="sp-results" role="region" aria-label="站点列表"></div>
      </aside>
    </section>
    <footer><div class="sp-status" role="status"><b></b><span></span></div>
      <button class="sp-go" data-sp="go" disabled>从这里出发</button></footer>`;
  const o = sel => root.querySelector(sel),
    btn = key => o('[data-sp="' + key + '"]'),
    canvas = o('canvas'),
    list = o('.sp-results'),
    search = o('input'),
    select = o('select'),
    exits = o('.sp-exits'),
    status = (title, tip) => {
      o('.sp-status b').textContent = title;
      o('.sp-status span').textContent = tip;
    };
  document.body.appendChild(root);
  root.showModal();
  const view = new CityMapView(
    canvas,
    {
      ...city,
      lines: [],
    },
    {
      maxZoom: 256,
    }
  );
  let query,
    chosen,
    cancelId = 0,
    filter = '',
    line = null,
    closed = false;
  const metro = city.metro.stations.map(Y => ({
      name: metroDisplayStop(Y.name, {
        short: true,
      }),
      note: '地铁 · ' + Y.lines.join('/') + ' 号线',
      request: {
        stationId: Y.id,
      },
    })),
    yards = (city.busDepots || []).map(Y => ({
      name: Y.name,
      note: Y.boarding ? '场站候车区 · 可提前上车' : '场站 · ' + (Y.gate.name || '场外'),
      request: {
        depotId: Y.id,
      },
    })),
    busNames = new Map(city.lines.map(Y => [Y.id, Y.name])),
    stops = city.stops
      .filter(Y => Y.lines.length)
      .map(Y => ({
        name: Y.name,
        note:
          '公交 · ' +
          Y.lines
            .slice(0, 3)
            .map(id => busNames.get(id))
            .join(' / '),
        request: {
          stopId: Y.id,
        },
      })),
    S = (city.skyline?.sites || []).map(Y => ({
      name: Y.name,
      note: Y.note,
      aliases: Y.aliases,
      request: {
        visit: Y.id,
      },
    })),
    k = (city.skyline?.places || [])
      .filter(Y => Y.aliases.includes('酒店'))
      .map(Y => ({
        name: Y.name,
        note: Y.kind,
        aliases: Y.aliases,
        request: {
          visit: Y.id,
        },
      })),
    z = (city.skyline?.places || [])
      .filter(Y => Y.estate)
      .map(Y => ({
        name: Y.name,
        note: Y.kind,
        aliases: Y.aliases,
        request: {
          estate: Y.id,
        },
      })),
    V = [...S.slice(0, 1), ...visitDestinations, ...S.slice(1)],
    visits = [
      ...V,
      ...k.filter(Y => Y.request.visit === 'spire'),
      ...HALL_STARTS,
      {
        name: '和平路 · 沿街商铺',
        note: '和平路人行道 · 店铺与住宅',
        request: {
          x: -2514,
          z: -740,
        },
      },
    ],
    all = [...visits, ...z, ...metro, ...yards, ...stops],
    common = [
      ...visits,
      metro.find(Y => Y.name.includes('临江西站')),
      metro.find(Y => Y.name === '机场航站楼'),
      stops.find(Y => Y.name === '南门城楼'),
      yards.find(Y => Y.request.depotId === 'west'),
      metro.find(Y => Y.name === '科教园'),
      metro.find(Y => Y.name === '高铁北站'),
    ].filter(Boolean);
  function renderResults() {
    const Y = norm(search.value),
      rows = line
        ? line.stations.map(l0 => metro[l0.station])
        : filter === 'metro'
          ? metro
          : filter === 'visit'
            ? V
            : filter === 'hotel'
              ? k
              : filter === 'estate'
                ? z
                : filter === 'bus'
                  ? stops
                  : filter === 'depot'
                    ? yards
                    : Y
                      ? all
                      : common,
      choices = Y
        ? rows.filter(l0 =>
            norm(
              l0.name + (visits.includes(l0) || l0.aliases ? l0.note : '') + (l0.aliases || []).join(' ')
            ).includes(Y)
          )
        : rows;
    list.replaceChildren();
    list.scrollTop = 0;
    if (!choices.length) {
      const msg = document.createElement('p');
      msg.textContent = filter ? '当前范围内没有匹配站点。' : '没有匹配站点，请换个关键词。';
      list.appendChild(msg);
      if (filter) {
        const Z = document.createElement('button');
        Z.textContent = '搜索全城';
        Z.onclick = () => changeFilter('', true);
        list.appendChild(Z);
      }
      return;
    }
    let shown = 0;
    function page() {
      list.querySelector('.sp-more')?.remove();
      for (const row of choices.slice(shown, shown + 36)) {
        const F = document.createElement('button');
        F.className = 'sp-result';
        F.innerHTML = '<b>' + esc(row.name) + '</b><span>' + esc(row.note) + '</span>';
        F.onclick = () => place(row.request, F);
        list.appendChild(F);
        shown++;
      }
      if (shown < choices.length) {
        const Z = document.createElement('button');
        Z.className = 'sp-more';
        Z.textContent = '更多站点';
        Z.onclick = page;
        list.appendChild(Z);
      }
    }
    page();
  }
  function draw(point = null) {
    view.draw({
      metro: {
        station: point?.stationId,
        highlight: line ? [line.id] : [],
      },
      marker: point
        ? {
            ...point,
            label: '起点',
            color: '#ffc34c',
          }
        : null,
    });
  }
  function clear() {
    cancelId++;
    chosen = null;
    btn('go').disabled = true;
    exits.replaceChildren();
    list.querySelector('.picked')?.classList.remove('picked');
    status('点地图，或选择站点', '拖动平移 · 双指或滚轮缩放');
    draw();
  }
  function changeFilter(value, keepSearch = false) {
    filter = value;
    line = city.metro.lines.find(Q => String(Q.id) === value);
    keepSearch || (search.value = '');
    btn('all').setAttribute('aria-pressed', String(!value));
    btn('ten').setAttribute('aria-pressed', String(value === '10'));
    select.value = value === '10' ? '' : value;
    clear();
    renderResults();
    if (line) {
      const Q = line.stations.map(j => city.metro.stations[j.station]),
        xs = Q.map(j => j.x),
        zs = Q.map(j => j.z),
        l0 = Math.min(...xs),
        Z = Math.max(...xs),
        F = Math.min(...zs),
        W = Math.max(...zs),
        scale = Math.min(
          (canvas.clientWidth - 92) / (Z - l0 || 1),
          (canvas.clientHeight - 48) / (W - F || 1)
        );
      view.focusOn((l0 + Z) / 2, (F + W) / 2, scale / view._base.scale);
    } else view.resetView();
  }
  function showExits(placeAt) {
    const station = city.metro.stations[placeAt.stationId];
    if (station) {
      station.entrances.forEach((Q, t0) => {
        const i0 = document.createElement('button'),
          req = {
            stationId: station.id,
            exitIndex: t0,
          };
        i0.textContent = Q.label;
        i0.setAttribute('aria-pressed', String(t0 === placeAt.exitIndex));
        i0.disabled = !resolveSpawn(query, req);
        if (i0.disabled) {
          i0.title = '此口暂时没有安全落点';
        }
        i0.onclick = () => place(req, list.querySelector('.picked'));
        exits.appendChild(i0);
      });
    }
  }
  async function place(request, $) {
    search.blur();
    clear();
    const job = cancelId;
    $?.classList.add('picked');
    status('正在检查落点…', '确认地面和入口是否可通行');
    await frame();
    await frame();
    if (!(closed || job !== cancelId))
      try {
        query || (query = new WorldQuery(city));
        const l0 = resolveSpawn(query, request);
        if (!l0) {
          const near =
            'stopId' in request
              ? city.stops[request.stopId]
              : 'depotId' in request
                ? city.busDepots.find(F => F.id === request.depotId)?.gate
                : 'stationId' in request
                  ? city.metro.stations[request.stationId]?.entrances[request.exitIndex]
                  : null;
          if (near) {
            view.focusOn(near.x, near.z, 0.35 / view._base.scale);
          }
          status(
            '这里不适合落脚',
            near ? '请在附近的人行道重新选点' : MAX_SPAWN_SNAP + ' 米内未找到安全落点，请换个位置'
          );
          return;
        }
        chosen = request;
        showExits(l0);
        draw(l0);
        if ($ || request.stationId != null || l0.kind === 'metro') {
          view.focusOn(l0.x, l0.z, 0.5 / view._base.scale);
        } else {
          view.focusOn(l0.x, l0.z, Math.max(view.zoom, 0.13 / view._base.scale));
        }
        status(
          l0.name,
          l0.kind === 'metro' && l0.distance
            ? '已调整 ' + Math.ceil(l0.distance) + ' 米 · 正对地铁口'
            : l0.detail
        );
        btn('go').disabled = false;
      } catch (l0) {
        console.warn('[spawn]', l0);
        chosen = null;
        status('无法验证起点', '请重新选点或选择默认起点');
      }
  }
  view.onTap = hit => {
    if (closed || !hit) return;
    const { x: $, z: Q, station: t0 } = hit,
      i0 = view._view.scale;
    if (i0 >= 0.28) {
      let best = 11 / i0,
        Z;
      for (const st of city.metro.stations)
        st.entrances.forEach((W, o0) => {
          const j = Math.hypot(W.x - $, W.z - Q);
          if (j < best) {
            best = j;
            Z = {
              stationId: st.id,
              exitIndex: o0,
            };
          }
        });
      if (Z) return place(Z);
    }
    if (t0 && Math.hypot($ - t0.x, Q - t0.z) * i0 <= 8)
      return place({
        stationId: t0.id,
      });
    place({
      x: $,
      z: Q,
    });
  };
  const resize = new ResizeObserver(() => {
    if (!closed && canvas.clientHeight > 40) {
      view.redraw();
    }
  });
  resize.observe(canvas);
  function finish(enter, $ = null) {
    closed ||
      ((closed = true),
      cancelId++,
      resize.disconnect(),
      view.dispose(),
      root.open && root.close(),
      root.remove(),
      enter
        ? onStart($ ? prepareSpawn($, query) : null)
        : (source?.focus({
            preventScroll: true,
          }),
          onCancel()),
      (query = null));
  }
  root.oncancel = Y => {
    Y.preventDefault();
    finish(false);
  };
  root.onclose = () => finish(false);
  btn('back').onclick = () => finish(false);
  btn('go').onclick = () => {
    if (chosen && !btn('go').disabled) {
      finish(true, chosen);
    }
  };
  btn('default').onclick = () => finish(true);
  btn('plus').onclick = () => view.zoomBy(1.8);
  btn('minus').onclick = () => view.zoomBy(1 / 1.8);
  btn('city').onclick = () => view.resetView();
  btn('all').onclick = () => changeFilter('');
  btn('ten').onclick = () => changeFilter('10');
  select.onchange = () => changeFilter(select.value);
  search.oninput = () => {
    clear();
    renderResults();
  };
  search.onkeydown = Y => {
    if (Y.key === 'Enter' && !Y.isComposing) {
      Y.preventDefault();
      list.querySelector('.sp-result')?.click();
    }
  };
  clear();
  renderResults();
  view.focusOn(0, 0, 1.55);
}
