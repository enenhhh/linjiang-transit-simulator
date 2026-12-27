// Test the exported, offline single HTML on a narrow touch screen.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: {width:740,height:320}, isMobile:true, hasTouch:true });
  page.setDefaultTimeout(120000);
  const errors=[], net=[];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (/^https?:/.test(r.url())) net.push(r.url()); });
  await page.addInitScript(() => localStorage.setItem('bussim.settings.v1', JSON.stringify({
    rev:11,quality:'low',resolution:.5,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false,
  })));
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
  url.search='debug';
  await page.goto(url.href);
  await page.waitForFunction(() => window.__bussim?.city && document.querySelector('.mm-quick'), null, {timeout:180000});
  await page.locator('.mm-item').filter({hasText:'设置'}).tap();
  await page.getByRole('button',{name:'声音',exact:true}).tap();
  const style = page.locator('.set-row').filter({hasText:'公交报站模板'});
  const turn = page.locator('.set-row').filter({hasText:'驾驶转弯语音'});
  assert(await style.getByRole('button',{name:'标准',exact:true}).evaluate(e => e.classList.contains('on')));
  await style.getByRole('button',{name:'精简',exact:true}).tap();
  await turn.locator('.set-toggle').tap();
  const stored = await page.evaluate(()=>JSON.parse(localStorage.getItem('bussim.settings.v1')));
  assert.equal(stored.busAnnounceStyle,'brief'); assert.equal(stored.driverTurnVoice,false);
  await page.getByRole('button',{name:'完成',exact:true}).tap();
  await page.locator('.mm-duty-entry').tap();
  await page.locator('[data-duty=community-am]').tap();
  await page.waitForFunction(() => window.__bussim?.game && !document.querySelector('#loading'), null, {timeout:180000});

  const info = await page.evaluate(() => {
    const b=window.__bussim, g=b.game; b.renderer.setAnimationLoop(null);
    g.stopIdx=1;
    const slot=g.geo.stopAt[g.stopIdx];
    const locate=s => {
      const p=g.pointAt(s);
      g.phys.reset(p.x,p.z,p.h,p.y,p.pitch); g.phys.speed=7;
      g.routeS=s; g.routeIdx=g.idxAt(s); g.lane=g.city.nearestLane(p.x,p.z,p.y);
      g.trackRoute(p.x,p.z); g.input.state.gear='D';
      return p;
    };
    locate(340);
    const left=g.turnAhead();
    locate(455);
    g.preAnnounce();                         // next stop is about 81 m away, beyond this right turn
    g.ann.setPaused(true);                   // keep subtitle across inspection on slow test GPUs
    const right=g.turnAhead();
    g.lastLane=null; g.dashT=0; g.update(.01);
    g.ui.updateHUD({turn:right});
    g.rig._init=false;
    g.rig.update(.05,g.phys,g.mesh,g.phys.steerAngle);
    g.updateMirror(.2); b.renderer.render(g.scene,g.camera);
    return { stop:g.city.stops[slot.stopId].name, line:g.line.name, left, right };
  });
  const caption=page.locator('#hud .bus-pa-caption');
  await caption.waitFor({state:'visible'});
  assert((await caption.innerText()).includes(info.stop), 'real approach should use current full station name');
  assert.match(await caption.innerText(), /车内广播/);
  assert.equal(info.left?.type,'left'); assert.equal(info.left?.road,'浣花东路');
  assert(info.left.dist>=35 && info.left.dist<=70);
  assert.equal(info.right?.type,'right'); assert.equal(info.right.road,'新华路');
  const cv=await caption.boundingBox(), tv=await page.locator('#hud .turn-hint').boundingBox();
  assert(cv && tv, 'mute must preserve visible passenger and driver information');
  assert(cv.x>=0 && cv.x+cv.width<=740 && cv.y>=0 && cv.y+cv.height<=320);
  const overlap = cv.x < tv.x+tv.width && tv.x < cv.x+cv.width && cv.y < tv.y+tv.height && tv.y < cv.y+cv.height;
  assert(!overlap, 'driver maneuver and passenger caption should not cover one another: ' + JSON.stringify({cv,tv}));
  if (process.env.BUSSIM_PA_PNG) await page.screenshot({path:process.env.BUSSIM_PA_PNG});
  await page.evaluate(() => { window.__bussim.game.end(); });
  await caption.waitFor({state:'hidden'});
  assert.deepEqual(net,[]);
  assert.deepEqual(errors,[]);
  console.log('Offline 740×320: real stop approach while muted, styles/switch persistence, independent visible turn and subtitle, clear at result',info);
} finally { await browser.close(); }
