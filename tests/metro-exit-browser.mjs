// npm run build:single && CHROMIUM_PATH=/path/to/chromium node tests/metro-exit-browser.mjs
// 可通过 BUSSIM_HTML 指向要回归的离线版本。
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { CONSIST } from '../src/metro/train.js';

const cases = [
  // 线路、方向、站名、A 端在前、车门序号（从 A 端起，1–24）、门心偏移、车内横向距离、停车误差。
  [3, 1, '学府桥', true, 1, 0, 0, -.019],
  [3, -1, '学府桥', false, 24, -.40, .88, -.019],
  [3, 1, '学府桥', true, 9, .36, .88, -.45],
  [1, 1, '青年路', true, 20, 0, .88, 0],
  [1, 1, '东门', true, 1, 0, .88, 0],
  [2, -1, '中央公园', true, 12, 0, .88, 0],
  [4, 1, '空港新城', false, 6, 0, 0, 0],
];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const issues = [], failures = [];
try {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(180000);
  page.on('pageerror', e => issues.push(e.message));
  await page.addInitScript(() => localStorage.setItem('bussim.settings.v1', JSON.stringify({
    rev: 11, quality: 'low', resolution: .5, shadows: false, reflections: 'off', clouds: false,
  })));
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
  await page.goto(url.href + '?debug');
  await page.waitForFunction(() => window.__bussim?.city && document.querySelector('.mm-quick'));
  await page.evaluate(async () => {
    const b = window.__bussim;
    b.garage.stop(); b.ui.closeMenu();
    await b.startExplore();
    // 手动推进玩家状态，避免渲染机器快慢影响停站时间。
    b.renderer.setAnimationLoop(null);
    const g = b.explore;
    if (!g.touch || !g.enterMetroStation(0, 0)) throw Error('地铁触控模式未启动');
    window.testTrains = g.metroOps.trains.slice();
  });
  const cdp = await page.context().newCDPSession(page);
  async function move(until) {
    const joy = await page.locator('.xp-joy').boundingBox();
    const point = { x: joy.x + joy.width / 2, y: joy.y + joy.height * .09 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    const result = await page.evaluate(until => {
      const g = window.__bussim.explore, m = g.metroHook;
      if (g.input.move().mag < .85) throw Error('摇杆未收到触摸');
      for (let i = 0; i < 90 && m.space !== until; i++) g.state.update(1 / 30, false);
      g._updateHud(.12);
      return { space: m.space, station: m.S.name, current: m.cur?.area, tx: +m.tx.toFixed(3) };
    }, until);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    return result;
  }
  for (const fixture of cases) {
    const d = CONSIST.doorOffsets[fixture[4] - 1];
    const label = fixture.slice(0, 5).join('/');
    await page.evaluate(({ fixture, d }) => {
      const [line, dir, name, aEnd, , offset, tx, err] = fixture;
      const g = window.__bussim.explore, m = g.metroHook, ops = g.metroOps, v = g.metroView;
      const S = g.city.metro.stations.find(s => s.name === name);
      const path = ops.lines.get(line).ref[dir].path;
      const stopIdx = path.stops.findIndex(s => s.stationId === S.id);
      const st = path.stops[stopIdx];
      const t = window.testTrains.find(t => t.lineId === line);
      ops.trains = [t];
      Object.assign(t, { path, stopIdx, aEnd, dir, d: st.d + err, doors: new t.doors.constructor(), rider: true });
      t.dyn.v = t.dyn.a = 0;
      ops._arrive(t, st, true); t.doors.update(3);
      if (!t.doors.anyOpen) throw Error('门未打开');
      // 让单文件实际建出对应站台和屏蔽门的几何，校验该股道有完整的 24 处门洞。
      const rec = v._buildStation(S);
      const panel = rec.psd.find(o => o.lineId === line && o.track === st.track);
      if (panel?.leaves.length !== 24) throw Error('屏蔽门数量不符');
      v._setPSD(panel, 1);
      v._freeStation(rec);
      m._setStation(path.stops[stopIdx - 1].stationId);
      const P = ops.carPose(t, d.car), sx = (t.doorSide === 'left') === aEnd ? 1 : -1;
      g.xcam.yaw = P.heading + sx * Math.PI / 2;
      Object.assign(m, { space: 'train', train: t, view: 'first', prevView: 'first', seat: null,
        ta: d.fromHead + offset, tx: sx * tx, vl: { x: 0, z: 0 }, drift: 0, lh: 0, _lastH: P.heading,
        _trainSeen: { state: 'dwell', door: 'open', stopIdx }, cur: null });
      g._updateHud(.12);
    }, { fixture, d });
    const out = await move('station');
    if (out.space !== 'station' || out.station !== fixture[2]) {
      console.log(label, 'blocked', out); failures.push(label + ':alight'); continue;
    }
    await page.evaluate(() => { window.__bussim.explore.xcam.yaw += Math.PI; });
    const back = await move('train');
    if (back.space !== 'train') failures.push(label + ':board');
    console.log(label, out.space, '→', back.space);
  }
  assert.deepEqual(issues, []);
  assert.deepEqual(failures, []);
} finally { await browser.close(); }
