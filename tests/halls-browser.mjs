// node tests/halls-browser.mjs path/to/index.html shots medium|high [full|world]
import {chromium} from 'playwright';
import fs from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [html,out,q='medium',scope='quick']=process.argv.slice(2);
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,offline:true,deviceScaleFactor:2});
 p.setDefaultTimeout(240000);const errors=[];
 p.on('pageerror',e=>{console.error(e);errors.push(e.message)});
 p.on('console',m=>{if(m.type()==='error'){console.log(m.text().slice(0,320));errors.push(m.text().slice(0,320))}});
 await p.addInitScript(q=>{
   const high=q==='high';
   localStorage.setItem('bussim.settings.v1',JSON.stringify({quality:q,rev:11,viewScale:.75,resolution:1,shadows:high,shadowQuality:high?'auto':'off',reflections:high?'auto':'static',clouds:true,timeOfDay:12+7/60,timeMode:'fixed',trafficDensity:1,passengerRate:1,maxBuses:36,showFps:true,weather:'clear',driverSeed:365102,volMaster:0,voiceAnnounce:false}));
   let x=0x1445ae2;Math.random=()=>((x=Math.imul(1664525,x)+1013904223>>>0)/4294967296);
 },q);
 await p.goto(pathToFileURL(resolve(html))+'?debug');await p.waitForFunction(()=>window.__bussim?.city);
 console.log(await p.evaluate(async()=>{
   const B=__bussim;B.garage.stop();B.ui.closeMenu();
   await B.startExplore(null,{stopId:14});
   const g=B.explore,r=g.renderer,w=g.world; r.setAnimationLoop(null);
   r.info.autoReset=false;w.freezeStream=true;
   Object.assign(window,{B,g,r,w});
   return [document.title,r.domElement.width,r.domElement.height];
 }));
 // Optional control pass. Keep the entire streamed city and the lights,
 // exclude moving traffic and avatars that depend on the first animation tick.
 if(scope==='world')await p.evaluate(()=>{
   if(w.root.parent!==g.scene)throw Error('world not attached');
   for(const child of g.scene.children) if(child!==w.root&&!child.isLight)child.visible=false;
 });
 const snaps=[['street','s',-2496,-758,-2492,-646],['shop','s',-2504,-734,-2522,-715],['homes','s',-2506,-700,-2521,-675],
 ['hsr','h',50,70,6,-4,7],['hsrDoor','h',22,12,22,-10,3.8],
 ['t1','a',20,38,0,-7,6],['t1Door','a',17,12,17,-12,3.7]];
 if(scope==='full')snaps.push(['railIn','h',22,-2,8,-16,3.1],['railHall','h',-18,-6,1,-13,2.4],['railBack','h',9,-15,21,0,3],
 ['railNight','h',-24,-4,0,-14,3,21],['railRain','h',-22,-4,5,-14,3,9,'rain'],['railThreshold','h',22,1,22,-12,3],
 ['airIn','a',17,-2,6,-16,2.4],['airDesk','a',-18,-4,-16,-16,3],['airLobby','a',-20,-6,3,-10,2.4],
 ['airNight','a',19,-5,-4,-12,3,21],['airExit','a',7,-16,16,0,2.4],['airThreshold','a',17,1,17,-13,3],['streetNight','s',-2500,-737,-2522,-690,1.9,21]);
 const data={};
 for(const s of snaps){
 const res=await p.evaluate(([id,hub,x,z,tx,tz,ty=1.7,tod=12+7/60,weather='clear'])=>{
   const cam=g.camera,T=B.THREE,gl=r.getContext(),v=new Uint8Array(4);
   const pt=(a,b,y)=>hub==='s'?new T.Vector3(a,y,b):hub==='h'?new T.Vector3(625+a,y,-4935+b):
    new T.Vector3(9050-Math.cos(.6)*a-Math.sin(.6)*(35+b),y,8040+Math.sin(.6)*a-Math.cos(.6)*(35+b));
   const pos=pt(x,z,0);
   if(window.loc!==hub){w.prime(pos,g.gfx.near,true);window.loc=hub}
   g.player.x=pos.x;g.player.z=pos.z;g.player.y=0;g.avatar.visible=false;
   w.setCameraTarget(pos);w.walking=true;
   for(let i=0;i<44;i++)w.update(1/30,{timeOfDay:tod,weather,signals:g.signals});
   cam.position.copy(pt(x,z,1.7));cam.lookAt(pt(tx,tz,ty));cam.fov=62;cam.updateProjectionMatrix();cam.updateMatrixWorld(true);
   const frames=[],stats={};
   const render=r.renderBufferDirect;
   r.renderBufferDirect=function(camera,sc,geo,mat,obj,group){
      const n=r.info.render.triangles;
      render.apply(this,arguments);
      if(obj.name?.startsWith('lj-'))stats[obj.name]=r.info.render.triangles-n;
   };
   for(let i=0;i<3;i++){
     r.info.reset();r.render(g.scene,cam);gl.readPixels(4,5,1,1,gl.RGBA,gl.UNSIGNED_BYTE,v);
     if(gl.getError()||gl.isContextLost())throw Error(id+' WebGL');
     frames.push([r.info.render.calls,r.info.render.triangles]);
   }
   r.renderBufferDirect=render;
   return {frames,stats,png:r.domElement.toDataURL(),active:w.streetFronts?.count,inside:w.halls?.inside};
 },s);
 fs.writeFileSync(out+'/'+s[0]+'.png',Buffer.from(res.png.split(',')[1],'base64'));delete res.png;
 console.log(s[0],JSON.stringify(res));data[s[0]]=res;
 fs.writeFileSync(out+'/frames.json',JSON.stringify({data,errors},null,2));
 }
 if(errors.length)process.exitCode=1;
}finally{await browser.close()}
