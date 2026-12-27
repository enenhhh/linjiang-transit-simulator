import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({viewport:{width:740,height:320},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(120000);
  const errors = [], network = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (/^https?:/.test(r.url())) network.push(r.url()); });
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
  url.search = 'debug';
  await page.goto(url.href);
  await page.waitForFunction(() => window.__bussim?.city && !!document.querySelector('.mm-quick'), null, {timeout:180000});
  const settings = await page.evaluate(() => {
    const b = window.__bussim;
    Object.assign(b.settings, { quality:'low', resolution:.5, shadows:false, reflections:'off', clouds:false, passengerRate:0 });
    return [b.settings.lineId, b.settings.timeOfDay, b.settings.weather, b.settings.difficulty];
  });
  await page.locator('.mm-duty-entry').tap();
  assert.equal(await page.locator('.duty-ticket').count(),3);
  const fit = await page.locator('.duty-ticket .gbtn').evaluateAll(els => els.every(e => {
    const r = e.getBoundingClientRect(); return r.bottom <= innerHeight && r.right <= innerWidth && r.height >= 35;
  }));
  assert(fit, 'Three buttons should fit a narrow landscape screen');
  if (process.env.DUTY_MENU_PNG) await page.screenshot({path:process.env.DUTY_MENU_PNG});
  await page.setViewportSize({width:390,height:844});
  assert(await page.locator('.duty-ticket').last().evaluate(e => e.getBoundingClientRect().right <= innerWidth));
  await page.locator('[data-duty=night-link]').scrollIntoViewIfNeeded();
  assert(await page.locator('[data-duty=night-link]').evaluate(e => e.getBoundingClientRect().bottom <= innerHeight));
  await page.keyboard.press('Escape');
  assert(await page.locator('.mm-duty-entry').evaluate(e => e === document.activeElement));
  await page.setViewportSize({width:740,height:320});
  await page.locator('.mm-duty-entry').tap();
  await page.locator('[data-duty=community-am]').tap();
  await page.waitForFunction(() => window.__bussim?.game?.duty && !document.querySelector('#loading'), null, {timeout:180000});

  // Skip the street travel, but exercise actual berth checks, door and passenger transitions at all 3 real stops.
  const play = await page.evaluate(() => {
    const b=window.__bussim, g=b.game; b.renderer.setAnimationLoop(null);
    const out = { duty:g.duty.card.id, weather:g.weather, time:g.tod, heldSettings:[b.settings.lineId,b.settings.timeOfDay,b.settings.weather,b.settings.difficulty], doors:[] };
    for (const sa of g.duty.stops) {
      const st=g.city.stops[sa.stopId], e=g.city.edges[st.edge];
      const lane={edge:st.edge, dirSign:st.dirSign, laneIdx:e.lanes-1, lateral:0};
      const pos = g.pointAt(sa.s);
      g.phys.reset(pos.x,pos.z,pos.h,pos.y,pos.pitch);
      Object.assign(g.bus,{x:pos.x,z:pos.z,y:pos.y,h:pos.h});
      g.routeS=sa.s; g.routeIdx=g.idxAt(sa.s); g.simT=g.schedule[g.stopIdx];
      // Deterministic queues: real boarding and alighting, no random last-minute runner.
      g.passengers.waiting[sa.stopId].length = 0;
      g.passengers.waiting[sa.stopId].push({id:'test-'+g.stopIdx,lines:new Set([g.line.id]),state:'wait',
        dest:g.geo.stopAt[g.stopIdx+1].stopId,stop:sa.stopId,x:st.x,z:st.z,wait:0,patience:600});
      g.operations(.1,lane,false);
      if (!g.dockOk) throw Error('Failed real berth ' + st.name);
      g.toggleDoor(0);
      if (g.doorCount>1) g.toggleDoor(1);
      g.passengers.busDoors(g.bus,g.doorOpen);
      for (let t=0; t<200 && !g.docked.dwellDone; t++) {
        g.operations(.1,lane,true);
        g.passengers.update(.1,{timeOfDay:g.tod, player:st, buses:[g.bus]});
      }
      out.doors.push([st.name,g.docked.dwellDone]);
      g.toggleDoor(0);
      if (g.doorCount>1) g.toggleDoor(1);
      g.phys.speed=1.2;
      g.operations(.1,lane,false);
    }
    if (!g._dutyFinishPending || !g.dutyCompleted || g.stopsServed !== 3) throw Error('Challenge failed before result');
    out.boarded=g.passengers.stats.boarded;
    g.update(.01);
    return out;
  });
  assert.equal(play.time,7.75);
  assert.equal(play.weather,'clear');
  assert.deepEqual(play.heldSettings,settings);
  assert(play.doors.length===3 && play.doors.every(d=>d[1]));
  assert.equal(play.boarded,3);
  assert.match(await page.locator('.duty-result').innerText(), /挑战通过 · 3\/3 星/);
  assert.match(await page.locator('.duty-result').innerText(), /新的最佳纪录/);
  if (process.env.DUTY_RESULT_PNG) await page.screenshot({path:process.env.DUTY_RESULT_PNG});
  await page.locator('.result').getByRole('button',{name:'再来一班'}).tap();
  await page.waitForFunction(() => window.__bussim.game?.duty?.card.id==='community-am' && !window.__bussim.game.ended && !document.querySelector('#loading'));
  await page.evaluate(() => {
    const b=window.__bussim; b.renderer.setAnimationLoop(null); b.game.end();
  });
  assert.match(await page.locator('.duty-result').innerText(), /挑战未通过 · 0\/3 星/);
  await page.locator('.result').getByRole('button',{name:'主菜单'}).tap();
  await page.locator('.mm-duty-entry').tap();
  assert.match(await page.locator('.duty-mint .duty-meta').innerText(), /最佳 3\/3 星/);
  assert.deepEqual(network,[]);
  assert.deepEqual(errors,[]);
  console.log('Offline mobile layout, keyboard, three actual stops, passing/failing/retained results OK:',play);
} finally { await browser.close(); }
