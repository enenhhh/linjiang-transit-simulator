// Gate-only comparison: candidate-g1 vs candidate-g2, actual game input
// actions, native frame screenshots, fixed seeds and simulated timesteps.
// Includes startup warm-up cost and first frame after local-light changes.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
const [before,after,out,scenario='day',framesArg='5',order='ABBA',quality='low']=process.argv.slice(2);
const frames=Number(framesArg),night=scenario!=='day',releaseGlow=process.argv.includes('--release-glow');
if(!['day','night','rain'].includes(scenario)||!Number.isSafeInteger(frames)||frames<2)throw Error('scenario day|night|rain, frames>=2');
fs.mkdirSync(out,{recursive:true});
const inputs={A:before,B:after};
const high=quality==='high';
const settings={quality,rev:11,resolution:1,viewScale:.75,shadows:releaseGlow||high,shadowQuality:releaseGlow||high?'auto':'off',clouds:true,reflections:releaseGlow||high?'auto':'static',maxBuses:36,trafficDensity:1,passengerRate:1,timeOfDay:night?21+12/60:12+7/60,timeMode:'fixed',weather:scenario==='rain'?'rain':'clear',volMaster:0,voiceAnnounce:false,showFps:true};
const phaseList=night?[
 ['power-off',[]],['auto-lights',['cabPower']],['manual-on',['lights']],['manual-off',['lights']],['other-view',['camera']],['auto-again',['lights']],['high-beam',['highBeam']]
]:[
 ['auto-off',[]],['lights-on',['lights']],['high-beam',['highBeam']],['lights-off',['lights']],['reverse',['gearToggle']],['drive',['gearToggle']],['other-view',['camera']],['auto-off-new-view',['lights']],['lights-on-new-view',['lights']]
];
const sha=buf=>createHash('sha256').update(buf).digest('hex');
const report={test:releaseGlow?'integrated-release-additive-visibility':'isolated-gate-only',created:new Date().toISOString(),settings,phaseList,method:'Offline Chromium, SwiftShader, 2 fixed simulation ticks per frame + synchronous GPU completion; not Mate60 FPS. Light strengths changed only via production UI actions.',runs:[]};
function save(){fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2))}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
let cdp;try{cdp=await browser.newBrowserCDPSession()}catch{}
const getCpu=async()=>{try{return (await cdp.send('SystemInfo.getProcessInfo')).processInfo}catch{return[]}};
const deltaCpu=(a,b)=>{const d={};for(const p of b){const q=a.find(x=>x.id===p.id);if(q)d[p.type]=(d[p.type]||0)+Math.max(0,p.cpuTime-q.cpuTime)}return d};
try{
  for(const [round,id] of [...order].entries()){
    if(!inputs[id])throw Error('Invalid order '+id);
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
        const enterMs=performance.now()-t,gate=g.world._zeroLightGate;
        g.world.prime(new B.THREE.Vector3(pos.x,pos.y||0,pos.z),g.gfx.near,true);
        const lights=()=>[g.mesh.userData.interiorLight,g.mesh.userData.headLight,g.revLight].map(l=>({intensity:l.intensity,visible:l.visible,type:l.type}));
        const state=()=>({time:g.simT,tod:g.tod,lightMode:g.input.state.lightMode,lights:lights(),gear:g.input.state.gear,camera:g.rig.mode,pose:[...g.camera.matrixWorld.elements,...g.camera.projectionMatrix.elements],programs:r.info.programs.length,geometry:r.info.memory.geometries,textures:r.info.memory.textures,heap:performance.memory?.usedJSHeapSize,power:g.driverPower.phase,traffic:[g.traffic.cars.length,g.traffic.buses.length,g.traffic.bikes.length,g.traffic.peds.length],gate:gate?{...gate.stats}:null});
        r.info.autoReset=false;
        const px=new Uint8Array(4);
        window.phase=(actions,frames)=>{
          for(const action of actions)g.input.trigger(action);
          const samples=[];
          for(let i=0;i<frames;i++){
            r.info.reset();const t0=performance.now();g.frame();const t1=performance.now();gl.readPixels(10,10,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);const t2=performance.now();
            if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('WebGL context/error');
            samples.push({submitMs:t1-t0,syncedMs:t2-t0,calls:r.info.render.calls,tri:r.info.render.triangles,state:state()});
          }
          return {samples,image:r.domElement.toDataURL().split(',')[1]};
        };
        return {boot:B.bootT,enterMs,afterWarm:state(),gfx:g.gfx,renderSize:[gl.drawingBufferWidth,gl.drawingBufferHeight]};
      },night);
      console.log(id,round,'ready',{bootWall,enterMs:prep.enterMs,gate:prep.afterWarm.gate,programs:prep.afterWarm.programs});
      if(!releaseGlow&&id==='B'&&!prep.afterWarm.gate)throw Error('Zero-light candidate did not warm/activate');
      const initial=await p.evaluate(()=>phase([],6)); // actual warmup, no extra actions
      const run={id,round:round+1,htmlSHA:sha(fs.readFileSync(inputs[id])),bootWall,prep,initial:initial.samples,phases:[]};
      report.runs.push(run);save();
      for(const [name,actions] of phaseList){
        const a=await getCpu(),q=await p.evaluate(({actions,frames})=>phase(actions,frames),{actions,frames}),cpuSec=deltaCpu(a,await getCpu());
        const file=round+'-'+id+'-'+name+'.png',img=Buffer.from(q.image,'base64');fs.writeFileSync(path.join(out,file),img);
        const last=q.samples.at(-1).state;
        const active=last.lights.some(l=>l.intensity!==0);
        const shouldActive=night?['auto-lights','manual-on','auto-again','high-beam'].includes(name):['lights-on','high-beam','reverse','lights-on-new-view'].includes(name);
        if(active!==shouldActive)throw Error(name+': real UI action did not reach expected local-light state '+JSON.stringify(last));
        if(!last.lights.every(l=>l.visible))throw Error('Local light visibility was not restored after drawing');
        if(name==='reverse'&&last.gear!=='R'||name==='drive'&&last.gear!=='D')throw Error(name+': gear switch failed');
        if(name==='other-view'&&run.phases.at(-1)?.samples.at(-1).state.camera===last.camera)throw Error('Camera switch failed');
        if(id==='B'&&last.gate){
          const prior=run.phases.at(-1)?.samples.at(-1).state.gate||prep.afterWarm.gate;
          if(active&&last.gate.fullPasses<=prior.fullPasses)throw Error('Nonzero local light did not receive full rendering');
          if(!active&&last.gate.zeroPasses<=prior.zeroPasses)throw Error('Zero-light pass was not used');
        }
        run.phases.push({name,actions,samples:q.samples,cpuSec,image:file,imageSHA:sha(img)});
        console.log(id,round,name,'first',q.samples[0].syncedMs,'last',q.samples.at(-1).syncedMs,'lights',last.lights.map(l=>l.intensity),'gear',last.gear,'cam',last.camera,'prog',last.programs,'gate',last.gate,'GPU CPU',cpuSec.GPU);
        save();
      }
      run.errors=errors;run.external=external;save();
      if(errors.length||external.length)throw Error(JSON.stringify({errors,external}));
    }finally{await ctx.close()}
  }
}finally{await browser.close()}
