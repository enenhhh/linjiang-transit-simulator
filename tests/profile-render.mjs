// node tests/profile-render.mjs path.html output-directory medium|high [frames]
// Same 4路 driver scene and camera, added 8 stopped AI buses, full render submission.
// An isolated graphics test. No motion during measurement, includes all main-view shadow passes.
import {chromium} from 'playwright';
import fs from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [html,out,q='medium',count=6]=process.argv.slice(2);
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try {
 const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,offline:true,deviceScaleFactor:2});
 p.setDefaultTimeout(240000);let errors=[];
 p.on('pageerror',e=>{console.error(e);errors.push(e.message)});p.on('console',m=>{if(m.type()==='error'){console.log(m.text().slice(0,500));errors.push(m.text().slice(0,500))}});
 await p.addInitScript(q=>{
  const high=q==='high';
  localStorage.setItem('bussim.settings.v1',JSON.stringify({quality:q,rev:11,viewScale:.75,resolution:1,shadows:high,shadowQuality:high?'auto':'off',reflections:high?'auto':'static',clouds:true,timeOfDay:12+7/60,timeMode:'fixed',trafficDensity:1,passengerRate:1,maxBuses:36,showFps:true,weather:'clear',driverSeed:365102,volMaster:0,voiceAnnounce:false}));
  window.seed=()=>{let x=0x1445ae2;Math.random=()=>((x=Math.imul(1664525,x)+1013904223>>>0)/4294967296)};seed()
 },q);
 await p.goto(pathToFileURL(resolve(html))+'?debug');await p.waitForFunction(()=>window.__bussim?.city);
 const info=await p.evaluate(async()=>{
  const B=__bussim;B.garage.stop();B.ui.closeMenu();seed();
  const line=B.city.lines.find(x=>x.name==='4路');
  await B.start({lineId:line.id,busType:'e12',rev:false,difficulty:'normal'});
  const g=B.game,r=g.renderer,gl=r.getContext(),P=g.phys,T=g.traffic;
  r.setAnimationLoop(null);g.clock.getDelta=()=>1/30;
  g.stopIdx=g.seqNames.indexOf('游乐园南');
  const s=g.geo.stopAt[g.stopIdx].s-977,m=g.pointAt(s);
  P.reset(m.x,m.z,m.h,m.y,m.pitch);g.routeIdx=g.idxAt(s);g.routeS=s;g.bus.nextStopId=g.nextStopId();
  g.world.prime(new B.THREE.Vector3(P.x,P.y||0,P.z),g.gfx.near,true);
  g.frame();
  const test=[],f=Math.sin(P.h),c=Math.cos(P.h);
  for(const [i,[z,x]] of [[13,0],[12,3.6],[14,-3.6],[21,7.2],[26,0],[29,3.6],[32,-3.6],[40,0]].entries()){
   const b=T._addBus(line,false,s,0,i%2?'b12':'e12','normal');
   Object.assign(b,{x:P.x+z*f+x*c,z:P.z+z*c-x*f,y:P.y,h:P.h+(x>0?Math.PI:0),v:0,pitch:0});
   b.passengers=Array.from({length:32},(_,id)=>({id}));test.push(b);
  }
  window.objStats=[];window.B=B;window.test=test;
  const prep=[];for(let i=0;i<20;i++){
    // Advance only the asset scheduling clock. No bus movement, no sim steps.
    T.time+=.2;const st=performance.now();T._render(P,false,{});prep.push(performance.now()-st);
  }
  if(test.some(b=>!b.mesh||b.mesh.userData.shell))throw Error('asset warmup incomplete');
  const v=new Uint8Array(4);r.info.autoReset=false;
  let groups=null;
  const render=r.renderBufferDirect;
  r.renderBufferDirect=function(cam,scene,geo,mat,obj,group){
   if(!groups)return render.apply(this,arguments);
   let p=obj;while(p.parent&&p.parent!==g.scene)p=p.parent;
   const kind=cam.isOrthographicCamera?'shadow':p===g.mesh?'self':p===g.world.root?'world':test.some(b=>b.mesh===p)?'buses':'other';
   const a=groups[kind]??={calls:0,tri:0};const n=r.info.render.triangles,j=r.info.render.calls;
   render.apply(this,arguments);
   const wkey=Object.keys(g.world).find(k=>g.world[k]===mat)||'';
   const parentChain=[];for(let m=obj;m&&m!==g.scene;m=m.parent)parentChain.unshift(m.name||m.type);
   const tr=r.info.render.triangles-n;
   window.objStats.push({kind,tag:parentChain.slice(0,5).join('/'),mat:mat.type.replace('Mesh','').replace('Material',''),key:wkey,mi:mat.id,hex:mat.color?.getHexString(),rough:mat.roughness,metal:mat.metalness,transparent:mat.transparent,geo:geo.id,inst:obj.isInstancedMesh,tri:tr,mapped:!!mat.map,side:mat.side,casts:obj.castShadow,receive:obj.receiveShadow,dist:geo.boundingSphere?.radius});
   a.calls+=r.info.render.calls-j;a.tri+=r.info.render.triangles-n;
  };
  window.go=(snap)=>{
   groups=snap?{}:null;
   r.info.reset();const t=performance.now();
   g.world.updateMobileShadows?.(1/30);
   r.render(g.scene,g.camera);
   const u=performance.now();
   gl.readPixels(15,15,1,1,gl.RGBA,gl.UNSIGNED_BYTE,v);
   const end=performance.now();
   if(gl.isContextLost()||gl.getError())throw Error('WebGL error');
   return {calls:r.info.render.calls,tri:r.info.render.triangles,groups,submit:u-t,sync:end-t,image:snap?r.domElement.toDataURL():null};
  };
  return {gfx:g.gfx,msaa:gl.getContextAttributes().antialias,size:[gl.drawingBufferWidth,gl.drawingBufferHeight],prep,buses:test.map(b=>[b.typeKey,b.mesh?.name,b.mesh?.userData.interior?.visible])};
 });
 console.log(info);
 const frames=[];
 for(const state of ['open','dense']){
   const v=await p.evaluate(state=>{
    const g=B.game,r=B.renderer;test.forEach(b=>b.mesh.visible=state==='dense');
    window.objStats=[];const data=go(true);delete data.image;
    return {data,buf:objStats,programs:r.info.programs.length}
   },state)
   fs.writeFileSync(out+'/'+state+'.json',JSON.stringify(v));
 }
 const mirror=await p.evaluate(()=>{
    const g=B.game,r=B.renderer;window.objStats=[];r.info.reset();g.mirrorT=0;g.updateMirror(.04);
    return {buf:objStats,stats:r.info.render}
 })
 fs.writeFileSync(out+'/mirror.json',JSON.stringify(mirror));
 for(let i=-2;i<+count;i++){
  const v=await p.evaluate(snap=>go(snap),i===-1);
  if(v.image){fs.writeFileSync(out+'/scene.png',Buffer.from(v.image.split(',')[1],'base64'));delete v.image;info.breakdown=v.groups}
  if(i>=0)frames.push(v);console.log(i,v);
 }
 fs.writeFileSync(out+'/load.json',JSON.stringify({info,frames,errors},null,2));
 if(errors.length)process.exitCode=1;
}finally{await browser.close()}
