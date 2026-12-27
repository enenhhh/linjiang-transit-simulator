// npm run build:single && CHROMIUM_PATH=/path/to/chromium BUS_LINE_SHOTS=/tmp/lines node tests/bus-line-order-browser.mjs
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { displayBusLines } from '../src/bus_line_order.js';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
try {
  const p = await browser.newPage({ viewport: { width: 1200, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1.25 });
  p.setDefaultTimeout(150000);
  const errors = [], remote = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('request', r => { if (/^https?:/.test(r.url())) remote.push(r.url()); });
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
  url.search = 'debug';
  await p.goto(url.href);
  await p.waitForFunction(() => window.__bussim?.city && document.querySelector('.mm-quick'));
  if (!process.env.BUS_LINE_SHOTS) await p.evaluate(() => window.__bussim.garage.stop());
  const shot = name => process.env.BUS_LINE_SHOTS
    ? p.screenshot({ path: process.env.BUS_LINE_SHOTS + '/' + name + '.png', animations: 'disabled' }) : null;
  const tap = sel => p.locator(sel).tap();
  const catalog = () => p.evaluate(() => window.__bussim.city.lines.map(({id, name, type, trolley}) => ({id, name, type, trolley})));
  const lines = await catalog(), shown = displayBusLines(lines);
  const id = name => lines.find(l => l.name === name).id;
  const community = lines.filter(l => l.type === 'community').map(l => l.name)
    .sort((a,b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  assert(community.includes('社区7') && community.indexOf('社区7') < community.indexOf('社区15'));
  const listNames = () => p.locator('.ln-row .ln-badge').allTextContents();
  const pick = name => tap('.ln-row[data-id="' + id(name) + '"]');
  await p.locator('.mm-item').filter({hasText: '出车运营'}).tap();
  assert.deepEqual(await listNames(), shown.map(l => l.name));
  await tap('[data-t="community"]');
  assert.deepEqual(await listNames(), community);
  await pick('社区7');
  assert.equal(await p.locator('.dp-line .ln-badge').textContent(), '社区7');
  await p.waitForFunction(id => window.__bussim.ui._mapViews.line?.selectedId === id, id('社区7'));
  await shot('community-after');
  const search = p.locator('.dp-search');
  await search.fill('社区15路');
  assert.deepEqual(await listNames(), ['社区15']);
  await pick('社区15');
  await search.fill('');
  assert.equal(await p.locator('.ln-row.sel .ln-badge').textContent(), '社区15');
  await tap('[data-t="trolley"]');
  assert.deepEqual(await listNames(), shown.filter(l => l.trolley).map(l => l.name));
  await tap('[data-t="normal"]');
  await search.fill('0路');
  assert.deepEqual(await listNames(), shown.filter(l => l.type === 'normal' && l.name.includes('0路')).map(l => l.name));
  await pick('100路');
  await p.locator('.dp-dir-btn').nth(1).tap();
  assert.deepEqual(await p.evaluate(() => [window.__bussim.ui.cfg.lineId, window.__bussim.ui.cfg.rev]), [id('100路'), true]);
  await shot('numbered-after');
  await search.fill('');
  await p.setViewportSize({ width: 844, height: 390 });
  await tap('[data-t="community"]');
  await pick('社区7');
  await shot('community-mobile');
  await tap('.dp-head .ghost');
  await p.locator('.mm-item').filter({hasText: '模拟乘坐'}).tap();
  await p.locator('.ride-line-open').tap();
  const rideRows = p.locator('.ride-line-option');
  assert.deepEqual(await rideRows.evaluateAll(rows => rows.map(o => Number(o.dataset.lineId))), shown.map(l => l.id));
  assert.equal(await p.locator('.ride-line-option[aria-pressed="true"]').getAttribute('data-line-id'), String(id('社区7')));
  await p.locator(`.ride-line-option[data-line-id="${id('社区15')}"]`).tap();
  assert.equal(await p.locator('.ride-map-info b').textContent(), '社区15');
  console.log('Dispatch, direction, map, search and ride selector OK:', community.join(', '));

  await p.evaluate(() => Object.assign(window.__bussim.settings, { quality: 'low', resolution: .65, shadows: false, reflections: 'off', clouds: false }));
  await tap('.ride-setup-actions .primary');
  await p.waitForFunction(() => window.__bussim.explore?.rideBus && !document.querySelector('#loading'));
  assert.equal(await p.evaluate(() => window.__bussim.explore.rideBus.lineId), id('社区15'));
  // 固定这一帧，避免等候车辆在点按站台前就带走乘客。
  await p.evaluate(() => window.__bussim.renderer.setAnimationLoop(null));
  await tap('.xp-tr [data-a="phone"]');
  await tap('.tp-tab[data-tab="map"]');
  const busStops = p.locator('.tp-stop-row[data-stop-id]');
  const nearby = await busStops.evaluateAll(rows => rows.map(r => ({
    id: Number(r.dataset.stopId), text: r.querySelector('small').textContent,
  })));
  assert(nearby.length);
  const stationIds = await p.evaluate(() => window.__bussim.city.stops.map(s => s.lines));
  const at = sid => shown.filter(l => stationIds[sid].includes(l.id));
  for (const item of nearby) {
    const names = at(item.id).map(l => l.name);
    assert.equal(item.text, names.slice(0, 4).join(' · ') + (names.length > 4 ? ' …' : ''));
  }
  await busStops.first().tap();
  const jump = p.locator('[data-line-jump]');
  assert.deepEqual(await jump.allTextContents(), at(nearby[0].id).map(l => l.name));
  await jump.first().tap();
  const title = p.locator('.tp-detail-title b');
  assert.equal(await title.textContent(), at(nearby[0].id)[0].name);
  console.log('Live ride, nearby buses and map → detail OK.');
  await tap('[data-act="back-lines"]');
  const phoneIDs = () => p.locator('[data-line-id]').evaluateAll(rows => rows.map(r => Number(r.dataset.lineId)));
  assert.deepEqual(await phoneIDs(), shown.map(l => l.id));
  const row = p.locator('[data-line-id="' + id('社区15') + '"]');
  await row.scrollIntoViewIfNeeded();
  const scroll = () => p.locator('.tp-page-lines').evaluate(el => el.scrollTop);
  const listTop = await scroll();
  assert(listTop > 0);
  await row.tap();
  assert.equal(await title.textContent(), '社区15');
  assert.equal(await scroll(), 0);
  await tap('[data-act="back-lines"]');
  assert(Math.abs(await scroll() - listTop) < 2);
  assert(await row.evaluate(el => el.classList.contains('is-active')));
  const filter = p.locator('.tp-filter');
  await filter.fill('社区7路');
  assert.deepEqual(await phoneIDs(), [id('社区7')]);
  await filter.fill('社区');
  assert.deepEqual((await phoneIDs()).map(i => lines[i].name).filter(n => n.startsWith('社区')), community);
  await filter.fill('7路');
  assert.deepEqual(await phoneIDs(), [id('7路')]);
  await filter.fill('');
  await tap('[data-seg="metro"]');
  await filter.fill('地铁1号线');
  assert.equal(await p.locator('[data-metro-line]').count(), 1);
  await filter.fill('');
  await tap('[data-seg="bus"]');
  assert.deepEqual(await phoneIDs(), shown.map(l => l.id));
  await tap('[data-tab="nav"]');
  const multi = await p.evaluate(() => window.__bussim.city.stops.find(s => s.lines.length >= 6).name);
  await p.locator('[data-dest]').fill(multi);
  const suggestions = await p.locator('[data-suggest-stop]').evaluateAll(rows => rows.map(r => ({
    id: Number(r.dataset.suggestStop), text: r.querySelector('small').textContent,
  })));
  assert(suggestions.length);
  for (const s of suggestions) assert.equal(s.text, at(s.id).slice(0, 3).map(l => l.name).join(' · '));
  assert.deepEqual(await catalog(), lines);
  assert.deepEqual(errors, []);
  assert.deepEqual(remote, []);
  console.log('Offline touch: actual ride, nearby stops, map links, list/back, bus/metro filters and suggestions OK.');
} finally { await browser.close(); }
