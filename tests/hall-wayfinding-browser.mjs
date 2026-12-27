// npm run build:single && CHROMIUM_PATH=... node tests/hall-wayfinding-browser.mjs
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const out = process.env.HALL_SHOTS || '/tmp/bussim-hall';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
try {
  const width = Number(process.env.HALL_WIDTH) || 844;
  const page = await browser.newPage({ viewport: { width, height: width === 740 ? 360 : 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  page.setDefaultTimeout(180000);
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('bussim.settings.v1', JSON.stringify({
    rev: 11, quality: 'low', resolution: 1, shadows: false, reflections: 'off', clouds: false,
  })));
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
  await page.goto(url.href + '?debug');
  await page.waitForFunction(() => window.__bussim?.city && document.querySelector('.mm-quick'));
  await page.evaluate(async () => {
    const b = window.__bussim;
    b.garage.stop(); b.ui.closeMenu();
    await b.startExplore();
    b.renderer.setAnimationLoop(null);
    const g = b.explore;
    if (!g.touch || !g.enterMetroStation(0, 0)) throw Error('未进入地铁触控模式');
    await document.fonts.ready;
    g.hud.bannerBar.hide();
  });
  // 局部 u,v，角度相对于站厅或 A 口坐标系。使用游戏第一/三人称相机和真实触摸 HUD。
  const cases = [
    ['南门', 2, 'nm-reference', -14.5, 4.2, .8, 'A口', true],
    ['南门', 2, 'nm-direct', -21.8, .4, 0, 'A口', true],
    ['南门', 2, 'nm-hall', 8.1, 1.6, Math.PI],
    ['南门', 2, 'nm-hall2', -8.5, 2.2, 0],
    ['南门', 2, 'nm-aisle', 13, -6.55, 0],
    ['南门', 2, 'nm-gate', 31.1, -2.25, -.2],
    ['南门', 2, 'nm-split', 41.6, -.45, 0],
    ['南门', 2, 'nm-corridor', 52, -2, Math.PI / 2],
    ['鼓楼', 2, 'transfer', 16.5, .65, Math.PI],
    ['空港新城', 4, 'elevated', -27, .45, Math.PI],
  ];
  for (const [name, lid, file, u, v, angle, exit, kiosk] of cases) {
    const result = await page.evaluate(({ name, lid, u, v, angle, exit, kiosk }) => {
      const g = window.__bussim.explore, m = g.metroHook;
      const S = g.city.metro.stations.find(s => s.name === name);
      if (m.sid !== S.id) m._setStation(S.id);
      const c = m.sw.per[lid], F = kiosk ? m.sw.kiosks[0].F : c.F;
      const [x, z] = F.P(u, v), y = c.yC, h = F.h + angle, s = m.sw.stand(x, z, y);
      if (!s) throw new Error(name + ': no walking surface ' + [u, v]);
      Object.assign(g.player, { x, y, z, h, v: 0 });
      Object.assign(m, { space: 'station', ticket: kiosk || Math.abs(u) < 38 && name !== '空港新城' ? { sid: S.id } : null,
        view: kiosk ? 'third' : 'first', cur: s.cell, _exitLabel: exit, _navT: 0, _cd: 3.6 });
      Object.assign(g.xcam, { _blendT: 1, yaw: h, pitch: .22, dist: 3.6, fpPitch: .035 });
      m._navTick(0); m._avatar(0); m.updateCamera(g, .4);
      g.metroView.update(0, g.camera, g.tod, true);
      g.hud.bannerBar.hide(); g._updateHud(.12); g.hud.drawMap(0, g._mapOpt(g.location()));
      g.renderer.render(g.scene, g.camera);
      const st = g.metroView.stations.get(S.id), signs = st?.info?.wayfinding;
      return { name, count: signs?.length, guide: m.guide, location: s.cell.area, height: st?.atlas?.H };
    }, { name, lid, u, v, angle, exit, kiosk });
    console.log(file, result);
    assert.ok(result.count > 0);
    if (!exit) assert.equal(result.guide, null, '实体吊牌不依赖 HUD 导航');
    if (file === 'nm-reference') assert.ok(result.guide.dist > 3 && result.guide.dist < 8);
    await page.screenshot({ path: out + '/' + file + '.png' });
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
