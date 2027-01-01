// node tests/perf-p4-drive.browser.mjs GAME.html NEW_DIRECTORY [--ride] [--require-preview]
// Trusted driver touches. Optional ride uses movement and gameplay actions.
// Synthetic elapsed time and selected WebGL submissions only, never an FPS test.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {seedPage} from './perf-p0-page.mjs';

const [file,out]=process.argv.slice(2);
assert(file && out && existsSync(file),'pass an offline build and a fresh output directory');
const digest=()=>createHash('sha256').update(readFileSync(file)).digest('hex');
const cfg={quality:'medium',density:1,seed:7331};
const result={sha256:digest(),method:'9路, real touch via CDP, synthetic elapsed time, two WebGL frames, no FPS',
  errors:[],external:[],inputs:[]};
const executablePath=process.env.CHROMIUM_PATH || [chromium.executablePath(),
  'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(p=>existsSync(p));
assert(executablePath && existsSync(executablePath),'set CHROMIUM_PATH');
mkdirSync(out);
const browser=await chromium.launch({headless:true,executablePath,args:[
  '--autoplay-policy=no-user-gesture-required','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const ride=process.argv.includes('--ride');
const timeout=setTimeout(()=>browser.close(),ride?540000:300000);
try {
  result.browser=browser.version();
  const page=await browser.newPage({offline:true,isMobile:true,hasTouch:true,viewport:{width:844,height:390},
    deviceScaleFactor:1,locale:'zh-CN',timezoneId:'Asia/Shanghai'});
  page.setDefaultTimeout(180000);
  page.on('pageerror',e=>result.errors.push(e.message));
  page.on('request',r=>{if(/^(?:https?|wss?):/.test(r.url()))result.external.push(r.resourceType());});
  await page.addInitScript(seedPage,cfg);
  // The production 3500 ms cutoff is untouched. Observe the live queues,
  // including deferred riders; never pump them or wait for an empty queue.
  await page.addInitScript(()=>{
    const states=['planning','walking','waiting','bus','metro','tram','hireWait','hireRide','completed','abandoned'];
    window.sampleFlow=g=>{
      const f=g.cityFlow,l=f.live,h=f.worker?.hirePreview?.stats;
      if(!states.every(k=>Number.isInteger(l[k]) && l[k]>=0) ||
         states.reduce((n,k)=>n+l[k],0)!==l.generated)throw Error('unbalanced live passenger ledger');
      return {tick:g.simClock.ticks,generated:l.generated,planning:l.planning,pending:f.pending.size,
        waiting:f.receipts.length-f.receiptHead,lag:f.target-f.now,graphSent:h?.graphSent,sent:h?.sent,used:h?.used};
    };
  });
  const url=pathToFileURL(resolve(file));url.search='debug';
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__bussim?.city && !document.querySelector('#loading'));
  result.scene=await page.evaluate(async seed=>{
    const a=window.__bussim,r=a.renderer;
    a.garage.stop();a.settings.driverSeed=seed;window.seedReplay();
    await a.start({lineId:a.city.lines.find(l=>l.name==='9路').id,rev:false,dispatchOrigin:'route'});
    r.setAnimationLoop(null);
    const g=a.game,c=g.simClock,p=g.phys,gl=r.getContext(),dbg=gl.getExtension('WEBGL_debug_renderer_info');
    if(c.ticks || c.pendingSeconds || !g.driverPower.ready || g.anyDoorOpen()) throw Error('unexpected driver state');
    g.input.trigger('gear','D');g.input.trigger('handbrake',false);
    // Do not set position, forces or clock debt. Advance the real game with
    // one second of active time, then observe the first step after each touch.
    const step=p.step,render=r.render,draws=[],start={x:p.x,z:p.z};
    let elapsed,draw,first;
    const state=()=>({tick:c.ticks,debt:c.pendingSeconds,x:p.x,z:p.z,speed:p.speed,
      drive:p.driveForce,brake:p.brakeForce,pressure:p._brk,regen:p.regen,steer:p.steerAngle});
    g.clock.getDelta=()=>elapsed;
    p.step=function(dt,ctrl,env){
      if(first) return step.call(this,dt,ctrl,env);
      first={dt,ctrl:{...ctrl},before:state()};
      const ret=step.call(this,dt,ctrl,env);first.after=state();return ret;
    };
    r.render=function(...args){
      if(!draw)return;
      const target=this.getRenderTarget(),ret=render.apply(this,args);
      draws.push({pass:!target?'main':target===g.mirrorRT?'mirror':'other',
        calls:this.info.render.calls,triangles:this.info.render.triangles});
      return ret;
    };
    const flowSamples=[window.sampleFlow(g)];
    window.advanceDrive=(seconds,paint=false)=>{
      elapsed=seconds;draw=paint;first=null;const before=state();g.frame();
      flowSamples.push(window.sampleFlow(g));
      return {before,first,after:state()};
    };
    window.driveResult=()=>({draws,flowSamples,lost:gl.isContextLost(),distance:Math.hypot(p.x-start.x,p.z-start.z),
      ticks:c.ticks,debt:c.pendingSeconds,worker:!!g.cityFlow.worker,workerErrors:g.cityFlow.planPerf.workerErrors});
    const listeners=new AbortController();
    for(const type of ['pointerdown','pointermove'])document.addEventListener(type,e=>{
      const id=e.target.closest('[data-r=wheel],[data-r=pthr],[data-r=pbrake]')?.dataset.r;
      if(e.isTrusted && e.pointerType==='touch' && id)
        window.lastTouch={id,type,tick:c.ticks,trusted:true};
    },{capture:true,signal:listeners.signal});
    window.finishDrive=()=>{
      listeners.abort();r.render=render;p.step=step;
      delete window.driveResult;delete window.advanceDrive;delete window.finishDrive;delete window.lastTouch;
    };
    const initial=window.advanceDrive(1).after;
    return {line:g.line.name,version:document.querySelector('meta[name=application-version]').content,
      vehicle:g.typeKey,quality:g.quality,density:g.traffic.density,seed:g.traffic.driverSeed,
      gpu:gl.getParameter(dbg?dbg.UNMASKED_RENDERER_WEBGL:gl.RENDERER),initial};
  },cfg.seed);
  assert.equal(result.scene.line,'9路');assert.equal(result.scene.quality,cfg.quality);
  assert.equal(result.scene.density,cfg.density);assert.equal(result.scene.seed,cfg.seed);
  assert.equal(result.scene.initial.tick,6);assert(Math.abs(result.scene.initial.debt-.9)<1e-7);
  const cdp=await page.context().newCDPSession(page);
  const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
  for(const id of ['pthr','wheel','pbrake']){
    const box=await page.locator(`[data-r=${id}]`).boundingBox();assert(box,id);
    const x=box.x+.5*box.width;
    await touch('touchStart',x,box.y+.1*box.height);
    try {
      if(id==='wheel')await touch('touchMove',x+.39*box.width,box.y+.5*box.height);
      await page.waitForFunction(k=>window.lastTouch?.id===k && (k!=='wheel'||window.lastTouch.type==='pointermove'),id,{timeout:30000});
      const data=await page.evaluate(k=>{
        const event=window.lastTouch,frame=window.advanceDrive(.1,k!=='pthr');
        if(k==='pthr') for(let j=0;j<15;j++)window.advanceDrive(.1);
        return {event,...frame};
      },id);
      result.inputs.push(data);
      const {event,first,before,after}=data;assert(event.trusted && first.dt===1/60);
      assert.equal(first.before.tick,event.tick);assert.equal(after.tick,before.tick+6);
      assert(Math.abs(before.debt-.9)<1e-7 && Math.abs(after.debt-before.debt)<1e-7);
      assert.equal(first.ctrl.gear,'D');
      if(id==='pthr')assert(first.ctrl.throttle>.2 && first.after.drive>0);
      if(id==='wheel')assert(first.ctrl.steer>.05 && first.after.steer>first.before.steer);
      if(id==='pbrake'){
        // Regeneration can initially cover all requested braking. Check the
        // pedal and pressure on tick one, then braking and speed after six.
        assert(first.ctrl.brake>.2 && first.after.pressure>first.before.pressure);
        assert((after.brake>0 || after.regen>0) && after.speed<before.speed);
      }
    } finally {await touch('touchEnd');}
  }
  result.drive=await page.evaluate(()=>window.driveResult());
  await page.screenshot({path:join(out,'driver9.png'),timeout:85000});
  const d=result.drive;
  assert(d.distance>1 && !d.lost && d.worker && !d.workerErrors);
  assert.equal(d.draws.filter(r=>r.pass==='main' && r.calls>0 && r.triangles>0).length,2);
  assert(d.draws.some(r=>r.pass==='mirror' && r.calls>0 && r.triangles>0));
  result.exit=await page.evaluate(viaMenu=>{
    const a=window.__bussim,g=a.game,f=g.cityFlow,view=g.traffic.trams.view;
    const driverHUD=document.getElementById('hud');
    if(!driverHUD || driverHUD!==a.ui.layers.hud)throw Error('driver HUD missing before exit');
    const released=!g.input.touch.wheel && !g.input.touch.throttle && !g.input.touch.brake;
    g.setPaused(true);const paused=window.advanceDrive(2).after;g.setPaused(false);
    for(let j=0;j<9;j++)window.advanceDrive(0);
    const drained=window.driveResult(),preview=f.worker?.hirePreview;
    const flow={warm:f.warm,pending:f.pending.size,lag:f.target-f.now,preview:preview?.stats};
    // Only the menu closes the driver HUD. A debug-only direct jump between
    // modes otherwise leaves the previous controls over the passenger view.
    window.finishDrive();a.quitToMenu(viaMenu);
    const menuReturned=!!a.ui.layers.menu?.isConnected;
    const hudRemoved=!driverHUD.isConnected && !a.ui.layers.hud && !document.getElementById('hud');
    if(preview && (preview.worker||preview.book||preview.request||preview.graph||preview.builder||preview.demand||preview.trips||preview.sites.size||preview.paths.size))
      throw Error('driver preview still retained');
    return {released,paused,flow,ticks:drained.ticks,debt:drained.debt,workerStopped:!f.worker,
      menuReturned,hudRemoved,unbound:!a.ui.input && !a.ui._mapFn,
      models:view.models.size,buffers:view.shapes?.buffers.length,gameClosed:!a.game};
  },ride);
  const e=result.exit;assert.equal(e.paused.tick,d.ticks);assert.equal(e.paused.debt,d.debt);
  assert(e.unbound,'driver input or map callback retained');
  if(ride)assert(e.menuReturned && e.hudRemoved,'return to menu left driver HUD attached');
  assert.equal(e.ticks,168);assert(e.debt<1e-7 && e.released && e.gameClosed && e.workerStopped);
  assert.equal(e.models,0);assert.equal(e.buffers,0);
  if(ride){
    result.ride=await page.evaluate(async seed=>{
      const a=window.__bussim,r=a.renderer,line=a.city.lines.find(l=>l.name==='102路');
      if(a.game || window.advanceDrive)throw Error('driver session not closed');
      a.settings.driverSeed=seed;window.seedReplay();
      await a.startExplore({lineId:line.id,rev:false,boardStopId:line.stops[0],efficiency:'normal',
        driverStyle:{pace:4,lane:4,horn:4}});
      r.setAnimationLoop(null);
      const g=a.explore,b=g.rideBus,c=g.simClock,p=g.passengers,gl=r.getContext();
      if(g.mode!=='onFoot' || g.busWait?.stopId!==line.stops[0] || b.lineId!==line.id || c.ticks)
        throw Error('unexpected ride entry');
      const q={method:'game actions, 6 x 1/60 per frame, selected WebGL draw',line:line.name,
        vehicle:b.typeKey,seed:g.traffic.driverSeed,quality:g.quality,density:g.traffic.density,
        firstStop:g.busWait.stopId,nextStop:b.geo.stopAt[1].stopId,events:[],draws:[],flowSamples:[window.sampleFlow(g)]};
      const render=r.render,move=g.input.move,delta=g.clock.getDelta;
      const record=tag=>q.events.push({tag,tick:c.ticks,mode:g.mode,state:b.state,s:b.s,v:b.v,door:b.doorT});
      let paint=false;
      try{
        // Only supply stick input; never change the bus, avatar, door or ledger.
        g.input.move=function(){
          if(g.mode==='onFoot' && b.state==='dwell' && b.doorT>=1 && g.state.near?.bus!==b){
            const pt=b.doorWorldPos(0),dx=pt.x-g.player.x,dz=pt.z-g.player.z,h=g.xcam.yaw;
            const d=Math.hypot(dx,dz);
            if(d>3.4)return {x:(dz*Math.sin(h)-dx*Math.cos(h))/d,y:(dx*Math.sin(h)+dz*Math.cos(h))/d,mag:.7};
          }
          return move.call(this);
        };
        g.clock.getDelta=()=>.1;
        r.render=function(...args){
          if(!paint)return;
          const main=!this.getRenderTarget(),ret=render.apply(this,args);
          if(main)q.draws.push({calls:this.info.render.calls,triangles:this.info.render.triangles});
          return ret;
        };
        record('wait');
        for(let i=0;i<600;i++){
          if(g.mode==='onFoot' && b.state==='dwell' && b.doorT>=1 && b.stopIdx===0 && g.state.near?.bus===b){
            g.action('interact');
            if(p.player.boarding===b && !p.player.bus){q.reserved=c.ticks;record('reserve');}
          }
          const prev=c.ticks;g.frame();
          q.flowSamples.push(window.sampleFlow(g));
          if(c.ticks!==prev+6 || c.pendingSeconds>1e-7 || g.paused || gl.isContextLost() || !Number.isFinite(b.s+b.v))
            throw Error('interrupted ride at '+prev);
          if(p.player.bus===b && g.mode==='busPassenger' && g.state.phase==='ride'){
            if(!q.boarded){q.boarded=c.ticks;record('board');}
            if(b.state==='drive' && b.doorT<=.01 && b.v>.1){
              record('depart');g.action('bell');q.bell=p.player.bellFor;q.busBell=p.bellStopOf(b);
              q.onboard=b.passengers.filter(x=>x===p.player.pax).length;
              g.action('camera');paint=true;g.frame();record('front');
              q.front=g.state.frontView;q.full=!!b.mesh && !b.mesh.userData.shell;break;
            }
          }
          if(i%5===4)await new Promise(resolve=>setTimeout(resolve,0));
        }
        q.ticks=c.ticks;q.debt=c.pendingSeconds;q.worker=!!g.cityFlow.worker;
        q.workerErrors=g.cityFlow.planPerf.workerErrors;q.lost=gl.isContextLost();
        const f=g.cityFlow;
        q.flow={warm:f.warm,pending:f.pending.size,lag:f.target-f.now,preview:f.worker?.hirePreview?.stats};
        return q;
      }finally{r.render=render;g.input.move=move;g.clock.getDelta=delta;}
    },cfg.seed);
    const q=result.ride;
    q.hud=await page.evaluate(()=>{
      const a=window.__bussim;
      return {passenger:!!a.explore?.hud.el.isConnected,menu:!!a.ui.layers.menu,
        driver:!!a.ui.layers.hud || !!document.querySelector('#hud,[data-r=pthr],[data-r=pbrake]')};
    });
    assert.deepEqual(q.hud,{passenger:true,menu:false,driver:false});
    await page.screenshot({path:join(out,'ride102.png'),timeout:85000});
    q.exit=await page.evaluate(()=>{
      const a=window.__bussim,g=a.explore,p=g.passengers,f=g.cityFlow,b=g.rideBus,view=g.traffic.trams.view;
      const preview=f.worker?.hirePreview;
      a.quitToMenu(false);
      if(preview && (preview.worker||preview.book||preview.request||preview.graph||preview.builder||preview.demand||preview.trips||preview.sites.size||preview.paths.size))
        throw Error('ride preview still retained');
      return {stopped:!f.worker,closed:!a.explore,cleared:!p.player.bus && !b.passengers.some(x=>x.player),
        models:view.models.size,buffers:view.shapes?.buffers.length};
    });
    assert.equal(q.line,'102路');assert.equal(q.quality,cfg.quality);assert.equal(q.seed,cfg.seed);assert.equal(q.density,cfg.density);
    assert(q.reserved<q.boarded && q.front && q.full && q.onboard===1,JSON.stringify(q));
    assert(q.bell!=null && q.bell===q.nextStop && q.bell===q.busBell);
    assert(q.worker && !q.workerErrors && !q.lost && q.debt<1e-7);
    assert(q.draws.some(z=>z.calls>0 && z.triangles>0));
    assert.deepEqual(q.exit,{stopped:true,closed:true,cleared:true,models:0,buffers:0});
  }
  // The 2801 airport service added two return-only platforms. Check the
  // published order AND its geometry in this same city, without a second boot.
  result.airport=await page.evaluate(()=>{
    const c=window.__bussim.city,l=c.lines.find(v=>v.name==='B4');
    return [false,true].map(rev=>{
      const ids=rev?l.stopsBack:l.stops,at=c.routeGeometry(l,rev).stopAt;
      return {ids,geometry:at.map(x=>x.stopId),member:ids.every(id=>c.stops[id].lines.includes(l.id)),
        ordered:at.every((q,i)=>!i||q.s>at[i-1].s)};
    });
  });
  const expected=[[46,274,276,278,280,282,286,288,1699,1697,1615],
    [1614,1696,1698,1103,289,287,283,281,1839,279,277,275,47]];
  for(const [i,v] of result.airport.entries()){
    assert.deepEqual(v.ids,expected[i]);assert.deepEqual(v.geometry,v.ids);assert(v.member && v.ordered);
  }
  if(process.argv.includes('--require-preview')){
    for(const {warm,preview} of ride?[e.flow,result.ride.flow]:[e.flow]){
      assert(preview && !preview.disabled,'missing or disabled session preview');
      assert(preview.sent>=preview.received && preview.received>=preview.used);
      assert.equal(warm.replayedDemandSeconds+warm.deferredSeconds,warm.seconds);
      if(warm.hireIndex)assert.equal(warm.hireIndex.sent,false,'history worker received roads');
    }
  }
  assert.deepEqual(result.errors,[]);assert.deepEqual(result.external,[]);assert.equal(digest(),result.sha256);
  result.passed=true;console.log(JSON.stringify(result));
} catch(error){result.failure=error.message;throw error;} finally {
  clearTimeout(timeout);await browser.close();
  writeFileSync(join(out,'drive.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
}
