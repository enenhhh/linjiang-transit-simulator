import {chromium} from 'playwright';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const input=resolve(process.argv[2]||'dist_single/index.html'),out=resolve(process.env.PERF_OUT||'tests/artifacts/perf3004-touch-smoke');
mkdirSync(out,{recursive:true});
const settings={rev:11,quality:'medium',dynamicResolution:false,resolution:1,viewScale:.75,shadows:true,shadowQuality:'medium',reflections:'static',clouds:true,weather:'fog',timeOfDay:8,timeMode:'fixed',timeScale:4,trafficDensity:1,maxBuses:36,passengerRate:1,difficulty:'easy',dispatchOrigin:'route',showFps:false,showRideSpeed:false,voiceAnnounce:false,volMaster:0};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
const errors=[],requests=[],samples=[];const report={file:input.split('/').at(-1),sha256:createHash('sha256').update(readFileSync(input)).digest('hex'),settings,seed:7331,errors,requests,samples,note:'Actual normal touch menus and production 3D renders. The debug access is only for recording and controlled already-boarded ride frame inspection. No production HTML modification or degraded graphics. SwiftShader timings are not handset FPS.'};
try{
 const ctx=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true,offline:true,locale:'zh-CN'});
 const page=await ctx.newPage();page.setDefaultTimeout(180000);
 page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))});
 await page.addInitScript(({settings})=>{localStorage.setItem('bussim.settings.v1',JSON.stringify(settings));window.resetSeed=()=>{let s=7331;Math.random=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296)};window.resetSeed();},{settings});
 const t0=Date.now();await page.goto(pathToFileURL(input).href+'?debug');await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-home')&&!document.querySelector('#loading'),null,{timeout:180000});
 report.menuMs=Date.now()-t0;await page.screenshot({path:join(out,'menu.png'),timeout:180000});
 const route=await page.evaluate(()=>{const B=window.__bussim,l=B.city.lines.find(l=>l.name==='102路');return{id:l.id,stop:l.stops[0],name:l.name}});
 console.log('menu ready',report.menuMs,route);
 await page.locator('.mm-item').nth(0).tap();await page.locator('.dp-search').fill('102路');await page.locator('.ln-row[data-id="'+route.id+'"]').tap();
 // Explicitly choose the legal route-origin option if shown.
 const origin=page.getByText('线路起点',{exact:true});if(await origin.isVisible())await origin.tap();
 const easy=page.getByText('轻松',{exact:true});if(await easy.isVisible())await easy.tap();
 await page.evaluate(()=>{const B=window.__bussim;window.resetSeed();B.settings.driverSeed=7331;const r=B.renderer;window._savedLoop=r.setAnimationLoop.bind(r);r.setAnimationLoop=fn=>{if(!fn)window._savedLoop(null)}});
 const driveStart=Date.now();await page.getByRole('button',{name:'发车',exact:true}).tap();
 await page.waitForFunction(()=>window.__bussim?.game&&!document.querySelector('#loading')&&document.body.classList.contains('in-drive'),null,{timeout:180000});
 report.driverEntryMs=Date.now()-driveStart;console.log('drive ready',report.driverEntryMs);
 const runFrames=async mode=>page.evaluate(({mode})=>{
  const B=window.__bussim,g=B.game||B.explore,r=B.renderer,gl=r.getContext();r.setAnimationLoop=window._savedLoop;r.setAnimationLoop(null);
  g.clock.getDelta=()=>1/15;const pixel=new Uint8Array(4);const frames=[];
  const data=()=>({mode:g.mode||'driver',line:g.line?.name||g.rideBus?.line?.name,speed:g.phys?.speed??g.rideBus?.v,quality:g.quality,density:g.traffic.density,actorCounts:[g.traffic.cars.length,g.traffic.buses.length,g.traffic.bikes.length,g.traffic.peds.length,g.metroOps.trains.length],view:[gl.drawingBufferWidth,gl.drawingBufferHeight],chunks:g.world.chunks.size});
  const warm=()=>{g.frame();gl.readPixels(gl.drawingBufferWidth>>1,gl.drawingBufferHeight>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)};
  for(let i=0;i<4;i++)warm();
  for(let i=0;i<6;i++){if(i===4)g._arrivalBoardT=0;const start=performance.now();g.frame();const submitted=performance.now();gl.readPixels(gl.drawingBufferWidth>>1,gl.drawingBufferHeight>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);const done=performance.now();if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR||g.paused||g.ended)throw Error('live scene failed');frames.push({submitMs:submitted-start,syncedMs:done-start,...data()})}
  return {mode,...data(),frames,world:g.world.stats};
 },{mode});
 const drive=await runFrames('driver');if(drive.line!=='102路'||drive.quality!=='medium'||drive.density!==1)throw Error('incorrect driver fixture');samples.push(drive);await page.screenshot({path:join(out,'driver.png'),timeout:180000});
 console.log('driver',JSON.stringify({line:drive.line,mode:drive.mode,actorCounts:drive.actorCounts,quality:drive.quality,frames:drive.frames.length}));
 await page.evaluate(()=>window.__bussim.quitToMenu());
 await page.locator('.mm-item').nth(2).tap();await page.locator('.ride-line-open').tap();await page.locator('.ride-line-query').fill('102路');await page.locator('.ride-line-option[data-line-id="'+route.id+'"]').tap();
 await page.getByLabel('上车站点',{exact:true}).selectOption(String(route.stop));
 await page.evaluate(()=>{const B=window.__bussim;window.resetSeed();B.settings.driverSeed=7331;const r=B.renderer;window._savedLoop=r.setAnimationLoop.bind(r);r.setAnimationLoop=fn=>{if(!fn)window._savedLoop(null)}});
 const rideStart=Date.now();await page.getByRole('button',{name:'开始乘坐',exact:true}).tap();
 await page.waitForFunction(()=>window.__bussim?.explore?.rideBus&&!document.querySelector('#loading'),null,{timeout:180000});
 report.rideEntryMs=Date.now()-rideStart;
 report.ordinaryWaiting=await page.evaluate(()=>{const g=window.__bussim.explore;return {mode:g.mode,line:g.rideBus.line.name,waitStop:g.busWait?.stopId}});
 assertRide: {if(report.ordinaryWaiting.mode!=='onFoot'||report.ordinaryWaiting.line!=='102路')throw Error('ordinary ride menu did not open waiting state');}
 await page.screenshot({path:join(out,'waiting.png'),timeout:180000});
 await page.evaluate(({stop})=>{
  const g=window.__bussim.explore,b=g.rideBus,idx=b.geo.stopAt.findIndex(a=>a.stopId===stop),at=b.geo.stopAt[idx];
  // After confirming the unmodified ordinary waiting state, use a parked-bus
  // fixture to avoid minutes of software-GPU simulation in a performance smoke.
  b.s=at.s;b.pi=0;b.stopIdx=idx;b.curStop=at.stopId;b.state='dwell';b.v=0;b.doorT=1;b.dwell=0;g.traffic._placeBus(b);
  g.passengers.busArrive(b,at.stopId,b.lineId);g.passengers.busDoors(b,true);
  const d=b.doorWorldPos(0);Object.assign(g.player,{x:d.x,y:d.y||0,z:d.z});
  if(!g.passengers.reservePlayerBoard(b))throw Error('controlled reserve failed');g.setState('busPassenger',{bus:b,board:true});
  if(!g.passengers.playerBoard(b))throw Error('controlled passenger board failed');
  g.state.phase='ride';g.avatar.visible=false;g.xcam._blendT=1;g.state.updateCamera(0);
 },{stop:route.stop});
 const ride=await runFrames('ride');if(ride.mode!=='busPassenger'||ride.line!=='102路'||ride.quality!=='medium')throw Error('ride render failed');
 samples.push(ride);await page.screenshot({path:join(out,'ride.png'),timeout:180000});
 console.log('ride',JSON.stringify({line:ride.line,mode:ride.mode,actorCounts:ride.actorCounts,quality:ride.quality,frames:ride.frames.length}));
 if(errors.length||requests.length)throw Error('browser errors/requests: '+JSON.stringify({errors,requests}));
 report.pass=true;await ctx.close();
}finally{writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)); await browser.close()}
