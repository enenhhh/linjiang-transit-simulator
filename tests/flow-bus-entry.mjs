// Actual mobile-shaped menu → 模拟乘坐 → 102路 → 首站 → 开始乘坐.
// Compares update CPU for the *same* visual/traffic settings (not handset FPS).
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const args=process.argv.slice(2);if(!args.length)args.push('dist_single/index.html');
for(const file of args){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
 try{const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,offline:true});page.setDefaultTimeout(180000);
 const errs=[],requests=[];page.on('pageerror',e=>errs.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url());});
 await page.addInitScript(()=>{let x=365102;Math.random=()=>((x=(Math.imul(1664525,x)+1013904223)>>>0)/4294967296);});
 const url=pathToFileURL(resolve(file));url.search='debug';await page.goto(url.href);await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
 if(process.env.FLOW_NO_EXTRA_GL)await page.evaluate(()=>window.__skipProbeDraw=true);
 const route=await page.evaluate(()=>{const a=__bussim;a.garage.stop();Object.assign(a.settings,{quality:'low',resolution:.65,shadows:false,reflections:'off',clouds:false,timeOfDay:8,timeMode:'fixed',timeScale:4,maxCars:18,maxBikes:6,maxPeds:18,maxBuses:18,passengerRate:1,driverSeed:365102});
  const set=a.renderer.setAnimationLoop.bind(a.renderer);a.renderer.setAnimationLoop=fn=>{if(fn)window.liveLoop=fn;else set(null);};
  const l=a.city.lines.find(l=>l.name==='102路');return {id:l.id,first:l.stops[0],n:l.stops.length};});
 await page.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();await page.locator('.ride-line-open').tap();await page.locator('.ride-line-query').fill('102路');
 await page.locator('.ride-line-option[data-line-id="'+route.id+'"]').tap();await page.getByLabel('上车站点',{exact:true}).selectOption(String(route.first));
 await page.getByRole('button',{name:'开始乘坐'}).tap();await page.waitForFunction(()=>window.__bussim?.explore?.rideBus&&!document.querySelector('#loading')&&window.liveLoop);
 const out=await page.evaluate(async()=>{
  const a=__bussim,g=a.explore,b=g.rideBus,r=a.renderer;
  const T=[],P=[],R=[],costs={},series={};let ptime=0;
  // Nested buckets, not additive: distinguishes game/traffic load from the new logical clock.
  const wrap=(obj,key,label)=>{if(!obj||typeof obj[key]!=='function')return;const fn=obj[key].bind(obj);series[label]=[];obj[key]=(...xs)=>{const t=performance.now();try{return fn(...xs);}finally{costs[label]=(costs[label]||0)+performance.now()-t;}};};
  wrap(g.traffic,'update','traffic');wrap(g.traffic,'_dispatchBuses','dispatch');wrap(g.metroOps,'update','metro');wrap(g.passengers,'syncOperations','ledgerAndClaims');
  const ps=g.passengers,pu=ps.update.bind(ps);ps.update=(...xs)=>{const m=performance.now();const v=pu(...xs);ptime+=performance.now()-m;return v;};
  const sleep=ms=>new Promise(ok=>setTimeout(ok,ms)),q=(a,f)=>+a.toSorted((a,b)=>a-b)[Math.ceil(a.length*f)-1].toFixed(2);
  for(let group=0;group<60;group++){
   for(let k=0;k<10;k++){ptime=0;for(const l in series)costs[l]=0;const start=performance.now();g.update(.08);if(group>=10){T.push(performance.now()-start);P.push(ptime);for(const l in series)series[l].push(costs[l]);}}
   // A browser worker/callback must get its normal event loop between simulation batches.
   await sleep(12);
   if(!window.__skipProbeDraw&&group%10===9){const gl=r.getContext(),t=performance.now();r.render(g.scene,g.camera);gl.finish();R.push(performance.now()-t);}
  }
  const f=ps.flow,raw=f?.snapshot(),waitStart=performance.now();
  // At the 600th accelerated tick note outstanding work separately, then let a
  // paused clock settle; do not advance game time or fabricate a recovered frame.
  while(f&&(f.pending?.size || f.target-f.now>.01) && performance.now()-waitStart<12000)await sleep(25);
  const s=f?.snapshot(),gl=r.getContext();
  return {route:b.line.name,stop:g.city.stops[b.geo.stopAt[0].stopId].name,viewport:[gl.drawingBufferWidth,gl.drawingBufferHeight],buses:g.traffic.buses.length,
   settleMs:f?+(performance.now()-waitStart).toFixed(1):null,beforeSettle:raw?{behind:raw.behind,backlog:raw.planner.backlog}:null,cpuBreakdownP95:Object.fromEntries(Object.entries(series).map(([l,t])=>[l,q(t,.95)])),measured:T.length,updateP50:q(T,.5),updateP95:q(T,.95),passengerViewP50:q(P,.5),passengerViewP95:q(P,.95),renderSamples:R.map(x=>+x.toFixed(1)),onscreenQueue:ps.near?.reduce((n,st)=>n+ps.waiting[st.id].length,0),
   routed:!!ps.routed,worker:!!f?.worker,logical:s?{generated:s.live.generated,boarded:s.boardings,wait:s.live.waiting,walking:s.live.walking,planning:s.live.planning,bus:s.onboardBus,metro:s.onboardMetro,completed:s.live.completed,abandoned:s.live.abandoned,backlog:s.planner.backlog,behind:s.behind}:null};
 });assert.equal(out.route,'102路');assert.deepEqual(errs,[]);assert.deepEqual(requests,[]);
 if(out.routed){const d=out.logical;assert(d.generated>0);assert.equal(d.generated,d.wait+d.walking+d.planning+d.bus+d.metro+d.completed+d.abandoned);assert(out.worker,'single-file offline planner worker');}
 console.log(JSON.stringify({file:file.split('/').slice(-2).join('/'),Chromium:browser.version(),...out,errors:errs,external:requests}));
 }finally{await browser.close();}
}
