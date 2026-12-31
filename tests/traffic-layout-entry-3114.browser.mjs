// Real 9-route offline touch entry and first executable physics step.
// No fake debt is injected; software GPU frame time is not handset FPS.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [html,out]=process.argv.slice(2);mkdirSync(out,{recursive:true});
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--autoplay-policy=user-gesture-required']});
try{
 const p=await b.newPage({viewport:{width:1160,height:522},isMobile:true,hasTouch:true,deviceScaleFactor:1,locale:'zh-CN',timezoneId:'Asia/Shanghai',offline:true});p.setDefaultTimeout(180000);
 const errors=[],network=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
 await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:12,quality:'medium',resolution:1,shadows:true,reflections:'static',weather:'clear',difficulty:'easy',timeMode:'fixed',timeOfDay:8,timeScale:4,eventDay:'workday',voiceAnnounce:false,volMaster:.65,controlMode:'touch',driverSeed:7331})));
 await p.goto(pathToFileURL(resolve(html))+'?debug',{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-home')&&!document.querySelector('#loading'));
 await p.screenshot({path:out+'/menu.png'});
 await p.locator('.mm-item').filter({hasText:'出车运营'}).tap();await p.locator('.dp-search').fill('9路');
 const id=await p.evaluate(()=>__bussim.city.lines.find(l=>l.name==='9路').id);
 await p.locator('.ln-row[data-id="'+id+'"]').tap();await p.getByRole('button',{name:'线路起点',exact:true}).tap();
 const begin=await p.evaluate(()=>performance.now());await p.getByRole('button',{name:'发车',exact:true}).tap();
 try{await p.waitForFunction(()=>!!document.querySelector('#loading'),{timeout:2500});await p.screenshot({path:out+'/loading.png'});}catch{}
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
 console.log('start',JSON.stringify(start));assert.equal(start.line,'9路');assert(start.ready&&!start.doors&&start.gear==='D');
 await p.screenshot({path:out+'/driver.png'});
 const cdp=await p.context().newCDPSession(p),rect=await p.locator('[data-r=pthr]').boundingBox();
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x+rect.width*.5,y:rect.y+rect.height*.1,id:1}]});
 await p.waitForFunction(()=>__layoutRecord?.step?.after,null,{timeout:30000});
 const r=await p.evaluate(()=>window.__layoutRecord);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 const released=await p.evaluate(()=>__bussim.game.input.touch.throttle);
 const result={sha256:createHash('sha256').update(readFileSync(resolve(html))).digest('hex'),entryMs:start.t-begin,start,r,released,errors,network};
 writeFileSync(out+'/entry.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 assert(r.trusted&&r.step.dt===1/60&&r.when.tick===r.step.before.tick&&r.step.control.throttle>.2&&r.step.after.driveForce>r.step.before.driveForce);assert.equal(released,0);assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
}finally{await b.close()}
