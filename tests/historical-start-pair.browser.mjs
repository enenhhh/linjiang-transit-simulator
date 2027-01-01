// Actual offline touch-menu departure. Fixed = exactly 150 x 6 physics steps,
// same complete history and actual route spawn, suppress WebGL submits ONLY
// after the real loading draw; live = native rAF/WebGL, natural cutoff and debt.
// Compare separate phases and report actual entry time, never phone FPS.
import {chromium} from 'playwright';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,join,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {seedPage} from './perf-p0-page.mjs';
const [dir,...files]=process.argv.slice(2);if(!files.length)throw Error('output directory and HTMLs');mkdirSync(dir,{recursive:true});
const fixed=process.env.MODE!=='live';
const config={seed:7331,density:1,quality:'medium',frames:+(process.env.FRAMES||150),seconds:+(process.env.SECONDS||15),fixed};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--enable-precise-memory-info','--autoplay-policy=no-user-gesture-required']});
const stat=v=>{const a=v.filter(Number.isFinite).sort((a,b)=>a-b),n=a.length,p=x=>a[Math.ceil(n*x)-1];return n?{n,mean:a.reduce((x,y)=>x+y,0)/n,p50:p(.5),p95:p(.95),p99:p(.99),max:a.at(-1),gt100:a.filter(x=>x>100).length,gt200:a.filter(x=>x>200).length}:null};
for(const [i,file] of files.entries()){
 const ctx=await browser.newContext({offline:true,viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true,locale:'zh-CN',timezoneId:'Asia/Shanghai'});
 const p=await ctx.newPage();p.setDefaultTimeout(180000);
 const errors=[],external=[];p.on('pageerror',e=>errors.push(String(e)));p.on('request',r=>{if(/^https?:|^wss?:/.test(r.url()))external.push(r.url())});
 try{
  await p.addInitScript(seedPage,config);
  const boot=Date.now();await p.goto(pathToFileURL(resolve(file)).href+'?debug');
  await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick')&&!document.querySelector('#loading'));
  const menuMs=Date.now()-boot;
  const id=await p.evaluate(()=>__bussim.city.lines.find(l=>l.name==='社区7').id);
  await p.locator('.mm-item').filter({hasText:'出车运营'}).tap();await p.locator('.dp-search').fill('社区7');await p.locator('.ln-row[data-id="'+id+'"]').tap();
  await p.getByRole('button',{name:'线路起点',exact:true}).tap();
  await p.evaluate(cfg=>{
   const a=__bussim,r=a.renderer;a.settings.driverSeed=cfg.seed;a.garage.stop();
   const old=r.setAnimationLoop.bind(r),native=window.setTimeout;
   // Old releases only attach their prepared CityFlow on first physical update.
   // _ensure() only exposes that existing object without starting its ledger.
   // New release fixed comparison waits for the same complete historical OD;
   // 2704 retains its original 4-minute initial-walk method.
   if(cfg.fixed)window.setTimeout=function(fn,ms,...args){
     if(ms===3500&&typeof fn==='function'){const body=Function.prototype.toString.call(fn);if(body.includes('.cutoffRequested')&&body.includes('._warmCutoff'))return 0;}
     return native.call(window,fn,ms,...args)
   };
   const rows=[];let sample=null,gap=0,entryAt=0,firstCallback,init,resolveLive,rejectLive,watching=false;
   const undo=[],watch=(o,k,label)=>{
    if(!o||typeof o[k]!=='function')return;const f=o[k],owns=Object.hasOwn(o,k);
    o[k]=function(...args){const t=performance.now();try{return f.apply(this,args)}finally{const ms=performance.now()-t;if(sample)sample[label]=(sample[label]||0)+ms;else if(label==='flow')gap+=ms;}}
    undo.push(()=>{if(owns)o[k]=f;else delete o[k]})
   };
   function snapshot(g,includeTrace=false){
    const c=g.simClock??{ticks:0,pendingSeconds:0},t=g.traffic,f=g.cityFlow||g.passengers.flow||g.passengers._ensure();
    const data={ticks:c.ticks,debt:c.pendingSeconds,near:[t.buses.length,t.cars.length,t.bikes.length,t.peds.length,g.metroOps?.trains?.length??0],x:g.phys.x,z:g.phys.z,speed:g.phys.speed,live:{...f.live},pending:f.pending.size,lag:f.target-f.now,
      balanced:['planning','walking','waiting','bus','metro','tram','hireWait','hireRide','completed','abandoned'].reduce((a,k)=>a+(f.live[k]||0),0)===f.live.generated,
      resources:[r.info.memory.geometries,r.info.memory.textures,r.info.programs.length],heap:performance.memory?.usedJSHeapSize};
    if(includeTrace)data.traffic=[t.cars,t.bikes,t.buses,t.peds,t.trams?.live||[]].map(list=>list.map(v=>[v.id,v.x,v.z,v.s,v.h,v.v,v.mode,v.state,v.e?.id,v.lane,v.decision?.node,v.stopIdx,v.passengers?.length]));
    return data;
   }
   function begin(g){
    if(watching)return;watching=true;window.setTimeout=native;window.seedReplay();
    const f=g.cityFlow||g.passengers.flow||g.passengers._ensure(),t=g.traffic;
    for(const [o,k,label] of [[g,'update','logic'],[t,'update','traffic'],[t,'_dispatchBuses','dispatch'],[t.trams,'tick','tram'],[t.trams?.view,'update','tramView'],
      [g.world,'finishVisualFrame','worldFinish'],[t,'finishVisualFrame','trafficFinish'],[g.passengers,'finishVisualFrame','paxFinish'],
      [g.audio,'update','audio'],[g.audio,'updateScene','streetAudio'],[g.metroOps,'update','rail'],[g.metroView,'update','metroView'],
      [g.mesh?.userData,'updateCabin','cabin'],[g.ui,'drawMinimap','map'],[g,'hud','hud'],[f,'pump','flow'],[f.hire,'offer','offer'],[f.hire?.roads,'path','path'],[r,'render','render']])watch(o,k,label);
    init={at:performance.now(),loadMs:performance.now()-entryAt,spawn:[g.phys.x,g.phys.z],history:f.warm,opening:g.world.stats?.openingRoutes||null,programWarm:g.world.stats?.warmup||null,
       scene:{seed:t.driverSeed,density:t.density,quality:g.quality,line:g.line.name,weather:g.weather,hour:g.tod,settingTimeScale:g.settings.timeScale,mirror:[g.mirrorRT.width,g.mirrorRT.height,g._mirrorEvery],size:[r.domElement.width,r.domElement.height],dpr:r.getPixelRatio()},initial:snapshot(g,true)};
   }
   function frame(g,t,run){
    const c=g.simClock;const prev=c?.ticks??0,start=performance.now(),present=g._presentedFrames;
    sample={i:rows.length+1,off:gap,raf:Number.isFinite(t)?t:null,beforeTick:prev};gap=0;
    run();sample.js=performance.now()-start;sample.steps=(g.simClock?.ticks??0)-prev;sample.debt=g.simClock?.pendingSeconds;sample.tick=g.simClock?.ticks;sample.presented=g._presentedFrames==null?null:g._presentedFrames-present;sample.pending=(g.cityFlow||g.passengers.flow||g.passengers._ensure()).pending.size;
    rows.push(sample);sample=null;
   }
   document.addEventListener('click',e=>{const b=e.target.closest('button');if(b?.textContent.trim()==='发车'){entryAt=performance.now();window.seedReplay();}},{capture:true});
   window.coldLiveDone=new Promise((resolve,reject)=>{resolveLive=resolve;rejectLive=reject});
   r.setAnimationLoop=fn=>{
    if(!fn)return old(null);
    if(cfg.fixed)return;
    return old(time=>{
      const g=a.game;
      if(!g)return fn(time);
      try{if(firstCallback==null){begin(g);firstCallback=time;}
      frame(g,time,()=>fn(time));
      if(time-firstCallback>=cfg.seconds*1000){old(null);resolveLive({init,rows,last:snapshot(g,true)});}}catch(e){old(null);rejectLive(e)}
    });
   };
   window.runColdFixed=async()=>{
    const g=a.game;begin(g);const f=g.cityFlow||g.passengers.flow||g.passengers._ensure();
    const render=r.render,delta=g.clock.getDelta;
    r.render=()=>{};g.clock.getDelta=()=>.1;
    const settle=async()=>{const limit=performance.now()+30000;while(f.pending.size||(f.receiptHead??0)<(f.receipts?.length??0)||f.target>f.now){
      f._wake();await new Promise(r=>setTimeout(r,0));if(performance.now()>limit)throw Error('history pending after 30s');
    }};
    try{
      await settle();init.initial=snapshot(g,true);gap=0;
      for(let i=0;i<cfg.frames;i++){frame(g,null,()=>g.frame());if(i+1<cfg.frames){await new Promise(r=>setTimeout(r,0));await settle();}}
      return{init,rows,last:snapshot(g,true)};
    }finally{r.render=render;g.clock.getDelta=delta;}
   };
   window.closeCold=()=>{window.setTimeout=native;old(null);for(const fn of undo.reverse())fn();a.quitToMenu(false);};
  },config);
  await p.getByRole('button',{name:'发车',exact:true}).tap();
  await p.waitForFunction(()=>__bussim.game?.phys&&!document.querySelector('#loading'));
  const data=await p.evaluate(fixed=>fixed?window.runColdFixed():window.coldLiveDone,fixed);
  if(!fixed)await p.screenshot({path:join(dir,i+'-driver.png')});
  const rows=data.rows,closed=rows.slice(0,-1).map((r,j)=>r.js+rows[j+1].off);
  const metrics={closed:stat(closed),js:stat(rows.map(r=>r.js)),traffic:stat(rows.map(r=>r.traffic||0)),dispatch:stat(rows.map(r=>r.dispatch||0)),audio:stat(rows.map(r=>r.audio||0)),cabin:stat(rows.map(r=>r.cabin||0)),off:stat(rows.map(r=>r.off)),rAF:fixed?null:stat(rows.slice(1).map((r,j)=>r.raf-rows[j].raf))};
  await p.evaluate(()=>window.closeCold());
  const result={file:basename(file),sha:createHash('sha256').update(readFileSync(file)).digest('hex'),config,menuMs,...data,metrics,errors,external};
  writeFileSync(join(dir,i+'-result.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify({i,file,menuMs,loadMs:data.init.loadMs,warm:data.init.history,scene:data.init.scene,first:rows[0],last:{...data.last,traffic:undefined},metrics,errors,external}));
 }finally{await ctx.close();}
}
await browser.close();
