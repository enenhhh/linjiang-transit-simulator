import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const [html='dist_single/index.html',out='dist/screens']=process.argv.slice(2);
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',
 args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({offline:true,viewport:{width:1366,height:768},locale:'zh-CN',deviceScaleFactor:1});
 const errors=[];
 p.setDefaultTimeout(900000);
 p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
 const url=process.env.FILE_URL?pathToFileURL(resolve(html))+'?debug':'http://localhost/index.html?debug';
 if(!process.env.FILE_URL)await p.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:fs.readFileSync(html)}));
 p.on('request',r=>{if(r.url()!==url&&/^https?:/.test(r.url()))errors.push(r.url())});
 p.on('console',m=>{if(m.type()==='error'||m.text().startsWith('loading '))console.log(m.text().slice(0,320))});
 await p.addInitScript(()=>{
   let x=7331;Math.random=()=>((x=Math.imul(1664525,x)+1013904223>>>0)/4294967296);
   localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'high',viewScale:1,resolution:1,shadows:true,shadowQuality:'auto',reflections:'auto',timeOfDay:12,timeMode:'fixed',clouds:true,trafficDensity:1,passengerRate:1,volMaster:0,voiceAnnounce:false,weather:'clear',driverSeed:7331}));
 });
 await p.goto(url,{waitUntil:'domcontentloaded'});
 console.log(await p.title());
 await p.waitForFunction(()=>window.__bussim?.city);
 console.log('city loaded',await p.locator('body').innerText().then(s=>s.slice(0,220)));
 await p.evaluate(()=>{__bussim.garage.stop();document.querySelector('.t1-open').click()});
 console.log('setup visible');
 await p.locator('.t1-setup select.direction').selectOption('1');
 await p.locator('.t1-setup select.board').selectOption('8');
 await p.locator('.t1-setup [data-role=manual]').evaluate(el=>el.click());
 await p.screenshot({path:out+'/01-menu.png'});
 if(process.env.MENU_ONLY){
   console.log('page errors or remote loads',errors);assert.deepEqual(errors,[]);
 } else {
 await p.locator('.t1-setup .launch').evaluate(el=>el.click());console.log('launch requested');
 await p.waitForFunction(()=>{
   if(window.__bussim?.explore?.mode==='tram')return true;
   const status=document.body.innerText.slice(-100);
   if(status!==window.lastMsg){console.log('loading '+status);window.lastMsg=status}
   return false;
 },undefined,{polling:1500});
 console.log('service launched');
 await p.evaluate(()=>{
   const g=__bussim.explore,r=g.renderer;
   r.setAnimationLoop(null);
   Object.assign(window,{g,r,t:g.state.t,b:g.state});
   for(let j=0;j<6;j++)g.update(.05,true);
 });
 for(const [name,view,yaw,pitch,zoom] of [['02-cab',0,0,.15,1],['03-crossing',1,-.85,.58,1.68],['04-track',1,2.45,.35,1.49]]){
   console.log(name,await p.evaluate(([view,yaw,pitch,zoom])=>{
     b.setView(view);Object.assign(b,{yaw,pitch,zoom});b.controls();
     if(view===1&&!b.clean)b.action('hud');
     b.updateCamera(0);b.refresh?.();r.render(g.scene,g.camera);
     return {time:t.clock,stop:t.i,view:b.view,draws:r.info.render.calls,triangles:r.info.render.triangles};
   },[view,yaw,pitch,zoom]));
   await p.screenshot({path:out+'/'+name+'.png'});
 }
 console.log('page errors or remote loads',errors);assert.deepEqual(errors,[]);
 }
} finally{await browser.close()}
