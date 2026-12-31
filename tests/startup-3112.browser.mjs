import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const [html,out]=process.argv.slice(2);mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--autoplay-policy=user-gesture-required']});
try{
 const p=await browser.newPage({viewport:{width:1160,height:522},isMobile:true,hasTouch:true,deviceScaleFactor:1,locale:'zh-CN',timezoneId:'Asia/Shanghai',offline:true});
 p.setDefaultTimeout(180000);const errors=[],network=[];
 p.on('pageerror',e=>{errors.push(e.message);console.log('ERROR',e.message)});p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
 const cdp=await p.context().newCDPSession(p);
 await p.addInitScript(()=>{
  const probe=window.__startup3112={busy:[],raf:[],pointer:[],stages:[],settings:[]};
  // Exact same workload and settings, full renderer and natural menu flow.
  localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:12,quality:'medium',resolution:1,shadows:true,reflections:'static',weather:'clear',difficulty:'easy',timeMode:'fixed',timeOfDay:8,timeScale:4,eventDay:'workday',voiceAnnounce:false,volMaster:.65,controlMode:'touch',driverSeed:7331}));
  try{new PerformanceObserver(q=>{for(const t of q.getEntries())probe.busy.push([t.startTime,t.duration]);}).observe({type:'longtask',buffered:true})}catch{}
  let last=0;function tick(t){if(last)probe.raf.push([t,t-last]);last=t;requestAnimationFrame(tick)};requestAnimationFrame(tick);
  document.addEventListener('pointerdown',e=>probe.pointer.push({t:performance.now(),queued:e.timeStamp,target:(e.target.textContent||'').slice(0,25)}),{capture:true,passive:true});
  document.addEventListener('DOMContentLoaded',()=>{let last='';
   const read=()=>{const d=document.querySelector('#loading #lj-step');const v=document.querySelector('#loading .lj-count b');const text=d?.textContent||'',percent=v?.textContent||'';const k=percent+' '+text;
    if(k!==last){probe.stages.push({t:performance.now(),label:k});last=k;}
   };
   new MutationObserver(read).observe(document.body,{childList:true,subtree:true,characterData:true});read();
  });
 });
 await p.goto(pathToFileURL(resolve(html))+'?debug',{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-home')&&!document.querySelector('#loading'));
 const menu=await p.evaluate(()=>performance.now());console.log('menu',menu);
 await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:1000});await cdp.send('Profiler.start');
 await p.screenshot({path:out+'/menu.png'});
 await p.waitForTimeout(1600);
 const clicks=[];
 // Real touch via screen center, not polling actionability and masking queue delay.
 const tap=async(locator,ready)=>{
  const b=await locator.boundingBox();const stamp=await p.evaluate(()=>performance.now());
  const begin=Date.now();await p.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);await ready();
  const t=await p.evaluate(()=>performance.now());clicks.push({stamp,t,ms:t-stamp,wall:Date.now()-begin});console.log('click',clicks.at(-1));
 };
 // Selected settings and back via actual menu.
 await tap(p.locator('.mm-item').filter({hasText:'设置'}),()=>p.waitForSelector('.mm-set'));
 const settings=await p.evaluate(()=>performance.now());
 // Use the actual settings close control.
 const close=p.locator('.mm-set').getByRole('button',{name:/返回|关闭|完成/}).first();
 if(await close.count())await tap(close,()=>p.waitForSelector('.mm-home'));
 else await p.keyboard.press('Escape');
 // No helper disarms garage during menu; fixed selection after user sees the screen.
 await p.waitForSelector('.mm-home');
 await tap(p.locator('.mm-item').filter({hasText:'出车运营'}),()=>p.waitForSelector('.dp-search'));
 await p.locator('.dp-search').fill('社区7');
 const line=await p.evaluate(()=>__bussim.city.lines.find(l=>l.name==='社区7').id);
 await tap(p.locator('.ln-row[data-id="'+line+'"]'),()=>p.waitForSelector('.sh-bus-mid'));
 await p.getByRole('button',{name:'线路起点',exact:true}).tap();
 const {profile:menuProfile}=await cdp.send('Profiler.stop');writeFileSync(out+'/menu.cpuprofile',JSON.stringify(menuProfile));
 await cdp.send('Profiler.start');const enter=await p.evaluate(()=>performance.now());
 await p.getByRole('button',{name:'发车',exact:true}).tap();
 await p.waitForFunction(()=>__bussim.game?.phys&&__bussim.game.simClock&&!document.querySelector('#loading'));
 const ready=await p.evaluate(()=>performance.now());
 const {profile:loadProfile}=await cdp.send('Profiler.stop');writeFileSync(out+'/load.cpuprofile',JSON.stringify(loadProfile));
 const result=await p.evaluate(()=>{const G=__bussim.game,F=G.cityFlow,L=F.live;
  return {probe:window.__startup3112,history:F.warm,stats:{...L},conservation:L.generated===['planning','walking','waiting','bus','metro','tram','hireWait','hireRide','completed','abandoned'].reduce((s,k)=>s+(L[k]||0),0),world:G.world.stats};
 });
 const data={menu,settings,enter,ready,enterMs:ready-enter,clicks,errors,network,...result};
 writeFileSync(out+'/result.json',JSON.stringify(data));console.log(JSON.stringify({...data,probe:undefined,world:undefined}));
 assert(result.conservation);assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
 await p.screenshot({path:out+'/driver.png'});
}finally{await browser.close()}
