// Isolated static PMREM refresh cost + invalidation, actual game's Sky.
// G1 vs G3, same fixed world and visible camera. Not a sustained FPS test.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
const [before,after,out]=process.argv.slice(2);fs.mkdirSync(out,{recursive:true});
const settings={quality:'low',rev:11,resolution:1,viewScale:.75,shadows:false,shadowQuality:'off',clouds:true,reflections:'static',maxBuses:36,trafficDensity:1,passengerRate:1,timeOfDay:12+7/60,timeMode:'fixed',weather:'clear',volMaster:0,voiceAnnounce:false};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
const report={method:'Actual local game Sky updateEnv; gl.finish sync on the environment work separately from main scene rendering; fixed simulation/camera and sky uniform sequence; not sustained FPS.',runs:[]};
const save=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)),sha=b=>createHash('sha256').update(b).digest('hex');
try{
 for(const [id,html] of [['before',before],['after',after]]){
  const ctx=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:2,isMobile:true,hasTouch:true,offline:true});
  try{
   const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
   await p.addInitScript(settings=>{localStorage.setItem('bussim.settings.v1',JSON.stringify(settings));window.seed=()=>{let n=0x1445ae2;Math.random=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296)};seed()},settings);
   await p.goto(pathToFileURL(path.resolve(html)).href+'?debug',{timeout:240000});await p.waitForFunction(()=>!!window.__bussim?.city,null,{timeout:240000});
   const init=await p.evaluate(async()=>{
    const B=__bussim;B.garage.stop();B.ui.closeMenu();seed();await B.start({lineId:0,busType:'e12',rev:false,difficulty:'normal'});
    const g=B.game,r=g.renderer,gl=r.getContext(),sky=g.world.sky;const t=g.phys;
    r.setAnimationLoop(null);g.clock.getDelta=()=>1/30;g.world.prime(new B.THREE.Vector3(t.x,t.y||0,t.z),g.gfx.near,true);
    r.info.autoReset=false;window.__envtest={g,r,gl,sky};
    return {size:g.gfx.envSize,every:g.gfx.envEvery,quality:g.quality,detail:sky.u.uDetail.value,view:[gl.drawingBufferWidth,gl.drawingBufferHeight]};
   });
   for(let i=0;i<6;i++)await p.evaluate(()=>{const {g,gl}=__envtest;g.frame();gl.finish()});
   const run={id,init,phases:[],errors};report.runs.push(run);save();
   const phases=['original','same-static','same-static-again','forced-key','cloud-first','cloud-moved','sun-changed','night-stars','reflection-off','reflection-on'];
   for(const phase of phases){
    const q=await p.evaluate(phase=>{
     const {g,r,gl,sky}=__envtest,s=g.scene,t=g.gfx;
     let dt=122,every=t.envEvery,size=t.envSize,key=sky._envKey;
     // Deliberately controlled uniform input changes for invalidation only,
     // never a gameplay performance alteration.
     if(phase==='same-static'||phase==='same-static-again')sky.u.uTime.value+=122;
     if(phase==='forced-key')key=key+'|explicit-refresh';
     if(phase==='cloud-first'){sky.u.uDetail.value=1;sky.u.uTime.value+=122}
     if(phase==='cloud-moved')sky.u.uTime.value+=122;
     if(phase==='sun-changed')sky.u.uSunDir.value.set(.2,.8,-.5).normalize();
     if(phase==='night-stars'){sky.u.uNight.value=.7;sky.u.uCloud.value=.3;sky.u.uTime.value+=122}
     if(phase==='reflection-off'){every=0;size=0;key='off'}
     if(phase==='reflection-on'){key='on'}
     const rt=sky.envRT;r.info.reset();
     const a=performance.now(),refresh=phase==='original'?false:sky.updateEnv(r,s,dt,every,size,key);
     const b=performance.now();gl.finish();const c=performance.now();
     const changes={refresh,submit:b-a,sync:c-a,draws:r.info.render.calls,triangles:r.info.render.triangles,rtSame:rt===sky.envRT,enabled:!!s.environment,cacheHits:sky._envCacheHits||0};
     r.info.reset();r.render(s,g.camera);const pixel=new Uint8Array(4);gl.readPixels(10,10,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
     if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('GL error');
     return {...changes,programs:r.info.programs.length,memory:r.info.memory,image:r.domElement.toDataURL().split(',')[1],sim:g.simT,pose:[...g.camera.matrixWorld.elements,...g.camera.projectionMatrix.elements]};
    },phase);
    const file=id+'-'+phase+'.png',img=Buffer.from(q.image,'base64');fs.writeFileSync(path.join(out,file),img);delete q.image;
    run.phases.push({phase,file,sha:sha(img),...q});console.log(id,phase,'refresh',q.refresh,'sync',q.sync,'draws',q.draws,'hits',q.cacheHits);save();
   }
   if(errors.length)throw Error(JSON.stringify(errors));
  }finally{await ctx.close()}
 }
}finally{await browser.close()}
