// Real Community7/9 offline touch entry, first executable physics, and passenger/audio status.
// No fake debt is injected; software GPU frame time is not handset FPS.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [html,out]=process.argv.slice(2),route=process.env.ROUTE||'社区7';mkdirSync(out,{recursive:true});
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--autoplay-policy=user-gesture-required']});
try{
 const p=await b.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,deviceScaleFactor:1,locale:'zh-CN',timezoneId:'Asia/Shanghai',offline:true});p.setDefaultTimeout(180000);
 const errors=[],network=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
 await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:12,quality:'medium',resolution:1,shadows:true,reflections:'static',weather:'clear',difficulty:'easy',timeMode:'fixed',timeOfDay:8,timeScale:4,eventDay:'workday',voiceAnnounce:false,volMaster:.65,controlMode:'touch',driverSeed:7331})));
 await p.goto(pathToFileURL(resolve(html))+'?debug',{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-home')&&!document.querySelector('#loading'));
 if(process.env.SHOTS)await p.screenshot({path:out+'/menu.png',timeout:20000}).catch(e=>console.log('menu snapshot',e.message));
 await p.locator('.mm-item').filter({hasText:'出车运营'}).tap();await p.locator('.dp-search').fill(route);
 const id=await p.evaluate(route=>__bussim.city.lines.find(l=>l.name===route).id,route);
 await p.locator('.ln-row[data-id="'+id+'"]').tap();await p.getByRole('button',{name:'线路起点',exact:true}).tap();
 const begin=await p.evaluate(()=>performance.now());await p.getByRole('button',{name:'发车',exact:true}).tap();
 try{await p.waitForFunction(()=>!!document.querySelector('#loading'),{timeout:2500});if(process.env.SHOTS)await p.screenshot({path:out+'/loading.png',timeout:10000});}catch{}
 await p.waitForFunction(()=>__bussim.game?.phys&&__bussim.game.simClock&&!document.querySelector('#loading'));
 const start=await p.evaluate(()=>{
  const G=__bussim.game,B=G.phys,C=G.simClock;window.__layoutRecord=null;const step=B.step;
  const state=()=>({tick:C.ticks,debt:C.pendingSeconds,speed:B.speed,driveForce:B.driveForce,brakeForce:B.brakeForce,gear:B.gear});
  document.addEventListener('pointerdown',e=>{if(e.target.closest('[data-r=pthr]')&&e.isTrusted&&!window.__layoutRecord)window.__layoutRecord={observed:performance.now(),eventStamp:e.timeStamp,when:state(),trusted:true}},true);
  B.step=function(dt,control,...args){
   const r=window.__layoutRecord;
   if(r&&!r.step){r.step={dt,t:performance.now(),control:{...control},before:state()};const ret=step.call(this,dt,control,...args);r.step.after=state();return ret;}
   return step.call(this,dt,control,...args);
  };
  return {t:performance.now(),line:G.line.name,ready:G.driverPower.ready,doors:G.anyDoorOpen(),gear:G.input.state.gear,
   traffic:{cars:G.traffic.cars.length,bikes:G.traffic.bikes.length,buses:G.traffic.buses.length,peds:G.traffic.peds.length}};
 });
 console.log('start',JSON.stringify(start));assert.equal(start.line,route);assert(start.ready&&!start.doors&&start.gear==='D');
 const snap=()=>p.evaluate(()=>{
  const G=__bussim.game,F=G.cityFlow||G.passengers.flow,A=__bussim.audio,l={...F.live};
  return {t:performance.now(),ticks:G.simClock.ticks,pendingSeconds:G.simClock.pendingSeconds,time:F.now,target:F.target,history:F.warm,
   queued:F.pending.size,receipts:F.receipts?.length-F.receiptHead,live:l,
   conserved:l.generated===['planning','walking','waiting','bus','metro','tram','hireWait','hireRide','completed','abandoned'].reduce((s,k)=>s+(l[k]||0),0),
   stops:G.line.stops.slice(0,5).map(id=>[G.city.stops[id].name,F.waiting(id),F.waitingByLine(id,G.line.id)]),
   audio:{state:A.ctx?.state,v5:!!A._v5Ready,bank:Object.keys(A._v4Bank||{}).length,imported:!!A._v4Imported,status:A.compactV4Status?.()}
  };
 });
 const initial=await snap();
 if(process.env.SHOTS)await p.screenshot({path:out+'/driver.png',timeout:20000}).catch(e=>console.log('driver snapshot',e.message));
 const cdp=await p.context().newCDPSession(p),rect=await p.locator('[data-r=pthr]').boundingBox();
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x+rect.width*.5,y:rect.y+rect.height*.1,id:1}]});
 await p.waitForFunction(()=>__layoutRecord?.step?.after,null,{timeout:30000});
 const r=await p.evaluate(()=>window.__layoutRecord);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 const released=await p.evaluate(()=>__bussim.game.input.touch.throttle);
 const settled=await snap();const result={route,initial,settled,sha256:createHash('sha256').update(readFileSync(resolve(html))).digest('hex'),entryMs:start.t-begin,start,r,released,errors,network};
 writeFileSync(out+'/entry.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 assert(initial.conserved&&settled.conserved);assert(r.trusted&&r.step.dt===1/60&&r.when.tick===r.step.before.tick&&r.step.control.throttle>.2&&r.step.after.driveForce>r.step.before.driveForce);assert.equal(released,0);assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
}finally{await b.close()}
