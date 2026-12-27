// Offline paired camera fixtures. CHROMIUM_PATH and BUSSIM_HTML can select an exact release.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const out=process.env.FACADE_SHOTS||'/tmp/bussim-facades';
await mkdir(out,{recursive:true});
const cases=[
 ['mall',45,206,10,18,13,50,'mixc'],
 ['mall',45,206,10,18,21,50,'mixc-night'],
 ['mall2',38,194,8,20,13,49,'trade'],
 ['opera',-14,94,9,15,13,75,'theatre'],
 ['expo',40,114,10,14,13,72,'expo'],
 ['hosp',21,106,10,22,13,68,'hospital'],
 ['bus-hq',6,21,4.7,8.1,13,42,'hq-close'],
 ['bus-hq',14,28,8,15.8,14,54,'hq-overview'],
 ['bus-hq',7,22,3.5,7.7,20,42,'hq-night'],
];
const sel=process.env.FACADE_CASES?.split(',');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
 args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try {
 const viewport=process.env.FACADE_WIDE?{width:1590,height:744}:{width:1216,height:648};
 const page=await browser.newPage({viewport,hasTouch:true,isMobile:true,offline:true});
 const errs=[],external=[];page.on('pageerror',e=>errs.push(String(e)));page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())});
 page.setDefaultTimeout(200000);
 await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,
  quality:'medium',shadowQuality:'off',resolution:1,reflections:'static',clouds:true,viewScale:.75,timeMode:'fixed',timeOfDay:13,weather:'clear'})));
 const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
 await page.goto(url.href+'?debug');
 await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
 console.log('Offline city ready');
 await page.locator('.mm-item').filter({hasText:'城市漫游'}).tap();
 await page.waitForFunction(()=>window.__bussim.explore&&!document.querySelector('#loading'));
 await page.evaluate(async()=>{
   const b=window.__bussim,g=b.explore;
   b.renderer.setAnimationLoop(null); await document.fonts.ready;
   g.hud.el.style.display='none'; g.hud.bannerBar.hide();
 });
 for(const data of cases){
  if(sel&&!sel.includes(data.at(-1)))continue;
  const report=await page.evaluate(([id,a,b,y,aim,tod,fov,tag])=>{
   const bsim=window.__bussim,g=bsim.explore,cam=g.camera,l=g.city.landmarks.find(l=>l.id===id);
   const C=Math.cos(l.rot||0), S=Math.sin(l.rot||0), p=(a,b)=>[l.x+C*a+S*b,l.z-S*a+C*b];
   const [x,z]=p(a,b),[lx,lz]=p(0,id==='bus-hq'?-8.6:5);
   const eye=cam.position.clone().set(x,y,z);
   Object.assign(g.player,{x,y:0,z,v:0,h:Math.atan2(lx-x,lz-z)});
   g.tod=tod;g.world.setCameraTarget(eye);g.world.prime(eye,220);
   g.world.update(.04,{timeOfDay:tod,weather:'clear',signals:g.signals});
   cam.position.copy(eye);cam.fov=fov;cam.updateProjectionMatrix();cam.lookAt(lx,aim,lz);
   g.metroView.update(0,cam,tod,false);
   bsim.renderer.render(g.scene,cam);
   const near=g.world.facadeDetails?.filter(d=>d.root.visible)||[];
   return {id,name:l.name,tag,near:near.map(d=>d.lm.id),addedTriangles:near.reduce((a,b)=>a+b.root.children.reduce((s,o)=>s+o.geometry.attributes.position.count/3,0),0),geometry:bsim.renderer.info.render.triangles};
  },data);
  if(process.env.FACADE_EXPECT)assert(report.near.includes(report.id),JSON.stringify(report));
  console.log(JSON.stringify(report));
  await page.screenshot({path:out+'/'+report.tag+'.png'});
 }
 if(!sel||sel.some(name=>name.startsWith('hq-'))){
  await page.evaluate(()=>window.__bussim.explore.phone.openTab('nav'));
  const dest=page.locator('[data-dest]');
  for(const term of ['公交公司','公交总公司','临江公交','临江市公共交通有限公司']){
   await dest.fill(term);
   const row=page.locator('[data-suggest-place]').filter({hasText:'临江市公共交通有限公司'}).first();
   await row.waitFor({state:'visible',timeout:8000});
   await row.tap();
   assert.equal(await dest.inputValue(),'临江市公共交通有限公司');
  }
 }
 assert.deepEqual(errs,[]);assert.deepEqual(external,[]);
}finally {await browser.close();}
