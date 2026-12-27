// npm run build:single && CHROMIUM_PATH=… node tests/metro-line7-drive.mjs [--line7|--line8|--line9]
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const cases = [
  {id:7, first:'站北新城', last:'宝塔路', km:'23.5', stops:17},
  {id:8, first:'北环', last:'东江南岸', km:'15.5', stops:11},
  {id:9, first:'玉带', last:'仓储东路', km:'21.6', stops:16},
];
const test=cases.find(q=>process.argv.includes('--line'+q.id)) ?? cases[0];
const out = process.env['LINE'+test.id+'_SHOTS'];
if (out) await mkdir(out,{recursive:true});
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist'] });
const errors = [];
try {
  const page = await browser.newPage({viewport:{width:1180,height:660},hasTouch:true,isMobile:true,offline:true,deviceScaleFactor:1.25});
  page.setDefaultTimeout(160000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,quality:'low',resolution:1,shadows:false,reflections:'off',clouds:false,timeMode:'fixed',timeOfDay:8,voiceAnnounce:false,
  })));
  const url=process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html',import.meta.url);
  await page.goto(url.href+'?debug');
  await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
  await page.evaluate(async()=>{window.__bussim.garage.stop();await document.fonts.ready;});
  const shot=async name=>{if(out)await page.screenshot({path:out+'/'+name+'.png',animations:'disabled'});};
  assert.match(await page.locator('.mm-foot').textContent(),/9地铁线路/);
  await page.locator('.mm-item').filter({hasText:'驾驶地铁'}).tap();
  const line=page.locator('.metro-lines .btn');
  assert.equal(await line.count(),9);
  await line.filter({hasText:test.id+'号线'}).tap();
  const stats = await page.locator('.metro-stats').textContent();
  console.log(stats);
  assert(stats.includes(test.first+' — '+test.last+' · '+test.km+' km · '+test.stops+' 站'));
  const choose=async name=>page.locator('.metro-setup .opt-group button').filter({hasText:name}).tap();
  await choose('开往 '+test.first);
  assert.equal(await page.locator('.metro-setup select option').count(),test.stops-1);
  assert((await page.locator('.metro-setup select option').first().textContent()).includes(test.last));
  await choose('开往 '+test.last);
  await choose('早高峰');
  await choose('ATO 自动');
  await page.locator('.metro-setup .ride-setup-opts').evaluate(el=>el.scrollTop=0);
  await shot('00-setup');
  await page.locator('.metro-setup .gbtn.primary').tap();
  await page.waitForFunction(()=>window.__bussim.metro?.train&&document.querySelector('.md-hud'));
  const cfg=await page.evaluate(()=>{const b=window.__bussim,m=b.metro,t=m.train,s=m.session;
    b.renderer.setAnimationLoop(null);
    const press=a=>m.action(a,{down:true});
    for(let i=0;i<4&&s.reverser!==1;i++)press('reverser');
    press('ack');
    const tick=()=>s.update(.05,{timeOfDay:8});
    for(let i=0;i<300&&!s.prep.done;i++)tick();
    for(let i=0;i<10;i++)tick();
    if (!s.prep.done || m.config.mode!=='ATO' || s.mode!=='ATO') throw Error(JSON.stringify({prep:s.prep,config:m.config.mode,cur:s.mode,paused:m.paused}));
    press('doorPlatform');
    for(let i=0;i<650;i++)tick();
    press('doorClose');
    for(let i=0;i<400&&!t.doors.closedLocked;i++)tick();
    press('notch0');press('atoStart');
    for(let i=0;i<600&&t.v<3;i++)tick();
    if(t.state!=='run'||t.v<1)throw Error(JSON.stringify({state:t.state,mode:t.mode,speed:t.v,notch:s.notch,msgs:s.msgs}));
    m.update(.05);b.renderer.render(m.scene,m.camera);
    return {
    name:m.line.name,line:t.lineId,dir:t.dir,mode:t.mode,interval:m.ops.headway(t.lineId),stations:t.path.stops.map(s=>m.city.metro.stations[s.stationId].name),
    count:m.ops.trains.length,capacity:m.ops.maxTrains,phone:!!m.hud.o.touch,offline:!navigator.onLine,
  };});
  console.log(cfg);
  assert.equal(cfg.line,test.id);assert.equal(cfg.dir,1);assert.equal(cfg.mode,'ATO');assert.equal(cfg.interval,300);
  assert(cfg.offline && cfg.phone && cfg.count<=cfg.capacity && cfg.count>=90);
  assert.equal(cfg.stations[0],test.first);assert.equal(cfg.stations.at(-1),test.last);assert.equal(cfg.stations.length,test.stops);
  await shot('00-cab');
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
