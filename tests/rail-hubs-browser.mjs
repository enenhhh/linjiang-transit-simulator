// npm run build:single && CHROMIUM_PATH=... node tests/rail-hubs-browser.mjs
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const out = process.env.RAIL_SHOTS || '/tmp/bussim-rail';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'] });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 590 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1.5 });
  page.setDefaultTimeout(150000);
  page.on('pageerror', e => { errors.push(e.message); console.error('pageerror',e.stack); });
  page.on('console', m => { if (m.type() === 'error' || m.text().includes('[phone')) console.error(m.text().slice(0, 260)); });
  await page.addInitScript(() => localStorage.setItem('bussim.settings.v1', JSON.stringify({
    rev: 11, quality: 'medium', resolution: 1, shadows: false, reflections: 'off', clouds: false,
  })));
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
  await page.goto(url.href + '?debug');
  await page.waitForFunction(() => window.__bussim?.city && document.querySelector('.mm-quick'));
  console.log('city ready');
  await page.evaluate(async () => {
    const b = window.__bussim;
    b.garage.stop(); b.ui.closeMenu(); await b.startExplore();
    b.renderer.setAnimationLoop(null);
    const g = b.explore;
    await document.fonts.ready;
    if (!g.touch || !g.phone || !g.world.railSigns) throw Error('进城失败');
    g.hud.el.hidden = true;
    g.hud.el.style.display = 'none';
    g.hud.bannerBar.hide();
  });
  const views = [
    ['lj-central', 8, 49, 8, 12, 8.25, 46],
    ['lj-west', 11, 46, 8, 9, 15.25, 47],
    ['lj-tech', -9, 38, 5.5, 6.9, 11, 45],
    ['hsr', 18, 105, 7, 15, 10, 36],
    ['lj-central', 0, 22, 1.7, 7.2, 17.25, 55, 'square'],
  ];
  for (const [id,a,b,y,aim,tod,fov,tag] of views) {
    const info = await page.evaluate(({id,a,b,y,aim,tod,fov}) => {
      const g = window.__bussim.explore, h = g.city.railHubs.find(h => h.id === id), cam = g.camera;
      const x0 = h.existing ? 600 : h.x, z0 = h.existing ? -4921 : h.z;
      const s = Math.sin(h.rot), c = Math.cos(h.rot);
      const eye = cam.position.clone().set(x0 + c*a + s*b, y, z0 - s*a + c*b);
      Object.assign(g.player, { x:h.x, z:h.z, y:0, v:0, h:h.rot + Math.PI });
      g.tod = tod; g.world.setCameraTarget(eye); g.world.prime(eye, 200);
      g.world.update(.04, { timeOfDay:tod, weather:'clear', signals:g.signals });
      cam.position.copy(eye); cam.fov = fov; cam.updateProjectionMatrix();
      cam.lookAt(x0-13*s, aim, z0-13*c);
      g.metroView?.update(0, cam, tod, false);
      g.renderer.render(g.scene,cam);
      return [h.name,h.metro,h.exit,h.walkMetres,g.renderer.info.render.triangles];
    }, {id,a,b,y,aim,tod,fov});
    console.log('render',info);
    await page.screenshot({ path: `${out}/${tag || id}.png` });
  }
  await page.evaluate(() => { const g = window.__bussim.explore; g.tod = 9; g.phone.openTab('nav'); });
  const cards = page.locator('[data-nav-result] [data-act="rail-nav"]');
  await cards.first().waitFor({state:'visible'});
  assert.equal(await cards.count(), 4);
  await page.screenshot({path:`${out}/directory.png`});
  await cards.nth(1).click();
  const dest = page.locator('[data-dest]');
  assert.equal(await dest.inputValue(), '临江西站');
  await page.screenshot({path:`${out}/route.png`});
  await dest.fill('火车站');
  assert.equal(await page.locator('[data-suggest-place]').count(), 4);
  await page.screenshot({path:`${out}/station-search.png`});
  const hubs = await page.evaluate(() => window.__bussim.city.railHubs.map(({name,sid,x,z,metro,exit})=>({name,sid,x,z,metro,exit})));
  for (const h of hubs) {
    await dest.fill(h.name);
    await page.locator('[data-suggest-place]').first().click();
    await page.locator('[data-act="plan"]').click();
    const result = await page.evaluate(() => {
      const g = window.__bussim.explore, p = g.phone;
      return { dest:p._resolveDest(), plans:p._plans.map(t=>[t.kind,t.legs.at(-1)?.railPath?.length || null]), text:p._navResultEl.innerText.slice(0,180) };
    });
    console.log(h.name,JSON.stringify(result));
    assert.equal(result.dest.x,h.x); assert.equal(result.dest.z,h.z);
    assert.ok(result.plans.length || result.text.includes('已在目的地附近'));
  }
  await page.evaluate(() => {
    const g = window.__bussim.explore;
    g.phone._openMetroStation(g.city.railHubs[1].sid, 'list');
  });
  const link = page.locator('[data-page="lines"] [data-act="rail-nav"]');
  assert.match(await link.innerText(), /社区17/);
  await page.screenshot({path:`${out}/metro-link.png`});
  await link.click();
  assert.equal(await dest.inputValue(), '临江西站');
  assert.deepEqual(errors, []);
  console.log('rail hubs: local file, touch UI, search, metro card and route checks OK');
} finally { await browser.close(); }
