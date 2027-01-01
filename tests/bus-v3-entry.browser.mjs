// Actual offline touch-menu bus drive, exit, 6m V5 and real bus boarding.
// Debug fixed-step controls are used after genuine entry to avoid SwiftShader
// wall-clock stalls; snapshots are actual WebGL, not handset FPS benchmarks.
import {chromium} from 'playwright';import {mkdirSync,writeFileSync} from 'node:fs';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
const out=resolve(process.env.OUT||'test-results/bus-v3-entry');mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--autoplay-policy=user-gesture-required']});
try{
 const p=await browser.newPage({offline:true,isMobile:true,hasTouch:true,viewport:{width:1160,height:522},deviceScaleFactor:1,locale:'zh-CN'});p.setDefaultTimeout(180000);
 const errors=[],net=[];p.on('pageerror',e=>{errors.push(e.message);console.log('error',e.message)});p.on('request',r=>{if(/^https?:|^wss?:/.test(r.url()))net.push(r.url())});
 await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:12,quality:'medium',resolution:1,reflections:'static',shadows:false,weather:'clear',difficulty:'easy',timeMode:'fixed',timeOfDay:11.5,timeScale:4,eventDay:'workday',voiceAnnounce:false,volMaster:.8,controlMode:'touch',driverSeed:7331})));
 await p.goto(pathToFileURL(resolve(process.env.HTML||'dist_single/index.html'))+'?debug');
 await p.waitForFunction(()=>__bussim?.city&&document.querySelector('.mm-quick')&&!document.querySelector('#loading'));
 const line=await p.evaluate(()=>{const l=__bussim.city.lines.find(l=>l.name==='社区24');return {id:l.id,stop:l.stops[1]};});
 const ready=async()=>p.waitForFunction(()=>__bussim.game?.phys&&__bussim.game.simClock&&!document.querySelector('#loading'));
 async function enter(label){
   await p.locator('.mm-item').filter({hasText:'出车运营'}).tap();await p.locator('.dp-search').fill('社区24');await p.locator('.ln-row[data-id="'+line.id+'"]').tap();
   for(let i=0;i<15&&(await p.locator('.sh-bus-mid b').textContent())!==label;i++)await p.locator('.sh-arrow').first().tap();
   assert.equal(await p.locator('.sh-bus-mid b').textContent(),label);
   // Normal menu entry; prevent software GPU frames from swamping the
   // following short controlled 60Hz real update sequence.
   await p.evaluate(()=>{const A=__bussim;A.garage.stop();if(!window.__originalLoop){window.__originalLoop=A.renderer.setAnimationLoop.bind(A.renderer);A.renderer.setAnimationLoop=f=>{if(!f)window.__originalLoop(null)};}});
   await p.getByRole('button',{name:'线路起点',exact:true}).tap();await p.getByRole('button',{name:'发车',exact:true}).tap();await ready();
   await p.evaluate(()=>__bussim.game.update(1/60));
 }
 const sound=async(kind)=>p.evaluate(async kind=>{
   const A=__bussim,a=A.audio,c=a.ctx,v=kind==='V5'?a._v4Voice:a._v3Voice;
   const analyser=c.createAnalyser(),silence=c.createGain();analyser.fftSize=2048;silence.gain.value=0;
   const src=kind==='V5'?v.category.engine:v.engineOut;src.connect(analyser);analyser.connect(silence).connect(c.destination);
   await new Promise(r=>setTimeout(r,350));const samples=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(samples);
   const result={rms:Math.sqrt(samples.reduce((n,x)=>n+x*x,0)/samples.length),peak:Math.max(...samples.map(Math.abs)),state:c.state};
   src.disconnect(analyser);analyser.disconnect();silence.disconnect();return result;
 },kind);
 await enter('8米社区巴士');
 await p.waitForFunction(()=>__bussim.audio.ctx?.state==='running'&&!!__bussim.audio._v3Voice);
 const selected=await p.evaluate(()=>{const g=__bussim.game,a=g.audio;window.oldVoice=a._v3Voice;return {key:g.type.key,voice:a._v3Voice.key,nodes:a._v3Voice.nodes.length,activeV5:!!a._v4Voice};});
 assert.equal(selected.key,'b8');assert.equal(selected.voice,'b8');assert(!selected.activeV5);
 // Trusted keyboard press then real simulation steps; actual physical force.
 await p.keyboard.down('w');
 const move=await p.evaluate(()=>{const g=__bussim.game;for(let i=0;i<100;i++)g.update(1/60);g.frame();return {speed:g.phys.speed,force:g.phys.driveForce,load:g.phys.motorLoad,ready:g.driverPower.ready};});
 await p.waitForTimeout(100);await p.evaluate(()=>__bussim.game.update(1/60));
 const audible=await sound('V3');await p.keyboard.up('w');
 assert(move.speed>.15&&move.force>0&&move.ready&&audible.rms>.0002&&audible.state==='running',JSON.stringify({move,audible}));
 await p.screenshot({path:out+'/v3-driver.png'});
 const release=await p.evaluate(()=>{const A=__bussim;window.oldVoiceReleaseAt=performance.now();A.quitToMenu(true);return {v3:!!A.audio._v3Voice};});assert(!release.v3);
 // The production graph has a 90 ms fade-out timer; a busy software renderer
 // may postpone timer delivery. Wait for actual release, with a finite bound.
 await p.waitForFunction(()=>oldVoice.disconnected&&oldVoice.nodes.length===0&&!oldVoice.sources.length,null,{timeout:5000});
 release.cleanupObservedMs=await p.evaluate(()=>performance.now()-oldVoiceReleaseAt);
 await p.waitForFunction(()=>document.querySelector('.mm-quick'));
 await enter('6米纯电社区公交');
 await p.waitForFunction(()=>__bussim.audio.ctx?.state==='running'&&__bussim.audio._v5Ready&&!!__bussim.audio._v4Voice);
 const compact=await p.evaluate(()=>{const A=__bussim,g=A.game,a=A.audio;return {vehicle:g.type.key,profile:a._soundKey,v5:a._v4Voice.v5,bank:Object.keys(a._v4Bank).length,v3:!!a._v3Voice};});assert(compact.v5&&compact.bank===27&&!compact.v3&&compact.profile==='compact_ev_6m');
 await p.keyboard.down('w');await p.evaluate(()=>{const g=__bussim.game;for(let i=0;i<80;i++)g.update(1/60);g.frame();});await p.waitForTimeout(100);await p.evaluate(()=>__bussim.game.update(1/60));
 const compactAudio=await sound('V5');await p.keyboard.up('w');assert(compactAudio.rms>.0002);
 await p.screenshot({path:out+'/v5-driver.png'});
 await p.evaluate(()=>__bussim.quitToMenu(true));await p.waitForFunction(()=>document.querySelector('.mm-quick'));
 // Real ride menu and selected route; berth fixture positions actual bus at
 // the chosen station so boarding uses unchanged game interaction & ledger.
 await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();await p.locator('.ride-line-open').tap();await p.locator('.ride-line-query').fill('社区24');await p.locator('.ride-line-option[data-line-id="'+line.id+'"]').tap();
 await p.getByRole('button',{name:'8米社区巴士',exact:true}).tap();await p.getByLabel('上车站点',{exact:true}).selectOption(String(line.stop));await p.getByRole('button',{name:'开始乘坐'}).tap();
 await p.waitForFunction(()=>__bussim.explore?.rideBus&&!document.querySelector('#loading'));
 const ride=await p.evaluate(()=>{const A=__bussim,G=A.explore,b=G.rideBus,a=A.audio,st=b.geo.stopAt[b.stopIdx];
   b.s=st.s;b.pi=0;G.traffic._placeBus(b);b.v=0;b.curStop=st.stopId;b.state='dwell';b.doorT=1;b.dwell=0;
   if(!b.mesh||b.mesh.userData.shell){if(b.mesh)G.traffic._releaseBusMesh(b);b.mesh=G.traffic._busFull(b,true);}
   G.passengers.busArrive(b,st.stopId);G.passengers.busDoors(b,[true]);const d=b.doorWorldPos(0);Object.assign(G.player,{x:d.x,z:d.z,y:b.y||0,v:0});G.state._scan?.();G.action('interact');
   for(let i=0;i<100;i++){G.state.update(1/60,false);G.state.updateAudio(1/60);}
   const phase=G.state.phase,onboard=G.passengers.player.bus===b;
   G.world.setCameraTarget(new A.THREE.Vector3(b.x,b.y||0,b.z));G.traffic._render(G.player,false,{passengers:G.passengers,timeOfDay:G.tod,weather:G.weather},1/60);
   if(phase==='ride'){G.state.interior.x=0;G.state.interior.z=-.70;G.xcam.lookYaw=Math.PI;G.xcam.lookPitch=-.06;}
   for(let i=0;i<25;i++)G.state.updateCamera(1/60);G.world.update(.03,{timeOfDay:G.tod,weather:G.weather,signals:G.signals});G._updateHud(.2);A.renderer.render(G.scene,G.camera);A.renderer.getContext().finish();
   return {phase,onboard,key:b.typeKey,voice:a._v3Voice?.key,unit:a._v3Voice?.unit,busId:b.id,cstate:a.ctx.state};});
 assert(ride.onboard&&ride.phase==='ride'&&ride.key==='b8'&&ride.voice==='b8'&&ride.unit===ride.busId,JSON.stringify(ride));
 await p.screenshot({path:out+'/v3-riding.png'});await p.evaluate(()=>__bussim.quitToMenu(true));
 assert(await p.evaluate(()=>!__bussim.audio._v3Voice));
 assert.deepEqual(errors,[]);assert.deepEqual(net,[]);
 const data={selected,move,audible,release,compact,compactAudio,ride,errors,net,method:'real offline touch-menu entries; genuine driver input and fixed physical update; controlled real station boarding fixture'};
 writeFileSync(out+'/entry.json',JSON.stringify(data,null,2));console.log(JSON.stringify(data,null,2));console.log('PASS');
}finally{await browser.close()}
