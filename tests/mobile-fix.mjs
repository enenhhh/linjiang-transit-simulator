// 先运行 npm run build:single。用 CHROMIUM_PATH 指定已有 Chromium。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servicesHTML, stopPanelHTML } from '../src/explore/panels.js';

const line = { name: '环1', loop: true, color: '#fff' }, stop = { id: 0, name: '甲' };
const mock = {
  touch: true, location: () => ({ x: 0, z: 0 }), docks: { docksNear: () => [] },
  wq: { nearestStop: () => ({ stop, d: 26 }) }, stopEta: () => [{ line, lineId: 0, min: 2 }],
};
assert.match(stopPanelHTML(mock, stop, 3), /环线/);
assert.match(servicesHTML(mock), /步行到站/);
mock.wq.nearestStop = () => ({ stop, d: 25 });
assert.match(servicesHTML(mock), /等候任意线路/);

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
});
const url = new URL('../dist_single/index.html?debug', import.meta.url).href;
const sizes = [[740, 320], [740, 360], [844, 390], [915, 412]];
const options = { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true };
const errors = [];
try {
  const fallback = await browser.newPage(options);
  fallback.on('pageerror', e => errors.push(e.message));
  await fallback.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === 'webgl2' ? null : get.call(this, type, ...args);
    };
  });
  await fallback.goto(url);
  assert.match(await fallback.locator('[role=alert]').innerText(), /WebGL 2/);
  assert(await fallback.locator('.gl-unavailable button').isVisible());
  await fallback.close();
  console.log('WebGL fallback OK');

  const p = await browser.newPage(options);
  p.setDefaultTimeout(60000);
  await p.addInitScript(() => localStorage.setItem('bussim.settings.v1', JSON.stringify({ rev: 11, quality: 'low', resolution: .5, shadows: false, reflections: 'off', clouds: false })));
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(url, { timeout: 120000 });
  await p.waitForFunction(() => window.__bussim?.city && document.querySelector('.mm-quick'), null, { timeout: 180000 });
  await p.evaluate(async () => {
    const b = window.__bussim;
    Object.assign(b.settings, { quality: 'low', resolution: .5, shadows: false, reflections: 'off', clouds: false });
    b.garage.stop();
    b.ui.closeMenu();
    await b.startExplore();
    // 测交互时手动推进游戏帧，保证定位到的测试车辆和车站不会在断言期间驶离。
    b.renderer.setAnimationLoop(null);
    const g = b.explore;
    if (!g.touch || !g.summonCar()) throw new Error('Cannot start touch test');
    g.setState('driving', { enter: true });
    for (let i = 0; i < 16; i++) g.state.update(.1, false);
    g._updateHud(.12);
  });
  const tap = async sel => p.locator(sel).tap();
  const size = async (width, height) => {
    await p.setViewportSize({ width, height });
    await p.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
    await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))));
  };
  const isPaused = () => p.evaluate(() => window.__bussim.explore.paused);
  const unobstructed = async sel => {
    const misses = await p.evaluate(sel => [...document.querySelectorAll(sel)].filter(b => {
      const r = b.getBoundingClientRect();
      return !r.width || r.bottom > innerHeight || r.top < 0 || !b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }).map(b => b.textContent), sel);
    assert.deepEqual(misses, [], 'blocked control: ' + misses.join(','));
  };
  const snap = name => process.env.MOBILE_SHOTS ? p.screenshot({ path: process.env.MOBILE_SHOTS + '/' + name + '.png' }) : null;
  for (const [w, h] of sizes) {
    await size(w, h);
    await unobstructed('.xp-tr-btns button, .xp-actions button, .xp-pedals button');
    await snap('car-' + h);
    await tap('.xp-tr [data-a=pause]');
    assert.equal(await isPaused(), true);
    await tap('.xp-pause [data-a=resume]');
    assert.equal(await isPaused(), false);
    await tap('.xp-tr [data-a=phone]');
    await tap('.tp-tab[data-tab=map]');
    await tap('.tp-quick');
    await p.locator('[data-dest]').fill('路');
    const count = await p.evaluate(() => {
      const r = document.querySelector('.tp-suggest').getBoundingClientRect();
      return [...document.querySelectorAll('.tp-suggest-row')].filter(el => {
        const q = el.getBoundingClientRect();
        return q.top >= r.top && q.bottom <= Math.min(innerHeight, r.bottom) && el.contains(document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2));
      }).length;
    });
    await snap('suggest-' + h);
    console.log(w + '×' + h + ': car buttons / pause / resume / phone OK; visible suggestions:', count);
    assert(count >= 3);
    await tap('.tp-close');
    await p.waitForFunction(() => getComputedStyle(document.querySelector('.tp-phone')).visibility === 'hidden');
  }
  await tap('[data-a=hornTap]');
  assert(await p.evaluate(() => window.__bussim.audio._hornOn));
  await p.waitForFunction(() => !window.__bussim.audio._hornOn);
  await p.keyboard.down('h');
  assert(await p.evaluate(() => window.__bussim.audio._hornOn));
  await p.keyboard.up('h');
  assert(!await p.evaluate(() => window.__bussim.audio._hornOn));
  await size(390, 844);
  assert(await isPaused());
  assert(await p.locator('#rotate-hint').isVisible());
  await size(844, 390);
  assert(await isPaused()); // 旋转回来不能自行继续
  await tap('.xp-pause [data-a=resume]');
  assert(!await isPaused());
  console.log('Horn stop, portrait pause and explicit resume OK');

  const bike = await p.evaluate(() => {
    const g = window.__bussim.explore;
    g.setState('onFoot');
    const dock = g.docks.docks.find(d => d.n);
    const initial = dock.n;
    g.setState('cycling', { dock });
    for (let i = 0; i < 20; i++) g.state.update(.1, false);
    g._updateHud(.12);
    return { initial, start: g.state.tripStart, n: dock.n };
  });
  assert.equal(bike.n, bike.initial - 1);
  await tap('[data-a=sprintToggle]');
  await p.keyboard.press('f');
  const push = await p.evaluate(() => {
    const g = window.__bussim.explore, s = g.state;
    const before = s.location();
    g.xcam.yaw = s.phys.h;
    g.input.keys.add('KeyW');
    for (let i = 0; i < 5; i++) s.update(.1, false);
    g.input.keys.clear();
    g._updateHud(.12);
    return [s.phase, s.fromDock.n, s.tripStart, g.input.touchPedal.sprint, Math.hypot(s.phys.x - before.x, s.phys.z - before.z) > .1];
  });
  assert.deepEqual(push, ['push', bike.n, bike.start, 0, true]);
  await tap('.xp-actions [data-a=exit]');
  const back = await p.evaluate(() => {
    const g = window.__bussim.explore, s = g.state;
    for (let i = 0; i < 6; i++) s.update(.1, false);
    return [s.phase, s.tripStart, s.fromDock.n];
  });
  assert.deepEqual(back, ['ride', bike.start, bike.n]);
  await p.keyboard.press('e');
  assert.deepEqual(await p.evaluate(() => {
    const g = window.__bussim.explore, s = g.state;
    for (let i = 0; i < 6; i++) g.state.update(.1, false);
    return [g.mode, s.fromDock.n, g.input.touchPedal.sprint];
  }), ['onFoot', bike.initial, 0]);
  console.log('Bike push / remount / return, inventory and sprint OK');

  await p.evaluate(() => {
    const g = window.__bussim.explore;
    g.enterMetroStation(g.city.metro.stations[0].id, 0);
    const r = g.metroHook;
    r.space = 'train';
    r.train = r.ops.trains.find(t => t.state === 'run' && t.path.stops[t.stopIdx].d - t.d > 180);
    r.ta = 12; r.tx = .1; r.cur = null;
    g._updateHud(.12);
    r.ann.depart({ lineId: r.train.lineId, dest: r._dest(r.train), next: r.M.stations[r.train.path.stops[r.train.stopIdx].stationId].name, side: 'left', transfers: [2], first: true });
  });
  for (const [w, h] of sizes) {
    await size(w, h);
    const dims = await p.evaluate(() => ['.xp-top', '.xp-cap', '.xp-cap b'].map(sel => {
      const b = document.querySelector(sel).getBoundingClientRect();
      return [b.top, b.bottom];
    }));
    console.log(w + '×' + h, 'station / subtitle / Chinese ranges:', dims);
    assert(dims[0][0] >= 0 && dims[0][1] <= dims[1][0] && dims[1][1] < h && dims[2][1] > dims[2][0]);
    await unobstructed('.xp-tr-btns button, .xp-actions button');
    await snap('metro-' + h);
  }
  const cdp = await p.context().newCDPSession(p);
  const b = await p.locator('[data-a=skip]').boundingBox();
  const touch = (type, start = false) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: start ? [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] : [],
  });
  const fast = () => p.evaluate(() => {
    const g = window.__bussim.explore, r = g.metroHook;
    r._skipTick(.05);
    return [g.metroTimeScale, !!r._skipHold, r.ann.muted];
  });
  for (const end of ['touchEnd', 'touchCancel']) {
    await touch('touchStart', true);
    assert.deepEqual(await fast(), [30, true, true]);
    await touch(end);
    assert.deepEqual(await fast(), [1, false, false]);
  }
  await tap('[data-a=skip]');
  assert.deepEqual(await fast(), [1, false, false]);
  await touch('touchStart', true);
  await p.evaluate(() => window.__bussim.explore.setState('onFoot'));
  await touch('touchEnd');
  assert.deepEqual(await fast(), [1, false, false]);
  console.log('Fast-forward release, cancellation, tap and mode change OK');
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
