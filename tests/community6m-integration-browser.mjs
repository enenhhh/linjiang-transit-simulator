import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const output=process.env.SHOTS||'../evidence/final-screens';
mkdirSync(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',
 args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({offline:true,isMobile:true,hasTouch:true,viewport:{width:1160,height:522},deviceScaleFactor:1,locale:'zh-CN'});
 const errors=[],external=[];p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});p.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())});
 p.setDefaultTimeout(180000);
 await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:12,quality:'medium',resolution:1,reflections:'static',weather:'clear',difficulty:'easy',
 timeMode:'fixed',timeOfDay:11.5,timeScale:4,eventDay:'workday',voiceAnnounce:false,volMaster:0,controlMode:'touch',driverSeed:7331})));
 const boot=Date.now();await p.goto(new URL('../dist_single/index.html?debug',import.meta.url).href);
 await p.waitForFunction(()=>__bussim?.city&&document.querySelector('.mm-quick')&&!document.querySelector('#loading'));
 const ready=Date.now(),line=await p.evaluate(()=>{const l=__bussim.city.lines.find(l=>l.name==='社区24');return {id:l.id,stop:l.stops[1]};});
 await p.locator('.mm-item').filter({hasText:'出车运营'}).tap();
 await p.locator('.dp-search').fill('社区24');await p.locator('.ln-row[data-id="'+line.id+'"]').tap();
 for(let i=0;i<15&&(await p.locator('.sh-bus-mid b').textContent())!=='6米纯电社区公交';i++)await p.locator('.sh-arrow').first().tap();
 assert.equal(await p.locator('.sh-bus-mid b').textContent(),'6米纯电社区公交');
 await p.waitForFunction(()=>__bussim.garage.bus?.userData.typeKey==='city_electric_6m');
 await p.screenshot({path:output+'/3104-garage.png'});
 await p.evaluate(()=>{const A=__bussim;A.garage.stop();const setter=A.renderer.setAnimationLoop.bind(A.renderer);A.renderer.setAnimationLoop=f=>{if(!f)setter(null)};});
 const start=Date.now();await p.getByRole('button',{name:'发车',exact:true}).tap();
 await p.waitForFunction(()=>__bussim.game?.phys&&__bussim.game.simClock&&!document.querySelector('#loading'));
 const enter=Date.now();
 const driver=await p.evaluate(()=>{
   const A=__bussim,g=A.game;
   for(let i=0;i<6;i++)g.update(1/60);
   g.frame();
   return {type:g.typeKey,line:g.line.name,len:g.phys.length,height:g.phys.height,
    cap:g.bus.capacity,doors:g.doorCount,position:g.mesh.userData.doorLocal[0].z,
    history:g.cityFlow?.warm??null,ui:document.querySelector('[data-a="frontDoor"]')?.textContent?.trim(),
    hiddenRear:document.querySelector('[data-a="rearDoor"]')?.style.display,stock:g.traffic._ops?.roster.filter(v=>v.compactPilot).length};
 });
 assert.equal(driver.type,'city_electric_6m');assert.equal(driver.line,'社区24');assert.equal(driver.cap,18);assert.equal(driver.doors,1);assert.equal(driver.ui,'车门');assert.equal(driver.hiddenRear,'none');
 await p.screenshot({path:output+'/3104-driver.png'});
 console.log('driver',JSON.stringify({bootMs:ready-boot,enterMs:enter-start,...driver}));
 // The real game input and physical interlock; no forced door transforms.
 await p.locator('[data-a="frontDoor"]').tap();
 const door=await p.evaluate(()=>{const g=__bussim.game;for(let i=0;i<90;i++)g.update(1/60);g.frame();return {open:g.doorT[0],v:g.phys.speed};});
 assert(door.open>.98&&Math.abs(door.v)<.01);
 await p.locator('[data-a="frontDoor"]').tap();
 const shut=await p.evaluate(()=>{const g=__bussim.game;for(let i=0;i<90;i++)g.update(1/60);return g.doorT[0]});
 assert(shut<.01);
 await p.evaluate(()=>__bussim.quitToMenu(true));
 await p.waitForFunction(()=>document.querySelector('.mm-quick'));
 await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();
 await p.locator('.ride-line-open').tap();await p.locator('.ride-line-query').fill('社区24');await p.locator('.ride-line-option[data-line-id="'+line.id+'"]').tap();
 await p.getByRole('button',{name:'6米纯电社区公交',exact:true}).tap();
 await p.getByLabel('上车站点',{exact:true}).selectOption(String(line.stop));
 await p.screenshot({path:output+'/3104-ride-selection.png'});
 await p.getByRole('button',{name:'开始乘坐'}).tap();
 await p.waitForFunction(()=>__bussim.explore?.rideBus&&!document.querySelector('#loading'));
 const result=await p.evaluate(async()=>{
   const A=__bussim,G=A.explore,b=G.rideBus,F=G.cityFlow;
   // Controlled, actual route/stop fixture: advance to the selected real bus
   // berth with its own doorway and board the player by the production action.
   // This is not a claim that a full route has been driven in this browser.
   const st=b.geo.stopAt[b.stopIdx];
   b.s=st.s;b.pi=0;G.traffic._placeBus(b);b.v=0;b.curStop=st.stopId;b.state='dwell';b.doorT=1;b.dwell=0;
   if(!b.mesh||b.mesh.userData.shell){if(b.mesh)G.traffic._releaseBusMesh(b);b.mesh=G.traffic._busFull(b,true);}
   G.passengers.busArrive(b,st.stopId);G.passengers.busDoors(b,[true]);
   const d=b.doorWorldPos(0);Object.assign(G.player,{x:d.x,z:d.z,y:b.y||0,v:0});
   G.state._scan?.();G.action('interact');
   const begin=G.state.name;for(let i=0;i<100;i++)G.state.update(1/60,false);
   const phase=G.state.phase,playerOnboard=G.passengers.player.bus===b;
   G.world.setCameraTarget(new A.THREE.Vector3(b.x,b.y||0,b.z));
   G.traffic._render(G.player,false,{passengers:G.passengers,timeOfDay:G.tod,weather:G.weather},1/60);
   // A current detailed model must exist for the passenger camera; rebuild
   // via the ordinary mesh updater if the fixture moved beyond its old LOD.
   if(phase==='ride'){G.state.interior.z=-.70;G.xcam.lookYaw=Math.PI;}G.state.updateCamera?.(.1);G.world.update(.03,{timeOfDay:G.tod,weather:G.weather,signals:G.signals});G._updateHud(.2);
   A.renderer.render(G.scene,G.camera);A.renderer.getContext().finish();
   const sat=F.snapshot(),l=sat.live,conserved=l.generated===['planning','walking','waiting','bus','metro','tram','hireWait','hireRide','completed','abandoned'].reduce((n,k)=>n+(l[k]||0),0);
   return {type:b.typeKey,capacity:b.capacity,doors:b.doorCount,stop:G.city.stops[st.stopId].name,begin,phase,playerOnboard,conserved,doorZ:b.doorLocalZ,
     selected:F.compactChoices?.size??0,vehicle:b.passengers.length};
 });
 console.log('ride',JSON.stringify(result));
 assert.equal(result.type,'city_electric_6m');assert.equal(result.capacity,18);assert.equal(result.doors,1);assert.equal(result.begin,'busPassenger');assert.equal(result.phase,'ride');assert(result.playerOnboard&&result.conserved);
 await p.screenshot({path:output+'/3104-rider.png'});
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('PASS final single-file touchscreen selection, driver door operation and real route player boarding, no page or external errors');
}finally{await browser.close()}
