// npm run build:single && CHROMIUM_PATH=/path/to/chromium node tests/ride-line-picker-browser.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import { displayBusLines } from '../src/bus_line_order.js';
import { busFleetForLine } from '../src/vehicles.js';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
try {
  const p = await browser.newPage({ viewport: {width:844, height:390}, isMobile:true, hasTouch:true, offline:true });
  p.setDefaultTimeout(90000);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('request', r => { if (/^https?:/.test(r.url())) errors.push(r.url()); });
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
  url.search = 'debug';
  await p.addInitScript(() => localStorage.setItem('bussim.settings.v1', JSON.stringify({
    rev:11, quality:'low', resolution:.6, shadows:false, reflections:'off', clouds:false, voiceAnnounce:false,
  })));
  await p.goto(url.href);
  await p.waitForFunction(() => window.__bussim?.city && document.querySelector('.mm-quick'), null, { timeout:180000 });
  const catalog = await p.evaluate(() => {
    const { garage, city } = window.__bussim;
    garage.stop();
    return city.lines.map(l => ({
      id:l.id, type:l.type, name:l.name, tier:l.tier, trolley:l.trolley, roadStats:l.roadStats,
      pilotExpress:l.pilotExpress, loop:l.loop,
      length:l.legs.reduce((n, leg) => n+city.edges[leg.edge].length, 0),
      names:[...l.stops, ...(l.stopsBack||[])].map(i => city.stops[i].name),
    }));
  });
  const lines = displayBusLines(catalog);
  const ids = a => a.map(l => l.id);
  const tap = s => p.locator(s).tap();
  const menu = name => p.locator('.mm-item').filter({hasText:name}).tap();
  const shot = name => process.env.PICKER_SHOTS ? p.screenshot({path:process.env.PICKER_SHOTS+'/'+name+'.png'}) : null;
  const shown = () => p.locator('.ride-line-option').evaluateAll(rows => rows.map(r=>Number(r.dataset.lineId)));
  const drive = () => p.locator('.ln-row').evaluateAll(rows => rows.map(r=>Number(r.dataset.id)));
  const fleet = key => p.locator('.ride-line-fleet').selectOption(key);
  const range = (side, km) => p.locator('.ride-line-'+side).fill(String(km));
  const query = q => p.locator('.ride-line-query').fill(q);
  const byFleet = (key, min=0, max=Infinity) => lines.filter(l=>l.length>=min*1000 && l.length<=max*1000 && busFleetForLine(l).includes(key));
  console.log('City ready:', lines.length, 'lines');
  await menu('模拟乘坐');
  await tap('.ride-line-open');
  assert.deepEqual(await shown(), ids(lines));
  await shot('picker-mobile');
  await query('社区７路');
  assert.deepEqual(await shown(), ids(lines.filter(l=>l.name==='社区7')));
  await query('7路');
  assert.deepEqual(await shown(), ids(lines.filter(l=>l.name==='7路')));
  const station = lines[0].names[2];
  await query(station);
  assert((await shown()).includes(lines[0].id));
  await query('');
  await p.locator('.ride-line-category').selectOption('loop');
  assert.deepEqual(await shown(),ids(lines.filter(l=>l.loop)));
  await tap('.ride-line-reset');
  await fleet('b8'); await range('min',3); await range('max',6);
  assert.deepEqual(await shown(),ids(byFleet('b8',3,6)));
  assert((await shown()).length>0);
  await shot('picker-filter');
  await range('min',7);
  assert.equal(await p.locator('.ride-line-min').inputValue(),'6');
  await query('无此站名测试'); assert.deepEqual(await shown(),[]);
  await tap('.ride-clear-all');
  assert.deepEqual(await shown(),ids(lines));
  await p.setViewportSize({width:1240,height:740});
  await shot('picker-desktop');
  await fleet('r10');
  assert.deepEqual(await shown(),ids(byFleet('r10')));
  const target = byFleet('r10').find(l=>l.name==='游2');
  await tap('.ride-line-option[data-line-id="'+target.id+'"]');
  assert.equal(await p.locator('.ride-line-open .ln-badge').textContent(), target.name);
  assert.match(await p.locator('.ride-fleet .on').textContent(), /铛铛车/);
  await tap('.ride-line-open'); await p.keyboard.press('Escape');
  assert(!await p.locator('.ride-line-dialog').isVisible());
  await tap('.ride-setup-head .ghost');
  await p.setViewportSize({width:844,height:390});
  await menu('出车运营');
  assert.deepEqual(await drive(),ids(lines));
  await tap('.ride-line-extra summary');
  await fleet('b8'); await range('min',3); await range('max',6);
  assert.deepEqual(await drive(),ids(byFleet('b8',3,6)));
  await tap('.dp-chips [data-t="community"]');
  assert.deepEqual(await drive(),ids(byFleet('b8',3,6).filter(l=>l.type==='community')));
  await shot('picker-drive');
  await tap('.ride-line-reset');
  assert.deepEqual(await drive(),ids(lines.filter(l=>l.type==='community')));
  await tap('.ride-line-extra summary');
  assert.deepEqual(await p.evaluate(()=>window.__bussim.city.lines.map(l=>l.id)),ids(catalog));
  assert.deepEqual(errors,[]);
  console.log('Offline ride and dispatch filters, length intersection, natural order, clear/restore and heritage selection passed.');
} finally { await browser.close(); }
