import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';

const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport:{width:844,height:390}, isMobile:true, hasTouch:true, offline:true });
  page.setDefaultTimeout(25000);
  const errors = [], external = [];
  page.on('pageerror', e=>{errors.push(String(e));console.error(e);});
  page.on('request', r=>{ if (/^https?:/.test(r.url())) external.push(r.url()); });
  await page.addInitScript(() => localStorage.setItem('bussim.settings.v1', JSON.stringify({
    rev:11, quality:'low', resolution:.6, shadows:false, reflections:'off', clouds:false, voiceAnnounce:false,
    timeOfDay:8, timeMode:'fixed', weather:'clear',
  })));
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html',import.meta.url);
  url.search='debug';
  await page.goto(url.href); console.log('Offline build loaded');
  await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'),null,{timeout:180000});
  await page.evaluate(()=>window.__bussim.garage.stop()); console.log('Main menu ready');
  // Driving keeps its original list and adds the same fleet/length criteria as simulated riding.
  await page.locator('.mm-item').filter({hasText:'出车运营'}).tap(); console.log('Dispatch opened');
  await page.evaluate(()=>window.__bussim.garage.stop());
  const allDrive=await page.locator('.ln-row').count();
  assert(allDrive>150);
  const driveFilters=page.locator('.dp-lines details.ride-line-extra');
  await driveFilters.locator('summary').tap(); console.log('Dispatch filtering opened');
  await driveFilters.locator('select.ride-line-fleet').selectOption('r10'); console.log('Heritage fleet selected');
  const filtered=await page.locator('.ln-row .ln-badge').allTextContents();
  assert(filtered.includes('游1')&&filtered.includes('游2')&&filtered.length<allDrive);
  await driveFilters.locator('.ride-line-reset').tap(); console.log('Filters reset');
  assert.equal(await page.locator('.ln-row').count(),allDrive);
  await driveFilters.locator('input.ride-line-max').evaluate(el=>{
    el.value='12'; el.dispatchEvent(new Event('input',{bubbles:true}));
  });
  const byLength=await page.locator('.ln-row .ln-meta').allTextContents();
  assert(byLength.length>0&&byLength.length<allDrive);
  assert(byLength.every(s=>Number(/([\d.]+)km/.exec(s)[1])<=12.05));
  if(process.env.AI_DRIVE_SHOT) await page.screenshot({path:process.env.AI_DRIVE_SHOT});
  await page.locator('.dp-head .ghost').tap();
  await page.evaluate(()=>window.__bussim.garage.stop());
  await page.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();
  const route=await page.evaluate(()=>{const l=window.__bussim.city.lines.find(l=>l.name==='15路');return {id:l.id,stopsBack:l.stopsBack};});
  await page.locator('.ride-line-open').tap(); console.log('Ride picker opened');
  await page.locator('.ride-line-query').fill('15路');
  if(process.env.AI_FILTER_SHOT) await page.screenshot({path:process.env.AI_FILTER_SHOT});
  await page.locator(`.ride-line-option[data-line-id="${route.id}"]`).tap();
  await page.locator('.ride-directions .btn').nth(1).tap();
  const station=route.stopsBack[3];
  const stop=page.getByLabel('上车站点',{exact:true});
  assert.equal(await stop.locator('option').count(),route.stopsBack.length); // auto + all except alight-only terminus
  await stop.selectOption(String(station));
  for(const name of ['慢','平缓','标准','利落','极猛','随机司机'])
    assert.equal(await page.getByRole('button',{name,exact:true}).count(),1);
  assert.equal(await page.locator('.ride-setup button.on').filter({hasText:'随机司机'}).count(),1);
  await page.getByRole('button',{name:'极猛',exact:true}).tap();
  await page.locator('.ride-driver-details summary').tap();
  for (const [label,value] of [['加速 / 刹车','8'],['变道意愿','7'],['鸣笛意愿','2']]) {
    await page.getByLabel(label,{exact:true}).selectOption(value);
  }
  if(process.env.AI_RIDE_SHOT) await page.screenshot({path:process.env.AI_RIDE_SHOT});
  const start=page.getByRole('button',{name:'开始乘坐'});
  assert(await start.isVisible());
  await start.tap(); console.log('Custom simulated ride launched');
  await page.waitForFunction(()=>window.__bussim.explore?.rideBus&&!document.querySelector('#loading'),null,{timeout:180000});
  console.log('City ready; replaying 30 seconds of road motion');
  const result=await page.evaluate(() => {
    const app=window.__bussim, g=app.explore, b=g.rideBus;
    app.renderer.setAnimationLoop(null);
    const initialS=b.s, initialStop=g.busWait?.stopId, intendedStop=b.geo.stopAt[b.stopIdx]?.stopId;
    let moves=0, maxV=0;
    for(let i=0;i<900;i++) {
      g.update(1/30);
      if(b.v>.1) moves++;
      maxV=Math.max(maxV,b.v);
      if(!Number.isFinite(b.x+b.z+b.v)) throw Error('bad vehicle state');
    }
    return {line:g.city.lines[b.lineId].name,style:b.driverStyle,efficiency:b.efficiency,rev:b.rev,initialStop,intendedStop,dist:b.s-initialS,moves,maxV,
      cars:g.traffic.cars.length,buses:g.traffic.buses.length};
  });
  console.log(JSON.stringify(result));
  assert.equal(result.efficiency,'extreme');
  assert.equal(result.line,'15路');
  assert.equal(result.rev,true);
  assert.equal(result.initialStop,station);
  assert.equal(result.intendedStop,station);
  assert.deepEqual(result.style,{pace:8,lane:7,horn:2});
  assert(result.moves>30&&result.dist>10);
  assert.deepEqual(errors,[]);
  assert.deepEqual(external,[]);
  console.log('Offline mobile route filters, boarding stop, driving style and in-game road motion passed.');
} finally {await browser.close();}
