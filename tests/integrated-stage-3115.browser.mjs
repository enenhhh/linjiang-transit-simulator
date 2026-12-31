// Fixed, identical gameplay burden in the actual offline entry. Presented via
// real rAF, no gl.finish/readback. The artificial 1/30s test clock compares
// work on the same physical steps; results are cloud-browser only.
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [html,out]=process.argv.slice(2);assert(html&&out);mkdirSync(out,{recursive:true});
const settings={rev:12,quality:'medium',resolution:1,viewScale:.75,shadowQuality:'auto',shadows:true,reflections:'static',mobileBoost:true,dynamicResolution:false,fpsLimit:0,timeMode:'fixed',timeOfDay:8,timeScale:4,eventDay:'workday',weather:'clear',maxBuses:36,trafficDensity:1,passengerRate:1,difficulty:'easy',driverSeed:7331,showFps:true,controlMode:'touch',volMaster:0,voiceAnnounce:false};
const count=+process.env.FRAMES||48,warm=8; const route=process.env.ROUTE||'社区7';
const modes=(process.env.MODES||'driver,ride').split(',');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--enable-precise-memory-info','--autoplay-policy=no-user-gesture-required']});
try{
 const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,deviceScaleFactor:1,locale:'zh-CN',timezoneId:'Asia/Shanghai',offline:true});
 const errors=[],net=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:|^wss?:/.test(r.url()))net.push(r.url())});p.setDefaultTimeout(180000);
 await p.addInitScript(S=>{localStorage.setItem('bussim.settings.v1',JSON.stringify(S));window.seedReplay=()=>{let n=7331;Math.random=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296)};seedReplay()},settings);
 const url=pathToFileURL(resolve(html));url.search='debug';
 const boot=Date.now();await p.goto(url.href);
 await p.waitForFunction(()=>__bussim?.city&&document.querySelector('.mm-quick')&&!document.querySelector('#loading'));
 console.log('menu',Date.now()-boot);
 const line=await p.evaluate(route=>{const l=__bussim.city.lines.find(l=>l.name===route);return{id:l.id,st:l.stops[1]}},route);
 await p.evaluate(()=>{const A=__bussim;A.garage.stop();const fn=A.renderer.setAnimationLoop.bind(A.renderer);window.realSetLoop=fn;A.renderer.setAnimationLoop=f=>{if(!f)fn(null);else window.liveLoop=f}});
 const reports={sha256:createHash('sha256').update(readFileSync(html)).digest('hex'),settings,count,warm,method:'actual offline menu and WebGL frame, fixed 2x60Hz steps, real rAF timestamps, software GPU',modes:{}};
 for(const mode of modes){
  const begin=Date.now();await p.evaluate(()=>seedReplay());
  if(mode==='driver'){
   await p.locator('.mm-item').filter({hasText:'出车运营'}).tap();await p.locator('.dp-search').fill(route);await p.locator('.ln-row[data-id="'+line.id+'"]').tap();
   await p.getByRole('button',{name:'线路起点',exact:true}).tap();await p.getByRole('button',{name:'发车',exact:true}).tap();
   await p.waitForFunction(()=>__bussim.game?.phys&&!document.querySelector('#loading'));
   await p.keyboard.down('w');
  }else{
   await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();
   await p.locator('.ride-line-open').tap();await p.locator('.ride-line-query').fill(route);await p.locator('.ride-line-option[data-line-id="'+line.id+'"]').tap();
   await p.getByLabel('上车站点',{exact:true}).selectOption(String(line.st));
   await p.getByRole('button',{name:'开始乘坐'}).tap();
   await p.waitForFunction(()=>__bussim.explore?.rideBus&&!document.querySelector('#loading'));
   // Equal real stop/berth fixture; actual interaction and boarding into
   // the chosen live service. Not a synthetic mesh-only test.
   const boarding=await p.evaluate(()=>{const A=__bussim,G=A.explore,b=G.rideBus,st=b.geo.stopAt[b.stopIdx];
    b.s=st.s;b.pi=0;G.traffic._placeBus(b);b.v=0;b.curStop=st.stopId;b.state='dwell';b.doorT=1;b.dwell=0;
    if(!b.mesh||b.mesh.userData.shell){if(b.mesh)G.traffic._releaseBusMesh(b);b.mesh=G.traffic._busFull(b,true);}
    G.passengers.busArrive(b,st.stopId);G.passengers.busDoors(b,[true]);
    const d=b.doorWorldPos(0);Object.assign(G.player,{x:d.x,z:d.z,y:b.y||0,v:0});
    G.state._scan?.();G.action('interact');
    for(let i=0;i<100;i++){G.state.update(1/60,false);G.state.updateAudio(1/60);}
    if(G.state.phase==='ride'){G.state.interior.x=0;G.state.interior.z=-.70;G.xcam.lookYaw=Math.PI;G.xcam.lookPitch=-.06;}
    for(let i=0;i<60;i++)G.state.updateCamera(1/60);
    return {state:G.state.name,phase:G.state.phase,onboard:G.passengers.player.bus===b,stop:b.curStop,type:b.typeKey};
   });assert(boarding.onboard&&boarding.phase==='ride',JSON.stringify(boarding));console.log('boarding',boarding);
  }
  const entryMs=Date.now()-begin;console.log('playing',mode,entryMs);
  const live=await p.evaluate(async({mode,count,warm})=>{
   const A=__bussim,g=mode==='driver'?A.game:A.explore,r=A.renderer;
   const clock=g.simClock;clock.pendingSeconds=0;window.realClockDelta=g.clock.getDelta;g.clock.getDelta=()=>1/30;g._inspectRate=1;
   const snap=()=>({ticks:clock.ticks,pending:clock.pendingSeconds,time:g.simT??g.time,route:g.line?.name??g.rideBus?.line?.name,
    quality:g.quality,renderSize:[r.domElement.width,r.domElement.height],speed:g.phys?.speed??g.rideBus?.v,
    x:g.phys?.x??g.rideBus?.x,z:g.phys?.z??g.rideBus?.z,mode:g.mode??g.rig?.mode,
    near:[g.traffic.buses.length,g.traffic.cars.length,g.traffic.bikes.length,g.traffic.peds.length,g.metroOps?.trains?.length??null],
    resources:[r.info.memory.geometries,r.info.memory.textures,r.info.programs?.length],heap:performance.memory?.usedJSHeapSize,
    shadow:r.shadowMap.enabled,reflection:g.settings.reflections,warmup:g.world.stats.warmup??null,flow:(()=>{const f=g.cityFlow||g.passengers.flow;if(!f)return null;const l={...f.live};return{clock:f.now,target:f.target,history:f.warm,pending:f.pending.size,live:l,conserved:l.generated===['planning','walking','waiting','bus','metro','tram','hireWait','hireRide','completed','abandoned'].reduce((s,k)=>s+(l[k]||0),0),stops:g.line?.stops.slice(0,5).map(id=>[g.city.stops[id].name,f.waiting(id),f.waitingByLine(id,g.line.id)])}})(),audio:{state:A.audio.ctx?.state,v5:!!A.audio._v5Ready,bank:Object.keys(A.audio._v4Bank||{}).length,status:A.audio.compactV4Status?.()}});
   let row,prev=null;const samples=[];
   // Capture the same inclusive phase boundaries on both releases.
   for(const [o,k,label] of [[g,'update','logic'],[g.traffic,'update','traffic'],[g.world,'update','world'],[g.traffic,'_render','models'],[g.metroView,'update','railView'],[g.metroOps,'update','railOps'],[g.passengers,'update','pax'],[g.passengers?.flow,'advanceTo','cityFlow'],[g.passengers?.flow,'pump','flowPump'],[g.passengers?.flow?.taxi,'step','taxiStep'],[g.traffic.trams,'tick','tramTick'],[g.traffic.trams,'syncSchedule','tramSchedule'],[g.traffic.trams?.view,'update','tramView'],[g.world,'syncPlatformGates','gates'],[g.world,'syncDepotVisuals','depot'],[g.world,'finishVisualFrame','worldFinish'],[g.traffic,'finishVisualFrame','trafficFinish'],[g.passengers,'finishVisualFrame','paxFinish'],[g.audio,'updateScene','audioScene'],[g.world,'_streamChunks','chunks'],[g.world,'_flushArrivalBoards','boards'],[g,'updateMirror','mirror'],[g.ui,'drawMinimap','map'],[r,'render','render']]){
    if(!o||typeof o[k]!=='function')continue;const fn=o[k];o[k]=function(...args){const t=performance.now();try{return fn.apply(this,args)}finally{if(row)row[label]=(row[label]||0)+performance.now()-t}};
   }
   let first;
   await new Promise((ok,fail)=>{let i=0;function go(stamp){try{
    if(i===warm){first=snap();prev=null;}
    row={};const t=performance.now();g.frame();row.js=performance.now()-t;
    if(i>=warm){row.raf=prev==null?null:stamp-prev;row.calls=r.info.render.calls;row.triangles=r.info.render.triangles;samples.push(row);prev=stamp;}
    row=null;if(++i<warm+count)requestAnimationFrame(go);else ok();
   }catch(e){fail(e)}}requestAnimationFrame(go)});
   return{first,last:snap(),samples};
  },{mode,count,warm});
  if(mode==='driver')await p.keyboard.up('w');
  const metric=k=>{const a=live.samples.map(s=>s[k]).filter(Number.isFinite).sort((x,y)=>x-y);const n=a.length,at=p=>a[Math.ceil(n*p)-1];return n?{n,mean:a.reduce((v,x)=>v+x,0)/n,p50:at(.5),p95:at(.95),p99:at(.99),max:at(1),over100:a.filter(v=>v>100).length,over200:a.filter(v=>v>=200).length}:null};
  const stats={};for(const k of ['raf','js','logic','traffic','world','models','railView','railOps','pax','cityFlow','flowPump','taxiStep','tramTick','tramSchedule','tramView','gates','depot','worldFinish','trafficFinish','paxFinish','audioScene','chunks','boards','mirror','map','render','calls','triangles'])stats[k]=metric(k);
  const result={entryMs,first:live.first,last:live.last,ticks:live.last.ticks-live.first.ticks,throughput:1000/stats.raf.mean,stats,samples:live.samples,errors:[...errors],network:[...net]};
  assert.equal(result.ticks,count*2);assert.equal(live.first.quality,'medium');assert.equal(live.last.quality,'medium');
  reports.modes[mode]=result;
  console.log(mode,JSON.stringify({entryMs,ticks:result.ticks,throughput:result.throughput,raf:stats.raf,js:stats.js,stageMeans:Object.fromEntries(Object.entries(stats).map(([k,v])=>[k,v?.mean])),traffic:stats.traffic,render:stats.render,near:live.last.near,resources:live.last.resources,warmup:live.last.warmup,error:errors}));
  writeFileSync(out+'/result.json',JSON.stringify(reports,null,2));if(process.env.SCREENSHOT){await p.evaluate(()=>{const g=__bussim.game||__bussim.explore;g.clock.getDelta=window.realClockDelta;g.clock.getDelta();window.realSetLoop(window.liveLoop)});await p.screenshot({path:out+'/'+mode+'.png',timeout:25000}).catch(e=>console.log('screenshot timeout',e.message));}
  if(modes.length>1){await p.evaluate(()=>__bussim.quitToMenu(true));await p.waitForFunction(()=>document.querySelector('.mm-quick'));}
 }
 assert.deepEqual(errors,[]);assert.deepEqual(net,[]);
}finally{await browser.close()}
