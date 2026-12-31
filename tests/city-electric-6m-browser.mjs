import {chromium} from 'playwright';
import {writeFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const folder=process.env.SHOTS||'../deliver/screenshots';
mkdirSync(folder,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
try {
 const p=await browser.newPage({offline:true,viewport:{width:1320,height:780}});
 const errors=[], remote=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,130))});
 p.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url())});
 p.setDefaultTimeout(180000);
 await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1', JSON.stringify({
   rev:12,quality:'medium',resolution:1,reflections:'off',shadowQuality:'low',difficulty:'easy',
   weather:'clear',timeMode:'fixed',timeOfDay:10,voiceAnnounce:false
 })));
 await p.goto(new URL('../dist_single/index.html?debug',import.meta.url).href);
 await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
 await p.locator('.mm-item').filter({hasText:'出车运营'}).click();
 const name=p.locator('.sh-bus-mid b');
 for(let i=0;i<14&&(await name.textContent())!=='6米纯电社区公交';i++)
   await p.getByRole('button',{name:'上一种车型'}).click();
 assert.equal(await name.textContent(),'6米纯电社区公交');
 await p.waitForFunction(()=>window.__bussim.garage.bus?.userData.typeKey==='city_electric_6m');
 await p.screenshot({path:folder+'/01-select.png'});
 console.log('Selected through garage UI');
 // 只为检查外观而转动车库相机，游戏内行车不改变车辆位置。
 for(const [id,x,y,z,fov,tx,ty,tz] of [
   ['02-front',-6.1,2.54,8.37,25,0,1.37,.28],
   ['03-rear',5.9,2.68,-8.05,25,0,1.4,-.3],
   ['04-side',-9,1.47,0,26,0,1.45,0],
   ['05-aisle',-.124,1.86,.848,72,0,1.27,-2.35],
   ['06-console',.402,1.989,1.435,67,.209,1.414,2.496]
 ]) {
   const png=await p.evaluate(([x,y,z,fov,tx,ty,tz])=>{
     const g=window.__bussim.garage,cam=g.camera.clone();
     cam.clearViewOffset();cam.near=.04;cam.fov=fov;cam.updateProjectionMatrix();
     cam.position.set(x,y,z);cam.lookAt(tx,ty,tz);
     g.r.render(g.scene,cam);
     return g.r.domElement.toDataURL().split(',')[1];
   },[x,y,z,fov,tx,ty,tz]);
   writeFileSync(folder+'/'+id+'.png',Buffer.from(png,'base64'));
 }
 await p.getByRole('button',{name:'发车',exact:true}).click();
 await p.waitForFunction(()=>window.__bussim.game?.input&&window.__bussim.game?.simClock);
 await p.evaluate(()=>window.__bussim.renderer.setAnimationLoop(null));
 const tick=async(n,draw=false)=>{
   const info=await p.evaluate(([n,draw])=>{
     const g=window.__bussim.game,P=g.phys;
     for(let i=0;i<n;i++)g.update(1/60);
     if(draw)g.frame();
     return {id:g.typeKey,cam:g.rig.mode,ready:g.driverPower.ready,gear:g.input.state.gear,
       v:P.speed,x:P.x,z:P.z,h:P.h,steer:P.steerAngle,dockOk:g.dockOk,docked:!!g.docked,
       door:g.doorT[0],pax:g.bus.passengers.length,dist:g.distance,dt:g.simT};
   },[n,draw]);console.log(JSON.stringify(info));return info;
 };
 const shot=async id=>p.screenshot({path:folder+'/'+id+'.png'});
 const start=await tick(6,true);
 assert.equal(start.id,'city_electric_6m');assert(start.ready&&start.dockOk);
 await shot('07-driver');
 await p.keyboard.press('o');
 const open=await tick(220,true);assert(open.docked&&open.door>.98);
 for(let i=0;i<6;i++){
   if(await p.evaluate(()=>window.__bussim.game.rig.mode==='door'))break;
   await p.keyboard.press('c');
   if(await p.evaluate(()=>window.__bussim.game.rig.mode==='cabin')){
     await tick(2,true);await shot('08-cabin');
   }
 }
 await tick(3,true);await p.waitForTimeout(1550);await shot('09-door');
 await p.keyboard.down('w');
 const interlock=await tick(60);assert(Math.abs(interlock.v)<.01);
 await p.keyboard.up('w');
 await tick(420);
 await p.keyboard.press('o');const closed=await tick(110,true);assert(closed.door<.01);
 await p.keyboard.down('w'); await tick(143);
 await p.keyboard.down('a'); const turn=await tick(53,true);await shot('10-drive');
 await p.keyboard.up('a');await p.keyboard.up('w');await p.keyboard.down('s');
 const stop=await tick(177,true);await p.keyboard.up('s');
 assert(turn.v>.5&&Math.abs(turn.h-start.h)>.015&&Math.abs(turn.steer)>.08);
 assert(Math.hypot(stop.x-start.x,stop.z-start.z)>1&&Math.abs(stop.v)<.1);
 assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
 console.log('PASS offline garage, dock, opening, closing, acceleration, turn and braking');
}finally{await browser.close()}
