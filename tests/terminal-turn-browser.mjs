// npm run build:single; CHROMIUM_PATH=/path/to/chromium node tests/terminal-turn-browser.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:[
 '--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage',
]});
try {
 const page=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true,offline:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
   rev:11,quality:'low',resolution:.6,shadowQuality:'off',reflections:'off',clouds:false,timeMode:'fixed',timeOfDay:12,
 })));
 await page.goto(new URL('../dist_single/index.html?debug',import.meta.url).href);
 await page.waitForFunction(()=>window.__bussim?.city && document.querySelector('.mm-quick'),null,{timeout:120000});
 await page.locator('.mm-item').filter({hasText:'城市漫游'}).tap({timeout:120000});
 await page.waitForFunction(()=>window.__bussim.explore && !document.querySelector('#loading'),null,{timeout:120000});
 const result=await page.evaluate(()=>{
   const runtime=window.__bussim,g=runtime.explore,t=g.traffic, city=g.city;
   runtime.renderer.setAnimationLoop(null);
   for(const b of t.buses.slice())t._removeBus(b);
   t._ops.plans=[];t.settings={...t.settings,maxCars:0,maxBikes:0,maxPeds:0,maxBuses:0};
   const line=city.lines.find(l=>l.name==='1路'), b=t._addBus(line,false,0);
   b.stopIdx=b.geo.stopAt.length; b.s=b.geo.stopAt.at(-1).s-5.1;
   b.state='layover';b.dwell=24.95;b.passengers.length=0;t._placeBus(b);
   Object.assign(g.player,{x:b.x+21,z:b.z+21,v:0});
   const mesh=[];
   let maxStep=0,maxYaw=0,driven=0,vanished=false;
   for(let i=0;i<8500&&!b.rev;i++){
     const {x,z,h}=b;
     t.update(.1,{player:{x:x+27,z:z+34,h,ped:true,noHash:true},timeOfDay:12});
     const d=Math.hypot(b.x-x,b.z-z);
     driven+=d;maxStep=Math.max(maxStep,d);
     maxYaw=Math.max(maxYaw,Math.abs(Math.atan2(Math.sin(b.h-h),Math.cos(b.h-h))));
     vanished ||= !t.buses.includes(b) || !b.mesh?.visible;
     if(i===0||i===35||b.rev){mesh.push([b.id,b.mesh?.position.x,b.mesh?.position.z]);}
   }
   return {driven,maxStep,maxYaw,vanished,first:b.curStop,to:line.stopsBack[0],rev:b.rev, mesh};
 });
 assert(result.rev && result.first===result.to && result.driven>40,JSON.stringify(result));
 assert(!result.vanished && result.maxStep<2.3 && result.maxYaw<.32,JSON.stringify(result));
 assert.equal(new Set(result.mesh.map(v=>v[0])).size,1);
 assert.deepEqual(errors,[]);
 console.log('verified offline UI→roam→continuous full rendered bus',result);
}finally{await browser.close();}
