import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const output=process.env.SHOTS||'../evidence/screens';
mkdirSync(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',
 args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--autoplay-policy=user-gesture-required']});
try{
 const p=await browser.newPage({offline:true,isMobile:true,hasTouch:true,viewport:{width:1160,height:522},deviceScaleFactor:1,locale:'zh-CN'});
 const errors=[],external=[];p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});p.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())});
 p.setDefaultTimeout(180000);
 await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:12,quality:'medium',resolution:1,reflections:'static',weather:'clear',difficulty:'easy',
 timeMode:'fixed',timeOfDay:11.5,timeScale:4,eventDay:'workday',voiceAnnounce:false,volMaster:.65,controlMode:'touch',driverSeed:7331})));
 await p.goto(new URL('../dist_single/index.html?debug',import.meta.url).href);
 await p.waitForFunction(()=>__bussim?.city&&document.querySelector('.mm-quick')&&!document.querySelector('#loading'));
 await p.screenshot({path:output+'/3111-menu.png'});
 const line=await p.evaluate(()=>{const l=__bussim.city.lines.find(l=>l.name==='社区24');return {id:l.id,stop:l.stops[1]};});
 await p.locator('.mm-item').filter({hasText:'出车运营'}).tap();
 await p.locator('.dp-search').fill('社区24');await p.locator('.ln-row[data-id="'+line.id+'"]').tap();
 for(let i=0;i<15&&(await p.locator('.sh-bus-mid b').textContent())!=='6米纯电社区公交';i++)await p.locator('.sh-arrow').first().tap();
 assert.equal(await p.locator('.sh-bus-mid b').textContent(),'6米纯电社区公交');
 await p.evaluate(()=>{const A=__bussim;A.garage.stop();const setter=A.renderer.setAnimationLoop.bind(A.renderer);A.renderer.setAnimationLoop=f=>{if(!f)setter(null)};});
 await p.getByRole('button',{name:'线路起点',exact:true}).tap();
 await p.getByRole('button',{name:'发车',exact:true}).tap();
 try{await p.waitForFunction(()=>!!document.querySelector('#loading'),{timeout:2000});await p.screenshot({path:output+'/3111-loading.png'});}catch{}
 await p.waitForFunction(()=>__bussim.game?.phys&&__bussim.game.simClock&&!document.querySelector('#loading'));
 await p.waitForFunction(()=>__bussim.audio.ctx?.state==='running'&&Object.keys(__bussim.audio._v4Bank||{}).length===27);
 const select=await p.evaluate(()=>{const A=__bussim,g=A.game,a=A.audio;g.update(1/60);
  const events=[];window.eAudio=events;const v=a._v4Voice,door=a._v4Door,part=door.part.bind(door);
  door.part=(...args)=>{events.push({name:args[0],progress:door.progress,tail:!!args[4],sim:g.simT});return part(...args)};
  window.oldV4=v;
  return {drive:g.type.drive,profile:g.type.soundProfile,selected:a._soundKey,door:door.progress,bank:Object.keys(a._v4Bank).length,v5:v.v5,noise:!!v.noise,sources:v.sources.size,loops:Object.keys(v.loops)};
 });
 assert.equal(select.drive,'evM');assert.equal(select.profile,'compact_ev_6m');assert.equal(select.selected,'compact_ev_6m');assert.equal(select.bank,27);assert.equal(select.v5,true);assert.equal(select.loops.length,10);
 const interruption=await p.evaluate(async()=>{const a=__bussim.audio;await a.ctx.suspend();return a.ctx.state;});
 assert.equal(interruption,'suspended');
 await p.locator('[data-a="camera"]').tap(); // trusted touch must recover the audio clock
 await p.waitForFunction(()=>__bussim.audio.ctx.state==='running');
 await p.locator('[data-a="camera"]').tap(); // complete camera cycle below as required
 const recovered=await p.evaluate(()=>{const g=__bussim.game,a=g.audio;return {running:a.ctx.state,bank:Object.keys(a._v4Bank).length,ready:a._v5Ready}});
 assert.equal(recovered.running,'running');assert.equal(recovered.bank,27);assert.equal(recovered.ready,true);
 // Return to actual driving cabin through the camera button, not a fake audio profile.
 for(let i=0;i<6&&!(await p.evaluate(()=>__bussim.game.rig.mode==='driver'));i++)await p.locator('[data-a="camera"]').tap();

 await p.locator('[data-a="frontDoor"]').tap();
 const open=await p.evaluate(()=>{const g=__bussim.game;for(let i=0;i<45;i++)g.update(1/60);g.frame();return {p:g.doorT[0],sound:g.audio._v4Door.progress,latch:eAudio.filter(q=>q.name==='knock'&&q.tail&&q.progress===1).length};});
 assert(open.p>=.999999&&open.sound===1&&open.latch===1);
 await p.locator('[data-a="frontDoor"]').tap();
 const shut=await p.evaluate(()=>{const g=__bussim.game;for(let i=0;i<45;i++)g.update(1/60);return {p:g.doorT[0],sound:g.audio._v4Door.progress,latch:eAudio.filter(q=>q.name==='latch'&&q.progress===0).length,seal:eAudio.filter(q=>q.name==='seal').length};});
 assert(shut.p<=.000001&&shut.sound===0&&shut.latch===1&&shut.seal===1);
 await p.keyboard.down('w');
 const move=await p.evaluate(()=>{const g=__bussim.game;for(let i=0;i<75;i++)g.update(1/60);g.frame();return {speed:g.phys.speed,load:g.phys.motorLoad,params:g.audio._compactParams,effort:g.audio._v4Effort,inside:g.audio._v4MixState.inside,v4:!!g.audio._v4Voice,ready:g.driverPower.ready};});
 await p.keyboard.up('w');
 assert(move.speed>.15&&move.params.rpm>0&&move.params.warningLevel>0&&move.inside&&move.v4&&move.effort>.1);
 const audible=await p.evaluate(async()=>{
   const a=__bussim.audio,c=a.ctx,v=a._v4Voice,an=c.createAnalyser(),silent=c.createGain();
   an.fftSize=2048;silent.gain.value=0;v.category.engine.connect(an);an.connect(silent).connect(c.destination);
   await new Promise(r=>setTimeout(r,400));
   const d=new Float32Array(an.fftSize);an.getFloatTimeDomainData(d);
   const rms=Math.sqrt(d.reduce((n,x)=>n+x*x,0)/d.length),peak=Math.max(...d.map(Math.abs));
   v.category.engine.disconnect(an);an.disconnect();silent.disconnect();
   return{rms,peak,state:c.state,packed:a._v5Ready};
 });
 assert(audible.rms>.001&&audible.peak>.002&&audible.packed&&audible.state==='running',JSON.stringify(audible));
 console.log('audible actual play',JSON.stringify({audible,recovered}));

 await p.screenshot({path:output+'/3111-driver.png'});
 await p.locator('[data-a="camera"]').tap();await p.locator('[data-a="camera"]').tap(); // cabin -> rear camera outside
 const outside=await p.evaluate(()=>{const g=__bussim.game;g.update(1/60);return {mode:g.rig.mode,inside:g.audio._v4MixState.inside,warning:g.audio._compactParams.warningLevel};});
 assert.equal(outside.inside,false);
 await p.keyboard.down('s'); await p.evaluate(()=>{const g=__bussim.game;for(let i=0;i<60;i++)g.update(1/60)});await p.keyboard.up('s');
 console.log('driver',JSON.stringify({select,open,shut,move,outside}));
 const reset=await p.evaluate(()=>{const A=__bussim;A.quitToMenu(true);return {profile:A.audio._soundKey,woofer:A.audio.woo.type,pwm:A.audio.pwm.type,door:A.audio._compactDoor.progress,voice:!!A.audio._v4Voice,bank:Object.keys(A.audio._v4Bank).length}});
 assert.deepEqual(reset,{profile:'ev',woofer:'sawtooth',pwm:'square',door:null,voice:false,bank:27});
 await p.waitForTimeout(150);assert.equal(await p.evaluate(()=>oldV4.sources.size),0);
 await p.waitForFunction(()=>document.querySelector('.mm-quick'));
 await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();
 await p.locator('.ride-line-open').tap();await p.locator('.ride-line-query').fill('社区24');await p.locator('.ride-line-option[data-line-id="'+line.id+'"]').tap();
 await p.getByRole('button',{name:'6米纯电社区公交',exact:true}).tap();
 await p.getByLabel('上车站点',{exact:true}).selectOption(String(line.stop));
 await p.getByRole('button',{name:'开始乘坐'}).tap();
 await p.waitForFunction(()=>__bussim.explore?.rideBus&&!document.querySelector('#loading'));
 const ride=await p.evaluate(()=>{
   const A=__bussim,G=A.explore,b=G.rideBus,a=A.audio,st=b.geo.stopAt[b.stopIdx];
   // Actual selected bus and station; controlled berth fixture allows checking
   // the full real boarding/action/audio state without a long isolated route.
   b.s=st.s;b.pi=0;G.traffic._placeBus(b);b.v=0;b.curStop=st.stopId;b.state='dwell';b.doorT=1;b.dwell=0;
   if(!b.mesh||b.mesh.userData.shell){if(b.mesh)G.traffic._releaseBusMesh(b);b.mesh=G.traffic._busFull(b,true);}
   G.passengers.busArrive(b,st.stopId);G.passengers.busDoors(b,[true]);
   const d=b.doorWorldPos(0);Object.assign(G.player,{x:d.x,z:d.z,y:b.y||0,v:0});
   G.state._scan?.();G.action('interact');
   const begin=G.state.name,selected=a._soundKey;
   for(let i=0;i<100;i++){G.state.update(1/60,false);G.state.updateAudio(1/60);}
   const phase=G.state.phase,onboard=G.passengers.player.bus===b;
   G.world.setCameraTarget(new A.THREE.Vector3(b.x,b.y||0,b.z));
   G.traffic._render(G.player,false,{passengers:G.passengers,timeOfDay:G.tod,weather:G.weather},1/60);
   if(phase==='ride'){G.state.interior.x=0;G.state.interior.z=-.70;G.xcam.lookYaw=Math.PI;G.xcam.lookPitch=-.06;}
   for(let i=0;i<60;i++)G.state.updateCamera(1/60);
   G.world.update(.03,{timeOfDay:G.tod,weather:G.weather,signals:G.signals});G._updateHud(.2);
   A.renderer.render(G.scene,G.camera);A.renderer.getContext().finish();
   return {begin,selected,phase,onboard,progress:a._v4Door.progress,inside:a._v4MixState.inside,v4:!!a._v4Voice,bank:Object.keys(a._v4Bank).length};
 });
 assert.equal(ride.selected,'compact_ev_6m');assert.equal(ride.phase,'ride');assert(ride.onboard&&ride.inside&&ride.progress===1&&ride.v4&&ride.bank===27);
 await p.screenshot({path:output+'/3111-rider.png'});
 const sound=await p.evaluate(()=>{const A=__bussim,G=A.explore,b=G.rideBus,a=A.audio;
  // The same production audio observes the actual NPC door increments.
  const events=[],door=a._v4Door,part=door.part.bind(door);door.part=(...args)=>{events.push({name:args[0],progress:door.progress,tail:!!args[4]});return part(...args)};
  b.state='closing';for(let i=0;i<108;i++){b.doorT=Math.max(0,b.doorT-1/108);G.state.updateAudio(1/60);}
  const shut=a._v4Door.progress;
  G.action('camera');G.state.updateAudio(1/60);const front=!a._v4MixState.inside&&G.state.frontView;
  G.action('camera');G.state.updateAudio(1/60);const cabin=a._v4MixState.inside;
  G.setState('onFoot');const exit=a._soundKey==='ev'&&!a._v4Voice;
  return {shut,front,cabin,exit,latches:events.filter(q=>q.name==='latch'&&q.progress===0).length,seal:events.filter(q=>q.name==='seal').length};
 });
 assert.deepEqual(sound,{shut:0,front:true,cabin:true,exit:true,latches:1,seal:1});
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('ride',JSON.stringify({ride,sound,reset}));
 console.log('PASS V5 formula-only 27 generated buffers with trusted interrupted-audio recovery and audible waveform, real driving/boarding, door phase, view audio, source cleanup and no network or page errors');
}finally{await browser.close()}
