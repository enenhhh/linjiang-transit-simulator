// Render-entry contract, not a phone FPS result. Controls, clocks, traffic and draws use delivered HTML.
import {chromium} from 'playwright';import assert from 'node:assert/strict';import{resolve}from'node:path';import{pathToFileURL}from'node:url';import{createHash}from'node:crypto';import{readFileSync}from'node:fs';
const file=resolve(process.argv[2]||'dist_single/index.html'),modes=(process.argv[3]||'ride,drive').split(','),sha=createHash('sha256').update(readFileSync(file)).digest('hex');
for(const mode of modes){
const br=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--ignore-gpu-blocklist']});
try{const p=await br.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true,offline:true});p.setDefaultTimeout(180000);const errors=[],external=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url());});await p.addInitScript(()=>{let rng=7331;Math.random=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/2**32);});
const url=pathToFileURL(file);url.search='debug';await p.goto(url.href);await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
const line=await p.evaluate(()=>{const a=__bussim;a.garage.stop();Object.assign(a.settings,{quality:'medium',trafficDensity:1,passengerRate:1,timeMode:'fixed',timeOfDay:8,weather:'clear',driverSeed:7331});const r=a.renderer,set=r.setAnimationLoop.bind(r);r.setAnimationLoop=fn=>{if(fn)window.clockEntry=fn;else set(null);};return a.city.lines.find(l=>l.name==='102路').id;});
if(mode==='ride'){await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();await p.locator('.ride-line-open').tap();await p.locator('.ride-line-query').fill('102路');await p.locator('.ride-line-option[data-line-id="'+line+'"]').tap();await p.getByRole('button',{name:'开始乘坐'}).tap();}
else{await p.locator('.mm-quick-btns button.primary').tap();}
await p.waitForFunction(()=>window.clockEntry&&!document.querySelector('#loading')&&(__bussim.game?.clock||__bussim.explore?.rideBus));console.log('entered',mode);
await p.keyboard.down('KeyW');
const result=await p.evaluate(mode=>{
const a=__bussim,g=mode==='ride'?a.explore:a.game,t=g.traffic,r=a.renderer,gl=r.getContext(),original=r.render.bind(r),originalDelta=g.clock.getDelta.bind(g.clock),U=g.update.bind(g);let delta=1/60,draw=false,calls=0,real=0,steps=[],gpuSamples=[];
r.render=(...args)=>{calls++;if(draw){const s=performance.now();original(...args);gl.finish();gpuSamples.push(performance.now()-s);real++;}};
g.clock.getDelta=()=>delta;
g.update=(dt,...args)=>{steps.push(dt);return U(dt,...args);};
const read=()=>({ticks:g.simClock?.ticks??0,t:g.time??g.simT,signal:g.signals.time,traffic:t._frame||0,pending:g.simClock?.pendingSeconds||0});
const sections={},restore=[],wrap=(o,k,tag)=>{if(!o?.[k])return;const fn=o[k];restore.push(()=>{o[k]=fn;});o[k]=function(...args){const t=performance.now();try{return fn.apply(this,args);}finally{const s=sections[tag]??=([]);s.push(performance.now()-t);}};};
for(const [o,k,tag] of [[t,'update','trafficInclView'],[t,'_render','trafficMeshSync'],[g.world,'update','worldPlusSky'],[g.world,'syncDepotVisuals','depotVisuals'],[g,'_updateHud','exploreHUD'],[g,'hud','gameHUD'],[g.metroOps,'update','metroOps'],[g.passengers,'syncOperations','ledgerAndClaims']])if(typeof o?.[k]==='function')wrap(o,k,tag);
const heldInput=g.input.keys.has('KeyW');
const blocks=[];try{for(const hz of [30,60,120]){delta=1/hz;const start=read(),n=steps.length;for(let i=0;i<hz/2;i++){draw=i===hz/2-1;window.clockEntry();}const end=read();blocks.push({hz,n:steps.length-n,ticks:end.ticks-start.ticks,traffic:end.traffic-start.traffic,signalSec:end.signal-start.signal,simSec:end.t-start.t,pending:end.pending});}
const held=read(),inputBeforePause=mode==='drive'?g.input.state.throttle:g.input.move().mag;g.togglePause(true);delta=5;draw=false;window.clockEntry();const paused=read();g.togglePause(false);delta=1/60;window.clockEntry();const resumed=read();
delta=.35;window.clockEntry();const stalled=read();delta=0;for(let k=0;k<10;k++)window.clockEntry();const drained=read();
const stageStats=Object.fromEntries(Object.entries(sections).map(([name,samples])=>{const s=samples.slice().sort((a,b)=>a-b),q=p=>s[Math.ceil(s.length*p)-1];return [name,{n:s.length,wallP50:q(.5),wallP95:q(.95),wallMean:s.reduce((a,b)=>a+b,0)/s.length}]}));
return{heldInput,inputBeforePause,cleared:!g.input.keys.has('KeyW'),stageStats,mode,line:g.rideBus?.line?.name??g.line.name,blocks,held,paused,resumed,stalled,drained,allFixed:steps.every(t=>t===1/60),calls,realDraws:real,gpuSamples,viewport:[gl.drawingBufferWidth,gl.drawingBufferHeight],quality:g.quality,trafficDensity:t.density,stats:t.stats,worker:!!g.passengers.flow?.worker,clockBudget:'real simulation/entry + one real draw per block; suppressed other GPU submissions for functional checks; not end-to-end FPS'};
}finally{for(const u of restore)u();r.render=original;g.clock.getDelta=originalDelta;g.update=U;}
},mode);await p.keyboard.up('KeyW');
console.log(JSON.stringify({sha,mode,chromium:br.version(),result,errors,external}));assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert(result.allFixed&&result.realDraws>=3);assert(result.heldInput&&result.cleared&&result.inputBeforePause>0,'held keyboard axis retained across substeps and cleared by pause');for(const b of result.blocks){assert.equal(b.ticks,30);assert.equal(b.traffic,30);assert(Math.abs(b.simSec-.5)<1e-6);}
assert.equal(result.paused.ticks,result.held.ticks);assert.equal(result.resumed.ticks-result.paused.ticks,1);assert.equal(result.stalled.ticks-result.resumed.ticks,6);assert.equal(result.drained.ticks-result.resumed.ticks,21);assert(result.drained.pending<1e-8);
}finally{await br.close();}}
