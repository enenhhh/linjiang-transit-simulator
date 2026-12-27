import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const [html='dist_single/index.html',out='dist/tram',quality='medium']=process.argv.slice(2);
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({offline:true,viewport:{width:844,height:390},deviceScaleFactor:1.5,isMobile:true,hasTouch:true});
 const errors=[];
 p.setDefaultTimeout(210000);
 p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
 p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
 p.on('console',m=>{if(m.type()==='error'){console.log(m.text().slice(0,700));errors.push(m.text().slice(0,700))}});
 await p.addInitScript(q=>{
   let x=0x1445ae2;Math.random=()=>((x=Math.imul(1664525,x)+1013904223>>>0)/4294967296);
   localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:q,viewScale:.75,resolution:1,shadows:q==='high',shadowQuality:q==='high'?'auto':'off',reflections:q==='high'?'auto':'static',timeOfDay:12,timeMode:'fixed',clouds:true,trafficDensity:1,passengerRate:1,volMaster:0,voiceAnnounce:false,weather:'clear',driverSeed:365102}));
 },quality);
 await p.goto(pathToFileURL(resolve(html))+'?debug');
 await p.waitForFunction(()=>window.__bussim?.city);
 // Offline, touch to enter the actual service. Only simulation stepping and render sizing use debug hooks.
 await p.locator('.t1-open').tap();
 await p.locator('.t1-setup select.direction').selectOption('-1');
 assert.equal(await p.locator('.t1-setup select.board').inputValue(),'18');
 await p.locator('.t1-setup select.direction').selectOption('1');
 await p.locator('.t1-setup select.board').selectOption('8');
 await p.locator('.t1-setup [data-role=manual]').tap();
 await p.screenshot({path:out+'/menu.png'});
 const ctl=k=>p.locator('.tram-hud [data-tram="'+k+'"]');
 const key=k=>p.keyboard.press(k);
 const step=n=>p.evaluate(n=>window.step(n),n);
 const prepare=async()=>{
  await p.locator('.t1-setup .launch').tap();
  await p.waitForFunction(()=>window.__bussim?.explore?.mode==='tram');
  await p.evaluate(()=>{
   const B=__bussim,g=B.explore,r=g.renderer;
   r.setAnimationLoop(null);
   Object.assign(window,{g,r,t:g.state.t,b:g.state});
   window.step=(n=1)=>{for(let j=0;j<n;j++)g.update(.05,true)};
   window.draw=()=>{g.state.updateCamera(0);g.state.refresh?.();r.render(g.scene,g.camera);return [r.info.render.calls,r.info.render.triangles]};
   step(4);
  });
  await p.waitForTimeout(400);
 };
 const snap=async (name)=>{
  console.log(name,await p.evaluate(()=>({scene:draw(),t:t.clock,v:t.v*3.6,index:t.i,role:b.ride?'ride':t.auto?'auto':'manual',view:b.view})));
  await p.screenshot({path:out+'/'+name+'.png'})
 };
 const desktop=async()=>{
  await p.setViewportSize({width:1248,height:702});
  await p.evaluate(()=>{g.resize();r.setPixelRatio(1.5);r.setSize(1248,702,false);g.camera.aspect=1248/702;g.camera.updateProjectionMatrix()})
 };
 await prepare();assert.equal(await p.evaluate(()=>t.i),8);
 await snap('mobile');
 assert.equal(await p.evaluate(()=>t.auto),false);
 await ctl('route').tap();assert.equal(await p.locator('.t1-route>div').count(),19);
 await key('m');await step(71);await ctl('interact').tap();await step(36);
 assert.equal(await p.evaluate(()=>t.phase),'ready');
 const box=await ctl('power').boundingBox();
 await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.down();await step(82);await p.mouse.up();
 assert(await p.evaluate(()=>t.v>3&&b.pedal===0));await ctl('interact').tap();assert.equal(await p.evaluate(()=>t.door),0);
 await ctl('space').tap();await step(65);assert.equal(await p.evaluate(()=>t.v),0);
 await key('Space');await key('t');assert(await p.evaluate(()=>t.auto&&!t.panic));await step(219);
 await desktop();await snap('drive');
 await ctl('camera').tap();await ctl('hud').tap();await snap('exterior');
 await p.touchscreen.tap(810,376);assert(await p.evaluate(()=>!b.clean));
 await key('3');await snap('aisle');
 await key('Escape');assert(await p.evaluate(()=>g.paused));await key('Escape');
 await p.evaluate(()=>g.action('quit'));await p.waitForSelector('.t1-open');
 await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();
 await p.locator('.t1-ride').tap();
 await p.locator('.t1-setup select.board').selectOption('8');
 await prepare();assert.equal(await p.evaluate(()=>b.ride),true);
 await desktop();await ctl('seat').tap();await snap('ride');
 await ctl('exit').tap();await step(4);assert.equal(await p.evaluate(()=>g.mode),'onFoot');
 await key('t');await step(3);assert(await p.evaluate(()=>g.state.t===t&&g.mode==='tram'));
 await p.evaluate(()=>{window.b=g.state});
 await p.keyboard.down('w');await step(10);await p.keyboard.up('w');assert(await p.evaluate(()=>b.z>-1.5));
 await p.keyboard.down('s');await step(10);await p.keyboard.up('s');await step(320);await ctl('hud').tap();await snap('interior');
 await key('0');await key('f');assert.equal(await p.evaluate(()=>g.mode),'tram');
 await key('2');await key('0');await snap('platform');
 await key('0');await key('1');await step(163);await snap('front');
 assert.deepEqual(errors,[]);console.log('PASS offline tram controls + screenshots');
}finally{await browser.close()}
