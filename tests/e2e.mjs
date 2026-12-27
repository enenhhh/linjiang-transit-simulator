// 修复轮 2 的浏览器端到端测试（Playwright + 无头 Chromium）。
//   npm run test:e2e                         构建单文件版，然后在 1366×768（桌面）和 844×390（手机横屏）两种视口下跑一遍
//   node tests/e2e.mjs desktop               只跑某一种（desktop | mobile | portrait | nodebug | leak）
//   E2E_ONLY=explore,metro node tests/e2e.mjs mobile       只跑某几步（menu | bus | zoom | explore | metro）
//   E2E_URL=http://localhost:5173/ node tests/e2e.mjs      测开发服务器
// 首次使用：npm i，再 npx playwright install chromium。截图存到 tests/artifacts/。
// 没有 GPU 的机器上用软件渲染（SwiftShader），画面只有个位数帧率，所以需要“开一段、刹一下”的检查都是直接步进
// game.update()，不依赖真实帧率；帧率、手感、声音这些这里测不了，见 docs/FIX_ROUND2.md 的“没有验证的部分”。
import fs from 'node:fs';
import { METRO_MAX_TRAINS, METRO_CYCLE_S, trainsNeeded } from '../src/metro/headway.js';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'tests', 'artifacts');
fs.mkdirSync(OUT, { recursive: true });

let chromium;
try { ({ chromium } = await import('playwright')); }
catch (e) { console.error('没有找到 playwright。先执行：npm i && npx playwright install chromium'); process.exit(2); }

const single = path.join(ROOT, 'dist_single', 'index.html');
const URL0 = process.env.E2E_URL || pathToFileURL(single).href;
if (!process.env.E2E_URL && !fs.existsSync(single)) { console.error('没有 dist_single/index.html，先执行 npm run build:single'); process.exit(2); }

