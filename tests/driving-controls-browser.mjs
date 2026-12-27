// Real offline HTML, actual menu + touchscreen pedals. Fixed update intervals
// test controller semantics; not a device FPS benchmark. Usage: BUSSIM_HTML=... node ...
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {writeFileSync} from 'node:fs';
const old=process.argv.includes('--baseline'),browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,offline:true});
 const errors=[],external=[];p.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url());});p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(125000);
 await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'low',resolution:.60,viewScale:.5,shadows:false,
  reflections:'static',clouds:false,timeMode:'fixed',timeOfDay:11,weather:'clear',voiceAnnounce:false,passengerRate:0,trafficDensity:.15,controlMode:'touch',difficulty:'easy',
  busByLine:{0:'e12'},lineId:0,busType:'e12'})));
 const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);url.search='debug';
 await p.goto(url.href);await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
 await p.evaluate(()=>{const a=window.__bussim,r=a.renderer,original=r.setAnimationLoop.bind(r);
  r.setAnimationLoop=fn=>{if(!fn)original(null);}; Object.assign(a.settings,{maxCars:0,maxBikes:0,maxBuses:0,maxPeds:0});});
 console.log('menu ready');const start=p.locator('.mm-quick-btns button.primary');await start.tap();
 await p.waitForFunction(()=>window.__bussim?.game?.clock&&document.querySelector('[data-r=pthr]')&&!document.querySelector('#loading'));
 console.log('driving ready');const identity=await p.evaluate(()=>{const a=window.__bussim;a.renderer.setAnimationLoop(null);const g=a.game;return {line:g.line.name,model:g.typeKey};});
 const session=await p.context().newCDPSession(p),runs=[];
 for(const [selector,name] of [['pthr','throttle'],['pbrake','brake']])for(const hz of [30,120,144]){
  const box=await p.locator('[data-r='+selector+']').boundingBox();assert.ok(box);
  const x=box.x+box.width*.5,y=box.y+box.height-(box.height-6)*.05; // actual pointer position, fractional CSS pixels
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  const r=await p.evaluate(([hz,name])=>{const g=window.__bussim.game;
   const raw=g.input.touch[name],start=g.phys.speed;for(let i=0;i<hz;i++)g.update(1/hz);
   return {hz,name,raw,value:g.input.state[name],source:g.input.state.source,speed0:start,speed1:g.phys.speed};
  },[hz,name]);runs.push(r);assert.equal(r.source,'touch');assert.ok(r.raw>.03&&r.raw<.07,JSON.stringify(r));
  if(!old || hz===30)assert.ok(Math.abs(r.value-r.raw)<1e-4,JSON.stringify(r));else assert.equal(r.value,0,JSON.stringify(r));
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await p.evaluate(()=>{const g=window.__bussim.game;for(let i=0;i<40;i++)g.update(1/30);});
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);const result={identity,runs,errors,external,mode:'offline landscape mobile Chromium, true touch events, real game.update at fixed simulation Hz; not phone FPS'};
 console.log(JSON.stringify(result));if(process.env.REPORT_PATH)writeFileSync(process.env.REPORT_PATH,JSON.stringify(result,null,2)+'\n');
}finally{await browser.close();}
