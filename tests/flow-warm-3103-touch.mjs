import {chromium} from 'playwright';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import {mkdirSync} from 'node:fs';import assert from 'node:assert/strict';
const [before,after,output]=process.argv.slice(2);mkdirSync(output,{recursive:true});
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try{
 for(const [name,file]of [['old',before],['new',after]].filter(([name])=>!process.env.ONLY||process.env.ONLY===name)){
  const p=await b.newPage({offline:true,isMobile:true,hasTouch:true,viewport:{width:844,height:390},deviceScaleFactor:1,locale:'zh-CN'});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  p.on('console',m=>{if(m.type()==='error'||m.text().includes('[客流历史恢复]'))console.log(name,'console',m.text().slice(0,400));});
  p.setDefaultTimeout(180000);
  await p.addInitScript(()=>{
   let x=7331; Math.random=()=>((x=Math.imul(1664525,x)+1013904223>>>0)/4294967296);
   localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'medium',resolution:1,viewScale:.8,shadows:true,reflections:'static',timeOfDay:8,timeMode:'fixed',timeScale:4,eventDay:'workday',clouds:true,trafficDensity:1,passengerRate:1,volMaster:0,voiceAnnounce:false,weather:'clear',driverSeed:7331}));
  });
  const boot=Date.now();await p.goto(pathToFileURL(resolve(file))+'?debug',{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>window.__bussim?.city&&!document.querySelector('#loading')&&document.querySelector('.mm-quick'));
  const menu=Date.now();console.log(name,'menuMs',menu-boot);
  await p.evaluate(()=>{const a=__bussim;a.garage.stop();const set=a.renderer.setAnimationLoop.bind(a.renderer);a.renderer.setAnimationLoop=fn=>{if(!fn)set(null)};});
  await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();
  await p.locator('.ride-line-open').tap();await p.locator('.ride-line-query').fill('社区7');
  const line=await p.evaluate(()=>{const l=__bussim.city.lines.find(l=>l.name==='社区7');return {id:l.id,stop:l.stops[1]};});
  await p.locator('.ride-line-option[data-line-id="'+line.id+'"]').tap();
  await p.getByLabel('上车站点',{exact:true}).selectOption(String(line.stop));
  const click=Date.now();await p.getByRole('button',{name:'开始乘坐'}).tap();
  await p.waitForFunction(()=>__bussim.explore?.rideBus&&!document.querySelector('#loading'));
  const ready=Date.now();
  const result=await p.evaluate(async()=>{
   const G=__bussim.explore,F=G.cityFlow,c=G.city,line=G.rideBus.line,bus=G.rideBus;
   const record=()=>({clock:F.now,target:F.target,history:F.warm??null,stats:{...F.live},queues:line.stops.slice(0,5).map(i=>[c.stops[i].name,F.waiting(i),F.waitingByLine(i,line.id)]),activeBuses:F.snapshot().vehicles.filter(v=>v.mode==='bus'&&v.onboard>0).length,loadedMetro:G.metroOps?.trains.filter(t=>t.load>0).length,rideBusLoad:bus.passengers.length,mode:G.mode,waitStop:G.busWait?.stopId});
   const immediate=record();
   // Let route results already due at the opening clock settle, without
   // adding demand time. This does not simulate a minute of travel.
   const start=performance.now();
   while((F.pending.size||F.now<F.target||F.heap.a[0]?.t<=F.target)&&performance.now()-start<20000){
    F.pump(5);await new Promise(r=>setTimeout(r,20));
   }
   G.world.setCameraTarget(new __bussim.THREE.Vector3(G.player.x,G.player.y||0,G.player.z));
   G.player.v=0;G.state?.updateCamera?.(.016);
   G.world.update(.05,{timeOfDay:8,weather:'clear',signals:G.signals});G.passengers._platforms(G.player);
   G._updateHud(.2);
   __bussim.renderer.render(G.scene,G.camera);__bussim.renderer.getContext().finish();
   const final=record();const l=final.stats;
   return {immediate,settled:final,settleMs:performance.now()-start,conservation:l.generated===['planning','walking','waiting','bus','metro','tram','hireWait','hireRide','completed','abandoned'].reduce((s,k)=>s+(l[k]||0),0)};
  });
  console.log(name,JSON.stringify({preMenuMs:menu-boot,menuActionMs:click-menu,enterMs:ready-click,...result,errors}));
  assert(result.conservation);assert.deepEqual(errors,[]);
  if(name==='new'){
   assert(result.immediate.history,'history initialization did not run');
   assert(result.immediate.stats.bus>0&&result.immediate.stats.waiting>0);
  }
  await p.screenshot({path:output+'/'+name+'-opening.png'});
  await p.close();
 }
}finally{await b.close();}
