// A real offline one-file game. The debug handle is used only to prescribe a
// physical sequence and inspect state. Ordinary rAF tests have a separate entry.
import {chromium} from 'playwright';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
export const sha=buf=>createHash('sha256').update(buf).digest('hex');
export const write=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n');
export const getStats=a=>{
  if(!a.length)return null;
  const s=[...a].sort((x,y)=>x-y), at=q=>s[Math.ceil(q*s.length)-1];
  const mean=a.reduce((x,y)=>x+y,0)/a.length;
  return {n:a.length,min:s[0],mean,p50:at(.5),p95:at(.95),p99:at(.99),max:s.at(-1)};
};
export function options(opts={}){
  const {quality='low',weather='clear',hour=8,seed=0x1445ae2,dt=1/30}=opts;
  const settings={quality,rev:11,resolution:1,viewScale:.75,shadows:true,shadowQuality:'auto',clouds:true,
    reflections:'auto',maxBuses:36,trafficDensity:1,passengerRate:1,timeOfDay:+hour,
    timeMode:'fixed',weather,volMaster:0,voiceAnnounce:false,dynamicResolution:false};
  if(!['low','medium','high','ultra'].includes(quality)||+hour<0||+hour>=24||!Number.isFinite(+hour)||!(dt>0))throw Error('Invalid options');
  return {seed,dt,settings};
}
export const launch=()=>chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist',
  '--disable-dev-shm-usage','--disable-renderer-backgrounding','--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows','--enable-precise-memory-info']});
export async function openGame(browser,file,config){
  const ctx=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:2,hasTouch:true,isMobile:true,offline:true});
  const page=await ctx.newPage(),errors=[],warnings=[];
  page.setDefaultTimeout(300000);
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('request',r=>{if(/^(https?|wss?):/.test(r.url()))errors.push('Remote request: '+r.url().slice(0,120))});
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,750));if(m.type()==='warning')warnings.push(m.text().slice(0,220))});
  page.on('crash',()=>errors.push('Page crash'));
  await page.addInitScript(({settings,seed})=>{
    localStorage.setItem('bussim.settings.v1',JSON.stringify(settings));
    window.seedFixture=()=>{let n=seed;Math.random=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296)};
    seedFixture();
    const obs=window.longTasks=[];
    if(globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')){
      new PerformanceObserver(l=>{for(const e of l.getEntries())obs.push([e.startTime,e.duration])}).observe({type:'longtask'});
    }
  },config);
  await page.goto(pathToFileURL(path.resolve(file)).href+'?debug');
  await page.waitForFunction(()=>window.__bussim?.city||document.querySelector('.gl-unavailable'),null,{polling:100});
  const meta=await page.evaluate(()=>{
    const B=window.__bussim;if(!B?.city)throw Error('No city/WebGL2');
    B.garage.stop(); B.ui.closeMenu();
    const gl=B.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
    return {protocol:location.protocol,boot:B.bootT,renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
      timer:!!gl.getExtension('EXT_disjoint_timer_query_webgl2'),three:B.THREE.REVISION,stamp:document.getElementById('lj-stamp')?.textContent,
      actualSettings:Object.fromEntries(['quality','weather','timeMode','timeOfDay','viewScale','resolution','shadows','shadowQuality','reflections','clouds','maxBuses','mobileBoost','trafficDensity','passengerRate','dynamicResolution'].map(k=>[k,B.settings[k]])),
      coarse:matchMedia('(pointer:coarse)').matches,touch:navigator.maxTouchPoints,dpr:devicePixelRatio,aa:gl.getContextAttributes().antialias,
      samples:gl.getParameter(gl.SAMPLES),size:[gl.drawingBufferWidth,gl.drawingBufferHeight]};
  });
  const s=meta.actualSettings;
  if(!s.mobileBoost||!meta.coarse||!meta.touch||meta.dpr!==2||meta.protocol!=='file:'||meta.aa!==(s.quality!=='low')||
    Object.keys(s).some(k=>k in config.settings&&s[k]!==config.settings[k]))throw Error('Invalid surface '+JSON.stringify(meta));
  return {page,ctx,errors,warnings,meta:{...meta,sha256:sha(fs.readFileSync(file)),browser:browser.version(),file:path.basename(file)}};
}

