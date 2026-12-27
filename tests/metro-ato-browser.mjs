// Touch menu → Metro Drive → ATO → pre-departure checks → one real journey and door release.
// BUSSIM_HTML=/path/to/single.html CHROMIUM_PATH=/path/to/chromium node tests/metro-ato-browser.mjs
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
 args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
 const page=await browser.newPage({viewport:{width:1180,height:660},hasTouch:true,isMobile:true,offline:true});
 page.setDefaultTimeout(180000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
 await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
   rev:11,quality:'low',resolution:.75,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false,
   timeOfDay:8,timeMode:'fixed',weather:'clear'
 })));
 const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
 await page.goto(url.href+'?debug');
 await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'),null,{timeout:180000});
 await page.evaluate(()=>window.__bussim.garage.stop());
 await page.locator('.mm-item').filter({hasText:'驾驶地铁'}).tap();
 await page.locator('.metro-lines button').filter({hasText:"1号线"}).first().tap();
 const choose=name=>page.locator('.metro-setup .opt-group button').filter({hasText:name}).tap();
 await choose('开往 东城');await choose('早高峰');
 assert(!(await page.locator('.metro-ato-eff').isVisible()));
 await choose('ATO 自动');
 const level = +(process.env.METRO_ATO_LEVEL||3);
 const label=['随机','低','中低','中','中高','高'][level];
 assert.equal(await page.locator('.metro-ato-eff button').count(),6);
 await page.locator('.metro-ato-eff').getByRole('button',{name:label,exact:true}).tap();
 await page.getByRole('button',{name:'开始驾驶'}).tap();
 await page.waitForFunction(()=>window.__bussim.metro?.train&&document.querySelector('.md-hud'),null,{timeout:180000});
 const r=await page.evaluate(()=>{
   const app=window.__bussim,m=app.metro,t=m.train,s=m.session;
   app.renderer.setAnimationLoop(null);
   const initial=t.atoStyle.code, initialEfficiency=t.atoEfficiency,phases=new Set(),start=t.d;
   const act=a=>m.action(a,{down:true}), tick=()=>s.update(.05,{timeOfDay:8});
   for(let i=0;i<4&&s.reverser!==1;i++)act('reverser');
   act('ack');
   for(let i=0;i<400&&!s.prep.done;i++)tick();
   for(let i=0;i<10;i++)tick();
   if(!s.prep.done||s.mode!=='ATO')throw new Error('Preparation: '+JSON.stringify(s.prep));
   act('doorPlatform');for(let i=0;i<600;i++)tick();
   act('doorClose');for(let i=0;i<400&&!t.doors.closedLocked;i++)tick();
   act('notch0');act('atoStart');tick();
   let peakKmh=0,ticks=0;
   for(;ticks<3600&&t.state==='run';ticks++){
     tick();phases.add(t.ato.phase);
     peakKmh=Math.max(peakKmh,t.v*3.6);
     if(t.eb||t.sbi||!Number.isFinite(t.a+t.d+t.v))throw new Error('Unexpected protection or invalid kinematics');
   }
   m.setCamera('platform');
   for(let j=0;j<7;j++)m.update(.05);
   // The long journey above advanced the real session, not 2,000 WebGL frames.
   // Drain the normal rendering queue for the new station before recording it.
   m.view.prime(m.camera.position);
   m.view.update(.05,m.camera,m.tod,true);
   app.renderer.render(m.scene,m.camera);
   return {id:t.id,initial,ending:t.atoStyle.code,initialEfficiency,efficiency:t.atoEfficiency,state:t.state,mode:t.mode,
     count:m.ops.trains.length,unique:new Set(m.ops.trains.map(q=>q.atoStyle.code)).size,
     phases:[...phases],metres:t.d-start,elapsed:ticks*.05,peakKmh,
     arrival:m.city.metro.stations[t.stationId]?.name,err:t.stopErr,doors:t.doors.state(t.doorSide),
     offline:!navigator.onLine,phone:!!m.hud.o.touch};
 });
 console.log(JSON.stringify(r));
 assert(r.phone&&r.offline);
 assert.equal(r.mode,'ATO');assert.equal(r.arrival,'西环路');assert.equal(r.state,'dwell');
 assert(r.metres>1380&&r.peakKmh>60&&Math.abs(r.err)<.15);
 assert.equal(r.initial,r.ending);assert.equal(r.count,r.unique);
 assert.equal(r.initialEfficiency,r.efficiency);
 if(level>0) assert.equal(r.efficiency,level); else assert(r.efficiency>=1&&r.efficiency<=5);
 assert.equal(r.doors,'opening');
 for(const phase of ['traction','coast','brake','ease'])assert(r.phases.includes(phase));
 if(process.env.METRO_ATO_SHOT){
   await page.waitForFunction(()=>!document.querySelector('.md-toast'));
   await page.screenshot({path:process.env.METRO_ATO_SHOT});
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
