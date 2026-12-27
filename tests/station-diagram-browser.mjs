// npm run build:single && CHROMIUM_PATH=... node tests/station-diagram-browser.mjs
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const out = process.env.STATION_SHOTS;
if (out) await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 540 }, hasTouch: true, isMobile: true, offline: true });
  page.setDefaultTimeout(180000);
  const errors = [], remote = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (/^https?:/.test(r.url())) remote.push(r.url()); });
  await page.addInitScript(() => localStorage.setItem('bussim.settings.v1', JSON.stringify({
    rev: 11, quality: 'low', resolution: 1, shadows: false, reflections: 'off', weather: 'clear', voiceAnnounce: false,
  })));
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
  await page.goto(url.href + '?debug');
  await page.waitForFunction(() => window.__bussim?.city && document.querySelector('.mm-quick'));
  const log = await page.evaluate(async () => {
    const b = window.__bussim;
    b.garage.stop(); b.ui.closeMenu(); await b.startExplore(); b.renderer.setAnimationLoop(null);
    await document.fonts.ready;
    const g = b.explore, m = g.metroHook;
    const s = g.city.metro.stations.find(s => s.name === '西江');
    if (!g.enterMetroStation(s.id, 0)) throw Error('进站失败');
    g.hud.bannerBar.hide();
    if (!m.autoTo({ kind: 'platform', lineId: 10, dir: 1 }, { timeout: 220, accessibility: false })) throw Error('站台寻路失败');
    const tick = () => { g.time += 1 / 30; g.state.update(1 / 30, false); };
    const seen = new Set();
    for (let i = 0; m.auto && i < 7200; i++) {
      tick(); if (i % 10 === 0 && g.state.prompts().some(x => x.action === 'metroMap')) seen.add(m.cur?.level);
    }
    if (m.auto || !m.ticket || m.cur?.level !== 'platform') throw Error('站台不可达');
    g._updateHud(.12);
    return { seen: [...seen], actions: g.state.touchActions(g.state.prompts()).map(a => a.id) };
  });
  console.log('Touch walk', log);
  assert(log.seen.includes('concourse') && log.seen.includes('platform'));
  assert(log.actions.includes('bike') && log.actions.includes('metroMap'));
  await page.locator('[data-a=metroMap]').tap();
  const sheet = page.locator('.xp-sheet');
  assert((await sheet.locator('header').innerText()).includes('临江西站'));
  const snap = async name => {
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))));
    if (out) await page.screenshot({ path: out + '/' + name + '.png', animations: 'disabled' });
  };
  const pixels = () => sheet.locator('canvas').evaluate(c => {
    const a = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let pixels = 0; for (let i = 0; i < a.length; i += 4) if (a[i + 2] - a[i] > 85 && a[i+1] > 100) pixels++;
    return pixels;
  });
  await snap('diagram-west'); const start = await pixels();
  await sheet.locator('[data-do=fit]').tap(); await snap('diagram-all');
  assert.notEqual(await pixels(), start);
  await sheet.locator('[data-line="10"]').tap(); await snap('diagram-10');
  assert.match(await sheet.locator('small').innerText(), /科教园.*机场航站楼.*21.*6/);
  await sheet.locator('[data-line="10"]').tap(); await sheet.locator('[data-do=home]').tap();
  await snap('diagram-home'); assert(Math.abs((await pixels()) / start - 1) < .02, '定位未返回本站');
  await page.mouse.move(390, 200); await page.mouse.down(); await page.mouse.move(480, 230); await page.mouse.up();
  await snap('diagram-pan'); assert.notEqual(await pixels(), start);
  await page.keyboard.press('Escape'); assert.equal(await sheet.count(), 0);
  await page.keyboard.press('y'); await sheet.waitFor();
  await page.setViewportSize({ width: 830, height: 375 }); await snap('diagram-phone');
  await sheet.locator('[data-do=plus]').tap(); await snap('diagram-zoom');
  await sheet.locator('[data-do=close]').tap(); assert.equal(await sheet.count(), 0);
  assert.equal(await page.evaluate(() => window.__bussim.explore.paused), false);
  assert.deepEqual(errors, []); assert.deepEqual(remote, []);
  console.log('Offline diagram: touch, physical transfer, close, keyboard, resize and zoom OK.');
} finally { await browser.close(); }