// Each named scenario is entered using production entry points. Fixtures
// tagged 'relocated' choose a real route position for coverage, not live rAF.
export async function prepare(page,scene,config){
  return page.evaluate(async({scene,dt})=>{
    const B=window.__bussim,C=B.city,t0=performance.now(),quality=B.settings.quality;
    B.garage.stop();B.ui.closeMenu();seedFixture();
    const bus=['bus','bus-driving','heping','dense'].includes(scene);
    const depot=[...(C.busDepots||[])].filter(d=>d.boarding).sort((a,b)=>b.bays.length-a.bays.length)[0];
    const ring=C.nodes.filter(n=>n.roundaboutId&&n.edges.some(id=>C.edges[id].roundaboutRole==='approach')).sort((a,b)=>a.x*a.x+a.z*a.z-b.x*b.x-b.z*b.z)[0];
    const busy=C.stops.filter(s=>s.lines?.length).sort((a,b)=>b.lines.length-a.lines.length)[0];
    const spawns={street:{x:-2514,z:-740},hsr:{hall:'hsr'},airport:{hall:'t1'},mall:{visit:'mall'},depot:{depotId:depot?.id},
      ring:{x:ring?.x,z:ring?.z},hub:{stopId:busy?.id},roam:null,metro:null};
    const four=C.lines.find(l=>l.name==='4路');
    if(bus)await B.start({lineId:['heping','dense'].includes(scene)?four.id:0,busType:'e12',rev:false,difficulty:scene==='bus-driving'?'easy':'normal'});
    else if(scene in spawns)await B.startExplore(null,spawns[scene]);
    else throw Error('Unknown fixture '+scene);
    const g=B.game||B.explore,r=g.renderer,gl=r.getContext(),w=g.world,V=g.metroView,tr=g.traffic,P=g.phys||g.player;
    r.setAnimationLoop(null); g.clock.getDelta=()=>dt;
    const prepared=performance.now();
    if(!bus&&spawns[scene]&&!g.spawnPoint)throw Error('Spawn rejected '+JSON.stringify(spawns[scene]));
    if(scene==='bus-driving'){
      g.input.trigger('gear','D');if(g.input.state.handbrake)g.input.trigger('handbrake');
      window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW',key:'w',bubbles:true,cancelable:true}));
      if(!g.driverPower.ready||g.input.state.gear!=='D'||g.input.state.handbrake||!g.input.keys.has('KeyW'))throw Error('Drive interlock');
    }
    if(['heping','dense'].includes(scene)){
      g.stopIdx=g.seqNames.indexOf('游乐园南');if(g.stopIdx<0)throw Error('4 route');
      const s=g.geo.stopAt[g.stopIdx].s-977,q=g.pointAt(s);
      P.reset(q.x,q.z,q.h,q.y,q.pitch);g.routeIdx=g.idxAt(s);g.routeS=s;g.bus.nextStopId=g.nextStopId();
      if(Math.hypot(q.x-C.nodes[515].x,q.z-C.nodes[515].z)>80)throw Error('Unexpected bridge');
    }
    if(scene==='roam'){g.xcam.yaw+=1.95;g.xcam.pitch=.12}
    if(scene==='metro'){
      const id=C.metro.stations.find(s=>s.name==='西江').id;
      if(!g.enterMetroStation(id,0)||!g.debugMetroCam({stationId:id,lineId:10,where:'platform'}))throw Error('Metro entry');
      g.hud.bannerBar.hide();
    }
    w.prime(new B.THREE.Vector3(P.x,P.y||0,P.z),g.gfx.near,true);
    g.frame();w.prime(w.target.clone(),g.gfx.near,true);
    V.update(0,g.camera,g.tod,true);
    if(V._job||w._cjob)throw Error('Unfinished builder');
    if(scene==='dense'){
      // Isolated stress fixture. These are real bus models, placed manually;
      // their motion is deliberately excluded from real-world FPS claims.
      const f=Math.sin(P.h),c=Math.cos(P.h),added=[];
      for(const [i,[z,x]] of [[13,0],[12,3.6],[14,-3.6],[21,7.2],[26,0],[29,3.6],[32,-3.6],[40,0]].entries()){
        const b=tr._addBus(four,false,g.routeS,0,i%2?'b12':'e12','normal');
        Object.assign(b,{x:P.x+z*f+x*c,z:P.z+z*c-x*f,y:P.y,h:P.h+(x>0?Math.PI:0),v:0,pitch:0});
        b.passengers=Array.from({length:32},(_,id)=>({id}));added.push(b);
      }
      for(let i=0;i<20;i++){tr.time+=.2;tr._render(P,false,{})}
      if(added.some(b=>!b.mesh||b.mesh.userData.shell))throw Error('Pending bus cabin');
    }
    r.info.autoReset=false;
    const px=new Uint8Array(4),sync=()=>gl.readPixels(gl.drawingBufferWidth>>1,gl.drawingBufferHeight>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);
    sync();
    const size=[gl.drawingBufferWidth,gl.drawingBufferHeight];
    if(g.quality!==quality||JSON.stringify(size)!==JSON.stringify(quality==='low'?[949,438]:[1561,721]))throw Error('Drawing surface drift '+JSON.stringify({quality,size}));
    const state=()=>({
      mode:g.rig?.mode??g.mode,quality:g.quality,clock:g.simT??g.time,ticks:g.simClock.ticks,pending:g.simClock.pendingSeconds,
      tod:g.tod,weather:g.weather,position:[P.x,P.y,P.z,P.h],speed:P.speed??P.v,camera:[...g.camera.matrixWorld.elements,...g.camera.projectionMatrix.elements],
      layers:g.camera.layers.mask,items:['cars','buses','bikes','peds'].map(k=>tr[k].length),trains:g.metroOps.trains.length,
      chunks:[...w.chunks.keys()],stream:w._cjob?.k??null,rail:[...V.segs.keys()],stations:[...V.stations.keys()],trainViews:[...V.views.keys()],job:V._job?.key??null,
      depot:{...w.busDepots?.stats},width:gl.drawingBufferWidth,height:gl.drawingBufferHeight
    });
    const trace=()=>[...['cars','buses','bikes','peds'].map(k=>tr[k].map((a,i)=>[a.id??i,a.x,a.y,a.z,a.h,a.speed??a.v,a.s,a.state,a.stopIdx,a.doorT,a.passengers?.length])),
      g.metroOps.trains.map(t=>[t.id,t.lineId,t.dir,t.d,t.v,t.state,t.stopIdx,t.stationId,t.load,t.doorState?.kLeft,t.doorState?.kRight])];
    const frame=()=>{if(scene==='dense'){w.updateMobileShadows(dt);r.render(g.scene,g.camera)}else g.frame()};
    const check=()=>{if(g.paused||g.ended||gl.isContextLost()||gl.getError()||!r.info.render.calls||!r.info.render.triangles||document.hidden)throw Error('Invalid frame')};
    window.f2602={g,r,w,V,tr,gl,P,sync,check,frame,state,trace,scene};
    return {scene,source:scene==='dense'?'synthetic-static':scene==='heping'||scene==='metro'?'relocated':'normal-spawn',
      spawn:g.spawnPoint??null,point:[P.x,P.y,P.z,P.h],line:g.line?.name,gfx:g.gfx,size,msaa:gl.getParameter(gl.SAMPLES),
      prepareMs:prepared-t0,primeAndFirstWaitMs:performance.now()-prepared,world:w.stats,initial:state()};
  },{scene,dt:config.dt});
}