const UA_PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const PROFILES = {
  desktop: { viewport: { width: 1366, height: 768 } },
  mobile: { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, userAgent: UA_PHONE },
  portrait: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, userAgent: UA_PHONE },
};
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let ONLY = (process.env.E2E_ONLY || '').split(',').map(t => t.trim()).filter(Boolean);
const results = [];
let cur = '';
const check = (id, name, ok, detail = '') => {
  results.push({ prof: cur, id, name, ok: !!ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'} [${cur}] ${id.padEnd(4)} ${name}${detail ? '  → ' + detail : ''}`);
};
const hit = (a, b) => a && b && a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

async function run(prof) {
  cur = prof;
  const mobile = prof !== 'desktop';
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ARGS });
  const ctx = await browser.newContext(PROFILES[prof]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  const requests = [];
  page.on('request', r => { const u = r.url(); if (/^https?:/.test(u) && !u.startsWith(URL0.split('?')[0].replace(/[^/]*$/, ''))) requests.push(u); });
  // 低画质 + 静音，加快软件渲染；只在第一次写入，之后的重置 / 保存不受影响
  await page.addInitScript(() => { try { if (!localStorage.getItem('bussim.settings.v1')) localStorage.setItem('bussim.settings.v1', JSON.stringify({ quality: 'low', resolution: 0.5, shadows: false, reflections: 'off', clouds: false, volMaster: 0, rev: 11 })); } catch (e) { /* ignore */ } });
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${prof}_${name}.jpg`), type: 'jpeg', quality: 74 }).catch(() => {});
  const G = (fn, arg) => page.evaluate(fn, arg);
  const box = (sel) => page.locator(sel).first().boundingBox().catch(() => null);
  // E2E_ONLY=explore,metro：只跑指定的步骤（menu | bus | zoom | explore | metro）。内存小的机器（2 GB）上三个模式连着跑会把渲染进程撑爆，分开跑即可。
  const TAG = { '首页': 'menu', '竖屏菜单': 'menu', '出车准备': 'menu', '设置': 'menu', '模拟乘坐 / 驾驶地铁设置页': 'menu', '公交驾驶': 'bus', '页面放大': 'zoom', '城市漫游': 'explore', '地铁驾驶': 'metro' };
  const step = async (name, fn) => { if (ONLY.length && !ONLY.includes(TAG[name])) return; try { await fn(); } catch (e) { check('ERR', `步骤“${name}”抛出异常`, false, String(e.message).split('\n')[0]); } };
  const tap = async (sel) => { if (mobile) await page.locator(sel).first().tap(); else await page.locator(sel).first().click(); };
  // 双指捏合（CDP 触摸事件）：以 (cx, cy) 为中心，两指间距从 d0 变到 d1
  const pinch = async (cx, cy, d0, d1) => {
    const cdp = await ctx.newCDPSession(page);
    const pts = (d) => [{ x: cx - d / 2, y: cy, id: 0 }, { x: cx + d / 2, y: cy, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(d0) });
    for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(d0 + (d1 - d0) * i / 6) }); await sleep(30); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  };

  const t0 = Date.now();
  await page.goto(URL0 + (URL0.includes('?') ? '&' : '?') + 'debug');
  // 首先展示加载页，城市与车库都就绪才开放菜单。
  await page.waitForSelector('.mm-home', { timeout: 240000 });
  const tMenu = Date.now() - t0;
  await page.waitForFunction(() => !!(window.__bussim?.city && document.querySelector('.mm-quick') && !document.querySelector('#loading')), null, { timeout: 240000 });
  const bootT = await page.evaluate(() => (window.__bussim && window.__bussim.bootT) || null);
  console.log(`[${prof}] 主菜单画出：${bootT ? bootT.menuPaint : '?'} ms（页面内计时）；测试脚本看到菜单：${tMenu} ms；城市生成完：${bootT ? bootT.cityEnd : Date.now() - t0} ms`);
  if ((!ONLY.length || ONLY.includes('menu')) && bootT) {
    check('U01', '首屏加载页先于城市生成', bootT.splashPaint <= bootT.cityStart && bootT.splashPaint < bootT.cityEnd,
      '加载页 ' + bootT.splashPaint + ' ms，城市完成 ' + bootT.cityEnd + ' ms');
    check('U01', '完成城市和车库首帧后展示完整主菜单',
      bootT.cityEnd <= bootT.menu && bootT.garagePaint <= bootT.menuPaint &&
      await G(() => !document.getElementById('app').inert && !!document.querySelector('.mm-quick')));
  }
  await sleep(800);

  // =============================================================== 菜单
  await step('首页', async () => {
    await shot('01_home');
    check('U18', '不访问外网（字体随包发布）', requests.length === 0, requests.slice(0, 3).join(' '));
    const fonts = await G(async () => { await document.fonts.ready; return { inter: document.fonts.check('16px "Inter Variable"'), raj: document.fonts.check('700 16px "Rajdhani"'), vp: document.querySelector('meta[name=viewport]').content }; });
    check('U18', '内置字体可用；viewport 不再禁止缩放', fonts.inter && fonts.raj && !/user-scalable\s*=\s*no|maximum-scale/.test(fonts.vp), JSON.stringify(fonts));
    const hint = await G(() => getComputedStyle(document.getElementById('rotate-hint')).display);
    check('D13', '主菜单不显示“请横屏”遮罩', hint === 'none', `display=${hint}`);
  });
  if (prof === 'portrait') {
    await step('竖屏菜单', async () => {
      await page.locator('.mm-item').nth(0).tap(); await sleep(900); await shot('02_dispatch');
      const go = await box('.sh-foot .gbtn.primary');
      const reach = await G(() => { const sc = document.querySelector('.screen.mm-disp'); const hd = document.querySelector('.dp-head').getBoundingClientRect(); sc.scrollTop = 1e6; const ft = document.querySelector('.sh-foot .gbtn.primary').getBoundingClientRect(); const r = { headTop: Math.round(hd.top), footBottom: Math.round(ft.bottom), vh: innerHeight }; sc.scrollTop = 0; return r; });
      check('D13', '竖屏下出车准备页可用（返回按钮在屏幕内，能滚动到发车按钮）', !!go && reach.headTop >= 0 && reach.footBottom <= reach.vh + 1, `页头 y=${reach.headTop}，滚到底后发车按钮底边 ${reach.footBottom} / ${reach.vh}`);
      await page.locator('.dp-head .gbtn').first().tap(); await sleep(400);
      await page.locator('.mm-item').nth(4).tap(); await sleep(500); await shot('03_settings');
      check('D13', '竖屏下设置页可用', await G(() => { const b = document.querySelector('.set-box').getBoundingClientRect(); return b.width <= innerWidth + 1 && document.querySelectorAll('.set-row').length > 3; }));
      await page.locator('.set-head .gbtn.primary').tap(); await sleep(300);
      await G(() => { const b = window.__bussim; b.ui.closeMenu(); return b.start({ lineId: b.city.lines[0].id, busType: 'b12', difficulty: 'normal', weather: 'clear', timeMode: 'fixed', timeOfDay: 8 }); });
      await page.waitForFunction(() => !!(window.__bussim.game && document.querySelector('#hud')), null, { timeout: 180000 });
      await sleep(500);
      const d = await G(() => getComputedStyle(document.getElementById('rotate-hint')).display);
      check('D13', '进入驾驶后竖屏才提示横屏', d === 'flex', `display=${d}`);
      await shot('04_drive_rotate');
    });
    check('ERR', '控制台没有报错', errors.length === 0, errors.slice(0, 3).join(' | '));
    await browser.close();
    return;
  }

  await step('出车准备', async () => {
    await tap('.mm-item >> nth=0'); await sleep(1200);
    await shot('02_dispatch');
    const info = await G(() => {
      const l = document.querySelector('.dp-list').getBoundingClientRect(), b = document.querySelector('.sh-body').getBoundingClientRect();
      const rows = [...document.querySelectorAll('.ln-row')].filter(r => { const a = r.getBoundingClientRect(); return a.top >= l.top - 1 && a.bottom <= l.bottom + 1; }).length;
      const vis = (el) => { const a = el.getBoundingClientRect(); return a.top >= b.top - 1 && a.bottom <= b.bottom + 1; };
      const segs = [...document.querySelectorAll('.sh-row')].filter(r => getComputedStyle(r).display !== 'none');
      const go = document.querySelector('.sh-foot .gbtn.primary').getBoundingClientRect();
      const stats = [...document.querySelectorAll('.dp-stats div')].map(d => { const n = d.querySelector('b').getBoundingClientRect(), t = d.querySelector('span').getBoundingClientRect(); return !(n.left < t.right && n.right > t.left && n.top < t.bottom && n.bottom > t.top); });
      const dirs = [...document.querySelectorAll('.dp-dir-btn, .sh-row.r-dir')].filter(e => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0);
      return { rows, segVisible: segs.filter(vis).length, segTotal: segs.length, goVisible: go.bottom <= innerHeight && go.right <= innerWidth, statsOk: stats.every(Boolean), dirPlaces: new Set(dirs.map(e => e.className.split(' ')[0])).size, overflowX: document.documentElement.scrollWidth > innerWidth + 1 };
    });
    check('D09', '线路列表至少露出 6 行', info.rows >= 6, `${info.rows} 行`);
    check('D09', '统计数字和标签不重叠；页面不横向溢出', info.statsOk && !info.overflowX);
    check('D09', '出车单：发车按钮在屏内，难度 / 时段 / 天气不用滚动就能看到', info.goVisible && info.segVisible >= 3, `${info.segVisible}/${info.segTotal} 组选项可见`);
    check('U03', '行驶方向在同一屏只出现一处', info.dirPlaces === 1);
    // U03：出车单直接读写设置
    const d0 = await G(() => window.__bussim.settings.difficulty);
    await tap('.sh-row:not(.r-dir) .sh-seg button >> text=困难'); await sleep(250);
    const st = await G(() => ({ live: window.__bussim.settings.difficulty, saved: JSON.parse(localStorage.getItem('bussim.settings.v1')).difficulty }));
    check('U03', '出车单上改难度 = 改设置，立即保存', st.live === 'hard' && st.saved === 'hard', `${d0} → ${st.live}`);
    await tap('.sh-row:not(.r-dir) .sh-seg button >> text=普通'); await sleep(200);
    // U04：车型记忆
    await tap('.sh-arrow >> nth=1'); await sleep(300);
    const picked = await G(() => window.__bussim.ui.cfg.busType);
    await tap('.dp-head .gbtn'); await sleep(500);
    await tap('.mm-item >> nth=0'); await sleep(900);
    const again = await G(() => ({ cfg: window.__bussim.ui.cfg.busType, saved: window.__bussim.settings.busByLine }));
    check('U04', '回主菜单再进来，这条线上次选的车型还在', again.cfg === picked && Object.values(again.saved).includes(picked), `${picked}`);
    await tap('.dp-head .gbtn'); await sleep(400);
  });

  await step('设置', async () => {
    await tap('.mm-item >> nth=4'); await sleep(500);
    await tap('.set-tabs button >> nth=2'); await sleep(300);      // 世界
    await G(() => { const e = [...document.querySelectorAll('.set-row')].find(r => r.querySelector('.set-label b').textContent === '时刻').querySelector('input'); e.value = 9.5; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); });
    await shot('03_set_world');
    await tap('.set-tabs button >> nth=3'); await sleep(300);      // 操控
    const ctl = await G(() => ({ modes: [...[...document.querySelectorAll('.set-row')].find(r => r.querySelector('.set-label b').textContent === '控制方式').querySelectorAll('button')].map(b => b.textContent), help: document.querySelector('.set-keys').textContent, binds: document.querySelectorAll('.set-binds .bind-key').length, bindTitles: [...document.querySelectorAll('.set-binds h4')].map(e => e.firstChild.textContent).join('/') }));
    check('D01', '控制方式有“自动 / 键盘 / 触屏”三项', ctl.modes.join('/') === '自动/键盘/触屏', ctl.modes.join('/'));
    // 修复轮 3（U15）：键盘那一份现在是可以改的键位表（.set-binds），触屏和手柄仍是文字说明
    check('D04', '设置里键盘（键位表）、触屏、手柄三份操作说明都有', ctl.binds >= 30 && /方向盘/.test(ctl.help) && /RT/.test(ctl.help), `键位 ${ctl.binds} 个`);
    check('S33', '键位表分公共键位和三个模式', ctl.bindTitles === '公共键位/公交驾驶/城市漫游/地铁驾驶', ctl.bindTitles);
    if (!mobile) {
      await page.click('.bind-key[data-bind="shared:camera"]'); await page.keyboard.press('KeyY'); await sleep(150);
      const kb1 = await G(() => ({ t: document.querySelector('.bind-key[data-bind="shared:camera"]').textContent, n: Object.keys(window.__bussim.settings.keyBinds).length }));
      await page.click('.bind-key[data-bind="bus:frontDoor"]'); await page.keyboard.press('KeyW'); await sleep(150);
      const kb2 = await G(() => document.querySelector('.bind-key[data-bind="bus:frontDoor"]').textContent);
      await G(() => document.querySelector('.bind-foot .gbtn').click()); await sleep(150);
      const kb3 = await G(() => ({ t: document.querySelector('.bind-key[data-bind="shared:camera"]').textContent, n: Object.keys(window.__bussim.settings.keyBinds).length }));
      check('U15', '改键：视角改成 Y；W 不能占用；恢复默认后回到 C', kb1.t === 'Y' && kb1.n === 1 && kb2 === 'O' && kb3.t === 'C' && kb3.n === 0, JSON.stringify([kb1, kb2, kb3]));
    }
    await shot('03_set_ctl');
    await tap('.set-head .gbtn.primary'); await sleep(300);
    await tap('.mm-item >> nth=0'); await sleep(900);
    const custom = await G(() => [...document.querySelectorAll('.sh-seg.grid3 button')].map(b => b.textContent + (b.classList.contains('on') ? '*' : '')));
    check('U08', '设置里调到 9:30 后，出车单多出一格“自定义 09:30”并选中', custom.some(t => t.includes('自定义') && t.includes('09:30') && t.endsWith('*')), custom.join(' '));
    await tap('.dp-head .gbtn'); await sleep(400);
    // U05 恢复默认（要点两次）
    await tap('.mm-item >> nth=4'); await sleep(400);
    await tap('.set-tabs button >> nth=4'); await sleep(300);
    await tap('.set-ctl .gbtn'); await sleep(200);
    const mid = await G(() => window.__bussim.settings.timeOfDay);
    await tap('.set-ctl .gbtn'); await sleep(400);
    const after = await G(() => ({ tod: window.__bussim.settings.timeOfDay, q: window.__bussim.settings.quality, bbl: Object.keys(window.__bussim.settings.busByLine).length }));
    check('U05', '“恢复默认设置”点第一次不生效，第二次才恢复', mid === 9.5 && after.tod === 8 && after.q === 'auto' && after.bbl === 0, JSON.stringify(after));
    await shot('03_set_other');
    // 测试用的低画质设回去
    await G(() => { const s = window.__bussim.settings; Object.assign(s, { quality: 'low', resolution: 0.5, shadows: false, reflections: 'off', clouds: false, volMaster: 0 }); for (const k of ['quality', 'resolution', 'shadows']) window.__bussim.ui.cb.onSettingsChanged(k, s[k], s); localStorage.setItem('bussim.settings.v1', JSON.stringify(s)); });
    await tap('.set-head .gbtn.primary'); await sleep(300);
  });

  await step('模拟乘坐 / 驾驶地铁设置页', async () => {
    await tap('.mm-item >> nth=2'); await sleep(1000); await shot('04_ride_setup');
    const c = await G(() => { const b = document.querySelector('.ride-setup .seg .btn.on'); const s = getComputedStyle(b); return { fg: s.color, bg: s.backgroundColor }; });
    const contrast=(a,b)=>{
      const luminance=v=>v.match(/[0-9]+/g).slice(0,3).reduce((s,c,i)=>{
        const t=c/255;return s+[.2126,.7152,.0722][i]*(t<=.04045?t/12.92:((t+.055)/1.055)**2.4);
      },0);
      const [x,y]=[luminance(a),luminance(b)].sort((a,b)=>a-b);
      return (y+.05)/(x+.05);
    };
    check('B02', '选中按钮文字对比度至少 4.5', contrast(c.bg,c.fg)>=4.5, `${c.fg} on ${c.bg}`);
    await tap('.ride-setup-head .gbtn'); await sleep(400);
    await tap('.mm-item >> nth=1'); await sleep(1000); await shot('05_metro_setup');
    const m = await G(() => { const go = document.querySelector('.ride-setup-actions .gbtn.primary').getBoundingClientRect(), o = document.querySelector('.ride-setup-opts'); const a = document.querySelector('.ride-setup-map').getBoundingClientRect(), act = document.querySelector('.ride-setup-actions').getBoundingClientRect();
      return { goVisible: go.top >= 0 && go.bottom <= innerHeight && go.right <= innerWidth, scroll: o.scrollHeight > o.clientHeight + 8, tip: !!o.querySelector('.scroll-more.on'), mapOverAct: a.bottom > act.top + 1 && a.top < act.bottom - 1 && a.right > act.left && a.left < act.right, desc: [...document.querySelectorAll('.ride-setup .opt-group')].find(g=>g.querySelector('h3')?.textContent==='时段').querySelector('.seg-desc').textContent }; });
    check('D10', '“开始驾驶”不用滚动就能点到；线路图不压按钮', m.goVisible && !m.mapOverAct);
    check('D10', '选项区没显示完时有“下面还有”的提示', !m.scroll || m.tip, `需要滚动=${m.scroll} 提示=${m.tip}`);
    check('B03', '设置页写的早高峰间隔是 3.5 分钟', /约 3\.5 分钟一班/.test(m.desc), m.desc.slice(0, 20));
    await tap('.ride-setup-head .gbtn'); await sleep(400);
  });

  // =============================================================== 公交驾驶
  await step('公交驾驶', async () => {
    await G(() => { const b = window.__bussim; b.ui.closeMenu(); return b.start({ lineId: b.city.lines[0].id, rev: false, busType: 'b18', difficulty: 'normal', weather: 'clear', timeMode: 'fixed', timeOfDay: 8 }); });
    await page.waitForFunction(() => !!(window.__bussim.game && document.querySelector('#hud')), null, { timeout: 180000 });
    await G(() => {
      const g = window.__bussim.game;
      window.__sim = (n, keys = [], dt = 1 / 30) => { g.input.keys.clear(); keys.forEach(k => g.input.keys.add(k)); for (let i = 0; i < n; i++) g.update(dt); g.input.keys.clear(); return +g.phys.speed.toFixed(3); };
      window.__hud = () => window.__sim(10);        // HUD 每 0.25 秒（模拟时间）刷新一次，步进 10 帧保证刷新过
      window.__hud();
    });
    await sleep(1500);
    await shot('06_hud');
    const hud = await G(() => { const b = window.__bussim, r = b.ui.r, g = b.game; const disp = (e) => getComputedStyle(e).display;
      return { body: document.body.className, lamps: r.doorLamps.children.length, tdoor1: r.tdoor1.textContent, bat: r.bat.textContent, soc: g.energy.soc, chip: disp(r.batchip), ontime: disp(r.ontime), keyhelp: disp(r.keyhelp), gears: b.ui.tb.gears.length, gaugeMax: b.ui._gaugeMax, maxKw: b.ui._maxKw, fpsText: r.fps.textContent, dbg: typeof window.__bussim }; });
    check('D01', mobile ? '手机：自动判定为触屏界面' : '电脑：自动判定为键盘界面', hud.body.includes('touch-on') === mobile && hud.body.includes('in-drive'), hud.body);
    check('S31', '18 米三门车：三盏车门指示灯，触屏后门键写“中后门”', hud.lamps === 3 && hud.tdoor1 === '中后门', `${hud.lamps} 盏 / ${hud.tdoor1}`);
    check('S25', '出车电量按时段（08:00 约 89%）', Math.abs(hud.soc - 0.885) < 0.01 && hud.bat === '89%', hud.bat);
    check('U13', '量程和功率条按车型（18 米车：100 km/h、360 kW）', hud.gaugeMax === 100 && hud.maxKw === 360, `${hud.gaugeMax} / ${hud.maxKw}`);
    if (mobile) check('D03', '手机顶栏有电量和准点 / 晚点', hud.chip !== 'none' && hud.ontime !== 'none', `电量 ${hud.chip}，准点 ${hud.ontime}`);
    else check('U11', '电脑有按键说明面板，F1 展开 / 收起', hud.keyhelp !== 'none');

    // Ordinary difficulty keeps the traffic/scoring/pedal settings; prepare the cab instead of assuming a hot vehicle.
    if(mobile){if(!await G(()=>document.querySelector('[data-r=cabPanel]').open))await tap('[data-r=cabPanel] summary');
      await tap('[data-r=cabPower]');await tap('[data-r=cabStart]');}
    else {await page.keyboard.press('KeyV');await page.keyboard.press('KeyI');}
    await G(()=>window.__sim(65));
    if(mobile)await tap('.gear-sel [data-p=D]');else await page.keyboard.press('KeyN');
    check('START','车辆手动启动后挂 D 挡',await G(()=>{const g=window.__bussim.game;return g.driverPower.ready&&g.input.state.gear==='D';}));
    // ---- B01：行驶中挂倒挡
    const v1 = await G(() => { const g = window.__bussim.game; if (g.input.state.handbrake) g.input.trigger('handbrake', false); return window.__sim(150, ['KeyW']); });
    if (mobile) await tap('.gear-sel [data-p=R]'); else await page.keyboard.press('KeyR');
    await sleep(150);
    const b1 = await G(() => { const g = window.__bussim.game; return { gear: g.input.state.gear, toast: [...document.querySelectorAll('#hud .toast')].map(t => t.textContent).join('|'), v: window.__sim(30, ['KeyW']) }; });
    check('B01', `${v1} m/s 时${mobile ? '点 R' : '按 R'}：挡位仍是 D，提示“停稳后再挂倒挡”，车继续向前`, v1 > 2 && b1.gear === 'D' && b1.toast.includes('停稳') && b1.v > v1 - 0.5, `gear=${b1.gear} v=${b1.v}`);
    await shot('06b_gear_denied');
    // ---- B08：功率读数
    const kw = await G(() => { const g = window.__bussim.game; for(let n=0;n<15 && g.phys.speed<8.6;n++) window.__sim(10, ['KeyW', 'ShiftLeft']); return { text: window.__bussim.ui.r.kw.textContent, real: Math.round(g.phys.driveForce * g.phys.speed / 1000), v: +g.phys.speed.toFixed(1) }; });
    check('B08', '功率读数 = 牵引力 × 车速（全油门时超过 200 kW）', Math.abs(parseInt(kw.text, 10) - kw.real) <= Math.max(8, kw.real * 0.05) && kw.real > 200, `读数 ${kw.text}，实际 ${kw.real} kW，车速 ${kw.v} m/s`);
    // ---- D05：键盘常用制动
    const brk = await G(() => {
      const g = window.__bussim.game; let peak = 0; g.input.keys.clear(); g.input.keys.add('KeyS');
      for (let i = 0; i < 400 && g.phys.speed > 1; i++) { g.update(1 / 30); peak = Math.max(peak, -g.phys.accel); }
      g.input.keys.clear(); const stopV = window.__sim(60, ['KeyS']);
      return { peak: +peak.toFixed(2), brake: g.input.kbBrake, stopV };
    });
    check('D05', '键盘单按 S 的峰值减速度低于“急刹车”扣分线 3.2 m/s²', brk.peak > 1.5 && brk.peak < 3.2 && brk.stopV === 0, `${brk.peak} m/s²（行程 ${brk.brake}）`);
    // ---- 停稳后可以挂倒挡，倒车限速
    if (mobile) await tap('.gear-sel [data-p=R]'); else await page.keyboard.press('KeyR');
    await sleep(150);
    const rv = await G(() => { const g = window.__bussim.game; const gear = g.input.state.gear; const v = window.__sim(240, ['KeyW', 'ShiftLeft']); const stop = window.__sim(120, ['KeyS', 'ShiftLeft']); return { gear, v, stop, cam: g.rig.mode }; });
    check('B01', '停稳后可以挂 R；倒车限速约 12.6 km/h（下坡时略超）', rv.gear === 'R' && rv.v < -1 && rv.v >= -3.8, `gear=${rv.gear} v=${rv.v} m/s`);
    if (mobile) {
      await tap('.gear-sel [data-p=N]'); await sleep(120);
      const gn = await G(() => window.__bussim.game.input.state.gear);
      await tap('.gear-sel [data-p=D]'); await sleep(120);
      const gd = await G(() => ({ g: window.__bussim.game.input.state.gear, on: document.querySelector('.gear-sel .on').dataset.p }));
      check('D06', '触屏 R / N / D 三个键直接选挡', gn === 'N' && gd.g === 'D' && (await G(() => { window.__hud(); return document.querySelector('.gear-sel .on').dataset.p; })) === 'D', `${gn} → ${gd.g}`);
    } else { await page.keyboard.press('KeyR'); await sleep(120); await G(() => window.__hud()); }

    // ---- D03：车门 / 转向灯状态反馈
    const door = await G(() => { const g = window.__bussim.game, r = window.__bussim.ui.r; window.__sim(40, ['KeyS']); g.input.trigger('frontDoor'); window.__sim(60, ['KeyS']); const on = r.tdoor0.classList.contains('on'), lamp = r.doorLamps.children[0].classList.contains('on'); g.input.trigger('rearDoor'); window.__sim(60, ['KeyS']); const lamps = [...r.doorLamps.children].map(e => e.classList.contains('on') ? 1 : 0).join(''); g.input.trigger('frontDoor'); g.input.trigger('rearDoor'); window.__sim(120, ['KeyS']); return { on, lamp, lamps, closed: [...r.doorLamps.children].every(e => !e.classList.contains('on')) }; });
    check('D03', '开前门：指示灯和触屏车门键都亮；后门键同时开中门和后门', door.on && door.lamp && door.lamps === '111' && door.closed, `三门状态 ${door.lamps}`);
    // 灯的闪烁相位按真实时间走（380 ms 一拍），所以这里隔一会儿采一次样
    const ind = { armed: await G(() => { const g = window.__bussim.game; g.input.trigger('indicatorL'); window.__hud(); return window.__bussim.ui.tb.indL.classList.contains('armed'); }), seenOn: false, seenOff: false };
    for (let i = 0; i < 14; i++) { const on = await G(() => { window.__hud(); return window.__bussim.ui.tb.indL.classList.contains('on'); }); if (on) ind.seenOn = true; else ind.seenOff = true; await sleep(110); }
    ind.off = await G(() => { const g = window.__bussim.game; g.input.trigger('indicatorL'); window.__hud(); return !window.__bussim.ui.tb.indL.classList.contains('armed'); });
    check('D03', '触屏转向灯键跟着灯一起闪', ind.armed && ind.seenOn && ind.seenOff && ind.off, JSON.stringify(ind));

    // ---- U13：英制单位
    const imp = await G(() => { const b = window.__bussim; b.settings.units = 'mph'; window.__hud(); const r = b.ui.r; const o = { unit: r.unit.textContent, dist: r.nsdist.textContent, limit: r.limit.textContent }; b.settings.units = 'kmh'; window.__hud(); return { ...o, back: r.nsdist.textContent }; });
    check('U13', '切到英制：车速、限速、站距一起换（ft / mi）', imp.unit === 'mph' && /ft|mi/.test(imp.dist) && /m$/.test(imp.back), `${imp.dist}（公制 ${imp.back}），限速牌 ${imp.limit}`);

    // ---- U11：F1 / 驾驶位视角
    if (!mobile) {
      await page.keyboard.press('F1'); await sleep(150);
      const o1 = await G(() => window.__bussim.ui.r.keyhelp.className);
      await page.keyboard.press('F1'); await sleep(150);
      const o2 = await G(() => window.__bussim.ui.r.keyhelp.className);
      check('U11', 'F1 展开 / 收起按键说明', o1.includes('open') && o2.includes('collapsed'), `${o1} → ${o2}`);
      const cam = await G(() => { const g = window.__bussim.game; while (g.rig.mode !== 'driver') g.rig.next(); window.__hud(); const a = document.querySelector('.gauge').getBoundingClientRect().height; while (g.rig.mode !== 'follow') g.rig.next(); window.__hud(); const b = document.querySelector('.gauge').getBoundingClientRect().height; return { a, b }; });
      check('U11', '驾驶位视角下 HUD 大表盘收成一条读数', cam.a < 80 && cam.b > 140, `驾驶位 ${cam.a}px，车外 ${cam.b}px`);
      await sleep(600); await shot('07_hud_follow');
      // D07：键盘缩放、倒车影像
      const z0 = await G(() => window.__bussim.game.rig.zoom);
      await page.keyboard.press('Equal'); await page.keyboard.press('Equal'); await sleep(100);
      const z1 = await G(() => window.__bussim.game.rig.zoom);
      await page.keyboard.press('KeyB'); await sleep(150);
      const rc = await G(() => window.__bussim.game.rig.mode);
      await page.keyboard.press('KeyB'); await sleep(150);
      check('D07', '键盘有缩放（+ / −）和倒车影像（B）', z1 !== z0 && rc === 'rear', `zoom ${z0} → ${z1}，B → ${rc}`);
    } else {
      // D07：触屏双指缩放（同时验证游戏画面上浏览器不抢手势）
      await G(() => { const g = window.__bussim.game; while (g.rig.mode !== 'follow') g.rig.next(); window.__hud(); });
      const z0 = await G(() => window.__bussim.game.rig.zoom);
      await pinch(422, 150, 80, 220); await sleep(200);
      const z1 = await G(() => ({ z: window.__bussim.game.rig.zoom, vv: window.visualViewport ? window.visualViewport.scale : 1 }));
      check('D07', '触屏双指捏合缩放视角（页面本身不被放大）', Math.abs(z1.z - z0) > 0.05 && Math.abs(z1.vv - 1) < 0.01, `zoom ${z0.toFixed(2)} → ${z1.z.toFixed(2)}，页面缩放 ${z1.vv}`);
      await sleep(600); await shot('07_hud_follow');
    }

    // ---- U12：大地图
    if (mobile) await tap('#minimap-wrap'); else await page.keyboard.press('KeyM');
    await sleep(500); await G(() => window.__sim(4)); await sleep(1200);
    const mv0 = await G(() => ({ big: window.__bussim.ui.mapBig, ...window.__bussim.ui._mapView, hint: window.__bussim.ui.r.mapHint.textContent }));
    await shot('08_map_route');
    const mb = await box('#minimap');
    if (mobile) { await pinch(mb.x + mb.width / 2, mb.y + mb.height / 2, 60, 200); }
    else { await page.mouse.move(mb.x + mb.width / 2, mb.y + mb.height / 2); for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, -240); await sleep(50); } await page.mouse.down(); await page.mouse.move(mb.x + mb.width / 2 - 120, mb.y + mb.height / 2 + 40, { steps: 4 }); await page.mouse.up(); }
    await sleep(400); await G(() => window.__sim(4)); await sleep(1200);
    const mv1 = await G(() => ({ ...window.__bussim.ui._mapView }));
    await shot('08b_map_zoom');
    check('U12', '大地图默认框住本线路，可缩放、可平移，有操作提示', mv0.big && mv0.mode === 'route' && mv1.mode === 'free' && mv1.scale > mv0.scale * 1.3 && mv0.hint.length > 4, `比例 ${mv0.scale.toFixed(3)} → ${mv1.scale.toFixed(3)}；提示“${mv0.hint}”`);
    if (mobile) {
      const w = await box('.touch.wheel'), p = await box('.touch.pedals'), mm = await box('#minimap-wrap');
      check('U12', '手机上大地图不盖住方向盘和踏板', !hit(w, mm) && !hit(p, mm));
      await tap('.map-tools [data-m=close]'); await sleep(300);
      check('U12', '“关闭”按钮关地图', !(await G(() => window.__bussim.ui.mapBig)));
    } else {
      await page.keyboard.press('Escape'); await sleep(300);
      const s = await G(() => ({ big: window.__bussim.ui.mapBig, paused: window.__bussim.game.paused }));
      check('U12', 'Esc 先关地图，不暂停', !s.big && !s.paused);
    }

    // ---- 暂停：U10 / U16 / D04
    if (mobile) await tap('#hud [data-a=pause]'); else await page.keyboard.press('Escape');
    await sleep(1500);
    await shot('09_pause');
    const ps = await G(() => { const b = window.__bussim; const help = document.querySelector('.pause-help'); const q = document.querySelector('.btn.danger-ghost'), r = document.querySelector('.pause-screen .btn.primary'); const c = (e) => getComputedStyle(e).backgroundColor;
      const rr = r.getBoundingClientRect(), top = document.elementFromPoint(rr.left + rr.width / 2, rr.top + rr.height / 2);
      return { paused: b.game.paused, audio: b.audio.paused, help: help ? help.textContent.slice(0, 40) : null, quitBg: c(q), resumeBg: c(r), onTop: !!top && !!top.closest('.pause-screen'), fits: document.querySelector('.pause-screen').scrollHeight <= innerHeight + 2 }; });
    check('U16', '暂停时音频一起挂起', ps.paused && ps.audio === true);
    check('D04', mobile ? '手机暂停页有触屏操作说明' : '电脑暂停页有键位说明', !!ps.help && (mobile ? /方向盘/.test(ps.help) : /油门/.test(ps.help)), ps.help || '无');
    check('U10', '“结束运营”不再和“继续”同为实心强调色；暂停页一屏放得下', ps.quitBg !== ps.resumeBg && ps.fits && ps.onTop, `结束 ${ps.quitBg}，继续 ${ps.resumeBg}`);
    await tap('.btn.danger-ghost'); await sleep(1200);
    const armed = await G(() => ({ ended: window.__bussim.game.ended, text: document.querySelector('.btn.danger-ghost').textContent, result: !!document.querySelector('.result') }));
    await shot('09b_pause_confirm');
    check('U10', '点一次“结束运营”只是要求确认', !armed.ended && !armed.result && armed.text.includes('再点一次'), armed.text);
    await tap('.pause-screen .btn.primary'); await sleep(400);
    const rs = await G(() => ({ paused: window.__bussim.game.paused, audio: window.__bussim.audio.paused, layer: !!document.querySelector('.pause-screen') }));
    check('U16', '继续后音频恢复', !rs.paused && rs.audio === false && !rs.layer);

    // ---- S28：每一趟都重建时刻表（环线第二圈、折返后的回程）
    // ---- B09：帧率读数用没有钳制过的帧间隔
    const fps = await G(() => { const g = window.__bussim.game, orig = g.clock.getDelta; g.clock.getDelta = () => 0.2; g.fpsAcc = 0; g.fpsN = 0; for (let i = 0; i < 4; i++) g.frame(); g.clock.getDelta = orig; g.clock.getDelta(); return g.fps; });
    check('B09', '每帧 0.2 秒时帧率读数是 5（以前最低只会显示 10）', Math.abs(fps - 5) < 0.6, `${fps.toFixed(1)} fps`);
    const sch = await G(() => { const g = window.__bussim.game, keep = [g.schedule, g.scheduleLoopEnd]; g.buildSchedule(0, 0); const a = g.schedule.slice(0, 3).map(Math.round); g.buildSchedule(1000, 0); const b = g.schedule.slice(0, 3).map(Math.round); [g.schedule, g.scheduleLoopEnd] = keep; return { a, b, src: /buildSchedule\(/.test(String(g.turnAround)) }; });
    check('S28', '折返 / 第二圈时按新的发车时刻重建时刻表', sch.src && sch.b.every((v, i) => v === sch.a[i] + 1000), `${sch.a} → ${sch.b}`);

    // ---- S25：低电量限功率、耗尽抛锚
    const low = await G(() => { const g = window.__bussim.game, E = g.energy; window.__sim(60, ['KeyS']); E.used = (E.soc0 - 0.05) * E.cap; window.__hud(); const r = window.__bussim.ui.r; return { level: E.level, scale: E.powerScale, lbl: r.batlbl.textContent, chip: r.batchip.className, toast: [...document.querySelectorAll('#hud .toast')].map(t => t.textContent).join('|') }; });
    check('S25', '电量 5%：限功率，HUD 标出“电量低”和剩余里程', low.level === 'limp' && low.scale === 0.35 && /低/.test(low.lbl) && low.chip.includes('low'), `${low.lbl}`);
    await sleep(500); await shot('10_low_battery');
    const dead = await G(() => { const g = window.__bussim.game, E = g.energy; E.used = E.soc0 * E.cap + 1; const v = window.__sim(90, ['KeyW', 'ShiftLeft']); return { v, level: E.level, stranded: g._stranded }; });
    check('S25', '电量耗尽：踩油门不走（以前照常加速）', dead.level === 'empty' && Math.abs(dead.v) < 0.05 && dead.stranded === true, `v=${dead.v}`);
    await page.waitForFunction(() => document.querySelector('.result'), null, { timeout: 15000 });
    await sleep(1200);
    const res = await G(() => [...document.querySelectorAll('.result tr')].map(r => r.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
    check('S25', '停下后按抛锚结算，结算页有能耗和电量', /抛锚/.test(res) && /能耗/.test(res), res.slice(-60));
    await shot('11_result');
    await G(() => window.__bussim.quitToMenu(true)); await sleep(800);
  });

  // =============================================================== U18：放大
  if (mobile) await step('页面放大', async () => {
    const cdp = await ctx.newCDPSession(page);
    await pinch(600, 150, 70, 210); await sleep(400);
    const z1 = await G(() => window.visualViewport.scale);
    check('U18', '菜单页可以双指放大', z1 > 1.2, `页面缩放 ${z1.toFixed(2)}`);
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 }); await sleep(300);
    await G(() => { const b = window.__bussim; b.ui.closeMenu(); return b.start({ lineId: b.city.lines[0].id, busType: 'b8', difficulty: 'normal', weather: 'clear', timeMode: 'fixed', timeOfDay: 8 }); });
    await page.waitForFunction(() => !!(window.__bussim.game && document.querySelector('#hud')), null, { timeout: 180000 });
    await sleep(500);
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.6 }); await sleep(900);
    const z = await G(() => ({ scale: window.visualViewport.scale, paused: window.__bussim.game.paused, note: document.querySelector('.pause-note')?.textContent || '' }));
    check('U18', '驾驶中页面被放大：自动暂停并提示先缩回去', z.scale > 1.3 && z.paused && /放大/.test(z.note), `缩放 ${z.scale.toFixed(2)}，“${z.note}”`);
    await shot('17_zoom_guard');
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 }); await sleep(300);
    const one = await G(() => { const g = window.__bussim.game; return { lamps: window.__bussim.ui.r.doorLamps.children.length, kind: g.energy.kind }; });
    await cdp.detach();
    await G(() => window.__bussim.quitToMenu(true)); await sleep(800);
  });

  // =============================================================== 城市漫游
  await step('城市漫游', async () => {
    await G(() => { const b = window.__bussim; b.ui.closeMenu(); b.startExplore(); });
    await page.waitForFunction(() => !!(window.__bussim.explore && document.querySelector('.xp-ui')), null, { timeout: 240000 });
    await sleep(3500);
    await shot('12_explore');
    const x = await G(() => { const e = window.__bussim.explore; const vis = getComputedStyle(e.hud.el).display; return { touch: e.touch, vis, prompts: [...document.querySelectorAll('.xp-pr')].map(p => p.textContent), acts: [...document.querySelectorAll('.xp-actions button')].map(b => b.textContent), right: document.querySelector('.xp-right').textContent.replace(/\s+/g, ' ').slice(0, 120), maxTrains: e.metroOps && e.metroOps.maxTrains }; });
    check('D01', '漫游用同一套触屏判定', x.touch === mobile && x.vis !== 'none', `touch=${x.touch}`);
    check('S15', '漫游里的地铁列车上限与设置页一致', x.maxTrains === METRO_MAX_TRAINS, String(x.maxTrains));
    if (mobile) {
      const a = await box('.xp-actions'), r = await box('.xp-right');
      check('D11', '右下操作按钮不压候车面板；“召唤”只出现一处', (!r || !hit(a, r)) && !x.prompts.some(p => p.includes('召唤')) && x.acts.filter(t => t.includes('召唤')).length === 1, `按钮 ${x.acts.join('/')}，文字条 ${x.prompts.join('/') || '无'}`);
      if (x.right) check('D11', '触屏的候车面板不再写“按数字键”', !/数字键/.test(x.right), x.right.slice(0, 50));
    }
    await G(() => window.__bussim.explore.togglePause(true)); await sleep(1500);
    await shot('13_explore_pause');
    const p = await G(() => { const b = window.__bussim; const btn = document.querySelector('.xp-pause .btn.primary'); const s = getComputedStyle(btn); return { audio: b.audio.paused, bg: s.backgroundColor, labels: [...document.querySelectorAll('.xp-pause .btn')].map(e => e.textContent) }; });
    check('U16', '漫游暂停时音频挂起', p.audio === true);
    check('U07', '漫游暂停页用和公交 / 地铁同一套按钮样式', p.bg === 'rgb(255, 178, 36)' && p.labels.includes('全屏'), p.labels.join(' / '));
    await G(() => window.__bussim.explore.action('help', { source: 'hud' })); await sleep(800);
    await tap('.xp-help'); await sleep(300);
    check('D04', '漫游的操作说明点一下能关', await G(() => document.querySelector('.xp-help').hidden));
    await G(() => window.__bussim.explore.togglePause(false)); await sleep(300);
    await G(() => window.__bussim.explore.togglePhone()); await sleep(2500);
    await shot('14_phone');
    const ph = await G(() => { const m = document.querySelector('.tp-mapwrap').getBoundingClientRect(); return { h: Math.round(m.height), hint: document.querySelector('.tp-map-hint').textContent }; });
    check('D11', '“城市通”地图够高，提示语按设备写', ph.h >= 180 && (mobile ? /双指/.test(ph.hint) : /滚轮/.test(ph.hint)), `${ph.h}px，“${ph.hint}”`);
    await G(() => window.__bussim.explore.togglePhone()); await sleep(300);
    await G(() => window.__bussim.quitToMenu(true)); await sleep(800);
  });

  // =============================================================== 地铁驾驶
  await step('地铁驾驶', async () => {
    await G(() => { const b = window.__bussim; b.ui.closeMenu(); b.startMetro({ lineId: 1, dir: 1, period: 'peak', mode: 'CM', assist: true, stopAssist: true, vigilance: true, weather: 'clear' }); });
    await page.waitForFunction(() => !!(window.__bussim.metro && document.querySelector('.md-hud')), null, { timeout: 240000 });
    await sleep(4000);
    await shot('15_metro');
    const m = await G(() => { const g = window.__bussim.metro; return { trains: g.ops.trains.length, cap: g.ops.maxTrains, touch: g.hud.o.touch, hw: Math.round(g.ops.headway(1)) }; });
    check('B03', '早高峰在线列车满足七条线需求，1 号线有效间隔 210 秒', m.cap === METRO_MAX_TRAINS && m.trains >= trainsNeeded(METRO_CYCLE_S, 8) - 5 && m.hw === 210, `${m.trains} 列，间隔 ${m.hw} s`);
    if (mobile) {
      const dmi = await box('.md-dmi'), grid = await box('.md-touch'), info = await box('.md-info'), chk = await box('.md-check'), st = await box('.md-station'), sl = await box('.md-tslider'), stp = await box('.md-tstep');
      const pairs = [['DMI', dmi, '按钮', grid], ['DMI', dmi, '出车检查', chk], ['线路信息', info, '出车检查', chk], ['站停信息', st, '按钮', grid], ['DMI', dmi, '加减级', stp], ['出车检查', chk, '滑杆', sl], ['站停信息', st, 'DMI', dmi]];
      const bad = pairs.filter(([, a, , b]) => hit(a, b)).map(([n1, , n2]) => `${n1}×${n2}`);
      check('D12', '手机上地铁 HUD 各面板互不遮挡', bad.length === 0 && dmi && dmi.width >= 170, bad.join('，') || `DMI ${Math.round(dmi.width)}×${Math.round(dmi.height)}`);
      const n = await G(() => ({ shown: [...document.querySelectorAll('.md-touch .md-tbtn')].filter(b => b.offsetParent).length, kbd: document.querySelector('.md-check').textContent }));
      check('D12', '出车检查用屏幕按钮的名字，不写键盘键位', /方向/.test(n.kbd) && !/[（(]\s*M\s/.test(n.kbd), n.kbd.replace(/\s+/g, ' ').slice(0, 60));
    }
    await G(() => window.__bussim.metro.togglePause(true)); await sleep(1500);
    await shot('16_metro_pause');
    const p = await G(() => { const r = document.querySelector('.pause-screen .btn.primary').getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { onTop: !!top && !!top.closest('.pause-screen'), audio: window.__bussim.audio.paused, help: document.querySelector('.pause-help').textContent.slice(0, 30), labels: [...document.querySelectorAll('.pause-screen .btn')].map(b => b.textContent.trim()) }; });
    check('U07', '地铁暂停页盖在 HUD 上面，按钮点得到', p.onTop, p.labels.join(' / '));
    check('D04', '地铁暂停页显示地铁自己的操作说明', mobile ? /主控手柄/.test(p.help) : /牵引/.test(p.help), p.help);
    check('U16', '地铁暂停时音频挂起', p.audio === true);
    await tap('.pause-screen .btn.primary'); await sleep(500);
    const r = await G(() => ({ paused: window.__bussim.metro.paused, audio: window.__bussim.audio.paused }));
    check('U16', '点“继续驾驶”真的恢复（以前地铁没有 setPaused）', !r.paused && r.audio === false);
    await G(() => window.__bussim.quitToMenu(true)); await sleep(500);
  });

  check('ERR', '全程控制台没有报错', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
}

// S36：不带 ?debug 打开时不应挂调试句柄
async function runNoDebug() {
  cur = 'nodebug';
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ARGS });
  const page = await (await browser.newContext(PROFILES.desktop)).newPage();
  await page.goto(URL0);
  await page.waitForSelector('.mm-home', { timeout: 240000 });
  check('S36', '正常打开（不带 ?debug）时没有 window.__bussim', await page.evaluate(() => typeof window.__bussim === 'undefined'));
  await browser.close();
}

// 第 2 轮收尾：退出一局后，这一局的对象要能被回收。以前有两处把整局留在内存里：
//   ① Announcer 往全局的 speechSynthesis 上挂 voiceschanged 监听不摘；② UI 留着 HUD 元素，元素上的监听抓着 Input，Input.canShift 又抓着 Game。
// 每局约 250–300 MB，连开三四局渲染进程就崩（本测试早先“连跑三个模式必崩”就是这个原因）。
// 做法：进模式 → 给 Game 建 WeakRef → 退回菜单 → 等提示条的定时器走完 → 强制 GC → WeakRef 应当已失效。
async function runLeak() {
  cur = 'leak';
  const START = {
    bus: [() => { const b = window.__bussim; b.ui.closeMenu(); return b.start({ lineId: b.city.lines[0].id, busType: 'b12', difficulty: 'normal', weather: 'clear', timeMode: 'fixed', timeOfDay: 8 }); }, () => !!(window.__bussim.game && document.querySelector('#hud')), '公交驾驶'],
    metro: [() => { const b = window.__bussim; b.ui.closeMenu(); b.startMetro({ lineId: 1, dir: 1, period: 'peak', mode: 'CM', assist: true, stopAssist: true, vigilance: true, weather: 'clear' }); }, () => !!(window.__bussim.metro && document.querySelector('.md-hud')), '地铁驾驶'],
    explore: [() => { const b = window.__bussim; b.ui.closeMenu(); b.startExplore(); }, () => !!(window.__bussim.explore && document.querySelector('.xp-ui')), '城市漫游'],
  };
  for (const mode of ONLY.length ? ONLY.filter(m => START[m]) : ['bus', 'metro', 'explore']) {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: [...ARGS, '--enable-precise-memory-info'] });
    try {
      const ctx = await browser.newContext({ viewport: { width: 1024, height: 576 } });
      const page = await ctx.newPage();
      await page.goto(URL0 + (URL0.includes('?') ? '&' : '?') + 'debug');
      await page.waitForFunction(() => !!(window.__bussim && window.__bussim.city && document.querySelector('.mm-home')), null, { timeout: 240000 });
      const cdp = await ctx.newCDPSession(page);
      const gc = async () => { for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage'); };
      const heap = () => page.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1048576));
      await gc(); const h0 = await heap();
      const [start, ready, label] = START[mode];
      await page.evaluate(start); await page.waitForFunction(ready, null, { timeout: 240000 }); await sleep(2500);
      await page.evaluate(() => { const b = window.__bussim, g = b.game || b.metro || b.explore; window.__wr = { game: new WeakRef(g), scene: new WeakRef(g.scene), world: new WeakRef(g.world), traffic: new WeakRef(g.traffic) }; });
      await gc(); const h1 = await heap();
      await page.evaluate(() => window.__bussim.quitToMenu(true)); await sleep(7000);
      await gc(); const h2 = await heap();
      const alive = await page.evaluate(() => Object.entries(window.__wr).filter(([, w]) => w.deref()).map(([k]) => k));
      check('MEM', `${label}：退回菜单后整局对象被回收`, alive.length === 0 && h2 < h0 + (h1 - h0) * 0.4, `JS 堆 菜单 ${h0} MB → 游戏中 ${h1} MB → 退出后 ${h2} MB${alive.length ? '；仍被引用：' + alive.join('、') : ''}`);
    } catch (e) { check('ERR', `回收检查（${mode}）中断`, false, String(e.message).split('\n')[0]); }
    await browser.close();
  }
}

const want = process.argv.slice(2).filter(a => PROFILES[a] || a === 'nodebug' || a === 'leak');
for (const prof of want.length ? want : ['desktop', 'mobile', 'portrait', 'nodebug', 'leak']) {
  if (prof === 'leak') { await runLeak(); continue; }
  // 内存不到 6 GB 的机器（或 E2E_SPLIT=1）：三个模式各开一个浏览器跑，免得软件渲染把渲染进程撑爆（实测 2 GB 机器连跑会 “Target crashed”）
  const split = !ONLY.length && prof !== 'nodebug' && prof !== 'portrait' && (process.env.E2E_SPLIT === '1' || (process.env.E2E_SPLIT !== '0' && os.totalmem() < 6 * 2 ** 30));
  for (const grp of split ? [['menu', 'bus', 'zoom'], ['explore'], ['metro']] : [null]) {
    const keep = ONLY; if (grp) ONLY = grp;
    try { if (prof === 'nodebug') await runNoDebug(); else await run(prof); }
    catch (e) { cur = prof; check('ERR', '测试脚本中断', false, String(e.message).split('\n')[0]); }
    ONLY = keep;
  }
}
const fails = results.filter(r => !r.ok);
fs.writeFileSync(path.join(OUT, 'e2e-results.json'), JSON.stringify(results, null, 1));
console.log(`\ne2e: ${results.length - fails.length} / ${results.length} 通过` + (fails.length ? '\n未通过：\n' + fails.map(f => `  [${f.prof}] ${f.id} ${f.name}  ${f.detail}`).join('\n') : ''));
process.exit(fails.length ? 1 : 0);
