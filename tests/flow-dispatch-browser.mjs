// User entry-point and read-only ledger/UI parity test; no invented rows or totals.
// CHROMIUM_PATH=... FLOW_SHOTS=... BUSSIM_HTML=... node tests/flow-dispatch-browser.mjs
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const dir=process.env.FLOW_SHOTS;if(dir)await mkdir(dir,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
const page=await browser.newPage({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true,offline:true,locale:'zh-CN'});
page.setDefaultTimeout(180000);
const errors=[],remote=[],report={browser:browser.version(),widths:[]};
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url())});
const snap=async name=>{if(dir)await page.screenshot({path:dir+'/'+name+'.png',timeout:60000});};
const l=s=>page.locator(s);
const progress=(s)=>console.log(new Date().toISOString(),s);
try{
 await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({quality:'low',resolution:.65,shadows:false,reflections:'off',clouds:false,volMaster:0,timeMode:'auto',timeOfDay:8,timeScale:4,rev:11})));
 const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);url.search='debug';
 await page.goto(url.href);await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick')&&!document.getElementById('loading'));
 progress('首页已加载');await l('.mm-ops-entry').tap();await l('.ops-flow-toggle').tap();
 assert.equal(await l('.of-metric').count(),8);
 assert.match(await l('.of-note').innerText(),/尚未开始/);assert.equal(await l('.of-map circle').count(),0);
 assert.equal(await l('.of-chart circle').count(),0);
 for(const [width,height] of [[844,390],[390,844],[320,568],[568,320],[1366,768]]){
   await page.setViewportSize({width,height});
   const sizes=await page.evaluate(()=>Object.fromEntries(['.ops-header','.ops-flow','.of-metrics','.of-ranges','.of-pair','.of-map-actions','.of-selects'].map(s=>{const x=document.querySelector(s),b=x.getBoundingClientRect();return[s,{o:x.scrollWidth-x.clientWidth,left:b.left,right:b.right,width:b.width}]})));
   for(const [sel,b] of Object.entries(sizes))assert(b.left>=-1&&b.right<=width+1&&b.width>0&&b.o<=2,JSON.stringify({width,height,sel,b}));
   report.widths.push(width);
 }
 await snap('01-home-observatory-before-sampling');await l('.ops-flow-toggle').tap();await l('.ops-row').first().waitFor();assert.equal(await l('.ops-flow').isVisible(),false);
 await l('.ops-close').tap();await page.setViewportSize({width:844,height:390});await l('.mm-item').filter({hasText:'城市漫游'}).tap();
 await page.waitForFunction(()=>window.__bussim?.explore?.metroOps?.flow?.ready&&!document.getElementById('loading'));
 progress('真实漫游场景已出现');await l('.xp-ui [data-a=pause]').tap();await l('.xp-pause .ops-pause').tap();await l('.ops-flow-toggle').tap();
 assert.equal(await l('.ops-mode').innerText(),'实况快照');assert.match(await l('.of-note').innerText(),/冻结/);
 const audit=async()=>{
   const val=await page.evaluate(()=>{
     const s=window.__bussim.flowSnapshot??window.__bussim.explore.metroOps.flow.snapshot();
     const ui=Object.fromEntries([...document.querySelectorAll('.of-metric')].map(e=>[e.dataset.measure,e.querySelector('strong').innerText.replaceAll(',','')]));
     return {ui,now:s.now,waiting:s.waiting,onboardBus:s.onboardBus,onboardMetro:s.onboardMetro,denied:s.denied,boardings:s.boardings,vehicles:s.vehicles.length,boardCheck:s.lines.reduce((a,e)=>a+e.boardings,0),waitCheck:s.stops.reduce((a,e)=>a+e.waiting,0),onCheck:s.vehicles.reduce((a,e)=>a+e.onboard,0),dirCheck:s.directions.reduce((a,e)=>a+e.boardings,0),plan:s.planner,cells:document.querySelectorAll('.of-map circle').length};
   });
   for(const key of ['waiting','onboardBus','onboardMetro','boardings','denied'])assert.equal(parseInt(val.ui[key],10),val[key],key);
   assert.equal(val.boardings,val.boardCheck);assert.equal(val.waiting,val.waitCheck);assert.equal(val.onboardBus+val.onboardMetro,val.onCheck);assert.equal(val.boardings,val.dirCheck);
   return val;
 };
 report.opened=await audit();progress('自然运行快照 '+JSON.stringify(report.opened));
 // Advance only PUBLIC clock + train updates, in game seconds, without generating
 // test passengers or altering ledger totals. Keep 3D paused for fast deterministic coverage.
 await l('.ops-close').tap();const fast=await page.evaluate(async({seconds})=>{
   const e=window.__bussim.explore,f=e.metroOps.flow,start=f.now;
   let yields=0;const pulse=[],extra=[];
   for(let i=1;i<=seconds;i+=4){
     const goal=start+Math.min(i+3,seconds);
     const t=performance.now();f.advanceTo(goal);pulse.push(performance.now()-t);for(let p=0;f.now<goal&&p<2000;p++){const t=performance.now();f.pump(5);extra.push(performance.now()-t);if(p%10===0)await new Promise(r=>setTimeout(r,0));}
     e.metroOps.update(1,{clockOwner:false,timeOfDay:((goal/3600)%24),focus:e.player});
     if(i%8===1){await new Promise(r=>setTimeout(r,0));yields++;}
   }
   for(let n=0;n<800&&f.snapshot().planner.backlog>0;n++)await new Promise(r=>setTimeout(r,10));
   const ms=a=>{a.sort((x,y)=>x-y);const q=x=>+(a[Math.min(a.length-1,Math.floor(a.length*x))]||0).toFixed(2);return {calls:a.length,median:q(.5),p95:q(.95),max:q(1)};};
   return {source:'Production CityFlow.advanceTo + physical MetroOps.update, rendering paused; no injected ridership. CPU timings are simulated-clock calls, not frame presentation.',seconds:f.now-start,yields,advanceToMs:ms(pulse),extraBudgetPumpMs:ms(extra)};
 },{seconds:Number(process.env.FLOW_SAMPLE_SECONDS||600)});
 report.accelerated=fast;progress('生产时钟快进 '+JSON.stringify(fast));
 await l('.xp-pause .ops-pause').tap();await l('.ops-flow-toggle').tap();report.sample=await audit();
 progress('实况调度快照 '+JSON.stringify(report.sample));
 assert(report.sample.boardings>0,'采样期间无人真实上车');
 assert(report.sample.plan.routes>0);assert.equal(report.sample.plan.workerErrors,0);assert.equal(report.sample.plan.fallback,0);
 assert.equal(report.sample.plan.backlog,0,'静置后仍有未完成的路由计算');
 assert(await l('.of-chart circle').count()<=1+Math.ceil(fast.seconds/3600),'不应从零点伪造开局前的曲线');
 assert(report.sample.cells>0,'实况候车热图为空');
 await page.setViewportSize({width:1100,height:720});await snap('02-live-observatory');
 await l('[data-range="早高峰"]').tap();assert.equal(await l('[data-range="早高峰"]').getAttribute('aria-pressed'),'true');
 assert.match(await l('.of-chart svg').textContent(),/05:00/);await l('[data-heat="上车人次"]').tap();assert(await l('.of-map circle').count()>0);
 await l('[data-rank="站点"]').tap();assert(await l('.of-rank li').count()>0);
 await l('[data-rank="车辆"]').tap();assert(await l('.of-rank li').count()>0);await l('.of-find').fill('不存在的车队');assert.equal(await l('.of-rank li').count(),0);
 await l('.of-find').fill('');await l('.of-dhour').selectOption(String(Math.floor(report.sample.now/3600)%24));await l('.of-dline').selectOption({label:'102路'});
 await page.setViewportSize({width:390,height:844});await l('.of-directions').scrollIntoViewIfNeeded();await snap('03-live-directions-phone');
 await l('.of-dline').selectOption({index:0});
 await page.setViewportSize({width:844,height:390});await page.evaluate(()=>document.querySelector('.ops-flow').scrollTop=0);await snap('04-live-mobile-landscape');
 await l('.ops-flow-toggle').tap();assert.equal(await l('.ops-mode').innerText(),'暂停快照');await l('.ops-close').tap();
 assert.equal(await page.evaluate(()=>window.__bussim.explore.paused),true);
 assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);report.errors=errors;report.remoteRequests=remote;
 if(dir)await writeFile(dir+'/browser-report.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));console.log('Flow observatory offline UI PASS');
}finally{await browser.close();}
