// No GL context or wall-clock waits. Simulate delivered rAF timestamps and driver completion.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {pacedLoop} from '../src/frame_pacing.js';
import {SimTickClock,SIM_DT} from '../src/sim_tick_clock.js';
import {scaleStep,autoQualityStep} from '../src/gfx.js';
import {createFrameSampler,sampleText,reduceIntervals} from '../src/local_frame_sample.js';
import {localPhaseProbe} from '../src/local_phase_probe.js';
import {warmRoadPrograms} from '../src/render_warmup.js';

const results=[];
for(const hz of [60,90,120,144]) for(const limit of [0,30,40,60]){
  let previous=0,now=0,frames=0;const sim=new SimTickClock(), delta=[];
  const host={settings:{fpsLimit:limit},renderer:{},frame(){
    if(frames++)delta.push(now-previous);
    sim.advance((now-previous)/1000,dt=>assert.equal(dt,SIM_DT));previous=now;
  }};
  const loop=pacedLoop(host);
  for(let i=0;i<=hz*3;i++){now=i*1000/hz;loop(now);}
  assert.equal(frames-1,(limit||hz)*3,`${hz}/${limit}`);
  assert.equal(host._presentedFrames,frames);assert.equal(sim.ticks,180);
  if(!limit||hz%limit===0)assert(Math.max(...delta)-Math.min(...delta)<1e-8);
  results.push([hz,limit,(frames-1)/3]);
}
{
  const host={settings:{fpsLimit:30},renderer:{xr:{}},frame(){}};const loop=pacedLoop(host);
  for(const ms of [0,1,16,350,351,359,365])loop(ms);assert.equal(host._presentedFrames,2);
  host.paused=true;loop(366);host.paused=false;loop(367);assert.equal(host._presentedFrames,4);
  host.settings.fpsLimit=60;loop(368);loop(369);assert.equal(host._presentedFrames,5);
  host.renderer.xr.isPresenting=true;loop(370);loop(371);assert.equal(host._presentedFrames,7);
  host.renderer.xr.isPresenting=false;loop(372);loop(0);assert.equal(host._presentedFrames,9);
  host._exited=true;loop(100);assert.equal(host._presentedFrames,9);
}
{
  const g={settings:{fpsLimit:30,quality:'medium',dynamicResolution:true},quality:'medium',_nativeRatio:1,
    renderer:{setPixelRatio(){assert.fail('cap lowered resolution');}},applyRenderSettings(){assert.fail('cap lowered quality');}};
  for(let i=0;i<30;i++)scaleStep(g,29.75);
  g.settings.quality='auto';for(let i=0;i<30;i++)autoQualityStep(g,29.75,.5);
}
{
  assert.equal(reduceIntervals([...Array(198).fill(16),40,160]).low1,10);
  const storage={setItem(k,v){this.data=v;}},doc={addEventListener(){},removeEventListener(){}};
  let cb,now=0,previous=0;
  const g={settings:{fpsLimit:30},renderer:{domElement:{width:800,height:400},render(){}},simClock:new SimTickClock(),simT:0,
    frame(){this.simClock.advance((now-previous)/1000,dt=>{this.simT+=dt;});previous=now;this.renderer.render();}};
  const original=g.frame,loop=pacedLoop(g);
  const sample=createFrameSampler({activeHost:()=>g,version:'test',seconds:.99,doc,storage,raf:f=>{cb=f;return 1;},cancel(){}});
  sample.arm();
  for(let i=0;sample.armed&&i<150;i++){now=i*1000/120;loop(now);cb(now);}
  const s=sample.latest;assert(s);assert.equal(s.frame.observedRafHz,120);assert.equal(s.frame.observedFps,30);
  assert.equal(s.frame.intervals,30);assert.equal(s.ticks,60);assert.equal(s.simSeconds,1);
  assert.equal(s.phases.stages.frame.n,30);assert.equal(s.phases.renderPasses['主画布'],30);assert.equal(g.frame,original);
  assert.match(sampleText(s),/rAF 120 Hz.*实际出画 30 FPS/);
  sample.arm();for(const t of [2000,2100,2600,3100]){now=t;loop(t);cb(t);}
  assert(!Object.hasOwn(sample.latest,'droppedSeconds'));
  assert.equal(sample.latest.frame.over100ms,2);assert.equal(JSON.parse(storage.data).incidents.severe,2);
}
{
  let t=0,rt;const mirror={width:256,height:64},aux={width:32,height:32};
  const info={programs:[],memory:{geometries:0,textures:0}};
  const g={camera:{position:{x:2,z:4}},mirrorRT:mirror,simClock:{lastSteps:2},
    renderer:{info,getRenderTarget:()=>rt,render(ms){t+=ms;}},traffic:{update(){t+=9;}},
    frame(i){this.traffic.update();rt=mirror;this.renderer.render(3);rt=aux;this.renderer.render(7);rt=null;
      this.renderer.render(31+i);info.programs.push(i);info.memory.textures+=2;info.memory.geometries+=3;}};
  const probe=localPhaseProbe(g,()=>t);for(let i=0;i<9;i++){g.frame(i);probe.commit(null,66);}
  const {stages,worst}=probe.result();probe.close();
  assert.deepEqual(worst.map(w=>w.ms),[58,57,56,55,54]);const p=worst[0].phase;
  assert.deepEqual([p.traffic,p.mainSubmit,p.mirrorSubmit,p.offscreenSubmit,p.renderSubmit],[9,39,3,7,49]);
  assert.deepEqual([p.programs,p.textures,p.geometries],[1,2,3]);assert.equal(stages.frame.p99,58);
}
{
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(),mirrorCam=new THREE.PerspectiveCamera(),mirrorRT={};
  camera.layers.enable(4);const holder=new THREE.Group();holder.visible=false;scene.add(holder);
  const m=new THREE.MeshStandardMaterial(),geo=new THREE.BoxGeometry();
  const normal=new THREE.Mesh(geo,m), inst=new THREE.InstancedMesh(geo,m,1), colored=new THREE.InstancedMesh(geo,m,1);
  colored.setColorAt(0,new THREE.Color());const onlyMain=new THREE.Mesh(geo,new THREE.MeshBasicMaterial());onlyMain.layers.set(4);
  holder.add(normal,inst,colored,new THREE.Mesh(geo,m),onlyMain,new THREE.PointLight());
  let target=null;const visits=[];
  const renderer={info:{programs:[]},getRenderTarget:()=>target,setRenderTarget:rt=>{target=rt;},
    async compileAsync(batch,cam,original){assert.equal(original,scene);assert.equal(target,cam===camera?null:mirrorRT);
      visits.push(batch.children.slice());this.info.programs.push({});await Promise.resolve();assert.equal(target,null);}};
  const host={scene,camera,mirrorCam,mirrorRT,renderer};const stats=await warmRoadPrograms(host);
  assert.equal(stats.programs,2);assert.equal(stats.timedOut,false);
  assert.deepEqual(visits,[[normal,inst,colored,onlyMain],[normal,inst,colored]]);
  assert.equal(inst.parent,holder);assert.equal(holder.visible,false);assert.equal(holder.children.length,6);
  for(const returnsPromise of [false,true]){
    renderer.compileAsync=()=>{if(target){if(returnsPromise)return Promise.reject(Error('driver'));throw Error('driver');}};
    await assert.rejects(warmRoadPrograms(host),/driver/);assert.equal(target,null);
  }
  const timeout=globalThis.setTimeout;let timeoutMs;
  try {
    globalThis.setTimeout=(fn,ms)=>{timeoutMs=ms;queueMicrotask(fn);};renderer.compileAsync=()=>new Promise(()=>{});
    const result=await warmRoadPrograms(host);assert(result.timedOut);assert.equal(result.mirror,0);assert(timeoutMs<=1000);
  } finally {globalThis.setTimeout=timeout;}
  renderer.compileAsync=()=>assert.fail('must not compile into external target');target={};await warmRoadPrograms(host);
  target=null;renderer.xr={isPresenting:true};await warmRoadPrograms(host);
}
console.log(JSON.stringify({rates:results,clock:'180 ticks in 3 s',sampler:'120 Hz / 30 FPS',driverFallback:true}));
