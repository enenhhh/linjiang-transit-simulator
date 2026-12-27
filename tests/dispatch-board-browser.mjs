// Build with npm run build:single, then run node tests/dispatch-board-browser.mjs.
// Set DISPATCH_SHOTS to a directory to retain screenshots for visual QA.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const dir = process.env.DISPATCH_SHOTS;
if (dir) await mkdir(dir, { recursive:true });
const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({
    viewport:{width:740,height:320}, isMobile:true, hasTouch:true, offline:true, locale:'zh-CN',
  });
  page.setDefaultTimeout(180000);
  const errors = [], remote = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('request', r => { if (/^https?:/.test(r.url())) remote.push(r.url()); });
  const snap = async name => { if (dir) await page.screenshot({path:`${dir}/${name}.png`}); };
  const l = selector => page.locator(selector);
  async function fit(...selectors) {
    for (const sel of selectors) {
      const rect = await l(sel).first().evaluate(node => {
        const r = node.getBoundingClientRect();
        return { left:r.left, top:r.top, right:innerWidth-r.right, bottom:innerHeight-r.bottom, w:r.width, h:r.height,
          overflow:node.scrollWidth-node.clientWidth };
      });
      assert(rect.left>=-1 && rect.top>=-1 && rect.right>=-1 && rect.bottom>=-1 &&
        rect.w>0 && rect.h>0 && rect.overflow<=1, sel+' does not fit: '+JSON.stringify(rect));
    }
  }
  const checkHome = async () => {
    await fit('.mm-ops-entry','.mm-duty-entry');
    assert(await page.evaluate(() => {
      const target = document.querySelector('.mm-ops-entry').getBoundingClientRect();
      return [...document.querySelectorAll('.mm-duty-entry,.mm-guide summary,.mm-build,.mm-logo h1,.mm-logo-sub,.mm-nav')]
        .every(e => { const b=e.getBoundingClientRect();
          return b.top>=target.bottom || b.bottom<=target.top || b.left>=target.right || b.right<=target.left; });
    }), 'Dashboard entry overlaps another menu item');
  };
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
  url.search = 'debug';
  await page.goto(url.href);
  await page.waitForFunction(() => window.__bussim?.city && !!document.querySelector('.mm-quick') && !document.getElementById('loading'));
  const original = await page.evaluate(() => {
    const b=window.__bussim;
    Object.assign(b.settings, {quality:'low',resolution:.5,shadows:false,reflections:'off',clouds:false,passengerRate:0});
    return [b.settings.timeOfDay,b.settings.lineId,b.settings.timeScale];
  });
  await checkHome();
  await snap('home-landscape');
  const opened = Date.now();
  await l('.mm-ops-entry').tap();
  await page.waitForFunction(() => document.querySelector('.ops-row,.ops-message[role="alert"]'));
  assert.equal(await l('.ops-message[role="alert"]').count(), 0, errors.join('; '));
  const report = {openMs:Date.now()-opened};
  assert.equal(await l('.ops-mode').innerText(), '计划推演');
  assert.equal(await l('[data-group=live]').count(), 0);
  report.roster = Number(await l('[data-group=all] b').innerText());
  report.totals = await l('.ops-totals').textContent();
  report.groups = await l('.ops-groups button').allTextContents();
  console.log('First planned view:', report);
  assert(report.roster>100);
  assert.equal((await l('.ops-groups b').allTextContents()).slice(1).reduce((sum,n)=>sum+Number(n),0),report.roster);
  assert.equal(await l('.ops-line option').count(),await page.evaluate(()=>window.__bussim.city.lines.length+1));
  assert.equal(await l('.ops-depot option').count(),await page.evaluate(()=>window.__bussim.city.busDepots.length+1));
  await fit('.ops-header','.ops-filter','.ops-row','.ops-detail','.ops-pages');
  await snap('plan-landscape');
  const firstFleet = await l('.ops-row').first().getAttribute('data-fleet');
  await l('.ops-next').tap();
  assert.notEqual(await l('.ops-row').first().getAttribute('data-fleet'),firstFleet);
  await l('.ops-prev').tap();
  assert.equal(await l('.ops-row').first().getAttribute('data-fleet'),firstFleet);
  // 搜索首末站只返回以此处为首末站的线路，不把中途路过的班次算作共站。
  await l('.ops-search').fill('南环路长安大街口');
  assert(await l('.ops-row').count()>0);
  assert((await l('.ops-row .ops-route').allTextContents()).every(n=>['109路','111路'].includes(n)));
  assert.match(await l('.ops-hubs').textContent(), /南环路长安大街口.*(?:109路|111路)/);
  assert.match(await l('.ops-detail > p').first().textContent(),/^停放场 · /);
  await fit('.ops-detail','.ops-hubs');
  await snap('shared-terminal');
  await l('.ops-search').fill('130路');
  const hubText = await l('.ops-hubs').textContent();
  assert.match(hubText,/物流园公交总站（物流园路）.*78路、103路/);
  assert(!hubText.includes('N15'),'同名但分设的西环路站台不得混入');
  await l('.ops-search').fill('1路');
  assert(await l('.ops-row').count()>0);
  assert((await l('.ops-row .ops-route').allTextContents()).every(name=>name==='1路'));
  await l('.ops-time').fill('10:00');
  await l('.ops-time').dispatchEvent('change');
  await l('.ops-view').tap();
  assert.equal(await l('.ops-run[aria-pressed=true] strong').textContent(), '10:00');
  const selected = l('.ops-run[aria-pressed=true]');
  assert.equal(await l('.ops-detail header strong').textContent(), await selected.getAttribute('data-fleet'));
  assert.match(await l('.ops-chosen').textContent(), /10:00/);
  assert.match(await l('.ops-chosen').textContent(), /离开休息室.*出场|折返调头/);
  await snap('line-1-1000');
  await l('.ops-view').tap();
  const fleet = await l('.ops-row').first().getAttribute('data-fleet');
  await l('.ops-search').fill(fleet);
  assert.equal(await l('.ops-row').count(),1);
  assert.equal(await l('.ops-detail header strong').textContent(),fleet);
  const driver = await l('.ops-shift small').first().textContent();
  const today = await l('.ops-shift').allTextContents();
  assert(driver.length>0);
  assert(await l('.ops-trip').count()>0);
  await l('.ops-search').fill(driver);
  assert.equal(await l('.ops-row').count(),1);
  assert.equal(await l('.ops-detail header strong').textContent(),fleet);
  await l('.ops-search').fill(fleet);
  await l('.ops-day').selectOption('1');
  const tomorrow = await l('.ops-shift').allTextContents();
  assert.notDeepEqual(tomorrow,today);
  await l('.ops-day').selectOption('0');
  assert.deepEqual(await l('.ops-shift').allTextContents(),today);
  console.log('Vehicle', fleet, today, tomorrow);
  await l('.ops-time').fill('14:30');
  await l('.ops-time').dispatchEvent('change');
  assert.deepEqual(await l('.ops-shift').allTextContents(),today);
  await l('.ops-search').fill('无此车');
  assert.equal(await l('.ops-row').count(),0);
  assert.equal(await l('.ops-trip').count(),0);
  await l('.ops-reset').tap();
  await l('.ops-line').selectOption({label:'1路'});
  assert((await l('.ops-row .ops-route').allTextContents()).every(name=>name==='1路'));
  await l('.ops-reset').tap();
  await l('.ops-depot').selectOption({index:1});
  const depot = await l('.ops-depot option:checked').textContent();
  assert(await l('.ops-row').count()>0);
  assert((await l('.ops-minor').allTextContents()).every(row=>row.includes(depot)));
  await l('.ops-reset').tap();
  await l('[data-group=break]').tap();
  assert(await l('.ops-row[data-phase=break]').count()>0);
  await snap('break');
  await l('[data-group=reserve]').tap();
  assert.equal(await l('.ops-trip').count(),0);
  assert.match(await l('.ops-shift').first().textContent(), /D\d+/);
  await snap('reserve');
  await l('.ops-reset').tap();
  await l('.ops-time').fill('00:15');
  await l('.ops-time').dispatchEvent('change');
  await l('.ops-search').fill('夜');
  assert(await l('.ops-row').count() > 0);
  await snap('night');
  await l('.ops-reset').tap();
  await l('.ops-time').fill('08:00');
  await l('.ops-time').dispatchEvent('change');

  for (const [width,height] of [[1366,768],[390,844],[320,568],[568,320],[740,320]]) {
    await page.setViewportSize({width,height});
    await fit('.ops-header','.ops-filter','.ops-row','.ops-pages');
    await snap('plan-'+width);
    if (width<=680) {
      await l('.ops-row').nth(1).tap();
      await fit('.ops-back','.ops-detail');
      assert(await l('.ops-trip').first().isVisible());
      await snap('vehicle-'+width);
      await l('.ops-back').tap();
    }
    await l('.ops-close').tap();
    await checkHome();
    if (width!==740) {
      await l('.mm-ops-entry').tap();
      await l('.ops-row').first().waitFor();
    }
  }
  assert.deepEqual(await page.evaluate(()=>{const s=window.__bussim.settings;return [s.timeOfDay,s.lineId,s.timeScale];}),original);
  assert(await l('.mm-ops-entry').evaluate(e => e===document.activeElement));
  if (!process.env.DISPATCH_HOME_ONLY) {
    await l('.mm-item').filter({hasText:'城市漫游'}).tap();
    await page.waitForFunction(() => window.__bussim?.explore?.traffic?._ops?.clock.value!=null && !document.getElementById('loading'));
    await l('.xp-ui [data-a=pause]').tap();
    await l('.xp-pause .ops-pause').tap();
    await l('.ops-row').first().waitFor();
    assert.equal(await l('.ops-mode').textContent(),'暂停快照');
    assert.equal(await l('.ops-time').count(),0);
    const real = await page.evaluate(() => {
      const t=window.__bussim.explore.traffic;
      const seen = t._ops.roster.filter(v=>t._opsLive.has(v.fleetId) ||
        t._opsActualParked?.get(v.fleetId)?.depotId===v.depot.id);
      return {live:seen.map(v=>String(v.fleetId)),total:t._ops.roster.length,now:t._ops.now};
    });
    assert.equal(Number(await l('[data-group=all] b').textContent()),real.total);
    assert.equal(Number(await l('[data-group=live] b').textContent()),real.live.length);
    await l('[data-group=live]').tap();
    if (real.live.length) {
      const visible = await l('.ops-row').evaluateAll(els=>els.map(e=>e.dataset.fleet));
      assert(visible.length>0 && visible.every(id=>real.live.includes(id)));
      assert.match(await l('.ops-data-source').textContent(),/现场快照|现场记录/);
    }
    await snap('paused');
    await page.keyboard.press('Escape');
    assert.equal(await l('.ops-board').count(),0);
    assert(await page.evaluate(()=>window.__bussim.explore.paused));
    assert.equal(await page.evaluate(()=>window.__bussim.explore.traffic._ops.now),real.now);
    // Exercise the rare delayed, parked state without waiting hours. Retain the
    // actual pause snapshot above, inject a mark only here, then restore it.
    const {parkedFixture,overdueFixture} = await page.evaluate(() => {
      const t=window.__bussim.explore.traffic;
      const v = t._ops.roster.find(v => !v.reserve && !t._opsLive.has(v.fleetId) &&
        !t._opsActualParked?.has(v.fleetId) && v.blocks.length);
      const now = t._ops.now, first=t._ops.dutyFor(v,Math.floor(now/86400)).trips[0];
      const trip={...first,walkStart:now-5,rollout:now+10,departure:now+240,
        plannedDeparture:now+120,lateBy:120};
      window.__originalParked=t._opsActualParked;
      t._opsActualParked = new Map(t._opsActualParked);
      t._opsActualParked.set(v.fleetId,{depotId:v.depot.id,t:now-60,trip});
      const late=t._ops.roster.find(q => q!==v && !q.reserve && !t._opsLive.has(q.fleetId) &&
        !t._opsActualParked.has(q.fleetId) && q.blocks.length);
      const overdue=t._ops.dutyFor(late,Math.floor(now/86400)).trips[0];
      window.__originalLive=t._opsLive;
      t._opsLive=new Map(t._opsLive);
      t._opsLive.set(late.fleetId,{opsPhase:'yard-in',opsTrip:{...overdue,parked:now-121}});
      return {parkedFixture:String(v.fleetId),overdueFixture:String(late.fleetId)};
    });
    await l('.xp-pause .ops-pause').tap();
    await l('.ops-row').first().waitFor();
    await l('.ops-search').fill(parkedFixture);
    assert.equal(await l('.ops-row').count(),1);
    assert.match(await l('.ops-data-source').textContent(),/现场记录.*归位/);
    assert.match(await l('.ops-late').textContent(),/原计划.*调整至.*推迟 2 分钟/);
    await l('.ops-search').fill(overdueFixture);
    assert.match(await l('.ops-late').textContent(),/已过计划归位时间 2 分钟/);
    await l('.ops-close').tap();
    await page.evaluate(()=>{
      window.__bussim.explore.traffic._opsLive=window.__originalLive;
      delete window.__originalLive;
      window.__bussim.explore.traffic._opsActualParked=window.__originalParked;
      delete window.__originalParked;
    });
    await l('.xp-pause [data-a=resume]').tap();
    assert(!(await page.evaluate(()=>window.__bussim.explore.paused)));
    console.log('Pause snapshot:',real.total,'vehicles,',real.live.length,'present');
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(remote,[]);
  console.log('PASS dispatch dashboard: offline home, roster filters, shifts, timetable, phone, pause snapshot.');
} finally {
  await browser.close();
}
