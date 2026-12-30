import {chromium} from 'playwright';
import {resolve,join,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const inputs=process.argv.slice(2), out=resolve(process.env.PERF_OUT||'tests/artifacts/perf3003-frame-ab');
if(!inputs.length)throw Error('Specify trusted baseline/candidate offline HTML.');
mkdirSync(out,{recursive:true});
const settings={rev:11,quality:'medium',resolution:1,dynamicResolution:false,viewScale:.75,shadows:true,shadowQuality:'medium',reflections:'static',clouds:true,timeOfDay:8,timeMode:'fixed',timeScale:4,weather:'fog',maxBuses:36,trafficDensity:1,passengerRate:1,showFps:true,showRideSpeed:false,voiceAnnounce:false,volMaster:0};
const seed=7331;
const hash=data=>createHash('sha256').update(data).digest('hex');
const report={settings,seed,method:'Real production offline entry; fixed 4×1/60 ticks per measured frame, actual WebGL renders (SwiftShader), standing ride fixture boarded at first station (not a natural wait/recording). Timing is JS frame return and synchronous GPU separately. The board refresh at sample 7 is explicitly triggered in both arms to isolate the existing periodic work.',runs:[]};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--enable-precise-memory-info','--disable-renderer-backgrounding','--disable-background-timer-throttling']});
const save=()=>writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2));
try{
 for(let i=0;i<inputs.length;i++){
  const input=resolve(inputs[i]), id=i?'after':'before', modeOrder=process.env.MODE==='driver'?['driver']:process.env.MODE==='ride'?['ride']:['driver','ride'];
  const context=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true,offline:true,locale:'zh-CN'});
  const page=await context.newPage(); const errors=[],network=[];
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))});
  await page.addInitScript(({settings,seed})=>{
   localStorage.setItem('bussim.settings.v1',JSON.stringify(settings));
   window.resetRnd=()=>{let s=seed>>>0; Math.random=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296);window.peekRnd=()=>s};
   window.resetRnd();
  },{settings,seed});
  const started=Date.now(); await page.goto(pathToFileURL(input).href+'?debug',{timeout:180000});
  await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'),null,{timeout:240000});
  console.log(id,'menuReady',Date.now()-started);
  if(i)await page.screenshot({path:join(out,'after-menu.png'),timeout:180000});
  for(const mode of modeOrder){
   console.log(id,mode,'entry');
   const setup=await page.evaluate(async({mode})=>{
    const B=window.__bussim, line=B.city.lines.find(l=>l.name==='102路'); if(!line)throw Error('102 missing');
    B.garage.stop();window.resetRnd();
    B.settings.driverSeed=7331;
    const phase=[];
    const mo=new MutationObserver(()=>{const s=document.querySelector('#lj-step')?.textContent;if(s&&s!==phase.at(-1)?.label)phase.push({label:s,ms:performance.now()-t0});});
    const t0=performance.now();mo.observe(document.body,{subtree:true,childList:true,characterData:true});
    const cfg={lineId:line.id,busType:'e12',rev:false,difficulty:'easy',dispatchOrigin:'route',mode:'bus',boardStopId:line.stops[0],efficiency:'standard',driverStyle:{pace:4,laneChange:4,horn:4}};
    const r=B.renderer,loop=r.setAnimationLoop.bind(r);r.setAnimationLoop=fn=>{if(!fn)loop(null)};
    try{if(mode==='driver')await B.start(cfg);else await B.startExplore(cfg);}finally{r.setAnimationLoop=loop;loop(null);mo.disconnect()}
    const entryMs=performance.now()-t0,g=B.game||B.explore;
    if(!g)throw Error('production entry failed');
    if(mode==='ride'){
     const b=g.rideBus, idx=b.geo.stopAt.findIndex(a=>a.stopId===line.stops[0]), at=b.geo.stopAt[idx];
     if(!b||!at)throw Error('ride bus/stop unavailable');
     // Controlled already-stopped boarding fixture only. Operations and physical frame code below remain original.
     b.s=at.s;b.pi=0;b.stopIdx=idx;b.curStop=at.stopId;b.state='dwell';b.v=0;b.doorT=1;b.dwell=0;g.traffic._placeBus(b);
     g.passengers.busArrive(b,at.stopId,b.lineId);g.passengers.busDoors(b,true);
     const d=b.doorWorldPos(0);Object.assign(g.player,{x:d.x,y:d.y||0,z:d.z});
     if(!g.passengers.reservePlayerBoard(b))throw Error('fixture reserve failed');
     g.setState('busPassenger',{bus:b,board:true});
     if(!g.passengers.playerBoard(b))throw Error('fixture board failed');
     g.state.phase='ride';g.avatar.visible=false;g.xcam._blendT=1;g.state.updateCamera(0);
    }
    g.clock.getDelta=()=>1/15;
    const timer={};for(const [k,o,m] of [['allLogic',g,'update'],['traffic',g.traffic,'update'],['world',g.world,'update'],['boards',g.world,'updateArrivalBoards'],['metroOps',g.metroOps,'update'],['mirror',g,'updateMirror'],['render',r,'render']]){
     if(typeof o?.[m]!=='function')continue;let fn=o[m];timer[k]=0;
     o[m]=function(...args){const t=performance.now();try{return fn.apply(this,args)}finally{timer[k]+=performance.now()-t}}
    }
    window.fixture={g,r,timer};
    const gl=r.getContext();
    const pos=g.phys||g.player;return {entryMs,phase,line:line.name,model:g.typeKey||g.rideBus?.typeKey,mode:g.mode||'driver',position:[pos.x,pos.z],quality:g.quality,settings:{density:g.traffic.density,mobile:g.traffic.mobileFactor,viewScale:B.settings.viewScale,shadows:B.settings.shadows,shadowQuality:B.settings.shadowQuality,reflections:B.settings.reflections,pixelRatio:r.getPixelRatio(),size:[gl.drawingBufferWidth,gl.drawingBufferHeight]},worldStats:g.world.stats,boarded:mode==='ride'?g.passengers.player.bus===g.rideBus:null};
   },{mode});
   console.log(id,mode,'ready',JSON.stringify({entryMs:setup.entryMs,mode:setup.mode,position:setup.position,settings:setup.settings}));
   const measured=await page.evaluate(({mode})=>{
     const {g,r,timer}=window.fixture,gl=r.getContext(),pixel=new Uint8Array(4);
     const frame=(force=false)=>{if(force)g._arrivalBoardT=0;
       for(const k of Object.keys(timer))timer[k]=0;r.info.reset();
       const t0=performance.now();g.frame();const t1=performance.now();gl.readPixels(gl.drawingBufferWidth>>1,gl.drawingBufferHeight>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);const t2=performance.now();
       if(g.paused||g.ended||gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('inactive/render GL failure');
       const pose=g.phys||g.player;return {force,submitMs:t1-t0,syncMs:t2-t0,stages:{...timer},calls:r.info.render.calls,triangles:r.info.render.triangles,counts:[g.traffic.cars.length,g.traffic.buses.length,g.traffic.bikes.length,g.traffic.peds.length,g.metroOps.trains.length],clock:g.simT??g.time,pose:[pose.x,pose.z],chunks:g.world.chunks.size,mode:g.mode||'driver',seed:window.peekRnd()};
     };
     const warm=[];for(let j=0;j<5;j++)warm.push(frame());
     const samples=[];for(let j=0;j<12;j++)samples.push(frame(j===6));
     if(mode==='ride'&&g.mode!=='busPassenger')throw Error('ride state lost');
     return {warm,samples,stats:g.world.stats};
   },{mode});
   const run={id,mode,input:basename(input),sha256:hash(readFileSync(input)),setup,measured,errors:[...errors],network:[...network]}; report.runs.push(run);save();
   console.log(id,mode,'samples',JSON.stringify(measured.samples.map(s=>[s.submitMs,s.syncMs,s.stages.allLogic,s.stages.traffic,s.stages.boards,s.stages.mirror,s.counts,s.chunks,s.clock])));
   if(i) await page.screenshot({path:join(out,'after-'+mode+'.png'),timeout:180000});
   await page.evaluate(()=>{window.__bussim.quitToMenu();window.fixture=null;});
  }
  await context.close();
 }
}finally{save();await browser.close()}
