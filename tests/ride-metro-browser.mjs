// CHROMIUM_PATH=/path/to/chromium [BUSSIM_HTML=...] [RIDE_SHOTS=...] node tests/ride-metro-browser.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';
const shots=process.env.RIDE_SHOTS;
if(shots) await mkdir(shots,{recursive:true});
const url=process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html',import.meta.url);
url.search='debug';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
const err=[];
try {
  const p=await browser.newPage({offline:true,hasTouch:true,isMobile:true,viewport:{width:844,height:390}});
  p.setDefaultTimeout(125000);
  p.on('pageerror',e=>{err.push(e.message);console.log('pageerror',e.message)});
  p.on('console',m=>{if(m.type()==='error'){err.push(m.text());console.log('error',m.text())}});
  p.on('request',r=>{if(/^https?:/.test(r.url())) err.push(r.url())});
  await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,quality:'low',resolution:.65,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false,
    timeMode:'fixed',timeOfDay:2,
  })));
  const tap=s=>p.locator(s).tap();
  const shot=async name=>{if(shots) await p.screenshot({path:shots+'/'+name+'.png'})};
  const menu=()=>p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();
  const metro=()=>tap('.ride-kind [data-kind=metro]'),bus=()=>tap('.ride-kind [data-kind=bus]');
  const line10=()=>tap('.rm-lines [data-line-id="10"]');
  const dir=d=>tap('.rm-dirs [data-dir="'+d+'"]');
  const first='.ride-setup-actions .primary';
  await p.goto(url.href);await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
  const old=await p.evaluate(()=>{const b=window.__bussim;b.garage.stop();b.settings.timeOfDay=2;
    return {lineId:b.settings.lineId,rideEfficiency:b.settings.rideEfficiency}});
  await menu();
  await p.locator('.ride-board-select').selectOption({index:1});
  const selected=await p.locator('.ride-board-select').inputValue();
  await metro();await line10();
  assert.equal(await p.locator('.rm-lines button').count(),13);
  assert.equal(await p.locator('.rm-station option').count(),20);
  assert.match(await p.locator('.rm-options').innerText(),/停运/);
  assert.match(await p.locator('.rm-info').innerText(),/08:00/);
  await dir(-1); await tap('.rm-fast');
  assert.equal(await p.locator('.rm-station option').count(),5);
  const values=await p.locator('.rm-station option').allTextContents();
  assert.match(values[0],/机场航站楼/);assert(!values.some(q=>/科教园|晨光南/.test(q)));
  const west=await p.evaluate(()=>window.__bussim.city.metro.stations.find(s=>s.name==='西江').id);
  await p.locator('.rm-station').selectOption(String(west));
  await bus();assert.equal(await p.locator('.ride-board-select').inputValue(),selected);
  await metro();assert.equal(await p.locator('.rm-station').inputValue(),String(west));
  for(const [width,height] of [[390,844],[667,320],[740,360],[1280,720],[844,390]]) {
    await p.setViewportSize({width,height});
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
    const status=await p.evaluate(()=>{
      const box=sel=>document.querySelector(sel).getBoundingClientRect();
      const a=box('.ride-setup-actions .primary'),t=box('.ride-kind'),x=box('.rm-options');
      return {w:innerWidth, h:innerHeight, overlapped:a.top<t.bottom&&a.left<t.right&&a.bottom>t.top,
        clipped:a.right>innerWidth+.5||t.right>innerWidth+.5||a.bottom>innerHeight+.5||x.right>innerWidth+.5,
        overflow:document.querySelector('.rm-options').scrollWidth-x.width>2};
    });
    console.log('layout',status);await shot('metro-'+width);
    assert(!status.overlapped&&!status.clipped&&!status.overflow);
  }
  await tap(first);
  await p.waitForFunction(()=>!!window.__bussim?.explore);
  const state=await p.evaluate(()=>{
    const b=window.__bussim,g=b.explore,m=g.metroHook;b.renderer.setAnimationLoop(null);
    return {mode:g.mode,station:m.sid,track:m._platformCtx(),inside:m.ticket?.sid,balance:m.balance,
      tod:g.tod,cfg:g.rideConfig,view:m.space,world:b.settings.timeOfDay,lineId:b.settings.lineId,rideEfficiency:b.settings.rideEfficiency};
  });
  console.log('live setup',state);await shot('metro-platform');
  assert.equal(state.mode,'metroPassenger');assert.equal(state.view,'station');
  assert.equal(state.station,west);assert.equal(state.inside,west);assert.equal(state.balance,100);
  assert.deepEqual(state.track,{lineId:10,track:'-'});assert.equal(state.tod,8);assert.equal(state.world,2);
  assert.equal(state.lineId,old.lineId);assert.equal(state.rideEfficiency,old.rideEfficiency);
  await p.evaluate(()=>{const b=window.__bussim;b.quitToMenu();b.garage.stop()});
  await menu();await metro();await line10(); await dir(1);
  const south=await p.evaluate(()=>window.__bussim.city.metro.stations.find(s=>s.name==='晨光南').id);
  await p.locator('.rm-station').selectOption(String(south));
  assert.match(await p.locator('.rm-info').innerText(),/仅停普通车/);
  await tap(first);await p.waitForFunction(()=>!!window.__bussim?.explore);
  const other=await p.evaluate(()=>{
    const b=window.__bussim,g=b.explore,m=g.metroHook;b.renderer.setAnimationLoop(null);
    return {name:m.S.name,platform:m._platformCtx(),tip:g._arrivalTip};
  });
  console.log(other);assert.equal(other.name,'晨光南');assert.deepEqual(other.platform,{lineId:10,track:'+'});
  await p.evaluate(()=>{const b=window.__bussim;b.quitToMenu();b.garage.stop()});
  await menu();await p.locator('.ride-board-select').selectOption({index:1});await tap(first);
  await p.waitForFunction(()=>!!window.__bussim?.explore);
  const busState=await p.evaluate(()=>{
    const b=window.__bussim,g=b.explore;b.renderer.setAnimationLoop(null);
    return {mode:g.mode,line:g.rideBus?.lineId,stop:g.busWait?.stopId,tod:g.tod};
  });
  console.log('bus back',busState);
  assert.equal(busState.mode,'onFoot');assert.equal(String(busState.stop),selected);assert.equal(busState.tod,2);
  assert.deepEqual(err,[]); console.log('offline touch PASS');
} finally {await browser.close()}
