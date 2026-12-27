// npm run build:single && CHROMIUM_PATH=/path/to/chromium node tests/bus-ring-browser.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const drive = process.argv.includes('--drive');
try {
  const page = await browser.newPage({ viewport:{width:896,height:414}, isMobile:true, hasTouch:true, deviceScaleFactor:1.25, offline:true });
  page.setDefaultTimeout(100000);
  const errors = [];
  page.on('pageerror', e => { console.error(e); errors.push(e.message); });
  await page.addInitScript(() => {
    localStorage.setItem('bussim.settings.v1', JSON.stringify({
      rev:11, quality:'low', resolution:.6, shadows:false, reflections:'off', clouds:false,
      voiceAnnounce:false, timeOfDay:11, timeMode:'fixed', weather:'clear', busAnnounceStyle:'standard',
    }));
    // 记录真正落到点阵牌画布的文字，且不依赖打包后内部函数名。
    const draw = CanvasRenderingContext2D.prototype.fillText;
    window.ringLED = [];
    CanvasRenderingContext2D.prototype.fillText = function (value, ...args) {
      if (/^[内外]环方向$/.test(value)) window.ringLED.push(value);
      return draw.call(this, value, ...args);
    };
  });
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
  url.search = 'debug'; await page.goto(url.href);
  const tap = selector => page.locator(selector).tap();
  const shot = async name => { if (process.env.RING_SHOTS) await page.screenshot({path:process.env.RING_SHOTS+'/'+name+'.png'}); };
  await page.waitForFunction(() => window.__bussim?.city && document.querySelector('.mm-quick'));
  const line = await page.evaluate(() => window.__bussim.city.lines.find(l=>l.name==='10路'));
  await page.locator('.mm-item').filter({hasText:'出车运营'}).tap();
  await page.locator('.dp-search').fill('10路');
  await tap('.ln-row[data-id="'+line.id+'"]');
  for (const [rev,label] of [[false, '内环方向'], [true, '外环方向']]) {
    await page.locator('.dp-dir-btn').filter({hasText:label}).tap();
    const result = await page.evaluate(() => {
      const { ui, garage } = window.__bussim;
      return [ui.cfg.rev, garage._want.trip.destination, ui._mapViews.line._lastOpts.reverse];
    });
    assert.deepEqual(result, [rev,label,rev]);
    assert((await page.locator('.dp-stops span').nth(1).textContent()).includes(rev?'北门地铁站':'米市口东'));
    await page.waitForFunction(label=>window.ringLED.includes(label),label);
    console.log('Menu, map, in-order platform and real LED', result);
  }
  await shot('dispatch-ring');
  if (drive) {
    await tap('.dp-sheet .gbtn.primary.big');
    await page.waitForFunction(() => window.__bussim.game?.traffic && !document.querySelector('#loading'));
    const actual=await page.evaluate(() => {
      const b=window.__bussim; b.renderer.setAnimationLoop(null);
      const g=b.game; return [g.rev, g.bus.rev, g.dirName(),g.geo.stopAt.map(x=>x.stopId)];
    });
    assert.deepEqual(actual, [true,true,'外环方向',line.stopsBack]);
    console.log('Player driving route: verified outer ring');
  } else {
    await tap('.dp-head .ghost'); await page.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();
    await page.locator('.ride-line-open').tap();
    await page.locator(`.ride-line-option[data-line-id="${line.id}"]`).tap();
    await page.locator('.ride-directions .btn').filter({hasText:'外环方向'}).tap();
    await shot('ride-ring');
    await tap('.ride-setup-actions .primary');
    await page.waitForFunction(() => window.__bussim.explore?.rideBus && !document.querySelector('#loading'));
    const actual=await page.evaluate(() => {
      const b=window.__bussim; b.renderer.setAnimationLoop(null);
      const g=b.explore; return [g.rideBus.rev, g.rideBus.geo.stopAt.map(x=>x.stopId),g.traffic._busDisplay(g.rideBus).destination];
    });
    assert.deepEqual(actual, [true,line.stopsBack,'外环方向']);
    await tap('.xp-tr [data-a=phone]'); await tap('.tp-tab[data-tab=lines]');
    await page.locator('.tp-filter').fill('10路'); await tap('[data-line-id="'+line.id+'"]');
    await tap('[data-act=ring-dir][data-rev="1"]');
    assert.deepEqual(await page.locator('.tp-stop-name em').allTextContents(),['始终点']);
    assert.equal(await page.locator('.tp-stop-name').nth(1).textContent(),'北门地铁站');
    await shot('phone-ring');
    await tap('[data-act=detail-map]');
    assert(await page.evaluate(()=>window.__bussim.explore.phone._mapView._lastOpts.reverse));
    console.log('Touch ride, arrivals, phone stop order and map: verified outer ring');
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
