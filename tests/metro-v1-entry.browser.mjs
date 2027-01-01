// Actual offline game entry and both production MetroAudio call paths; accelerated
// fixture ticks run the normal operation/boarding logic, not fabricated force values.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const [html='dist_single/index.html',out='test-results/metro-v1-entry']=process.argv.slice(2);await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist','--autoplay-policy=user-gesture-required']});
try{
 const page=await browser.newPage({viewport:{width:1120,height:630},hasTouch:true,isMobile:true,offline:true});
 page.setDefaultTimeout(180000);const errors=[],net=[];page.on('pageerror',e=>{errors.push(e.message);console.log('pageerror',e.message)});page.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url())});
 await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:12,quality:'low',resolution:.75,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false,timeOfDay:8,timeMode:'fixed',weather:'clear'})));
 await page.goto(pathToFileURL(resolve(html)).href+'?debug');await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
 await page.evaluate(()=>window.__bussim.garage.stop());
 await page.locator('.mm-item').filter({hasText:'驾驶地铁'}).tap();
 await page.locator('.metro-lines button').filter({hasText:"1号线"}).first().tap();
 const choose=name=>page.locator('.metro-setup .opt-group button').filter({hasText:name}).tap();
 await choose('开往 东城');await choose('早高峰');await choose('ATO 自动');
 await page.getByRole('button',{name:'开始驾驶'}).tap();
 await page.waitForFunction(()=>window.__bussim.metro?.train&&document.querySelector('.md-hud'));
 await page.waitForFunction(()=>window.__bussim.audio?.ctx?.state==='running');
 const drive=await page.evaluate(()=>{
   const app=window.__bussim,m=app.metro,t=m.train,s=m.session;
   app.renderer.setAnimationLoop(null);const act=a=>m.action(a,{down:true}),tick=()=>{
     m.tod=(m.tod+.05/3600)%24;
     s.update(.05,{timeOfDay:m.tod,clockOwner:false});
     // Maintain the same authoritative physical tram ledger clock as normal underground frames.
     m.traffic?.updateUnderground(.05,m.tod);
   };
   for(let i=0;i<4&&s.reverser!==1;i++)act('reverser');act('ack');
   for(let i=0;i<400&&!s.prep.done;i++)tick();for(let i=0;i<10;i++)tick();
   if(!s.prep.done)throw Error('preparation failed');
   act('doorPlatform');for(let i=0;i<600;i++)tick();act('doorClose');for(let i=0;i<400&&!t.doors.closedLocked;i++)tick();
   act('notch0');act('atoStart');tick();
   for(let i=0;i<1500&&t.v<10;i++)tick();
   // Capture state passed by actual production update rather than substituting test forces.
   const M=m.maudio,old=M.update;let actual=null;M.update=function(st){actual=st;return old.call(this,st);};
   for(let i=0;i<4;i++)m.update(.05);M.update=old;
   m.view.prime(m.camera.position);m.view.update(.05,m.camera,m.tod,true);app.renderer.render(m.scene,m.camera);
   window.__firstMetroAudio=M;
   return {mode:M.tractionMode,ok:M.ok,nodes:M.nodes.length,state:actual,train:{speed:t.v,force:t.dyn.Ftr},context:M.ctx.state};
 });
 console.log('drive',JSON.stringify(drive));assert.equal(drive.mode,'v1-train-first');assert(drive.ok&&drive.nodes===75&&drive.state.cab&&drive.state.v>0);
 await page.screenshot({path:out+'/metro-driving.png'});
 await page.evaluate(()=>window.__bussim.metro.setPaused(true));await page.waitForFunction(()=>window.__bussim.audio.ctx.state==='suspended');
 await page.evaluate(()=>window.__bussim.metro.setPaused(false));await page.waitForFunction(()=>window.__bussim.audio.ctx.state==='running');
 await page.evaluate(()=>{const b=window.__bussim;b.quitToMenu();b.garage.stop();});
 const exit=await page.evaluate(()=>({ok:__firstMetroAudio.ok,nodes:__firstMetroAudio.nodes.length,transients:__firstMetroAudio.transients.size}));
 assert.deepEqual(exit,{ok:false,nodes:0,transients:0});console.log('drive exit',exit);
 await page.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();
 await page.locator('.ride-kind [data-kind=metro]').tap();
 await page.locator('.rm-lines [data-line-id="4"]').tap();
 const east=await page.evaluate(()=>window.__bussim.city.metro.stations.find(s=>s.name==='东港').id);
 await page.locator('.rm-station').selectOption(String(east));await page.locator('.ride-setup-actions .primary').tap();
 await page.waitForFunction(()=>window.__bussim?.explore?.metroHook?.space==='station');
 await page.waitForFunction(()=>window.__bussim.audio?.ctx?.state==='running');
 const platform=await page.evaluate(()=>{
   const b=window.__bussim,g=b.explore,m=g.metroHook,ops=g.metroOps;b.renderer.setAnimationLoop(null);
   const tick=(dt=.1)=>{
     g.time+=dt;g.tod=(g.tod+dt/3600)%24;
     ops.update(dt,{timeOfDay:g.tod,clockOwner:false});
     g.traffic?.updateUnderground(dt,g.tod);
     g.state.update(dt,false);
   };
   const until=(test,sec,dt=.1)=>{for(let i=0;i<sec/dt&&!test();i++)tick(dt);if(!test())throw Error('wait failed '+JSON.stringify(m.events.slice(-4)));};
   const ctx=m._platformCtx(),dir=ctx.track==='-'?-1:1;
   until(()=>!!m._boardTrain(dir),650,.2);
   m._audio(.1);const M=m.maudio;if(!M?.ok)throw Error('no actual platform audio');
   const V=g.metroView; m.view='first';g.xcam.yaw=m.sw.per[m.cur.lineId].F.h+.1;m._avatar(0);g.state.updateCamera(.4);V.prime(g.camera.position);V.update(.1,g.camera,g.tod,true);b.renderer.render(g.scene,g.camera);
   window.__rideFixture={tick,until,dir};window.__rideAudio=M;
   return {mode:M.tractionMode,nodes:M.nodes.length,ok:M.ok,platform:M.platform,source:M.source,station:m.S.name,context:M.ctx.state};
 });
 console.log('platform',JSON.stringify(platform));assert(platform.ok&&platform.platform);assert.equal(platform.mode,'v1-train-first');
 await page.screenshot({path:out+'/metro-platform.png'});
 const ride=await page.evaluate(()=>{
   const b=window.__bussim,g=b.explore,m=g.metroHook,V=g.metroView,{until,dir}=__rideFixture;
   if(!m.autoTo({kind:'board',dir},{timeout:200}))throw Error('board route unavailable');
   until(()=>!m.auto,210,1/30);
   if(m.space!=='train'||!m.train)throw Error('not boarded '+JSON.stringify(m.events.slice(-4)));
   until(()=>m.train.state==='run'&&m.train.v>5,160,.1);
   // Record actual ride audio arguments: car, force, source, listener.
   let actual=null;const M=m.maudio,old=M.update;M.update=function(st){actual=st;return old.call(this,st);};m._audio(.1);M.update=old;
   m.view='first';Object.assign(g.xcam,{_blendT:1,yaw:m._lastH+.10,fpPitch:-.03});m._avatar(0);g.state.updateCamera(.4);V.prime(g.camera.position);V.update(.1,g.camera,g.tod,true);b.renderer.render(g.scene,g.camera);
   return {mode:M.tractionMode,nodes:M.nodes.length,state:actual,sameVoice:M===__rideAudio,train:m.train.id,events:m.events.filter(e=>e.type==='board')};
 });
 console.log('ride',JSON.stringify(ride));assert.equal(ride.mode,'v1-train-first');assert(ride.sameVoice&&ride.state.v>0&&ride.state.inside&&!ride.state.platform&&ride.events.length);
 await page.screenshot({path:out+'/metro-riding.png'});
 await page.evaluate(()=>window.__bussim.quitToMenu());
 const rideExit=await page.evaluate(()=>({ok:__rideAudio.ok,nodes:__rideAudio.nodes.length,transients:__rideAudio.transients.size}));
 assert.deepEqual(rideExit,{ok:false,nodes:0,transients:0});
 assert.deepEqual(errors,[]);assert.deepEqual(net,[]);
 await writeFile(out+'/entry.json',JSON.stringify({drive,platform,ride,exit,rideExit,errors,net,pauseResumed:true},null,2));
 console.log('PASS real offline driving, platform, ride, suspend/resume, exit');
}finally{await browser.close();}
