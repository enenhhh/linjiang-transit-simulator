// Passed directly to Playwright; these functions have no module closures.
export function seedPage({seed,density,quality}) {
  window.seedReplay=()=>{
    let n=seed;
    Math.random=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/2**32);
  };
  window.seedReplay();
  localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:12,quality,resolution:1,viewScale:.75,
    shadowQuality:'off',shadows:false,reflections:'static',mobileBoost:true,dynamicResolution:false,
    fpsLimit:0,timeMode:'fixed',timeOfDay:8,timeScale:4,eventDay:'workday',weather:'clear',
    maxBuses:36,trafficDensity:density,passengerRate:1,difficulty:'easy',showFps:true,
    controlMode:'touch',volMaster:.65,voiceAnnounce:true}));
}

export async function measureDriver(cfg) {
  const a=window.__bussim, renderer=a.renderer, fixed=cfg.mode==='fixed';
  a.garage.stop();
  // mergeStored accepts only user settings. driverSeed is a runtime-only option.
  a.settings.driverSeed=cfg.seed;
  window.seedReplay();
  const line=a.city.lines.find(x=>x.name==='社区7');
  // The archived bundles do not expose the prewarm ticket. For controlled
  // replay only, let its first real history finish instead of cutting it at
  // 3.5 s wall time. Leave UI timers (also 3500 ms), clocks and Workers alone.
  const settled=fixed && cfg.settled;
  const schedule=window.setTimeout;
  let cutoffsHeld=0;
  if (settled) window.setTimeout=function(fn,ms,...args) {
    if (ms===3500 && typeof fn==='function') {
      const body=Function.prototype.toString.call(fn);
      if (body.includes('.cutoffRequested') && body.includes('._warmCutoff')) {
        ++cutoffsHeld;
        return 0;
      }
    }
    return schedule.call(window,fn,ms,...args);
  };
  try { await a.start({lineId:line.id,dispatchOrigin:'route',rev:false}); }
  finally { if (settled) window.setTimeout=schedule; }
  const g=a.game;
  if (!g?.phys || !g.traffic.trams || !g.metroOps || !g.cityFlow?.hire) throw Error('社区7驾驶入口或运营系统未就绪');
  const t=g.traffic, c=g.simClock, f=g.cityFlow, roads=f.hire.roads;
  if (c.ticks || c.pendingSeconds>1e-7 || g._presentedFrames) throw Error('出车前已有物理步或出画');
  if (fixed) renderer.setAnimationLoop(null);
  const point=g.geo.points.reduce((u,v)=>Math.hypot(u.x-2896,u.z-3155)<Math.hypot(v.x-2896,v.z-3155)?u:v);
  g.phys.reset(2896,3155,point.h,point.y||0,point.pitch||0);
  g.trackRoute(2896,3155,true);
  window.seedReplay();
  const size=()=>[renderer.domElement.width,renderer.domElement.height];
  const gl=renderer.getContext(), dbg=gl.getExtension('WEBGL_debug_renderer_info');
  const scene={line:g.line.name,vehicle:g.typeKey,view:g.rig.mode,quality:g.quality,map:a.city.seed,
    startDate:f.opts.startDate,drive:cfg.drive,
    driverSeed:t.driverSeed,spawnSeed:t.spawnSeed,mobileFactor:t.mobileFactor,density:t.density,
    maxBuses:g.settings.maxBuses,timeScale:g.settings.timeScale,passengerRate:g.settings.passengerRate,
    hour:g.tod,weather:g.weather,day:g.settings.eventDay,fpsLimit:g.settings.fpsLimit,
    size:size(),dpr:renderer.getPixelRatio(),aa:gl.getContextAttributes()?.antialias,
    shadow:renderer.shadowMap.enabled,reflections:g.settings.reflections,viewScale:g.settings.viewScale,
    mirror:[g.mirrorRT.width,g.mirrorRT.height,g._mirrorEvery],
    gpu:gl.getParameter(dbg?dbg.UNMASKED_RENDERER_WEBGL:gl.RENDERER)};
  const groups=['planning','walking','waiting','bus','metro','tram','hireWait','hireRide','completed','abandoned'];
  const snapshot=()=>({n:c.ticks,debt:c.pendingSeconds,pending:f.pending.size,waiting:f.receipts.length-f.receiptHead,
    lag:f.target-f.now,now:f.now,target:f.target,events:f.heap.a.length,live:{...f.live},
    balanced:groups.reduce((s,k)=>s+(f.live[k]??0),0)===f.live.generated,
    fallback:f.planPerf.fallback,workerErrors:f.planPerf.workerErrors,worker:!!f.worker,
    near:[t.buses.length,t.cars.length,t.bikes.length,t.peds.length,g.metroOps.trains.length],
    x:g.phys.x,z:g.phys.z,speed:g.phys.speed,tramCount:t.trams.live.length,
    heap:performance.memory?.usedJSHeapSize,solved:roads.solved,hits:roads.hits,
    hirePreview:f.worker?.hirePreview?{...f.worker.hirePreview.stats}:undefined,
    // Only at the boundaries, outside frame timing. Keep actor order and exact doubles.
    trafficTrace:fixed ? [t.cars,t.bikes,t.buses,t.peds,t.trams.live].map(list=>list.map(v=>
      [v.id,v.x,v.z,v.s,v.h,v.v,v.mode,v.state,v.e?.id,v.lane,v.decision?.node,v.stopIdx,v.passengers?.length])) : undefined,
    resources:[renderer.info.memory.geometries,renderer.info.memory.textures,renderer.info.programs.length]});
  const warmRows=[],rows=[],undo=[];
  // Passive opening diagnostics only. Chromium can defer the harness timer
  // without spending that time in frame() or in a passenger receipt pump.
  const openingTasks=[];
  function observeOpening(){
    const types=window.PerformanceObserver?.supportedEntryTypes?.filter(t=>t==='longtask'||t==='long-animation-frame');
    if(!types?.length)return;
    const observer=new PerformanceObserver(list=>{
      for(const e of list.getEntries())if(openingTasks.length<100)openingTasks.push({
        type:e.entryType,start:e.startTime,ms:e.duration,render:e.renderStart,layout:e.styleAndLayoutStart,
        scripts:e.scripts?.map(s=>[s.invoker,s.sourceFunctionName,s.startTime,s.duration,s.forcedStyleAndLayoutDuration])
      });
    });
    observer.observe({entryTypes:types});
    undo.push(()=>observer.disconnect());
    return observer;
  }
  let row,initial,first,last,elapsed,prev,driving=false,onPump;
  // Only the test driver waits, outside frame(). Listen for the existing
  // asynchronous FIFO pump rather than polling, changing its budget, draining
  // it synchronously, or feeding a wall-clock delay to the simulation.
  function settleFlow() {
    const ready=()=>!f.pending.size && f.receiptHead===f.receipts.length &&
      !f.fallback?.length && f.now>=f.target;
    if (ready()) return;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{onPump=null;reject(Error('客流未追平，物理步 '+c.ticks));},30000);
      onPump=()=>{
        if (!ready()) return;
        clearTimeout(timer);onPump=null;resolve();
      };
      if (f.batch?.length) f._flush();
      f._wake();
    });
  }
  const emptyGap=()=>({outside:0,offPeak:0,offN:0,offOffer:0,offPath:0,offOffers:0,offMaxOffer:0});
  let gap=emptyGap();
  function replace(obj,name,fn) {
    const own=Object.hasOwn(obj,name), orig=obj[name];
    undo.push(()=>{ if (own) obj[name]=orig; else delete obj[name]; });
    obj[name]=fn;
  }
  function watch(obj,name,key) {
    const orig=obj?.[name];
    if (typeof orig!=='function') throw Error('缺少基准探针 '+name);
    let depth=0;
    replace(obj,name,function(...args){
      const outer=depth++===0;
      const target=key==='render' && outer ? renderer.getRenderTarget() : null;
      const start=performance.now();
      try { return orig.apply(this,args); } finally {
        --depth;
        if (outer) {
          const ms=performance.now()-start;
          if (row) {
            row[key]=(row[key]??0)+ms;
            if (key==='traffic') row.stepTraffic.push(ms);
            if (key==='offer') { ++row.offers; row.maxOffer=Math.max(row.maxOffer,ms); }
            if (key==='path') ++row.paths;
            if (key==='render') {
              ++row.draws;
              const pass=!target?'main':target===g.mirrorRT?'mirror':'otherPass';
              row[pass]=(row[pass]??0)+ms;
            }
          } else if (key==='flow') {
            gap.outside+=ms; gap.offPeak=Math.max(gap.offPeak,ms); ++gap.offN;
            onPump?.();
          } else if (key==='offer') {
            gap.offOffer+=ms; ++gap.offOffers; gap.offMaxOffer=Math.max(gap.offMaxOffer,ms);
          } else if (key==='path') gap.offPath+=ms;
        }
      }
    });
  }
  function capture(frame,measured) {
    if (document.hidden || g.paused || g.ended || g._serviceChoice || a.game!==g) throw Error('采样中断：页面隐藏、游戏暂停或会话切换');
    const batch=measured?rows:warmRows;
    if (measured && !first) {
      first=snapshot(); prev=undefined; gap=emptyGap();
      if (cfg.drive) {
        g.input.trigger('gear','D');
        if (g.input.state.handbrake) g.input.trigger('handbrake');
        window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW',key:'w',bubbles:true,cancelable:true}));
        driving=true;
        if (!g.driverPower.ready || g.input.state.gear!=='D' || g.input.state.handbrake || !g.input.keys.has('KeyW')) throw Error('驾驶输入未生效');
      }
    }
    const builds=t.stats.busBuilds||0;
    const data=row={i:batch.length+1,...gap,js:0,traffic:0,stepTraffic:[],draws:0,raf:null,
      flow:0,offer:0,offers:0,maxOffer:0,path:0,paths:0,rail:0,tram:0,models:0,boards:0};
    gap=emptyGap();
    const start=performance.now();
    try { frame.call(g); } finally { data.js=performance.now()-start; row=null; }
    data.interval=prev==null?null:start-prev; prev=start;
    data.steps=c.lastSteps; data.tick=c.ticks; data.debt=c.pendingSeconds;
    data.pending=f.pending.size; data.lag=f.target-f.now; data.waiting=f.receipts.length-f.receiptHead;
    const preview=f.worker?.hirePreview;
    if(preview){
      data.previewSent=preview.stats.sent;data.previewUsed=preview.stats.used;
      data.previewInFlight=!!preview.request;
    }
    data.busBuilds=(t.stats.busBuilds||0)-builds;
    data.x=g.phys.x; data.z=g.phys.z; data.heap=performance.memory?.usedJSHeapSize;
    batch.push(data);
    return data;
  }
  try {
    const advance=c.advance;
    replace(c,'advance',function(dt,step){ if (row) row.raw=dt; return advance.call(this,dt,step); });
    for (const args of [[g,'update','logic'],[t,'update','traffic'],[t,'_render','models'],
      [t.trams,'tick','tram'],[t.trams.view,'update','tramView'],[g.metroOps,'update','rail'],
      [f,'pump','flow'],[f,'_applyReceipts','receipts'],[f.hire,'offer','offer'],[roads,'path','path'],
      [g.world,'_streamChunks','stream'],[g.world,'_flushArrivalBoards','boards'],
      [t,'_busFull','busFull'],[t,'_busShell','busShell']]) watch(...args);
    // Many calls per tick. Keep these out of acceptance runs.
    if (cfg.detail) for (const [name,key] of [['_rebuildHash','hash'],['_updateLaneAgent','lanes'],
      ['_updateTurnAgent','turns'],['_dispatchBuses','dispatch'],['_updateBus','buses'],['_pathYieldP','yieldPath']]) watch(t,name,key);
    if (settled) {
      await settleFlow();
      gap=emptyGap(); // before the first warm-up frame there is no left boundary
    }
    initial=snapshot();
    if (fixed) {
      replace(renderer,'render',()=>{});
      replace(g.clock,'getDelta',()=>elapsed);
      const total=cfg.normalFrames+cfg.catchupFrames;
      const observer=observeOpening();
      for (let i=-cfg.warmFrames;i<total;i++) {
        elapsed=i<0?.1:i<cfg.normalFrames?1/30:(i-cfg.normalFrames)%10===0?.55:.05;
        const data=capture(g.frame,i>=0);
        if (i+1===total) break; // no invented interval after the last measured frame
        const opening=i<0 && data.i<=20;
        if(opening){data.startMs=prev;data.yieldAt=performance.now();}
        await new Promise(done=>setTimeout(done,0));
        if(opening)data.timerWaitMs=performance.now()-data.yieldAt;
        if(i<0 && data.i===Math.min(cfg.warmFrames,21))observer?.disconnect();
        if (settled) {
          const start=performance.now();
          await settleFlow();
          data.settleMs=performance.now()-start; // included in next.interval, not extra work
          data.postPending=f.pending.size;
          data.postLag=f.target-f.now;
        }
      }
    } else {
      // Never replace the live clock, submit loop or renderer with a test driver.
      // pacedLoop stamps the delivered rAF time just AFTER the synchronous frame.
      watch(renderer,'render','render');
      const frame=g.frame, begin=performance.now();
      await new Promise((done,fail)=>{
        replace(g,'frame',function(){
          try {
            const before=g._presentedFrames;
            const data=capture(frame,performance.now()-begin>=cfg.warmSeconds*1000);
            queueMicrotask(()=>{
              if (g._presentedFrames!==before+1 || !Number.isFinite(g._presentedAt)) return fail(Error('出画计数缺失'));
              data.raf=g._presentedAt;
              if (rows.length>=2 && data.raf-rows[0].raf>=cfg.seconds*1000) done();
            });
          } catch (e) { fail(e); }
        });
      });
    }
    last=snapshot();
    if (g.quality!==scene.quality || size().some((x,i)=>x!==scene.size[i])) throw Error('采样中画质或分辨率变化');
  } finally {
    if (driving) window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyW',key:'w',bubbles:true}));
    for (const restore of undo.reverse()) restore();
    a.quitToMenu(false);
  }
  return {scene,initial,warm:f.warm,cutoffsHeld,first,last,warmRows,openingTasks,rows,workerStopped:!f.worker};
}
