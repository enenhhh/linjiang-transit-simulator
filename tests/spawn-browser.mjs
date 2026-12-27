// npm run build:single && CHROMIUM_PATH=/path/to/chromium [SPAWN_SHOTS=...] node tests/spawn-browser.mjs
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';
const shots = process.env.SPAWN_SHOTS;
if (shots) await mkdir(shots,{recursive:true});
const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
url.search = 'debug';
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
  const p = await browser.newPage({offline:true,hasTouch:true,isMobile:true,viewport:{width:844,height:390}});
  p.setDefaultTimeout(120000);
  const errors = [];
  p.on('pageerror',e=>{errors.push(e.message); console.log('pageerror',e.message);});
  p.on('console',m=>{if(m.type()==='error' || m.text().includes('[spawn]')) {errors.push(m.text()); console.log(m.text());}});
  p.on('request',r=>{if(/^https?:/.test(r.url())) errors.push(r.url());});
  await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,quality:'low',resolution:.65,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false,
    timeMode:'fixed',timeOfDay:10,
  })));
  const shot = async name=>{if(shots) await p.screenshot({path:shots+'/'+name+'.png'});};
  const tap = key=>p.locator('[data-sp='+key+']').tap();
  const ready = ()=>p.locator('.sp-go:enabled').waitFor({timeout:30000});
  const menu = ()=>p.locator('.mm-spawn-entry').tap();
  const result = q=>p.locator('.sp-result').filter({hasText:q}).first().tap();
  const status = ()=>p.locator('.sp-status').innerText();
  await p.goto(url.href);
  await p.waitForFunction(()=>window.__bussim?.city && document.querySelector('.mm-quick'));
  await p.evaluate(()=>window.__bussim.garage.stop());
  await shot('menu'); await menu();
  assert.equal(await p.locator('.sp-go').isDisabled(),true);
  await shot('map'); await tap('ten');
  assert.equal(await p.locator('.sp-result').count(),21);
  console.log('Line 10: 21 stops');
  await result('西江'); await ready(); await shot('west');
  assert.match(await status(),/西江站/);
  assert.equal(await p.locator('.sp-exits button').count(),6);
  for (const [width,height] of [[740,320],[390,844],[568,320],[844,390]]) {
    await p.setViewportSize({width,height});
    const dims = await p.evaluate(()=>{
      const box=s=>document.querySelector(s).getBoundingClientRect();
      const rects=['.sp-go','.sp-status','.sp-map','.sp-results','.sp-exits','.sp-core input'].map(box);
      return {height:box('.sp-results').height,visible:rects.every(r=>r.width>20 && r.height>10 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1),
        overflow:document.querySelector('.spawn-picker').scrollWidth-innerWidth};
    });
    assert(dims.visible && dims.overflow<=1 && dims.height>50, JSON.stringify({width,height,dims}));
    if(width===740 || width===390) await shot('west-'+width);
  }
  await tap('back'); assert.equal(await p.locator('.spawn-picker').count(),0);
  assert.equal(await p.evaluate(()=>!!window.__bussim.explore),false);
  await menu();
  await p.locator('.sp-map canvas').evaluate(c=>{
    const r=c.getBoundingClientRect();
    const ptr=(type,id,x)=>c.dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'touch',clientX:r.x+x,clientY:r.y+80}));
    ptr('pointerdown',1,60); ptr('pointerdown',2,140); ptr('pointermove',2,190); ptr('pointerup',2,190); ptr('pointerup',1,60);
    ptr('pointerdown',3,70); ptr('pointercancel',3,70);
  });
  assert.match(await status(),/点地图/);
  await tap('city');
  const b = await p.locator('.sp-map canvas').boundingBox();
  await p.touchscreen.tap(Math.round(b.x+b.width*.03),Math.round(b.y+b.height*.55));
  await p.waitForFunction(()=>document.querySelector('.sp-status b')?.textContent==='这里不适合落脚',null,{timeout:8000});
  assert.equal(await p.locator('.sp-go').isDisabled(),true);
  await p.locator('.sp-core input').fill('南门城楼'); await result('公交 ·'); await ready();
  assert.match(await status(),/公交站/);
  await p.touchscreen.tap(Math.round(b.x+b.width*.5),Math.round(b.y+b.height*.5));
  await ready(); console.log('Free pick',await status());
  await tap('all'); await result('西城公交场站'); await ready();
  // West depot supports pre-boarding. Its designated waiting area takes priority
  // over the exterior fallback (also exercised by depot-boarding-browser.mjs).
  assert(await p.evaluate(()=>!!window.__bussim.city.busDepots.find(d=>d.id==='west')?.boarding?.wait));
  assert.match(await status(),/西城公交场站 · 场站候车区\s+提前上车 · 途中不停站/);
  await tap('ten'); await result('西江'); await ready();
  await p.locator('.sp-exits button').filter({hasText:'C口'}).tap(); await ready();
  assert.match(await status(),/西江站 · C口/);
  await shot('west-C'); await tap('go');
  await p.waitForFunction(()=>!!window.__bussim.explore);
  const land = await p.evaluate(()=>{
    const b=window.__bussim; b.renderer.setAnimationLoop(null);
    const g=b.explore, {x,y,z,h}=g.player;
    return {pose:{x,y,z,h},mode:g.mode, spawn:g.spawnPoint, surface:g.wq.surface(x,z).kind,
      inWater:g.wq.inWater(x,z),onRoad:g.city.carriageDist(x,z)<.8};
  });
  console.log('Land',land);
  assert.equal(land.mode,'onFoot'); assert.equal(land.spawn.stationId,49); assert.equal(land.spawn.exitIndex,2);
  assert(!land.inWater && !land.onRoad && Math.hypot(land.pose.x-land.spawn.x,land.pose.z-land.spawn.z)<.1);
  await shot('real-west-C');
  const entered = await p.evaluate(()=>{
    const g=window.__bussim.explore;
    g.input.move=()=>({x:0,y:1,mag:1});
    let n=0;
    while(n<80 && g.mode==='onFoot') {g.state.update(.025,false); n++;}
    return {mode:g.mode,sid:g.metroHook.sid,exit:g.metroHook.entIdx,n};
  });
  console.log('Walk',entered);
  assert.equal(entered.mode,'metroPassenger'); assert.equal(entered.sid,49); assert.equal(entered.exit,2);
  assert.deepEqual(errors,[]);
  console.log('offline touch + real entrance PASS');
} finally { await browser.close(); }
