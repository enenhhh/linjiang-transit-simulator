// Actual offline mobile touch entry, then allow the production passenger
// worker and receipt scheduler to settle the opening clock without advancing
// the game clock or injecting any fabricated passenger.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [html,out]=process.argv.slice(2);mkdirSync(out,{recursive:true});
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--autoplay-policy=user-gesture-required']});
try{
 const p=await b.newPage({viewport:{width:1160,height:522},isMobile:true,hasTouch:true,deviceScaleFactor:1,locale:'zh-CN',timezoneId:'Asia/Shanghai',offline:true});
 p.setDefaultTimeout(180000);const errors=[],network=[];
 p.on('pageerror',e=>{errors.push(e.message);console.log('ERROR',e.message)});p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
 await p.addInitScript(()=>{
  localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:12,quality:'medium',resolution:1,shadows:true,reflections:'static',weather:'clear',difficulty:'easy',timeMode:'fixed',timeOfDay:8,timeScale:4,eventDay:'workday',voiceAnnounce:false,volMaster:.65,controlMode:'touch',driverSeed:7331}));
  let last='';window.__settle={tasks:[],stages:[]};
  try{new PerformanceObserver(q=>{for(const t of q.getEntries())__settle.tasks.push([t.startTime,t.duration]);}).observe({type:'longtask',buffered:true});}catch{}
  document.addEventListener('DOMContentLoaded',()=>{const read=()=>{const d=document.querySelector('#loading #lj-step');const v=document.querySelector('#loading .lj-count b');const key=(v?.textContent||'')+' '+(d?.textContent||'');
   if(key!==last){__settle.stages.push([performance.now(),key]);last=key;}};new MutationObserver(read).observe(document.body,{childList:true,subtree:true,characterData:true});read();});
 });
 await p.goto(pathToFileURL(resolve(html))+'?debug',{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>window.__bussim?.city&&!document.querySelector('#loading')&&document.querySelector('.mm-home'));
 await p.screenshot({path:out+'/menu.png'});
 await p.locator('.mm-item').filter({hasText:'出车运营'}).tap();
 await p.locator('.dp-search').fill('社区7');
 const line=await p.evaluate(()=>__bussim.city.lines.find(l=>l.name==='社区7').id);
 await p.locator('.ln-row[data-id="'+line+'"]').tap();
 await p.getByRole('button',{name:'线路起点',exact:true}).tap();
 const enter=await p.evaluate(()=>performance.now());await p.getByRole('button',{name:'发车',exact:true}).tap();
 try{await p.waitForFunction(()=>!!document.querySelector('#loading'),{timeout:2500});await p.screenshot({path:out+'/loading.png'});}catch{}
 await p.waitForFunction(()=>__bussim.game?.phys&&__bussim.game.simClock&&!document.querySelector('#loading'));
 const entry=await p.evaluate(()=>{
  const G=__bussim.game,F=G.cityFlow;
  const report=()=>{const l=F.live;return {t:performance.now(),now:F.now,target:F.target,backlog:F.pending.size,queued:F.receipts?.length-F.receiptHead,totals:{...l},line:G.line.name,stations:G.line.stops.slice(0,5).map(i=>({station:G.city.stops[i].name,waiting:F.waiting(i),line:F.waitingByLine(i,G.line.id)})),conserved:l.generated===['planning','walking','waiting','bus','metro','tram','hireWait','hireRide','completed','abandoned'].reduce((s,k)=>s+(l[k]||0),0)}};
  window.__settleReport=report;return {entry:report(),history:F.warm};
 });
 console.log('entry',JSON.stringify(entry));
 // A real running game first. Save a genuine cockpit frame before pausing.
 await p.screenshot({path:out+'/driver.png'});
 const result=await p.evaluate(async()=>{
  const G=__bussim.game,F=G.cityFlow,reports=[__settleReport()];const t=performance.now();
  // Pause via the production method to hold the exact opening target while
  // the existing worker and scheduler continue processing queued trips.
  G.setPaused(true);
  while((F.pending.size||F.live.planning||F.now<F.target)&&performance.now()-t<22000){
   await new Promise(r=>setTimeout(r,200));reports.push(__settleReport());
  }
  const elapsed=performance.now()-t,final=__settleReport(),tasks=__settle.tasks.filter(([s,d])=>s>=t&&s<=final.t).map(([,d])=>d);
  G.setPaused(false);return {final,reports,elapsed,longTasks:tasks,stages:__settle.stages};
 });
 console.log('settle',JSON.stringify({...result,reports:undefined,stages:undefined}));
 // Real touch pedal with the final integrated input timing. The software
 // GPU may not present every physics tick, but the control must be applied
 // and never remain held after release.
 const inputStart=await p.evaluate(()=>({speed:__bussim.game.phys.speed,sim:__bussim.game.simT}));
 const pedal=p.locator('[data-r="pthr"]'),rect=await pedal.boundingBox();
 const cdp=await p.context().newCDPSession(p);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x+rect.width/2,y:rect.y+rect.height*.1,id:1,radiusX:4,radiusY:4}]});
 await p.waitForTimeout(1800);
 const pressed=await p.evaluate(()=>({speed:__bussim.game.phys.speed,sim:__bussim.game.simT,throttle:__bussim.game.input.touch?.throttle,ready:__bussim.game.driverPower.ready}));
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await p.waitForTimeout(1600);
 const released=await p.evaluate(()=>({speed:__bussim.game.phys.speed,sim:__bussim.game.simT,throttle:__bussim.game.input.touch?.throttle,ready:__bussim.game.driverPower.ready}));
 const driving={inputStart,pressed,released};console.log('touch drive',JSON.stringify(driving));
 const doc={enter,entry,ready:entry.entry.t,entryMs:entry.entry.t-enter,...result,driving,errors,network};
 writeFileSync(out+'/settle.json',JSON.stringify(doc));assert(entry.entry.conserved&&result.final.conserved);assert.deepEqual(errors,[]);assert.deepEqual(network,[]);assert(pressed.throttle>0&&released.throttle===0,'actual touch pedal state did not respond/release');assert(result.final.backlog===0&&result.final.totals.planning===0,'opening pending trips did not settle within 22s');
}finally{await b.close()}
