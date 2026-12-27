import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const [html = 'dist_single/index.html', ...modes] = process.argv.slice(2);
if (!modes.length) modes.push('tram', 'visit', 'metro', 'bus', 'ride');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-dev-shm-usage',
    '--autoplay-policy=no-user-gesture-required',
  ],
});
const p = await browser.newPage({
  offline: true,
  viewport: { width: 840, height: 400 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
});
try {
  const errors = [];
  p.setDefaultTimeout(160000);
  p.on('pageerror', (e) => {
    console.log(e.stack?.slice(0, 800));
    errors.push(e.message);
  });
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  p.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('[metro audio]')) {
      console.log(m.text().slice(0, 650));
      errors.push(m.text().slice(0, 500));
    }
  });
  await p.addInitScript(() => {
    let x = 0x1445ae2;
    Math.random = () => (x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296;
    localStorage.setItem(
      'bussim.settings.v1',
      JSON.stringify({
        rev: 11,
        quality: 'low',
        viewScale: 0.75,
        resolution: 0.5,
        shadows: false,
        shadowQuality: 'off',
        reflections: 'off',
        timeOfDay: 8,
        timeMode: 'fixed',
        clouds: false,
        trafficDensity: 0.6,
        passengerRate: 1,
        volMaster: 0,
        voiceAnnounce: false,
        weather: 'clear',
        driverSeed: 365102,
      })
    );
  });
  await p.goto(pathToFileURL(html) + '?debug');
  await p.waitForFunction(() => window.__bussim?.city || document.querySelector('.gl-unavailable'));
  console.log(
    'boot',
    await p.evaluate(() => {
      const B = (window.B = window.__bussim);
      return [
        B.city.lines.length,
        B.city.skyline.sites.map((s) => s.name),
        B.city.metro.lines.length,
        B.city.tram.stops.length,
        document.querySelector('.t1-open').textContent,
      ];
    })
  );
  for (const mode of modes) {
    console.log('enter', mode);
    if (mode === 'tram') {
      await p.locator('.t1-open').tap();
      await p.locator('.t1-setup .launch').tap();
      await p.waitForFunction(() => B.explore?.mode === 'tram');
    } else
      await p.evaluate(async (mode) => {
        B.garage.stop();
        B.ui.closeMenu();
        if (mode === 'metro') await B.startMetro({ lineId: 4, mode: 'ATO', period: 'peak' });
        if (mode === 'visit') await B.startExplore(null, { visit: 'spire' });
        if (mode === 'ride') await B.startExplore({ mode: 'tram', role: 'ride', index: 1, dir: 1, hour: 9 });
        if (mode === 'bus')
          await B.start({
            lineId: B.city.lines[0].id,
            busType: 'b12',
            difficulty: 'easy',
            weather: 'clear',
            timeMode: 'fixed',
            timeOfDay: 8,
          });
      }, mode);
    const result = await p.evaluate((mode) => {
      B.renderer.setAnimationLoop(null);
      let g = B.explore || B.metro || B.game;
      if (!g) throw Error('no game');
      const info = [];
      for (let j = 0; j < 4; ++j) g.update(0.05);
      if (mode === 'tram' || mode === 'ride') {
        let s = g.state;
        s.refresh();
        s.updateAudio(0.05);
        info.push(s.t.phase, s.ride, !!s.sound, document.querySelectorAll('.t1-track span').length);
        if (mode === 'tram') {
          s.handle.select(-3);
          info.push(s.t.notch);
          s.handle.select(0);
          s.route(true);
          info.push(document.querySelectorAll('.t1-route>div').length);
          s.route(false);
        }
      }
      if (mode === 'metro') {
        g.maudio.doorChime();
        info.push(g.maudio.ok, !!g.maudio.spatial, g.train.displayLoad, g.train.lineId);
        if (!g.maudio.ok) throw Error('audio failed');
      }
      if (mode === 'visit') {
        const v = g.state.visit;
        v.approach();
        const site = v.sites.find((s) => s.id === 'spire');
        info.push(g.spawnPoint?.kind, site.name, site.levels.length);
        Object.assign(g.player, site.point(0, site.front + 1));
        v.approach();
        v.enter();
        if (!v.inside) throw Error('entry failed');
        info.push(v.index);
        v.place(0, 3.2, v.plan.h, 0);
        v.to(107);
        if (!v.ride) throw Error('no ride');
        let phases = new Set();
        for (let i = 0; i < 1000 && v.ride; i++) {
          phases.add(v.ride.phase);
          v.advance(0.05);
        }
        info.push([...phases], v.index, g.player.y);
        if (v.index !== 107) throw Error('lift failed');
        g.state.updateCamera(0.05);
        g.state.hudStatus();
        g.state.prompts();
      }
      if (mode === 'bus') info.push(g.line.name, g.bus.passengers.length);
      g.renderer.render(g.scene, g.camera);
      return info;
    }, mode);
    console.log('session', mode, result);
    if (mode === 'tram') assert.deepEqual(result, ['open', false, true, 13, -3, 19]);
    if (mode === 'ride') assert.deepEqual(result.slice(0, 3), ['open', true, true]);
    if (mode === 'metro') assert(result[0] && result[1] && result[3] === 4);
    if (mode === 'visit') {
      assert.deepEqual(result[4], ['open', 'board', 'close', 'move', 'level', 'arrive', 'leave', 'park']);
      assert.equal(result[5], 107);
      assert(Math.abs(result[6] - 430.2) < 0.01);
    }
    if (mode === 'bus') assert.equal(result[0], '1路');
    await p.waitForTimeout(200);
    if (modes.at(-1) !== mode) {
      await p.evaluate(() => B.quitToMenu());
      await p.waitForTimeout(400);
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
