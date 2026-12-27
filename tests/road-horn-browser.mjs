// Run on the offline single-file export; the pointer tap is the actual HUD control.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
 const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,offline:true});
 page.setDefaultTimeout(120000);
 const errors=[],net=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
 page.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url());});
 await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
   rev:11,quality:'low',resolution:.5,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false,controlMode:'touch',
 })));
 const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
 url.search='debug';
 await page.goto(url.href);
 await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'),null,{timeout:180000});
 await page.evaluate(()=>window.__bussim.garage.stop());
 await page.locator('.mm-duty-entry').tap();
 await page.locator('[data-duty=community-am]').tap();
 await page.waitForFunction(()=>window.__bussim.game?.traffic&&!document.querySelector('#loading'),null,{timeout:180000});
 console.log('Offline touch bus running');
 const before=await page.evaluate(()=>{
   const {game:g,renderer}=window.__bussim,t=g.traffic,city=g.city;
   renderer.setAnimationLoop(null);
   let n,e;
   for (const v of city.nodes) {
     if (v.edges.length<3||t.signals.isSignalized(v.id))continue;
     const road=v.edges.map(id=>city.edges[id]).find(q=>q.length>55&&!q.gradeSep&&!q.ramp&&!q.closed&&
       !['highway','expressway'].includes(q.cls)&&Math.abs(q.y0||0)<.1&&Math.abs(q.y1||0)<.1&&
       city.canTraverse(q,q.b===v.id?1:-1));
     if (road){n=v;e=road;break;}
   }
   if (!n)throw Error('no real junction');
   const sign=e.b===n.id?1:-1,A=city.nodes[e.a],u=sign>0?e.length-(city.nodeRadius(n.id)-3):city.nodeRadius(n.id)-3;
   const xc=A.x+u*e.dir.x,zc=A.z+u*e.dir.z,side=t._pedSide(e),k=n.id+':'+e.id;
   const p={id:'horn-browser-ped',type:'ped',e,u,sd:1,du:sign,node:n.id,k,x:xc-side*.12*e.dir.z,z:zc+side*.12*e.dir.x,
     v:1.68,vw:1.2,y:0,h:0,mode:'cross',cs:side*.88,cw:2*side,off:side*.12,offV:-1.68,pauseT:0,life:100,phase:0,seed:8};
   const fx=sign*e.dir.x,fz=sign*e.dir.z;
   g.phys.reset(xc-fx*12,zc-fz*12,Math.atan2(fx,fz),0,0);
   t._cwState(k).peds.push(p);t.cwOcc.set(k,1);t.peds.push(p);
   t._rebuildHash(null);
   t._updatePed(p,.05);
   window.hornRoadFixture=p;
   return p.v;
 });
 await page.getByRole('button',{name:'喇叭',exact:true}).tap();
 const after=await page.evaluate(()=>{
   const p=window.hornRoadFixture,g=window.__bussim.game,t=g.traffic;
   const triggered=p._hornHurryUntil>t.time;
   t._updatePed(p,.05);
   return {triggered,v:p.v,stillCrossing:p.mode==='cross'&&(t.cwOcc.get(p.k)||0)>0};
 });
 assert(after.triggered&&after.stillCrossing&&after.v>before+.6,JSON.stringify({before,after}));
 assert.deepEqual(errors,[]); assert.deepEqual(net,[]);
 console.log(JSON.stringify({before,after}));
} finally {await browser.close();}
