// file:// offline, touch entry. Optionally pass BUSSIM_HTML and CHROMIUM_PATH.
// No OD or counts injected: the run observes whatever the actual city's demand produces.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const url=pathToFileURL(resolve(process.env.BUSSIM_HTML||'dist_single/index.html'));url.search='debug';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
const errors=[], external=[];
try{
 const p=await browser.newPage({viewport:{width:844,height:390},offline:true,isMobile:true,hasTouch:true,deviceScaleFactor:1});p.setDefaultTimeout(125000);
 p.on('pageerror',x=>{errors.push(x.message);console.error('pageerror',x.message)});p.on('console',m=>{if(['warning','error'].includes(m.type())&&!m.text().includes('WebGL'))console.log(m.type(),m.text().slice(0,300))});p.on('request',r=>{if(r.url().match(/^https?:/))external.push(r.url())});
 await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'low',resolution:.55,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false,timeMode:'auto',timeOfDay:8,timeScale:4})));
 console.log('opening offline build');await p.goto(url.href);await p.waitForFunction(()=>window.__bussim?.city && document.querySelector('.mm-quick'));
 console.log('menu ready');await p.evaluate(()=>window.__bussim.garage.stop());
 await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();await p.locator('.ride-kind [data-kind=metro]').tap();await p.locator('.rm-lines [data-line-id="10"]').tap();
 const west=await p.evaluate(()=>window.__bussim.city.metro.stations.find(s=>s.name==='西江').id);
 await p.locator('.rm-station').selectOption(String(west));console.log('西江 selected');await p.locator('.ride-setup-actions .primary').tap();await p.waitForFunction(()=>!!window.__bussim?.explore);
 console.log('real session ready');await p.evaluate(()=>window.__bussim.renderer.setAnimationLoop(null));
 const result=await p.evaluate(async()=>{
  const ui=window.__bussim,g=ui.explore,op=g.metroOps,f=op.flow;const initial=f.live.generated;
  const start=f.now, counts=[];
  // Existing full simulation update path, not an alternate metro/time/pax implementation. Skip slow GPU draws between samples.
  for(let i=0;i<140;i++){g.update(.25);if(i%6===5)await new Promise(ok=>setTimeout(ok,5));}
  for(let i=0;i<30;i++){f.pump();await new Promise(ok=>setTimeout(ok,5));}
  const sid=g.metroHook.sid, waits=op.stationPlatformInfo(sid);
  for(const w of waits)counts.push([w.lineId,w.track,w.dir,w.waiting]);
  const t=op.trains.find(t=>t.flowExchange?.boarded>0);
  return {mode:g.mode,station:g.metroHook.S.name,point:g.metroHook._platformCtx(),timeStart:start,timeEnd:f.now,
    generatedAtStart:initial,generatedNow:f.live.generated,worker:!!f.worker,workerErrors:f.planPerf.workerErrors,
    willing:f.live.waiting,aboard:f.live.metro,physical:op.trains.length,stationQueues:counts,
    sampleTrain:t?{line:t.lineId,load:t.load,boarded:t.flowExchange.boarded,seated:t.seated,standing:t.standing}:null,
    noExtraMetro:[...f.runs.values()].every(r=>r.mode!=='metro'||r.physical)};
 });
 if(process.env.RAIL_SHOT)await p.screenshot({path:process.env.RAIL_SHOT});
 assert.equal(result.mode,'metroPassenger');assert.equal(result.station,'西江');assert.equal(result.point.lineId,10);
 assert(result.physical>0);assert(result.timeEnd>result.timeStart);assert(result.generatedNow>result.generatedAtStart);
 assert(result.noExtraMetro);assert(result.worker);assert.equal(result.workerErrors,0);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('OFFLINE_METRO_RIDE_OK',JSON.stringify({...result,uncaught:errors.length,externalRequests:external.length},null,2));
}finally{await browser.close();}
