// npm run build:single && CHROMIUM_PATH=/path/to/chromium node tests/metro-lift-browser.mjs
// BUSSIM_HTML=… 可指定发行版；BUSSIM_LIFT_SHOTS=已创建目录 时另存实际渲染画面。
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist']});
const issues = [], shots = process.env.BUSSIM_LIFT_SHOTS;
try {
  const page = await browser.newPage({viewport:{ width: 960, height: 432 }, isMobile: true, hasTouch: true, deviceScaleFactor: shots ? 1.5 : 1 });
  page.setDefaultTimeout(150000);
  page.on('pageerror', e => issues.push(e.message));
  page.on('console', e => { if (e.type() === 'error') issues.push(e.text().slice(0, 300)); });
  await page.addInitScript(s => localStorage.setItem('bussim.settings.v1', JSON.stringify({
    rev:11, quality:'low', resolution: s ? 1 : .55, shadows:false, reflections:'off', clouds:false, voiceAnnounce:false,
  })), !!shots);
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
  await page.goto(url.href + '?debug');
  await page.waitForFunction(() => window.__bussim?.city && document.querySelector('.mm-quick'));
  await page.evaluate(async () => {
    const b = window.__bussim;
    b.garage.stop(); b.ui.closeMenu();
    await b.startExplore();
    b.renderer.setAnimationLoop(null);
    const g = b.explore;
    if (!g.touch || !g.enterMetroStation(0, 0)) throw Error('地铁触控模式未启动');
    await document.fonts.ready;
    window.stepLift = n => {
      const {m, car, idx, rec} = window.fixture;
      let p = g.player;
      for (let j = 0; j < n; j++) {
        const y = p.y, x = p.x, z = p.z;
        g.state.update(1/30, false);
        if (Math.abs(p.y - y) > .071 || Math.hypot(p.x - x, p.z - z) > .24) throw Error('瞬移');
        const renderY = rec.lifts.bodies.instanceMatrix.array[16 * idx + 13];
        if (Math.abs(car.y - renderY) > .001) throw Error('画面和物理高度不同步');
        if (car.phase === 'moving' && m.cur?.kind === 'lift' && p.y !== car.y) throw Error('轿厢没有带动玩家');
      }
      g._updateHud(.12);
      const ar = rec.lifts.leaves.instanceMatrix.array;
      const gap = k => {
        const o = 16 * (idx * 8 + k * 2);
        return Math.hypot(ar[o + 12] - ar[o + 28], ar[o + 14] - ar[o + 30]) - .55;
      };
      return { phase:car.phase, floor:car.floor, level:m.cur.level, pY:p.y, y: car.y,
        gaps: [0,1,2,3].map(gap), op:m.lifts.context()?.op, text:g.hud.$.prompt.innerText,
        from:car.height(0), to:car.height(1), fare:m.balance, ticket:!!m.ticket };
    };
  });
  const shot = async name => {
    if (!shots) return;
    await page.evaluate(() => {
      const b = window.__bussim, g = b.explore;
      g.state.updateCamera(1/30);
      g.metroView.update(0, g.camera, g.tod, true);
      g.hud.drawMap(0, g._mapOpt(g.location()));
      b.renderer.render(g.scene, g.camera);
    });
    await page.screenshot({ path: shots + '/' + name + '.png' });
  };
  const step = n => page.evaluate(n => window.stepLift(n), n);
  const tap = async (mode, expected) => {
    const b = page.locator('.xp-actions button[data-a=interact]');
    assert.equal(await b.count(), 1, '实际按键缺失:' + expected);
    assert.match(await b.innerText(), expected);
    if (mode === 'key') await page.keyboard.press('e');
    else await b.tap({timeout: 4000});
  };
  const cases = [
    ['南门', 2, 'platform', 0, 'touch'],
    ['滨江南', 5, 'platform', 1, 'key'],
    ['空港新城', 4, 'platform', 0, 'touch'],
    ['机场', 4, 'entrance', 0, 'touch'],
  ];
  for (const [name, line, purpose, from, mode] of cases) {
    const placed = await page.evaluate(({name,line,purpose,from}) => {
      const g = window.__bussim.explore, m = g.metroHook, view = g.metroView;
      const S = g.city.metro.stations.find(s => s.name === name);
      m._setStation(S.id);
      m.ticket = purpose === 'platform' ? {sid:S.id, time:0, tod:g.tod} : null;
      const idx = m.sw.lifts.findIndex(c => c.spec.purpose === purpose && c.spec.lineId === line);
      const car = m.sw.lifts[idx], [x,z] = car.F.P(car.side(from) * 2.6, .15);
      const h = car.F.h + (car.side(from) === 1 ? Math.PI : 0);
      Object.assign(g.player, {x, z, y:car.height(from), v:0, h});
      m.cur = m.sw.stand(x,z,g.player.y).cell;
      m.view = 'third'; m._cd = 2.9;
      Object.assign(g.xcam, {yaw:h, pitch:.16, fpPitch:0, dist:2.9, _blendT:1});
      g.state.updateCamera(.03);
      view.update(0, g.camera, g.tod, true);
      const rec = view.stations.get(S.id);
      if (!rec || rec.lifts?.bodies.count !== m.sw.lifts.length) throw Error('没有实际轿厢实例');
      window.fixture = {m, car, idx, rec};
      return window.stepLift(1);
    },{name,line,purpose,from});
    assert.equal(placed.op,'call',JSON.stringify(placed));
    if (name === '南门' || purpose === 'entrance') await shot(name + '-call');
    await tap(mode,/呼叫/);
    let r = await step(10);
    if (!from) assert(r.gaps[from] > 0 && r.gaps[from] < 1.08 && r.phase === 'opening');
    for (let k = 0; k < 50 && r.phase !== 'open'; k++) r = await step(10);
    assert.equal(r.op, 'enter', JSON.stringify(r));
    assert(r.gaps[from] > 1.08 && Math.abs(r.gaps[1 - from]) < .01);
    if (name === '南门' || purpose === 'entrance') await shot(name + '-open');
    await tap(mode,/进入/);
    r = await step(60);
    assert.equal(r.level,'lift'); assert.equal(r.op,'select');
    await tap(mode,/站台|站厅/);
    r = await step(64);
    assert.equal(r.phase, 'moving',JSON.stringify(r));
    assert(r.gaps.every(q => Math.abs(q) < .01), '层门和轿门必须全闭');
    assert(r.pY === r.y && r.y > Math.min(r.from,r.to) && r.y < Math.max(r.from,r.to));
    if (name === '南门') await shot(name + '-moving');
    for (let k=0;k<50 && r.phase !== 'open'; k++) r = await step(10);
    assert.equal(r.op,'exit', JSON.stringify(r));
    assert(r.gaps[1 - from] > 1.08 && Math.abs(r.gaps[from]) < .01);
    if (name === '南门' || purpose === 'entrance') await shot(name + '-arrival');
    await tap(mode,/走出/);
    r = await step(50);
    assert.equal(r.level, purpose === 'entrance' || from ? 'concourse' : 'platform');
    assert.equal(r.fare,100); assert.equal(r.ticket,purpose==='platform');
    assert.equal(r.pY,from ? r.from : r.to);
    console.log(name,mode,placed.level,'→',r.level,'OK');
  }
  assert.deepEqual(issues, []);
} finally { await browser.close(); }
