// npm run build:single && CHROMIUM_PATH=... node tests/transport-browser.mjs
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const out = process.env.TRANSPORT_SHOTS || "/tmp/bussim-transport";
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
    rev: 11, quality: 'high', resolution: 1, shadows: false, reflections: 'off', clouds: false,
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
    ['airport-front',1, 69,-147,14, -4,-23,10, 10.7,43],
    ['hsr-yard',0, 175,-281,55, 58,-165,4, 9.6,42],
    ['airport-gates',1, -127,199,48, -38,76,6, 10.7,41],
    ['hsr-front',0, 79,146,12, 0,12,13, 10.4,40],
    ['airport-runway',1, 536,857,219, 20,452,0, 10.8,47],
    ['hsr-rail',0, -175,-231,5, -93,-217,4.5, 10.4,44],
    ['airport-apron',1, 12,146,19, -21,85,5, 11.6,46],
    ['airport-road',1, -52,-102,3.25, 12,-35,10, 10.5,44],
    ['hsr-top',0, -225,-299,144, 0,-138,4.5, 13.5,44],
  ];
  for (const [id,isAir,a,b,y,x,z,aim,tod,fov] of views) {
    const info = await page.evaluate(({isAir,a,b,y,x,z,aim,tod,fov}) => {
      const g = window.__bussim.explore, cam = g.camera;
      const T=isAir?g.city.airport.frame:{x:600,z:-4960,rot:0};
      const s=Math.sin(T.rot), c=Math.cos(T.rot);
      const eye = cam.position.clone().set(T.x + c*a + s*b, y, T.z - s*a + c*b);
      const h=isAir?g.city.airport.hub:g.city.railHubs.at(-1);
      Object.assign(g.player, { x:h.x, z:h.z, y:0, v:0, h:T.rot + Math.PI });
      g.tod = tod; g.world.setCameraTarget(eye); g.world.prime(eye, 200);
      g.world.update(.04, { timeOfDay:tod, weather:'clear', signals:g.signals });
      cam.position.copy(eye); cam.fov=fov; cam.updateProjectionMatrix();
      cam.lookAt(T.x+c*x+s*z,aim,T.z-s*x+c*z);
      g.metroView?.update(0, cam, tod, false);
      g.renderer.render(g.scene,cam);
      return [h.name,h.metro,h.exit,h.walkMetres,g.renderer.info.render.triangles];
    }, {isAir,a,b,y,x,z,aim,tod,fov});
    console.log('render',id,info);
    await page.screenshot({ path: `${out}/${id}.png` });
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
