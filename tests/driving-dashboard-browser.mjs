import fs from 'node:fs';import {createHash} from 'node:crypto';import {chromium} from 'playwright';
import assert from 'node:assert/strict';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const [raw='dist_single/index.html',o='inspector-browser']=process.argv.slice(2),file=resolve(raw),out=resolve(o);fs.mkdirSync(out,{recursive:true});
const result={html:createHash('sha256').update(fs.readFileSync(file)).digest('hex'),viewport:[844,390],pageErrors:[],remote:[],transport:'offline file://',pass:false};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--disable-gpu-compositing']});
try{
 const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,offline:true,deviceScaleFactor:1,acceptDownloads:true});p.setDefaultTimeout(80000);
 p.on('request',r=>{if(/^https?:/.test(r.url()))result.remote.push(r.url());});p.on('pageerror',e=>{console.log(e.stack);result.pageErrors.push(e.message)});
 await p.addInitScript(()=>{let x=365102;Math.random=()=>((x=(Math.imul(1664525,x)+1013904223)>>>0)/4294967296);localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'low',resolution:.65,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false,timeOfDay:8,timeMode:'fixed',timeScale:4,driverSeed:365102,controlMode:'touch'}))});
 await p.addInitScript(()=>{
   window.__scopeProbe={route:0,trend:0};
   // In 3D the label layer clears to transparent above the WebGL scene.
   const clear=CanvasRenderingContext2D.prototype.clearRect;
   CanvasRenderingContext2D.prototype.clearRect=function(...args){
     if(this.canvas.dataset.i==='route'&&args[2]===this.canvas.width&&args[3]===this.canvas.height)window.__scopeProbe.route++;
     return clear.apply(this,args);
   };
   const fill=CanvasRenderingContext2D.prototype.fillRect;

   CanvasRenderingContext2D.prototype.fillRect=function(...args){
      const key=this.canvas.dataset.i;
      if((key==='route'||key==='trend')&&args[0]===0&&args[1]===0&&args[2]===this.canvas.width&&args[3]===this.canvas.height){
        window.__scopeProbe[key]++;
      }
      return fill.apply(this,args);
   };

 });
 await p.goto(pathToFileURL(file)+'?debug');await p.waitForFunction(()=>window.__bussim?.city&&!document.querySelector('#loading')&&document.querySelector('.mm-quick'));
 await p.evaluate(()=>{const a=__bussim;a.garage.stop();Object.assign(a.settings,{maxCars:14,maxBikes:4,maxPeds:12,maxBuses:10,trafficDensity:.35});
   const set=a.renderer.setAnimationLoop.bind(a.renderer);a.renderer.setAnimationLoop=fn=>{if(!fn)set(null)};
 });
 await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();await p.locator('.ride-line-open').tap();await p.locator('.ride-line-query').fill('102路');
 const line=await p.evaluate(()=>{const l=__bussim.city.lines.find(x=>x.name==='102路');return{id:l.id,first:l.stops[0]};});
 await p.locator('.ride-line-option[data-line-id="'+line.id+'"]').tap();await p.getByLabel('上车站点',{exact:true}).selectOption(String(line.first));await p.getByRole('button',{name:'开始乘坐'}).tap();
 await p.waitForFunction(()=>__bussim.explore?.rideBus && !document.querySelector('#loading'));
 const a=await p.evaluate(()=>{const g=__bussim.explore;let keys=[];for(let i=0;i<24;i++)g.update(.06);
   return {defaultOff:g.traffic._driverWatch==null,driverHooks:g.traffic.buses.filter(x=>x._humanInspect).length,vehicle:g.rideBus.id};});
 assert.deepEqual(await p.evaluate(()=>__scopeProbe),{route:0,trend:0});
 assert(a.defaultOff&&a.driverHooks===0);
 assert.equal(await p.locator('#ai-driving-inspector').count(),0);
 await p.locator('.xp-ui [data-a=pause]').tap();await p.locator('.xp-pause .ai-inspector-open').tap();
 await p.locator('#ai-driving-inspector').waitFor();await p.locator('[data-i=filter]').fill('102');await p.locator('[data-i=vehicle]').selectOption(String(a.vehicle));
 assert.equal(await p.evaluate(()=>__bussim.explore.traffic._driverWatch.vehicle.id),a.vehicle);
 await p.locator('#ai-driving-inspector [data-i=run]').tap();
 assert.equal(await p.evaluate(()=>__bussim.explore.paused),false);
 result.motion=await p.evaluate(async()=>{
  const a=__bussim,g=a.explore,t=g.traffic,sel=t._driverWatch,prev=sel.vehicle.s;
  for(let i=0;i<175;i++){
    g.update(.05);if(i%8===7)await new Promise(r=>setTimeout(r,4));
    if(i>=95&&sel.latest?.speed>2&&sel.latest?.path?.length>1)break;
  }
  g._updateHud(.05);a.renderer.render(g.scene,g.camera);a.renderer.getContext().finish();
  return {id:sel.vehicle.id,advanced:sel.vehicle.s-prev,samples:sel.size,latest:sel.latest,actualSpeed:sel.vehicle.v,bounded:sel.frames.length<=1440};
 });
 assert(result.motion.latest && result.motion.advanced>.1 && result.motion.samples>3 && result.motion.bounded);
 assert(Math.abs(result.motion.latest.speed-result.motion.actualSpeed)<1.5);
 await p.waitForFunction(()=>document.querySelector('[data-i=count]')?.textContent.includes('1440'));
 const shown=await p.evaluate(()=>({preview:__bussim.explore.traffic._driverWatch.latest.preview?.kind,speed:document.querySelector('[data-i=speed]').textContent, expected:(__bussim.explore.traffic._driverWatch.latest.speed*3.6).toFixed(1), ...__scopeProbe}));
 assert.equal(shown.speed,shown.expected);assert(shown.preview);assert(shown.route>1&&shown.trend>1);
 await p.screenshot({path:out+'/驾驶监控台-102路-手机实拍.png'});
 await p.locator('[data-i=tabData]').tap();
 await p.locator('.inspector-metrics dd').first().waitFor();
 assert.match(await p.locator('.inspector-metrics').innerText(),/收敛 TTC/);
 await p.locator('#ai-driving-inspector').screenshot({path:out+'/驾驶监控台-决策详情实拍.png'});
 await p.setViewportSize({width:568,height:320});
 const compact=await p.locator('#ai-driving-inspector').boundingBox();assert(compact.width<=568&&compact.height<=320);
 await p.getByRole('button',{name:'实时曲线'}).tap();
 await p.setViewportSize({width:1366,height:768});
 await p.locator('#ai-driving-inspector').screenshot({path:out+'/驾驶监控台-102路-宽屏实拍.png'});
 await p.setViewportSize({width:844,height:390});
 const resultAtPause=await p.evaluate(()=>__scopeProbe);
 await p.locator('[data-i=collapse]').tap();
 const counts=await p.evaluate(async()=>{const g=__bussim.explore,before={...__scopeProbe};
   for(let i=0;i<15;i++)g.update(.05);await new Promise(r=>setTimeout(r,450));return {before,after:__scopeProbe};});
 assert.deepEqual(counts.before,counts.after);
 await p.locator('[data-i=collapse]').tap();
 result.dashboard={shown, compact, resultAtPause, noPaintWhenCollapsed:true};
 await p.locator('#ai-driving-inspector [data-i=run]').tap();
 assert.equal(await p.evaluate(()=>__bussim.explore.paused),true);
 const panel=p.locator('#ai-driving-inspector'),w0=(await panel.boundingBox()).width;
 await panel.locator('[data-i=larger]').tap();assert((await panel.boundingBox()).width>w0);
 await panel.locator('[data-i=smaller]').tap();
 await panel.locator('[data-i=zin]').tap();
 await panel.locator('[data-i=step]').tap();
 await panel.locator('[data-i=prev]').tap();
 assert.match(await panel.locator('[data-i=status]').textContent(),/回看/);
 await panel.locator('[data-i=live]').tap();
 const [json]=await Promise.all([p.waitForEvent('download'),panel.locator('[data-i=json]').tap()]);
 await json.saveAs(out+'/sample.json');
 await panel.locator('[data-i=tools]').tap();
 await panel.locator('[data-i=trial]').tap();
 assert.match(await panel.locator('[data-i=trialResult]').textContent(),/湿地/);
 await panel.locator('[data-i=file]').setInputFiles(out+'/sample.json');
 await p.waitForFunction(()=>document.querySelector('[data-i=status]').textContent.includes('文件'),null,{timeout:3000});
 await panel.locator('[data-i=live]').tap();
 await panel.locator('[data-i=play]').tap();
 await p.waitForTimeout(170);await panel.locator('[data-i=live]').tap();
 const trainId=await p.evaluate(()=>__bussim.explore.metroOps?.trains[0]?.id);
 if(trainId!=null){
   await panel.locator('[data-i=change]').tap();
   await panel.locator('[data-i=vehicle]').selectOption('train-'+trainId);
   await panel.locator('[data-i=step]').tap();
   await panel.locator('[data-i=tabData]').tap();
   await p.waitForFunction(()=>document.querySelector('.inspector-metrics').textContent.includes('移动授权'),null,{timeout:3500});
   result.train=true;
   await panel.locator('[data-i=tools]').tap();
   await panel.locator('[data-i=group]').selectOption(String(a.vehicle));
   await panel.locator('[data-i=tabTrend]').tap();
 }
 const click=Promise.all([p.waitForEvent('download'),p.locator('[data-i=csv]').tap()]);
 const [dl]=await click;await dl.saveAs(out+'/实际记录.csv');assert(fs.readFileSync(out+'/实际记录.csv','utf8').includes('relativeTTC'));
 await p.locator('[data-i=close]').tap();assert.equal(await p.locator('#ai-driving-inspector').count(),0);
 assert(await p.evaluate(()=>{const g=__bussim.explore;return g.traffic._driverWatch==null&&!g.rideBus._humanInspect;}));
 const afterClose=await p.evaluate(async()=>{const g=__bussim.explore;g.togglePause(false);const before={...__scopeProbe};
   for(let i=0;i<18;i++)g.update(.05);await new Promise(r=>setTimeout(r,450));
   return {before,after:__scopeProbe,observer:g.traffic._driverWatch??null};});
 assert.deepEqual(afterClose.before,afterClose.after);assert.equal(afterClose.observer,null);result.dashboard.afterClose=afterClose;
 assert.deepEqual(result.pageErrors,[]);assert.deepEqual(result.remote,[]);
 result.pass=true;
}finally{fs.writeFileSync(out+'/observer-browser.json',JSON.stringify(result,null,2));await browser.close();}
