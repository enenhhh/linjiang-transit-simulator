// npm run build:single && CHROMIUM_PATH=/path/to/chromium TOUR_SHOTS=/tmp/linjiang node tests/bus-tour-browser.mjs
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport:{width:1200,height:800}, isMobile:true, hasTouch:true, deviceScaleFactor:1.5, offline:true });
  page.setDefaultTimeout(120000);
  const errors = [], remote = [], folder = process.env.TOUR_SHOTS;
  if (folder) await mkdir(folder, { recursive:true });
  page.on('pageerror', e => { console.error(e); errors.push(e.message); });
  page.on('request', r => { if (/^https?:/.test(r.url())) remote.push(r.url()); });
  await page.addInitScript(() => localStorage.setItem('bussim.settings.v1', JSON.stringify({
    rev:11, quality:'low', resolution:.6, shadows:false, reflections:'off', clouds:false, voiceAnnounce:false,
    timeOfDay:11, timeMode:'fixed', weather:'clear', busAnnounceStyle:'standard',
  })));
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
  url.search = 'debug';
  await page.goto(url.href);
  const tap = selector => page.locator(selector).tap();
  const shot = async (name, target) => {
    if (!folder) return;
    await page.evaluate(()=>document.fonts.ready);
    const clip=target && await target.boundingBox();
    if (target) assert(clip);
    await page.screenshot({ path:folder+'/'+name+'.png', clip });
  };
  await page.waitForFunction(() => window.__bussim?.city && document.querySelector('.mm-quick'), null, {timeout:180000});
  await page.evaluate(() => window.__bussim.garage.stop());
  const lines = await page.evaluate(() => window.__bussim.city.lines.map(l=>({name:l.name,id:l.id,count:l.stops.length})));
  const byName = name => lines.find(l=>l.name===name);
  console.log('Tour lines', byName('游1'), byName('游2'));
  await page.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();
  await page.locator('.ride-line-open').tap();
    await page.locator(`.ride-line-option[data-line-id="${byName('游1').id}"]`).tap();
  await tap('.ride-setup-actions .primary');
  console.log('Starting the simulated ride');
  await page.waitForFunction(() => window.__bussim.explore?.rideBus && !document.querySelector('#loading'), null, {timeout:180000});
  await page.evaluate(() => window.__bussim.renderer.setAnimationLoop(null));
  console.log('Ready to open city phone');
  await tap('.xp-tr [data-a="phone"]');
  await tap('.tp-tab[data-tab="lines"]');
  const search = page.locator('.tp-filter');
  const show = async (q, name) => {
    const line = byName(name);
    console.log('Looking up',q,name);
    await search.fill(q);
    await tap('[data-line-id="'+line.id+'"]');
    assert.equal(await page.locator('.tp-detail-title b').textContent(), name);
    assert.equal(await page.locator('.tp-stop-item').count(), line.count);
  };
  await show('1路','1路');
  assert.equal(await page.locator('.tp-tour').count(),0);
  await tap('[data-act=back-lines]');
  for (const [name,q,count] of [['游1','光明桥',9],['游2','新区地标',7]]) {
    await show(q,name);
    assert.match(await page.locator('.tp-direction').innerText(),/单向绕行后返回/);
    assert.deepEqual(await page.locator('.tp-stop-name em').allTextContents(),['始终点']);
    assert.match(await page.locator('.tp-detail-sub').innerText(),/08:30-18:00/);
    await tap('.tp-tour summary');
    const items = page.locator('.tp-tour[open] li');
    assert.equal(await items.count(), count);
    assert(await items.first().isVisible());
    await shot(name+'-guide',page.locator('.tp-phone'));
    await shot(name+'-full');
    console.log(name,await items.locator('b').allTextContents());
    if (name==='游1') {
      await tap('.tp-tour summary');
      await tap('[data-act=back-lines]');
    }
  }
  await page.setViewportSize({width:740,height:320});
  const button = page.locator('.tp-tour li button').nth(2);
  await button.scrollIntoViewIfNeeded();
  assert(await page.locator('.tp-tour').evaluate(el => el.scrollWidth<=el.clientWidth+1));
  await button.tap();
  assert.match(await page.locator('input[data-dest]').inputValue(), /中轴大道光明东巷口/);
  await tap('.tp-close');
  console.log('Touch navigation to the actual boarding stop OK');
  // 通过模拟乘坐的真实车次和状态入口，在县前街东 → 文峰塔的区间推进一帧。
  const info = await page.evaluate(() => {
    const app = window.__bussim, G = app.explore, b = G.rideBus;
    const k = b.geo.stopAt.findIndex(a=>G.city.stops[a.stopId].name==='文峰塔');
    const a = b.geo.stopAt[k];
    Object.assign(b,{s:a.s-330, pi:0, v:8, stopIdx:k, state:'drive', curStop:null, doorT:0, _recalling:false});
    G.traffic._placeBus(b);
    G.setState('busPassenger',{bus:b});
    const s = G.state;
    Object.assign(s,{phase:'ride', _welcomePending:false, _audioPrevSlot:a.stopId});
    G.time=80;
    G.ann.cancelBus();
    s.updateAudio(.05); G._updateHud(.12);
    G.ann.setPaused(true);
    return {type:b.typeKey, kind:G.ann.current?.meta?.kind, text:G.ann.current?.text, top:s.topPanel()};
  });
  console.log(info.type,info.kind,info.text);
  assert.equal(info.kind,'guide');
  assert.match(info.top,/古城滨江环线 · 文峰塔/);
  const caption = page.locator('.xp-ui .bus-pa-caption');
  assert.match(await caption.innerText(),/沿途导览 · 文峰塔/);
  const r = await caption.boundingBox();
  assert(r && r.x>=0 && r.x+r.width<=740 && r.y>=0 && r.y+r.height<=320);
  await page.evaluate(() => {
    const G=window.__bussim.explore, b=G.rideBus;
    G.ann.setPaused(false);
    b.s=b.geo.stopAt[b.stopIdx].s-68;
    G.state.updateAudio(.05);
    G.ann.setPaused(true);
  });
  assert.match(await caption.innerText(),/即将到站/);
  assert.doesNotMatch(await caption.innerText(),/沿途导览/);
  assert.deepEqual(errors,[]); assert.deepEqual(remote,[]);
  console.log('Offline tourist guides: route search, 16 sections, navigation, rider and immediate station priority OK');
} finally { await browser.close(); }
