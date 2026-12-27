// 离线版实景取证：只定位调试相机，不改场景、灯光、材质、标牌或客流。
// CHROMIUM_PATH=... STATION_SHOTS=... node tests/station-themes-browser.mjs
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const out = process.env.STATION_SHOTS;
if (out) await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, offline: true });
  page.setDefaultTimeout(180000);
  const errors = [], remote = [];
  page.on('pageerror', e => { console.warn(e); errors.push(e.message); });
  page.on('request', r => { if (/^https?:/.test(r.url())) remote.push(r.url()); });
  await page.addInitScript(() => localStorage.setItem('bussim.settings.v1', JSON.stringify({
    rev: 11, quality: 'low', resolution: 1, shadows: false, reflections: 'off', weather: 'clear', voiceAnnounce: false,
  })));
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
  await page.goto(url.href + '?debug');
  await page.waitForFunction(() => window.__bussim?.city && document.querySelector('.mm-quick'));
  await page.locator('.mm-nav button').filter({hasText:'城市漫游'}).click();
  await page.waitForFunction(() => !!window.__bussim.explore?.metroView);
  await page.evaluate(async width => {
    const b = window.__bussim;
    b.renderer.setAnimationLoop(null);
    await document.fonts.ready;
    const g = b.explore, V = g.metroView, r = b.renderer, camera = g.camera;
    r.setPixelRatio(1); r.setSize(width, width * 9 / 16, false);
    camera.aspect = 16 / 9;
    let previous;
    window.stationFrame = ([station, line, shot, which = 0, u = -54, v = 0]) => {
      const S = g.city.metro.stations.find(q => q.name === station);
      if (previous !== S.id) {
        const o = V.debugView({ stationId: S.id, lineId: line, where: 'concourse' });
        camera.position.copy(o.pos); camera.lookAt(o.look);
        g.world.setCameraTarget(camera.position.clone()); V.prime(camera.position);
        previous = S.id;
      }
      const rec = V.stations.get(S.id), { F, yP, yC } = rec.per[line], boards = rec.info.networkBoards.filter(q => q.lineId === line);
      const other = boards.filter(q => q.type === 'wall'), displays = boards.filter(q => q.type === 'lift' && q.level === 'platform');
      if (!displays.length || !other.length) throw Error('Missing network diagram at ' + station);
      const point = (pos, look, fov) => { camera.position.set(...pos); camera.lookAt(...look); camera.fov = fov; camera.updateProjectionMatrix(); camera.updateMatrixWorld(); };
      if (shot === 'queue') {
        const p = rec.info.psd.find(q=>q.lineId===line && q.track === (v < 0 ? '-' : '+'));
        const d = p.leaves[which];
        if (!d.queue) throw Error('No standing space near this door');
        const at = (depth,lateral,h) => [d.x-d.n[0]*depth+d.t[0]*lateral,d.y+h,d.z-d.n[2]*depth+d.t[2]*lateral];
        point(at(2.75,u===-54?1.5:u,1.60),at(.31,0,1.16),67);
      } else if (['hall-ad','link-ad','track-ad'].includes(shot)) {
        const zone = { 'hall-ad':'hall', 'link-ad':'passage', 'track-ad':'track' }[shot];
        const panels = rec.info.adPanels.filter(p => p.lineId === line && p.zone === zone);
        const ad = panels[which];
        if (!ad) throw Error('Missing ad: ' + [station, line, zone, which] + ' out of ' + panels.length);
        const [x, y, z] = ad.position, [nx,,nz] = ad.facing;
        const P = (d, l, h) => [x + nx*d + nz*l, y+h, z+nz*d - nx*l];
        const offset = u === -54 ? 1.6 : u, dst = v || (zone === 'track' ? 6.1 : 3.75);
        if (zone === 'track') point(P(dst,offset,.09), P(.75,.25,-.30), 56);
        else point(P(dst,offset,.12), P(0,-.08*offset,.06), 49);
      } else if (shot === 'wall' || shot === 'lift' || shot === 'poster') {
        const wall = shot !== 'lift';
        const board = (wall ? other : displays)[which];
        const [x, y, z] = board.position, [nx,,nz] = board.facing;
        const P = (d, l, h) => [x + nx * d + nz * l, y + h, z + nz * d - nx * l];
        if (shot === 'wall') point(P(5.6, 3.3, .24), P(0, 2.76, .10), 52);
        if (shot === 'poster') point(P(2.14, -.14, .11), P(0, 0, .11), 59);
        if (shot === 'lift') point(P(2.43, .53, .38), P(0, 0, .23), 59);
      } else if (shot === 'hall') point(F.W(u, v, yC + 1.65), F.W(u + 12, v + 4.4, yC + 1.54), 57);
      else point(F.W(u, v, yP + 1.60), F.W(u + 15, v + 1.84, yP + 1.56), 61);
      g.world.setCameraTarget(camera.position.clone());
      V.update(.1,camera,11,true);
      g.world.update(.1,{timeOfDay:11,weather:g.weather,signals:g.signals});
      V.update(.1,camera,11,true);
      r.render(g.scene,camera);
      return { theme: rec.info.stationTheme, ads: rec.info.adPanels.filter(q=>q.lineId === line).map(q=>q.zone+q.key), boards: boards.length, halls: other.length,
        mode: V.mode, calls: r.info.render.calls, triangles:r.info.render.triangles,
        png: r.domElement.toDataURL().split(',')[1] };
    };
  }, Number(process.env.SHOT_WIDTH || 1280));
  const frames = process.env.FRAMES ? JSON.parse(process.env.FRAMES) : [
    ['西江',10,'wall'], ['西江',10,'lift'], ['西江',10,'platform'], ['西江',10,'hall',0,-55,-2],
    ['鼓楼',2,'wall'], ['鼓楼',2,'platform'], ['鼓楼',2,'hall',0,-39,1],
    ['国贸',1,'hall-ad'], ['鼓楼',1,'hall-ad'], ['南门',2,'hall-ad',1], ['北城',2,'hall-ad'], ['大剧院',5,'hall-ad'], ['大剧院',5,'link-ad',2,-4.25,3.45],
    ['高铁站',2,'hall',0,-33,1], ['高铁站',2,'platform'], ['机场航站楼',10,'wall'], ['科教园',10,'wall'],
  ];
  for (const spec of frames) {
    const { png, ...stats } = await page.evaluate(s => window.stationFrame(s), spec);
    console.log(spec, stats);
    assert.equal(stats.mode, spec[0] === '机场' ? 'surface' : 'under'); assert(stats.boards >= 2);
    if (out) await writeFile(out + '/' + spec.join('-') + '.png', Buffer.from(png, 'base64'));
  }
  assert.deepEqual(errors, []); assert.deepEqual(remote, []);
} finally { await browser.close(); }
