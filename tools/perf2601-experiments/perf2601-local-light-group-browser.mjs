// G8 isolated A/B. Real UI inputs, same native mobile settings/seed/steps.
// No lights intentionally hidden, no strength/quality changes. Reports raw
// timings and program counts; the image/state acceptance script runs afterward.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
const [before,after,out,scenario='day',framesArg='5',order='ABBA',quality='low',reflection='auto']=process.argv.slice(2);
const frames=Number(framesArg),night=scenario!=='day';
if(!['day','night','rain'].includes(scenario)||!Number.isSafeInteger(frames)||frames<2||
   !['low','high'].includes(quality)||!['auto','static'].includes(reflection)||!/^[AB]+$/.test(order))throw Error('scenario day|night|rain, frames>=2, order ABBA|AB, quality low|high, reflection auto|static');
fs.mkdirSync(out,{recursive:true});
const inputs={A:before,B:after};
const settings={quality,rev:11,resolution:1,viewScale:.75,shadows:true,shadowQuality:'auto',clouds:true,reflections:reflection,maxBuses:36,trafficDensity:1,passengerRate:1,timeOfDay:night?21+12/60:12+7/60,timeMode:'fixed',weather:scenario==='rain'?'rain':'clear',volMaster:0,voiceAnnounce:false,showFps:true,dynamicResolution:false};
const phaseList=night?[
 ['power-off',[]],['auto-lights',['cabPower']],['manual-on',['lights']],['manual-off',['lights']],['other-view',['camera']],['auto-again',['lights']],['high-beam',['highBeam']]
]:[
 ['auto-off',[]],['lights-on',['lights']],['high-beam',['highBeam']],['lights-off',['lights']],['reverse',['gearToggle']],['drive',['gearToggle']],['other-view',['camera']],['auto-off-new-view',['lights']],['lights-on-new-view',['lights']]
];
const sha=buf=>createHash('sha256').update(buf).digest('hex');
const report={created:new Date().toISOString(),settings,phaseList,frames,scenario,order,method:'Offline Chromium SwiftShader, 2 fixed production simulation ticks per frame, real user light/camera inputs; synchronous readPixels plus actual GPU timer queries, not Mate60 FPS.',runs:[]};
function save(){fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2))}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
const cdp=await browser.newBrowserCDPSession();
const getCpu=async()=>{try{return(await cdp.send('SystemInfo.getProcessInfo')).processInfo}catch{return[]}};
const deltaCpu=(a,b)=>{const d={};for(const p of b){const q=a.find(x=>x.id===p.id);if(q)d[p.type]=(d[p.type]||0)+Math.max(0,p.cpuTime-q.cpuTime)}return d};
try{
 for(const [round,id] of [...order].entries()){
  const ctx=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:2,isMobile:true,hasTouch:true,offline:true});
  try{
   const p=await ctx.newPage(),errors=[],external=[];
   p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});p.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())});
   await p.addInitScript(settings=>{localStorage.setItem('bussim.settings.v1',JSON.stringify(settings));window.seed=()=>{let n=0x1445ae2;Math.random=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296)};seed()},settings);
   const start=Date.now();await p.goto(pathToFileURL(path.resolve(inputs[id])).href+'?debug',{timeout:240000});
   await p.waitForFunction(()=>!!window.__bussim?.city,null,{timeout:240000});
   const bootWall=Date.now()-start;
   const prep=await p.evaluate(async night=>{
    const B=__bussim;B.garage.stop();B.ui.closeMenu();seed();
    const t=performance.now();
    await B.start({lineId:0,busType:'e12',rev:false,difficulty:night?'normal':'easy'});
    const g=B.game,r=g.renderer,gl=r.getContext(),pos=g.phys;
    r.setAnimationLoop(null);g.clock.getDelta=()=>1/30;
    const enterMs=performance.now()-t;
    g.world.prime(new B.THREE.Vector3(pos.x,pos.y||0,pos.z),g.gfx.near,true);
    const lights=()=>[g.mesh.userData.interiorLight,g.mesh.userData.headLight,g.revLight].map(l=>({intensity:l.intensity,visible:l.visible,type:l.type,color:[l.color.r,l.color.g,l.color.b]}));
    const state=()=>({time:g.simT,tod:g.tod,lightMode:g.input.state.lightMode,lights:lights(),gear:g.input.state.gear,camera:g.rig.mode,pose:[...g.camera.matrixWorld.elements,...g.camera.projectionMatrix.elements],programs:r.info.programs.length,geometry:r.info.memory.geometries,textures:r.info.memory.textures,heap:performance.memory?.usedJSHeapSize,power:g.driverPower.phase,traffic:[g.traffic.cars.length,g.traffic.buses.length,g.traffic.bikes.length,g.traffic.peds.length],mirror:g.mirrorT,sky:[g.world.sky.u.uDetail.value,g.world.sky.u.uTime.value],actorTrace:[...['cars','buses','bikes','peds'].map(k=>g.traffic[k].map((o,i)=>[o.id??i,o.x,o.y,o.z,o.h,o.speed??o.v,o.s,o.state,o.stopIdx,o.doorT])),g.metroOps.trains.map(t=>[t.id,t.lineId,t.dir,t.d,t.v,t.state,t.stopIdx,t.stationId,t.load,t.doorState?.kLeft,t.doorState?.kRight])],geometryTrace:[...g.world.chunks.keys(),g.world._cjob?.k??null,[...g.metroView.segs.keys()],[...g.metroView.stations.keys()],[...g.metroView.views.keys()]]});
    // Post-draw inspection is not part of measured time. It only checks
    // already compiled props, never changes lights/material/geometry state.
    function auditUniforms(){
     const seen=new Set(),out={materials:0,withFlag:0,zero:0,one:0,wrong:0,freshBound:0,missing:0};
     g.scene.traverse(o=>{
      for(const m of Array.isArray(o.material)?o.material:[o.material]){
       if(!m||seen.has(m)||!r.properties.has(m))continue;seen.add(m);
       const u=r.properties.get(m).uniforms;if(!u)continue;out.materials++;
       const flag=u.uAllLocalLightsActive;if(!flag)continue;out.withFlag++;
       const arrays=[u.pointLights,u.spotLights];
       const known=arrays.every(a=>Array.isArray(a?.value)),fresh=known&&arrays.every(a=>a.needsUpdate===true);
       if(!known)out.missing++;if(fresh)out.freshBound++;
       const exactZero=known&&arrays.every(a=>a.value.every(l=>l?.color?.r===0&&l?.color?.g===0&&l?.color?.b===0));
       if(flag.value===0){out.zero++;if(!fresh||!exactZero)out.wrong++;}
       else if(flag.value===1)out.one++;else out.wrong++;
      }
     });return out;
    }
    r.info.autoReset=false;const px=new Uint8Array(4),timer=gl.getExtension('EXT_disjoint_timer_query_webgl2'),pending=[],results=[];
    let ordinal=0;
    window.takeGpuTimes=()=>{
      if(timer){const disjoint=gl.getParameter(timer.GPU_DISJOINT_EXT);for(const x of pending)if(disjoint)x.invalid=true;
      while(pending.length&&gl.getQueryParameter(pending[0].query,gl.QUERY_RESULT_AVAILABLE)){
       const x=pending.shift(),ns=gl.getQueryParameter(x.query,gl.QUERY_RESULT);gl.deleteQuery(x.query);
       results.push({ordinal:x.ordinal,ms:(!x.invalid&&ns>0)?ns/1e6:null,invalid:!!x.invalid});
      }}
      return {available:!!timer,pending:pending.length,results:[...results]};
    };
    window.phase=(actions,frames)=>{
     for(const a of actions)g.input.trigger(a);
     const samples=[];
     for(let i=0;i<frames;i++){
      r.info.reset();const query=timer?gl.createQuery():null;if(query)gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
      const t0=performance.now();g.frame();const t1=performance.now();
      const ord=ordinal++;if(query){gl.endQuery(timer.TIME_ELAPSED_EXT);pending.push({ordinal:ord,query,invalid:false});}
      gl.readPixels(10,10,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);const t2=performance.now();
      if(g.paused||g.ended||gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('Invalid/paused frame');
      samples.push({ordinal:ord,submitMs:t1-t0,syncedMs:t2-t0,calls:r.info.render.calls,tri:r.info.render.triangles,state:state()});
     }
     return{samples,uniforms:auditUniforms(),image:r.domElement.toDataURL().split(',')[1]};
    };
    return{boot:B.bootT,enterMs,afterWarm:state(),gfx:g.gfx,renderSize:[gl.drawingBufferWidth,gl.drawingBufferHeight],mainSamples:gl.getParameter(gl.SAMPLES),antialias:gl.getContextAttributes().antialias};
   },night);
   function compact(s){
    s.actorSHA=sha(JSON.stringify(s.actorTrace));s.geometrySHA=sha(JSON.stringify(s.geometryTrace));delete s.actorTrace;delete s.geometryTrace;
   } compact(prep.afterWarm);
   console.log(id,round,'ready',{bootWall,enterMs:prep.enterMs,programs:prep.afterWarm.programs});
   const initial=await p.evaluate(()=>phase([],6));for(const s of initial.samples)compact(s.state);
   const run={id,round:round+1,htmlSHA:sha(fs.readFileSync(inputs[id])),bootWall,prep,initial:initial.samples,initialUniforms:initial.uniforms,phases:[]};report.runs.push(run);save();
   if(id==='A'&&initial.uniforms.withFlag)throw Error('Baseline unexpectedly has G8 flag');if(id==='B'&&!initial.uniforms.withFlag)throw Error('G8 shader uniform is not installed');
   for(const [name,actions] of phaseList){
    const a=await getCpu(),q=await p.evaluate(({actions,frames})=>phase(actions,frames),{actions,frames}),cpuSec=deltaCpu(a,await getCpu());
    const file=round+'-'+id+'-'+name+'.png',img=Buffer.from(q.image,'base64');fs.writeFileSync(path.join(out,file),img);
    const last=q.samples.at(-1).state,active=last.lights.some(l=>l.intensity!==0),shouldActive=night?['auto-lights','manual-on','auto-again','high-beam'].includes(name):['lights-on','high-beam','reverse','lights-on-new-view'].includes(name);
    if(active!==shouldActive)throw Error(name+': actual UI light state mismatch '+JSON.stringify(last.lights));
    if(!last.lights.every(l=>l.visible))throw Error('Actual lights unexpectedly hidden');
    if(name==='reverse'&&last.gear!=='R'||name==='drive'&&last.gear!=='D')throw Error('Gear switch failed');
    if(name==='other-view'&&run.phases.at(-1)?.samples.at(-1).state.camera===last.camera)throw Error('Camera switch failed');
    if(q.uniforms.wrong)throw Error('Shader uniform fail-open invariant broken');
    for(const s of q.samples)compact(s.state);
    run.phases.push({name,actions,samples:q.samples,cpuSec,image:file,imageSHA:sha(img),uniforms:q.uniforms});
    console.log(id,round,name,'first',q.samples[0].syncedMs,'last',q.samples.at(-1).syncedMs,'lights',last.lights.map(l=>l.intensity),'gear',last.gear,'cam',last.camera,'prog',last.programs,'flags',q.uniforms,'GPU CPU',cpuSec.GPU);
    save();
   }
   let gpu;for(let i=0;i<100;i++){gpu=await p.evaluate(()=>takeGpuTimes());if(!gpu.pending)break;await new Promise(r=>setTimeout(r,10));}
   run.gpuTimes=gpu;run.errors=errors;run.external=external;save();
   if(errors.length||external.length)throw Error(JSON.stringify({errors,external}));
   if(gpu?.available&&gpu.pending)throw Error('GPU timer samples pending');
  }finally{await ctx.close()}
 }
}finally{await browser.close()}
