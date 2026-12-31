import {chromium} from 'playwright';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [html,out]=process.argv.slice(2),route=process.env.ROUTE||'社区7';mkdirSync(out,{recursive:true});
const settings={rev:12,quality:'medium',resolution:1,viewScale:.75,shadowQuality:'auto',shadows:true,reflections:'static',mobileBoost:true,dynamicResolution:false,fpsLimit:0,timeMode:'fixed',timeOfDay:8,timeScale:4,eventDay:'workday',weather:'clear',maxBuses:36,trafficDensity:1,passengerRate:1,difficulty:'easy',driverSeed:7331,showFps:true,controlMode:'touch',volMaster:0,voiceAnnounce:false};
const count=+process.env.FRAMES||120,warm=20;
const browser=await chromium.launch({executablePath:'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--enable-precise-memory-info','--autoplay-policy=no-user-gesture-required']});
try{
 const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,deviceScaleFactor:1,locale:'zh-CN',timezoneId:'Asia/Shanghai',offline:true});
 const errors=[],net=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:|^wss?:/.test(r.url()))net.push(r.url())});p.setDefaultTimeout(180000);
 await p.addInitScript(S=>{localStorage.setItem('bussim.settings.v1',JSON.stringify(S));window.seedReplay=()=>{let n=7331;Math.random=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296)};seedReplay()},settings);
 const url=pathToFileURL(resolve(html));url.search='debug';await p.goto(url.href);
 await p.waitForFunction(()=>__bussim?.city&&document.querySelector('.mm-quick')&&!document.querySelector('#loading'));
 const line=await p.evaluate(route=>{const l=__bussim.city.lines.find(l=>l.name===route);return{id:l.id,st:l.stops[1]}},route);
 await p.evaluate(()=>{const A=__bussim;A.garage.stop();const fn=A.renderer.setAnimationLoop.bind(A.renderer);A.renderer.setAnimationLoop=f=>{if(!f)fn(null);else window.liveLoop=f};seedReplay()});
 await p.locator('.mm-item').filter({hasText:'出车运营'}).tap();await p.locator('.dp-search').fill(route);await p.locator('.ln-row[data-id="'+line.id+'"]').tap();
 await p.getByRole('button',{name:'线路起点',exact:true}).tap();await p.getByRole('button',{name:'发车',exact:true}).tap();
 await p.waitForFunction(()=>__bussim.game?.phys&&!document.querySelector('#loading'));console.log('actual game ready',route);
 await p.keyboard.down('w');
 const data=await p.evaluate(async({count,warm})=>{
  const g=__bussim.game,r=g.renderer,f=g.cityFlow||g.passengers.flow,market=f.hire,road=market?.roads;
  const clock=g.simClock;clock.pendingSeconds=0;g.clock.getDelta=()=>.1;g._inspectRate=1;
  const savedRender=r.render;r.render=()=>{}; // CPU diagnostic only, real production fixed physics/traffic/world/flow, not FPS
  const samples=[],offers=[],pathSamples=[],accepts=[];let row,activeOffer;
  function wrap(obj,k,label){if(!obj||typeof obj[k]!=='function')return;const old=obj[k];obj[k]=function(...args){const t=performance.now();try{return old.apply(this,args)}finally{if(row){const ms=performance.now()-t;row[label]=(row[label]||0)+ms}}}}
  for(const [obj,k,n]of [[g,'update','logic'],[g.traffic,'update','traffic'],[g.metroOps,'update','railOps'],[g.traffic.trams,'tick','tramTick'],[f,'pump','flowPump'],[g.world,'finishVisualFrame','world'],[g.traffic,'finishVisualFrame','trafficView'],[g.passengers,'finishVisualFrame','paxView']])wrap(obj,k,n);
  if(road){const old=road.path;road.path=function(a,b,...args){const t=performance.now(),solved=road.solved;try{return old.call(this,a,b,...args)}finally{const ms=performance.now()-t; const rec={ms,a:a&&[a.edge,a.dir,a.s],b:b&&[b.edge,b.dir,b.s],cold:road.solved!==solved};pathSamples.push(rec);if(activeOffer){activeOffer.paths++;activeOffer.pathMs+=ms;activeOffer.cold+=+rec.cold;activeOffer.maxPathMs=Math.max(activeOffer.maxPathMs,ms);if(rec.cold&&ms>activeOffer.worstPathMs){activeOffer.worstPathMs=ms;activeOffer.worstPath=rec}}}}}
  if(market){const old=market.offer;market.offer=function(g,...args){const t=performance.now();const prev=activeOffer;const o=activeOffer={id:g.id,demandId:g.demandId,orig:g.orig,dest:g.dest,now:f.now,paths:0,pathMs:0,cold:0,maxPathMs:0,worstPathMs:0};try{return old.call(this,g,...args)}finally{o.ms=performance.now()-t;offers.push(o);if(prev){prev.pathMs+=o.pathMs;prev.paths+=o.paths;prev.cold+=o.cold}activeOffer=prev}}}
  const accept=f._accept;f._accept=function(g,route,...args){const t=performance.now();try{return accept.call(this,g,route,...args)}finally{accepts.push({id:g.id,ms:performance.now()-t})}};
  const snap=()=>({ticks:clock.ticks,pending:clock.pendingSeconds,simT:g.simT,flowNow:f.now,flowTarget:f.target,live:{...f.live},pendingRoutes:f.pending.size,receipts:f.receipts?.length-f.receiptHead,near:[g.traffic.buses.length,g.traffic.cars.length,g.traffic.bikes.length,g.traffic.peds.length,g.metroOps.trains.length],pos:[g.phys.x,g.phys.z,g.phys.speed],warm:f.warm});
  let first;
  for(let i=0;i<count+warm;i++){if(i===warm)first=snap(); row={};const t=performance.now();g.frame();row.js=performance.now()-t;row.steps=clock.lastSteps;if(i>=warm)samples.push(row);row=null;await new Promise(r=>setTimeout(r,0));}
  r.render=savedRender;
  return{first,last:snap(),samples,offers,pathSamples,accepts};
 },{count,warm});
 const stat=v=>{const a=v.filter(Number.isFinite).sort((a,b)=>a-b),n=a.length;return n?{n,sum:a.reduce((s,x)=>s+x,0),mean:a.reduce((s,x)=>s+x,0)/n,p50:a[Math.ceil(n*.5)-1],p95:a[Math.ceil(n*.95)-1],p99:a[Math.ceil(n*.99)-1],max:a.at(-1),gt20:a.filter(x=>x>20).length,gt50:a.filter(x=>x>50).length}:null};
 const report={route,sha:createHash('sha256').update(readFileSync(html)).digest('hex'),...data,errors,net,metrics:{frames:Object.fromEntries(Object.keys(data.samples[0]).map(k=>[k,stat(data.samples.map(x=>x[k]))])),offers:stat(data.offers.map(x=>x.ms)),paths:stat(data.pathSamples.map(x=>x.ms)),coldPaths:stat(data.pathSamples.filter(x=>x.cold).map(x=>x.ms)),accepts:stat(data.accepts.map(x=>x.ms))}};
 writeFileSync(out+'/offer-entry.json',JSON.stringify(report));
 console.log(JSON.stringify({first:report.first,last:report.last,metrics:report.metrics,slowOffers:[...data.offers].sort((a,b)=>b.ms-a.ms).slice(0,6),errors,net}));
 assert.equal(report.last.ticks-report.first.ticks,count*6);assert.deepEqual(errors,[]);assert.deepEqual(net,[]);
}finally{await browser.close()}
