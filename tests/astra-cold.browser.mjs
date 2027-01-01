// Force the existing cold-cutoff callback at registration, in a TEST browser
// only. Observe real requests/responses and interframe pumps before any tick.
// Use the original live and offline entry tests for unmodified launch timing.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {seedPage} from './perf-p0-page.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [base,next,out]=process.argv.slice(2);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:[
 '--enable-precise-memory-info','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const rows=[];
try{
 for(const file of [base,next]){
  const page=await browser.newPage({offline:true,viewport:{width:844,height:390},isMobile:true,hasTouch:true,
    locale:'zh-CN',timezoneId:'Asia/Shanghai',deviceScaleFactor:1});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:|^wss?:/.test(r.url()))errors.push(r.url())});
  page.setDefaultTimeout(180000);
  await page.addInitScript(seedPage,{seed:7331,density:1,quality:'medium'});
  const url=pathToFileURL(file); url.search='debug';
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!window.__bussim?.city&&!document.querySelector('#loading'));
  const data=await page.evaluate(async()=>{
   const a=__bussim, now=()=>performance.now(), start=now(), timer=window.setTimeout;
   a.garage.stop();a.settings.driverSeed=7331;window.seedReplay();
   const seen=new Map(),send=Worker.prototype.postMessage;
   let cutoff=0;
   Worker.prototype.postMessage=function(job,...rest){
    if(job.jobs){
     if(!seen.has(this)){
      const stats={packets:[],requests:[]};
      seen.set(this,stats);
      this.addEventListener('message',({data})=>{
       if(data.results)stats.packets.push([now()-start,data.results.length,data.results[0]?.[0]]);
      });
     }
     seen.get(this).requests.push([now()-start,job.jobs.length,job.jobs[0][0]]);
    }
    return send.call(this,job,...rest);
   };
   window.setTimeout=function(fn,ms,...args){
    if(ms===3500&&String(fn).includes('.cutoffRequested')&&String(fn).includes('._warmCutoff')){
     cutoff++;fn();return 0;
    }
    return timer.call(this,fn,ms,...args);
   };
   try{ await a.start({lineId:a.city.lines.find(l=>l.name==='社区7').id,rev:false,dispatchOrigin:'route'}); }
   finally{window.setTimeout=timer;Worker.prototype.postMessage=send;}
   a.renderer.setAnimationLoop(null);
   const g=a.game,f=g.cityFlow;
   const snapshot=()=>({ms:now()-start,planning:f.live.planning,pending:f.pending.size,waiting:f.receipts.length-f.receiptHead,
     lag:f.target-f.now,due:f.heap.a.filter(e=>e.t<=f.now).length,live:{...f.live},n:g.simClock.ticks,errors:f.planPerf.workerErrors});
   const ready=snapshot();
   let peak=0;
   while(f.pending.size||f.now<f.target||f.receiptHead<f.receipts.length){
    if(now()-start>150000)throw Error('opening backlog did not settle');
    peak=Math.max(peak,f.receipts.length-f.receiptHead);
    await new Promise(done=>timer(done,8));
   }
   const received=snapshot();
   // Keep the unassisted measurement. After natural receipt drain, let any
   // already scheduled wake run. The old build can strand current-epoch
   // walks until advanceTo is called again. Compare after the SAME epoch.
   await new Promise(done=>timer(done,100));
   const idle=snapshot();
   let extraPumps=0;
   while(f.heap.a[0]?.t<=f.now && extraPumps<500){
    extraPumps++; f.advanceTo(f.now);
    await new Promise(done=>timer(done,1));
   }
   const settled=snapshot();
   const res={ready,received,idle,extraPumps,settled,peak,cutoff,warm:f.warm,prep:g.world.stats.openingRoutes,wire:seen.get(f.worker)};
   a.quitToMenu(false);return res;
  });
  assert.deepEqual(errors,[]);assert.equal(data.settled.n,0);assert.equal(data.settled.errors,0);
  const sha256=createHash('sha256').update(readFileSync(file)).digest('hex');
  rows.push({sha256,...data,errors});console.log(JSON.stringify({sha256,ready:data.ready,settled:data.settled,peak:data.peak,prep:data.prep,warm:data.warm}));
  await page.close();
 }
 writeFileSync(out,JSON.stringify(rows,null,2),{flag:'wx'});
 assert(rows.every(x=>x.cutoff===1 && x.warm.deferredSeconds>0 && x.wire?.packets.length));
 for(const x of rows){
  const ids=packets=>packets.flatMap(([t,n,id])=>Array.from({length:n},(_,i)=>id+i));
  assert.deepEqual(ids(x.wire.requests),ids(x.wire.packets));
 }
 assert.equal(rows[0].warm.deferredSeconds,rows[1].warm.deferredSeconds);
 for(const x of rows)assert.equal(x.settled.due,0);
 assert.equal(rows[1].extraPumps,0);
 assert.deepEqual(rows[0].settled.live,rows[1].settled.live);
 console.log('PASS equivalent cold ledger and ordered packet ranges');
}finally{await browser.close()}
