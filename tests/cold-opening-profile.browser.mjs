// Diagnostic, not FPS. Actual offline loading and game frame, detailed nested
// inclusive timings + CPU profile. In fixed mode WebGL submits are disabled;
// real scene, initial dispatch, physics, state and UI all stay enabled.
import {chromium} from 'playwright';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {seedPage} from './perf-p0-page.mjs';
const [out,...files]=process.argv.slice(2);if(!files.length)throw Error('output dir, html...');mkdirSync(out,{recursive:true});
const cfg={seed:7331,density:1,quality:'medium'};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--enable-precise-memory-info','--autoplay-policy=no-user-gesture-required']});
for(const [i,file] of files.entries()){
 const context=await browser.newContext({offline:true,viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true,locale:'zh-CN',timezoneId:'Asia/Shanghai'});const page=await context.newPage();page.setDefaultTimeout(180000);
 const errors=[],external=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>{if(/^https?:|^wss?:/.test(r.url()))external.push(r.url())});
 await page.addInitScript(seedPage,cfg);
 await page.goto(pathToFileURL(resolve(file)).href+'?debug');
 await page.waitForFunction(()=>window.__bussim?.city&&!document.querySelector('#loading'));
 const prep=await page.evaluate(async cfg=>{
   const a=__bussim,r=a.renderer; a.garage.stop(); a.settings.driverSeed=cfg.seed;window.seedReplay();
   const plan=a.city.lines.find(l=>l.name==='社区7');let loop;const old=r.setAnimationLoop.bind(r);r.setAnimationLoop=f=>{if(!f)old(null);else loop=f};
   const native=window.setTimeout;
   // Only controlled diagnostic runs with an exact complete history.
   if(cfg.settled)window.setTimeout=function(fn,ms,...args){if(ms===3500&&typeof fn==='function'){const s=Function.prototype.toString.call(fn);if(s.includes('.cutoffRequested')&&s.includes('._warmCutoff'))return 0;}return native.call(window,fn,ms,...args)};
   const start=performance.now();
   try{await a.start({lineId:plan.id,dispatchOrigin:'route',rev:false});}finally{window.setTimeout=native;}
   const loadMs=performance.now()-start,g=a.game,c=g.simClock;
   if(!g?.phys||c.ticks)throw Error('bad diagnostic entry');
   if(!cfg.actualPosition){
     const p=g.geo.points.reduce((u,v)=>Math.hypot(u.x-2896,u.z-3155)<Math.hypot(v.x-2896,v.z-3155)?u:v);
     g.phys.reset(2896,3155,p.h,p.y||0,p.pitch||0);g.trackRoute(2896,3155,true);
   }
   window.seedReplay();
   const f=g.cityFlow||g.passengers.flow,t=g.traffic,ud=g.mesh.userData;
   const snap=()=>({tick:c.ticks,pp:c.pendingSeconds,x:g.phys.x,z:g.phys.z,near:[t.buses.length,t.cars.length,t.bikes.length,t.peds.length,g.metroOps.trains.length],live:{...f.live},pending:f.pending.size,behind:f.target-f.now,heap:performance.memory?.usedJSHeapSize,resources:[r.info.memory.geometries,r.info.memory.textures,r.info.programs.length]});
   const rows=[];let row;const undo=[];
   // Every timer is inclusive. Do not sum parent + child.
   function watch(o,k,label){
     if(!o||typeof o[k]!=='function')return;
     const fun=o[k],own=Object.hasOwn(o,k);
     o[k]=function(...args){const t=performance.now();try{return fun.apply(this,args)}finally{if(row){const v=row.methods[label]??=[0,0,0];const dt=performance.now()-t;v[0]+=dt;v[1]++;v[2]=Math.max(v[2],dt);}}};
     undo.push(()=>{if(own)o[k]=fun;else delete o[k]});
   }
   const watchProps=(o,prefix,ks)=>ks.split(' ').forEach(k=>watch(o,k,prefix+'.'+k));
   watchProps(g,'game','update updateMirror updateEnergy updateRadar trackRoute operations preAnnounce violations updateLights hud drawMap updateTrolley');
   watchProps(g.input,'input','pollPad update stateFor');
   watchProps(g.phys,'phys','step collideWith');
   watchProps(g.world,'world','beginVisualFrame finishVisualFrame update updateArrivalBoards syncDepotVisuals _streamChunks _flushArrivalBoards updateMobileShadows setCameraTarget');
   watchProps(g.traffic,'traffic','beginVisualFrame finishVisualFrame update _dispatchBuses _opsDispatch _rebuildHash _render _updateBus _updateLaneAgent _updateTurnAgent');
   watchProps(g.passengers,'passengers','beginVisualFrame finishVisualFrame update _platforms _renderPaxVisual _claim');
   watchProps(f,'flow','pump _applyReceipts _drain bindBusOps claimVehicle');
   watchProps(f.hire,'hire','offer step'); watchProps(f.hire?.roads,'road','path');
   watchProps(g.signals,'signals','update');
   watchProps(g.metroOps,'metroOps','update');watchProps(g.metroView,'metroView','beginVisualFrame finishVisualFrame update');
   watchProps(g.traffic.trams,'trams','tick');watchProps(g.traffic.trams.view,'tramView','update');
   watchProps(g.rig,'rig','update');watchProps(g.audio,'audio','update updateScene');
   watchProps(g.ui,'ui','drawMinimap updateHUD');watchProps(g.minimap,'minimap','draw _roadsNear _roadsRect');
   watchProps(ud,'vehicle','setWheels setArticulation updateCabin updateDash updateDisplays setPassengers setInteriorVisible');
   // To isolate CPU, remove WebGL submit (same as earlier controlled p0) but
   // keep production mirror camera, world matrix preparation/viewport state.
   const render=r.render;
   if(!cfg.realRender)r.render=()=>{};else watch(r,'render','renderer.render');
   const delta=g.clock.getDelta;g.clock.getDelta=()=>.1;
   if(cfg.settled){
     const deadline=performance.now()+30000;
     while(f.pending.size||f.receiptHead<f.receipts.length||f.now<f.target){f._wake();await new Promise(r=>setTimeout(r,0));if(performance.now()>deadline)throw Error('settling history timeout');}
   }
   const initial=snap();
   window.runCold=async n=>{
     for(let k=0;k<n;k++){
       row={i:k+1,methods:{}};
       const start=performance.now();g.frame();row.js=performance.now()-start;row.steps=c.lastSteps;row.snap=snap();rows.push(row);row=null;
       if(k+1<n){
         await new Promise(r=>setTimeout(r,0));
         if(cfg.settled){const d=performance.now()+30000;while(f.pending.size||f.receiptHead<f.receipts.length||f.now<f.target){f._wake();await new Promise(r=>setTimeout(r,0));if(performance.now()>d)throw Error('settle frame timeout');}}
       }
     }
     return rows;
   };
   window.closeCold=()=>{g.clock.getDelta=delta;r.render=render;for(const fn of undo.reverse())fn();a.quitToMenu(false);};
   return {loadMs,initial,warm:f.warm,opening:g.world.stats.openingRoutes||null,programWarm:g.world.stats.warmup||null,line:plan.name,type:g.typeKey,settings:{density:t.density,seed:t.driverSeed,quality:g.quality}};
 },{...cfg,actualPosition:process.env.ACTUAL_POSITION==='1',settled:process.env.NATURAL!=='1',realRender:process.env.REAL_RENDER==='1'});
 let profile;
 if(process.env.PROFILE!=='0'){
  const cd=await context.newCDPSession(page);await cd.send('Profiler.enable');await cd.send('Profiler.setSamplingInterval',{interval:200});await cd.send('Profiler.start');
  const rows=await page.evaluate(n=>window.runCold(n),+(process.env.FRAMES||12));profile=(await cd.send('Profiler.stop')).profile;writeFileSync(join(out,i+'-profile.json'),JSON.stringify(profile));await cd.detach();
  const byId=new Map(profile.nodes.map(n=>[n.id,n]));const count=new Map();
  for(let k=0;k<profile.samples.length;k++){const n=byId.get(profile.samples[k]);if(!n)continue;const f=n.callFrame,key=f.functionName+'@'+f.lineNumber+':'+f.columnNumber;const u=count.get(key)||[0,0];u[0]++;u[1]+=profile.timeDeltas[k]||0;count.set(key,u);}
  const top=[...count].sort((a,b)=>b[1][1]-a[1][1]).slice(0,40);
  await page.evaluate(()=>window.closeCold());
  writeFileSync(join(out,i+'-result.json'),JSON.stringify({file,sha:createHash('sha256').update(readFileSync(file)).digest('hex'),prep,rows,top,errors,external},null,2));
  console.log(JSON.stringify({i,prep,frame1:rows[0],frame7:rows[6],top,errors,external}));
 }else {const rows=await page.evaluate(n=>window.runCold(n),+(process.env.FRAMES||12));await page.evaluate(()=>window.closeCold());writeFileSync(join(out,i+'-result.json'),JSON.stringify({file,prep,rows,errors,external},null,2));}
 await context.close();
}
await browser.close();
