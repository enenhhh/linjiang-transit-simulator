// 离线直开成品 HTML，不调用调试入口；记录浏览器实际绘制帧而非同步函数里的中间值。
// 默认桌面直接发车；--all 加测触屏选线、地铁、模拟乘坐、漫游、值班及竖屏/不支持 WebGL。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
import { GAME_VERSION } from '../tools/release.mjs';

const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
const out = fileURLToPath(new URL('./artifacts/loading/', import.meta.url));
mkdirSync(out, { recursive:true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });

async function test(mode) {
  const portrait = mode === 'portrait', touch = !['quick','error'].includes(mode);
  const viewport = portrait ? { width:390, height:844 } : touch ? { width:844, height:390 } : { width:1280, height:720 };
  const ctx = await browser.newContext({ viewport, isMobile:touch, hasTouch:touch,
    offline:true, reducedMotion:portrait ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  try {
    page.setDefaultTimeout(180000);
    const errors = [], external = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e); });
    page.on('console', m => { if (m.type() === 'error' && mode !== 'error') { errors.push(m.text().slice(0,200)); console.error(m.text().slice(0,300)); } });
    page.on('request', r => { if (/^https?:/i.test(r.url())) external.push(r.url()); });
    await page.addInitScript(({ mode, defaults }) => {
      if (!defaults) localStorage.setItem('bussim.settings.v1', JSON.stringify({ quality:'low', resolution:.5,
        shadows:false, reflections:'off', clouds:false, volMaster:0, rev:11 }));
      if (mode === 'error') {
        const context = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (key, ...args) {
          return key.startsWith('webgl') ? null : context.call(this, key, ...args);
        };
        return;
      }
      window.framesSeen = [];
      let draws = 0;
      const gl = WebGL2RenderingContext.prototype;
      for (const fn of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
        const draw = gl[fn];
        gl[fn] = function (...args) { draws++; return draw.apply(this,args); };
      }
      function watch() {
        const el = document.getElementById('loading');
        const home = document.querySelector('.mm-home');
        const app = document.getElementById('app');
        if (el && app) { // 内联 WebP 较大，HTML 解析到半页时也可能先收到一帧。
          const track = el.querySelector('[role="progressbar"]');
          const pct = +track.getAttribute('aria-valuenow');
          const text = el.querySelector('#lj-step').textContent;
          const title = el.querySelector('#lj-journey').textContent;
          const images = Array.from(el.querySelectorAll('img'));
          const slide = images.findIndex(i => +getComputedStyle(i).opacity > .5);
          const route = track.getBoundingClientRect(), marker = el.querySelector('.lj-marker').getBoundingClientRect();
          const bounds = el.querySelector('.lj-info').getBoundingClientRect();
          const logo = el.querySelector('.mm-logo').getBoundingClientRect(), dots = el.querySelector('.lj-slides').getBoundingClientRect();
          const good = Math.abs(route.x + route.width*pct/100 - marker.x - marker.width/2) < 2
            && marker.x >= 0 && marker.right <= innerWidth && marker.bottom < innerHeight && bounds.bottom < marker.top
            && logo.right < dots.left && logo.bottom < bounds.top && app.inert;
          const last = window.framesSeen.at(-1);
          if (!last || last.pct !== pct || last.slide !== slide || last.text !== text || last.good !== good) {
            window.framesSeen.push({ pct, title, text, slide, draws, good, time:Math.round(performance.now()),
              photos:images.filter(x=>x.naturalWidth===960 && x.naturalHeight===540).length,
              interactive: !!home && !app.inert });
          }
        }
        requestAnimationFrame(watch);
      }
      requestAnimationFrame(watch);
    }, { mode, defaults:process.env.BUSSIM_DEFAULTS === '1' });
    const shot = name => page.screenshot({path:out+'/'+mode+'-'+name+'.png',timeout:60000});
    const tap = async selector => touch ? page.locator(selector).first().tap() : page.locator(selector).first().click();
    const menu = async label => page.locator('.mm-item').filter({hasText:label}).tap();
    await page.goto(url.href,{waitUntil:'domcontentloaded'});
    if (mode === 'error') {
      await page.waitForSelector('.gl-unavailable button');
      assert.equal(await page.locator('#loading, .mm-home, #app[inert]').count(),0);
      await shot('blocked');
      console.log('WebGL 2 不可用：显示重试入口，无遮罩或菜单穿透。');
      return;
    }
    await shot('boot');
    await page.waitForFunction(()=>document.querySelector('.mm-quick') && !document.getElementById('loading'));
    const check = async (title, expected, boot = false) => {
      const frames = await page.evaluate(()=>window.framesSeen.splice(0));
      const numbers = frames.map(r=>r.pct);
      const slides = [...new Set(frames.map(r=>r.slide))];
      console.log(mode, title, 'progress', numbers.join(','), 'slide',slides,'duration', frames.at(-1)?.time-frames[0]?.time,'ms');
      assert.ok(frames.length >= (boot ? 8 : 14), JSON.stringify(frames));
      assert.ok(frames.every((r,i)=>r.good && !r.interactive && r.title.startsWith(title) && (!i || r.pct>=numbers[i-1])),JSON.stringify(frames));
      assert.ok(frames[0].pct <= 3 && frames.at(-1).pct === 100, JSON.stringify(frames));
      assert.equal(frames.at(-1).photos,5);
      assert.equal(frames[0].slide,expected);
      assert.ok(frames.at(-1).draws>frames[0].draws);
      if (boot) {
        for (const keyword of ['道路网','公交线路','建筑地块','空间索引','主界面']) {
          assert.ok(frames.some(r=>r.text.includes(keyword)), keyword);
        }
        if (portrait) assert.deepEqual(slides,[0]);
      } else {
        for (const keyword of ['地标','车站','周边街区','绘制首帧']) assert.ok(frames.some(r=>r.text.includes(keyword)),keyword);
        const before = frames.find(r=>r.text.includes('绘制首帧'));
        assert.ok(before.pct<100 && frames.at(-1).draws>before.draws,'发车完成必须晚于游戏首帧提交');
      }
      return frames;
    };
    await check('正在加载城市',0,true);
    assert.equal(await page.evaluate(()=>typeof window.__bussim),'undefined');
    assert.ok((await page.title()).includes(GAME_VERSION));
    await shot('menu');
    if(!portrait) {
      const modes = {
        quick:['出车运营',1,'#hud'], dispatch:['出车运营',1,'#hud'], duty:['值班挑战',1,'#hud'],
        metro:['驾驶地铁',2,'.md-hud'], ride:['模拟乘坐',1,'.xp-ui'], explore:['城市漫游',3,'.xp-ui'],
      };
      const [title, slide, hud] = modes[mode];
      if (mode === 'quick') await tap('.mm-quick-btns .primary');
      if (mode === 'dispatch') { await menu('出车运营'); await tap('.dp-sheet .gbtn.primary.big'); }
      if (mode === 'duty') { await tap('.mm-duty-entry'); await tap('.duty-ticket [data-duty]'); }
      if (mode === 'metro') { await menu('驾驶地铁'); await tap('.metro-setup .ride-setup-actions .primary'); }
      if (mode === 'ride') { await menu('模拟乘坐'); await tap('.ride-setup-actions .primary'); }
      if (mode === 'explore') await menu('城市漫游');
      await page.waitForFunction(()=>+document.querySelector('#loading [role=progressbar]')?.getAttribute('aria-valuenow')>=12);
      await shot('start');
      await page.waitForFunction(h=>document.querySelector(h)&&!document.querySelector('#loading')&&!document.getElementById('app').inert,hud);
      await check(title,slide);
      if (mode === 'ride') await page.getByText(/模拟乘坐：已到/).first().waitFor({state:'visible'});
      await shot('playing');
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[]);
    console.log(mode,'PASS');
  } finally { await ctx.close(); }
}
try {
  const modes = process.argv.includes('--all') ? ['quick','dispatch','metro','ride','explore','duty','portrait','error'] : process.argv.slice(2);
  for (const mode of modes.length ? modes : ['quick']) await test(mode);
} finally { await browser.close(); }
