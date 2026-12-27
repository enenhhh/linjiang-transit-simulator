import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const out=process.env.ENTRANCE_SHOTS||'/tmp/bussim-entrance';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try {
 const page=await browser.newPage({viewport:{width:1120,height:570},hasTouch:true,isMobile:true,offline:true});
 const errs=[],net=[];page.on('pageerror',e=>errs.push(String(e)));page.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url());});
 page.setDefaultTimeout(220000);
 await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'medium',shadowQuality:'off',resolution:1,reflections:'static',clouds:true,viewScale:.75,timeMode:'fixed',timeOfDay:12,weather:'clear'})));
 const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
 await page.goto(url.href+'?debug');
 await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
 await page.locator('.mm-item').filter({hasText:'城市漫游'}).tap();
 await page.waitForFunction(()=>window.__bussim.explore&&!document.querySelector('#loading'));
 await page.evaluate(async()=>{
  const b=window.__bussim,g=b.explore;
  b.renderer.setAnimationLoop(null); await document.fonts.ready;
  g.hud.el.style.display='none';g.hud.bannerBar.hide();
 });
 for (const [name,exit,heading,tag] of [['西江','C口',0,'xijiang'],['南门','A口',0,'nanmen'],['晨光南','B口',0,'chenguangnan'],['机场','B口',1,'airport']]){
  if(process.env.ENTRANCE_CASE&&tag!==process.env.ENTRANCE_CASE)continue;
  const data=await page.evaluate(({name,exit,heading})=>{
   const b=window.__bussim,g=b.explore,S=g.city.metro.stations.find(s=>s.name===name),e=S.entrances.find(e=>e.label===exit);
   if(!e)throw Error(name+exit);
   const h=heading?Math.atan2(S.x-e.x,S.z-e.z)+Math.PI:e.h, cam=g.camera;
   const f=[Math.sin(h),Math.cos(h)], r=[Math.cos(h),-Math.sin(h)];
   const eye=cam.position.clone().set(e.x+f[0]*12+r[0]*6,2.1,e.z+f[1]*12+r[1]*6);
   Object.assign(g.player,{x:eye.x,y:0,z:eye.z,v:0,h:h+Math.PI});
   g.world.setCameraTarget(eye);g.world.prime(eye,165);
   g.world.update(.04,{timeOfDay:12,weather:'clear',signals:g.signals});
   cam.position.copy(eye);cam.fov=52;cam.updateProjectionMatrix();cam.lookAt(e.x+f[0]*2,2.05,e.z+f[1]*2);
   g.metroView.update(0,cam,12,false);
   b.renderer.render(g.scene,cam);
   const signs=g.world.metroMeshes.filter(o=>o.name==='metroEntranceSigns'&&o.visible&&o.material.map);
   return {name,exit,lines:S.lines,count:signs.length};
  },{name,exit,heading});
  console.log(data);
  assert(data.count>0);
  await page.screenshot({path:out+'/'+tag+'.png'});
 }
 if(!process.env.ENTRANCE_CASE) {
 const busSigns=await page.evaluate(()=>{
  const b=window.__bussim,g=b.explore,st=g.city.stops.find(s=>s.name==='西江地铁站'&&s.id===1636);
  const h=st.h, f=[Math.sin(h),Math.cos(h)],r=[-Math.cos(h),Math.sin(h)],cam=g.camera;
  const post={x:st.x+f[0]*4.8-r[0]*.6,z:st.z+f[1]*4.8-r[1]*.6};
  const eye=cam.position.clone().set(post.x-f[0]*4+r[0]*1.3,1.73,post.z-f[1]*4+r[1]*1.3);
  Object.assign(g.player,{x:eye.x,y:0,z:eye.z,v:0,h});
  g.world.setCameraTarget(eye);g.world.prime(eye,170);
  g.world.update(.04,{timeOfDay:12,weather:'clear',signals:g.signals});
  cam.position.copy(eye);cam.fov=52;cam.updateProjectionMatrix();cam.lookAt(post.x,2.51,post.z);
  g.metroView.update(0,cam,12,false);
  b.renderer.render(g.scene,cam);
  let found=0;
  g.world.root.traverse(o=>{if(o.userData.ownMat&&o.name==='metroEntranceSigns'&&o.material.map)found++});
  return found;
 });
 assert(busSigns>0,'metro guide on bus platforms');
 await page.screenshot({path:out+'/xijiang-bus-stop.png'});
 }
 assert.deepEqual(errs,[]);assert.deepEqual(net,[]);
}finally{await browser.close();}
