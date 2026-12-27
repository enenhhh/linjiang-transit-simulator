// Play an ordinary file:// release with TOUCH, no ?debug, no manual simulation
// step, no gl.finish/readPixels, no forged frame timestamps. rAF is delivered
// callbacks (not panel scan-out); draw counters and long tasks are diagnostic.
import {chromium} from 'playwright';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path'; import {pathToFileURL} from 'node:url'; import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [html,out,mode='bus',q='low',sampleSecs='20']=process.argv.slice(2);
const nativePreset=process.argv.includes('--native-preset');
// Optional external timing only. Do not wrap draw calls/buffer uploads, sample
// gameplay text, query memory or attach a long-task observer on this path.
// Results from different probe modes are not an apples-to-apples comparison.
const cadenceOnly=process.argv.includes('--cadence-only');
assert(html&&out&&['bus','bus-moving','roam','roam-walk','metro','tram','tram-auto','ride102'].includes(mode)&&['low','high'].includes(q));
const deviceSample=process.argv.includes('--device-sample'), cpuProfile=process.argv.includes('--cpu-profile');
const activeArm=process.argv.includes('--arm-while-playing'),advancedGpu=process.argv.includes('--device-gpu');
let activePage,stage='open';const milestone=k=>{stage=k;console.log(JSON.stringify({event:k,ms:Date.now()-t0}));};
const expectedVer=(process.argv.find(x=>x.startsWith('--expected-version='))||'--expected-version=2026122601').split('=')[1];
const requestedSecs=+sampleSecs;assert(requestedSecs>=5&&requestedSecs<=900);const seconds=deviceSample?Math.max(32,requestedSecs):requestedSecs;
mkdirSync(out,{recursive:true});const t0=Date.now(),errors=[],net=[];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--enable-precise-memory-info']});
try{
 const ctx=await browser.newContext({viewport:{width:844,height:390},isMobile:true,hasTouch:true,deviceScaleFactor:2,locale:'zh-CN',timezoneId:'Asia/Shanghai',offline:true});
 const p=activePage=await ctx.newPage();p.setDefaultTimeout(240000);
 p.on('pageerror',e=>errors.push(String(e))); p.on('request',r=>{if(/^https?:|^wss?:/.test(r.url()))net.push(r.url())});
 await p.addInitScript(({q,mode,nativePreset,cadenceOnly})=>{
   let n=0x1445ae2;Math.random=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296);
   localStorage.setItem('bussim.settings.v1', JSON.stringify({rev:11,quality:q,viewScale:.75,resolution:1,shadows:nativePreset||q==='high',shadowQuality:nativePreset||q==='high'?'auto':'off',reflections:nativePreset||q==='high'?'auto':'static',clouds:true,timeOfDay:12+7/60,timeMode:'fixed',weather:'clear',maxBuses:36,trafficDensity:1,passengerRate:1,showFps:true,volMaster:0,voiceAnnounce:false,driverSeed:365102}));
   const w=window.__localEntryProbe={draws:0,uploadBytes:0,uploads:0,armed:false,frames:[],long:[],times:[],last:0};
   if(!cadenceOnly){for(const key of ['drawElements','drawElementsInstanced','drawArrays','drawArraysInstanced']){
     const orig=WebGL2RenderingContext.prototype[key];
     WebGL2RenderingContext.prototype[key]=function(...x){if(w.armed)w.draws++;return orig.apply(this,x);};
   }
   const orig=WebGL2RenderingContext.prototype.bufferSubData;
   WebGL2RenderingContext.prototype.bufferSubData=function(target,off,buf,start,len){if(w.armed){w.uploads++;w.uploadBytes+=len==null?buf.byteLength:len*(buf.BYTES_PER_ELEMENT||1);}return orig.apply(this,arguments);};
   if(PerformanceObserver.supportedEntryTypes.includes('longtask'))new PerformanceObserver(list=>{
     if(w.armed)for(const e of list.getEntries())if(e.startTime>=w.start)w.long.push([e.startTime,e.duration]);
   }).observe({type:'longtask',buffered:false});}
   const watch=t=>{if(w.armed){if(w.last)w.frames.push(cadenceOnly?{dt:t-w.last}:{dt:t-w.last,draws:w.draws,uploadBytes:w.uploadBytes,uploads:w.uploads,heap:performance.memory?.usedJSHeapSize,hudKmh:mode==='bus-moving'?Number(document.querySelector('[data-r=spd]')?.textContent):null});w.last=t;w.draws=w.uploads=w.uploadBytes=0;}requestAnimationFrame(watch);};requestAnimationFrame(watch);
 },{q,mode,nativePreset,cadenceOnly});
 await p.goto(pathToFileURL(resolve(html)).href,{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>document.querySelector('.mm-quick')&&!document.getElementById('loading'));
 const menuReady=(Date.now()-t0)/1000;console.log(JSON.stringify({event:'menu',mode,q,menuReady}));
 const tap=async s=>p.locator(s).first().tap();
 if(deviceSample&&!activeArm){
   await p.locator('.mm-item').filter({hasText:'设置'}).tap();
   await tap(advancedGpu?'.perf-sample-gpu':'.perf-sample-arm');
   assert.equal(await p.locator('.perf-sample-arm').getAttribute('aria-pressed'),'true');
   await tap('.set-head .primary');
 }
 const entry=Date.now();
 if(mode==='bus'||mode==='bus-moving')await tap('.mm-quick-btns .primary');
 if(mode==='roam'||mode==='roam-walk')await p.locator('.mm-item').filter({hasText:'城市漫游'}).tap();
 if(mode==='metro'){await p.locator('.mm-item').filter({hasText:'驾驶地铁'}).tap();await tap('.metro-setup .ride-setup-actions .primary');}
 if(mode==='tram' || mode==='tram-auto'){await tap('.t1-open');await tap('.t1-setup [data-role='+ (mode==='tram-auto'?'auto':'manual')+']');await tap('.t1-setup .launch');}
 if(mode==='ride102'){
   await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();
   await tap('.ride-line-open');await p.locator('.ride-line-query').fill('102路');
   const row=p.locator('.ride-line-option').filter({has:p.locator('.ln-badge',{hasText:/^102路$/})});
   assert.equal(await row.count(),1,'One exact numeric route is required');await row.tap();
   assert.equal(await p.locator('.ride-line-open .ln-badge').innerText(),'102路');
   await p.getByRole('button',{name:'开始乘坐'}).tap();
 }
 const sel={bus:'#hud','bus-moving':'#hud',roam:'.xp-ui','roam-walk':'.xp-ui',metro:'.md-hud',tram:'.tram-hud','tram-auto':'.tram-hud',ride102:'.xp-ui'}[mode];
 await p.waitForFunction(sel=>document.querySelector(sel)&&!document.getElementById('loading')&&!document.getElementById('app').inert,sel);
 const gameReady=(Date.now()-entry)/1000; console.log(JSON.stringify({event:'playing',mode,q,gameReady}));await p.waitForTimeout(5000);
 // Optional actual normal-difficulty bus drive: read the public cab indicator,
 // follow its neutral/parking/low-voltage/start interlocks and depress accelerator.
 // No debug internals, forced speed, collision changes or injected player pose.
 if(mode==='bus-moving'){
   milestone('reading-cab');const phase=()=>p.locator('[data-r=cabPanel]').getAttribute('data-phase');
   if((await phase())!=='ready'){
     milestone('selecting-neutral');await p.locator('#hud [data-a=gear][data-p=N]').first().tap({timeout:20000});if(await phase()==='off')await p.keyboard.press('v');
     milestone('await-aux');await p.waitForFunction(()=>document.querySelector('[data-r=cabPanel]')?.dataset.phase==='aux',null,{timeout:60000});
     if((await p.locator('[data-r=cabGuide]').textContent()).includes('施加驻车'))await p.keyboard.press('f');
     await p.waitForFunction(()=>document.querySelector('[data-r=cabGuide]')?.textContent==='按启动键',null,{timeout:60000});
     milestone('await-ready');await p.keyboard.press('i');await p.waitForFunction(()=>document.querySelector('[data-r=cabPanel]')?.dataset.phase==='ready',null,{timeout:90000});
   }
   milestone('selecting-drive');await p.locator('#hud [data-a=gear][data-p=D]').first().tap({timeout:20000});
   await p.waitForFunction(()=>document.querySelector('[data-a=gear][data-p=D]')?.classList.contains('on'),null,{timeout:30000});
   if((await p.locator('[data-r=cabGuide]').textContent()).includes('解除驻车'))await p.keyboard.press('f');
   milestone('await-forward-motion');await p.keyboard.down('w');await p.waitForFunction(()=>parseFloat(document.querySelector('[data-r=spd]')?.textContent)>1,null,{timeout:75000});
 }
 if(mode==='roam-walk'){await p.keyboard.down('w');
   await p.waitForFunction(()=>parseFloat(document.querySelector('.xp-speed b')?.textContent)>0,null,{timeout:50000});
 }
 if(deviceSample&&activeArm){
   if(!['bus','bus-moving'].includes(mode))throw Error('In-play pause route currently covers bus');
   if(mode==='bus-moving')await p.keyboard.up('w');
   milestone('pause-for-sample');await p.keyboard.press('Escape');await tap('.pause-screen [data-a=settings]');
   await tap(advancedGpu?'.perf-sample-gpu':'.perf-sample-arm');await tap('.set-head .primary');await tap('.pause-screen [data-a=resume]');
   if(mode==='bus-moving')await p.keyboard.down('w');
 }
 const pre=await p.evaluate(()=>{const cvs=[...document.querySelectorAll('canvas')].sort((a,b)=>b.width*b.height-a.width*a.height);return {canvases:cvs.slice(0,5).map(x=>[x.width,x.height]),debug:!!window.__bussim,coarse:matchMedia('(pointer:coarse)').matches,dpr:devicePixelRatio,agent:navigator.userAgent,rev:localStorage.getItem('bussim.settings.v1')}});
 assert.equal(pre.debug,false);
 const hudBefore=await p.locator(sel).innerText({timeout:30000});
 if(mode==='tram-auto')assert(/ATO\s*自动/.test(hudBefore),'Visible T1 ATO mode required');
 const cdp=cpuProfile?await ctx.newCDPSession(p):null;
 if(cdp){await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:1000});await cdp.send('Profiler.start');}
 milestone('measurement');const live=await p.evaluate(async sec=>{
   const w=window.__localEntryProbe;w.armed=true;w.start=performance.now();await new Promise(r=>setTimeout(r,sec*1000));
   w.armed=false;return {ms:performance.now()-w.start,frames:w.frames,longTasks:w.long,lagNote:document.querySelector('.sim-clock-lag')?.textContent??null};
 },seconds);
 if(cdp){
   const {profile}=await cdp.send('Profiler.stop');
   // Never embed private host paths in the user-facing profile; original
   // line/column in the standalone HTML remain sufficient to inspect hotspots.
   for(const n of profile.nodes)if(n.callFrame.url.startsWith('file:'))n.callFrame.url=n.callFrame.url.split('/').at(-1);
   writeFileSync(out+'/main-thread.cpuprofile',JSON.stringify(profile));
   const top=profile.nodes.filter(n=>n.hitCount).sort((a,b)=>b.hitCount-a.hitCount).slice(0,35).map(n=>({function:n.callFrame.functionName,line:n.callFrame.lineNumber,col:n.callFrame.columnNumber,hitCount:n.hitCount}));
   writeFileSync(out+'/cpu-top.json',JSON.stringify({windowUs:profile.endTime-profile.startTime,total:profile.samples?.length,top},null,2));
   await cdp.detach();
 }
 if(mode==='bus-moving'||mode==='roam-walk')await p.keyboard.up('w');
 const hudAfter=await p.locator(sel).innerText({timeout:30000});
 if(deviceSample)await p.waitForFunction(()=>!!JSON.parse(localStorage.getItem('bussim.local-frame-sample.v1'))?.frame?.seconds,null,{timeout:25000});
 const deviceReceipt=deviceSample?await p.evaluate(()=>JSON.parse(localStorage.getItem('bussim.local-frame-sample.v1'))):null;
 if(deviceSample){assert.ok(deviceReceipt?.frame.seconds>=30);assert.ok(deviceReceipt?.frame.intervals>=1);assert.equal(deviceReceipt.version,expectedVer);if(advancedGpu)assert.equal(typeof deviceReceipt.phases?.gpu?.supported,'boolean');if(mode==='metro'){assert(deviceReceipt.phases.stages.railOps);assert(deviceReceipt.phases.stages.railView);}}
 const screenshot=mode+'-'+q+'.png';await p.screenshot({path:out+'/'+screenshot,timeout:120000});
 const stat=(list)=>{const a=list.filter(Number.isFinite).sort((x,y)=>x-y);if(!a.length)return null;const at=k=>+a[Math.ceil(a.length*k)-1].toFixed(2);return {n:a.length,mean:+(a.reduce((s,v)=>s+v,0)/a.length).toFixed(2),p50:at(.5),p95:at(.95),p99:at(.99),max:a.at(-1)}};
 const f=live.frames;assert(f.length>=2);const summary={hudDrivingKmh:stat(f.map(x=>x.hudKmh).filter(Number.isFinite)),observedRafHz:+(1000*f.length/f.reduce((s,k)=>s+k.dt,0)).toFixed(2),rafIntervalMs:stat(f.map(x=>x.dt)),draws:stat(f.map(x=>x.draws)),uploadKB:stat(f.map(x=>x.uploadBytes/1024)),uploads:stat(f.map(x=>x.uploads)),heapMiB:stat(f.map(x=>x.heap/1048576).filter(Number.isFinite)),longTaskMs:stat(live.longTasks.map(k=>k[1])),lagNote:live.lagNote};
 const result={method:'Real-time rAF without synthetic tick or readback. Cloud SwiftShader, not Mate60 FPS. See probeMode.',probeMode:cadenceOnly?'rAF-only: no GL wrappers, HUD/memory/longtask reads in timed interval':'instrumented draw/upload counters',mode,q,requestedSecs,observedTargetSecs:seconds,cpuProfile,created:new Date().toISOString(),chromium:browser.version(),sha256:createHash('sha256').update(readFileSync(html)).digest('hex'),menuReadySeconds:menuReady,openToPlayingSeconds:gameReady,pre,summary,deviceReceipt,hudBefore,hudAfter,live,screenshot,errors,network:net};
 writeFileSync(out+'/'+mode+'-'+q+'.json',JSON.stringify(result,null,2));console.log(JSON.stringify({mode,q,gameReady,summary,errors,net}));
 assert.equal(errors.length,0);assert.equal(net.length,0);
}catch(e){if(activePage&&!activePage.isClosed()){
 const visible=await activePage.evaluate(()=>({cab:[...document.querySelectorAll('[data-r=cabPanel],[data-r=cabGuide],[data-r=spd],[data-a=gear],[data-a=cabPower],[data-a=cabStart],.pause-screen,.set-head')].map(e=>({r:e.dataset.r,a:e.dataset.a,p:e.dataset.p,phase:e.dataset.phase,on:e.className,rect:[e.clientWidth,e.clientHeight],txt:e.textContent.slice(0,90)})),active:document.activeElement?.outerHTML.slice(0,160)})).catch(()=>null);
 writeFileSync(out+'/test-failure.json',JSON.stringify({stage,message:String(e),visible,errors,remoteRequests:net.length},null,2));await activePage.screenshot({path:out+'/test-failure.png',timeout:10000}).catch(()=>{});
}throw e;}finally{await browser.close();}
