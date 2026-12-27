// No GPU needed. Mock a coarse primary pointer before settings initialize.
import assert from 'node:assert/strict';
import * as THREE from 'three';
globalThis.window={ontouchstart:null,matchMedia:q=>({matches:q==='(pointer: coarse)'})};
const {scaleStep,resolveGfx}=await import('../src/gfx.js');
delete globalThis.window;
const {World}=await import('../src/world.js');
const {Traffic}=await import('../src/traffic.js');
assert(resolveGfx('medium').mobileBoost);
const ratios=[],h={settings:{quality:'medium',dynamicResolution:false},_nativeRatio:1.5,renderer:{setPixelRatio:r=>ratios.push(r)}};
const repeat=(f,n=80)=>{for(let i=0;i<n;++i)scaleStep(h,f)};
repeat(20);h.settings.dynamicResolution=true;h.settings.quality='auto';repeat(20);
h.settings.quality='high';h.paused=true;repeat(20);h.paused=false;repeat(39);
assert.deepEqual(ratios,[]);
h.quality='medium';
repeat(20);assert.deepEqual(ratios,[1.35,1.2]);
repeat(60);assert.deepEqual(ratios,[1.35,1.2,1.35,1.5]);
assert.equal(resolveGfx('medium').dprCap,1.85);
h.quality='low'; ratios.length=0;
repeat(20);assert.deepEqual(ratios,[1.35,1.2,1.05]);
repeat(60);assert.deepEqual(ratios,[1.35,1.2,1.05,1.2,1.35,1.5]);
const shadow={map:{},autoUpdate:true},w={sun:{castShadow:true,shadow},target:new THREE.Vector3()};
const frame=()=>{shadow.needsUpdate=false;World.prototype.updateMobileShadows.call(w,1/60);return !!shadow.needsUpdate};
assert(frame());assert(!shadow.autoUpdate);
assert.equal(Array.from({length:60},frame).filter(Boolean).length,15);
w.target.x+=3;assert(frame());w.isUnderground=true;assert(!frame());w.isUnderground=false;assert(frame());
const args=[],t=Object.assign(Object.create(Traffic.prototype),{gfx:{mobileBoost:true},player:{id:10},_render(...a){args.push(a)}});
t.beginVisualFrame();t.finishVisualFrame();assert.equal(args.length,0);
t.beginVisualFrame();t._visualDt=.1;t._visualNight=true;t._lastVisual={test:3};
t.finishVisualFrame();t.finishVisualFrame();assert.deepEqual(args,[[t.player,true,{test:3},.1]]);
console.log('Mobile rendering: scale floor, recovery, opt-out and auto mode, paused state, 15 Hz shadows, relocation, underground exit, one visual flush OK');
const {guardedLights}=await import('../src/local_lights.js');
const shader={fragmentShader:'#include <shadowmap_pars_fragment>\n#include <lights_fragment_begin>\n#include <lights_fragment_maps>'};
guardedLights(shader);
const ss=shader.fragmentShader.split('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )')[1].split('#elif defined( SHADOWMAP_TYPE_VSM )')[0];
assert.equal(ss.split('texture2DCompare(').length-1,4);
assert(shader.fragmentShader.includes('if(roughness >= 0.84'));
const track=[];
const sky=Object.assign(Object.create(World.prototype),{});
sky.beginVisualFrame();sky.update(1/60,{hour:1});sky.update(1/60,{hour:2});
sky.update=(...a)=>track.push(a);sky.finishVisualFrame();sky.finishVisualFrame();
assert.deepEqual(track,[[1/30,{hour:2}]]);
const {Game}=await import('../src/game.js');
const cam=new THREE.PerspectiveCamera(65,2,.1,120);const mm=new THREE.Object3D();
let renders=0;
const game=Object.assign(Object.create(Game.prototype),{
  mesh:{userData:{mirror:mm}},camera:cam,rig:{inside:true},gfx:{mobileBoost:true},
  mirrorCam:new THREE.PerspectiveCamera(),mirrorT:0,_mirrorEvery:.16,phys:{h:0,x:0,y:0,z:0,length:12},
  renderer:{getRenderTarget(){},setRenderTarget(){},render(){renders++;}}
});
mm.position.set(0,0,4);game.updateMirror(.04);
mm.position.set(12,0,-1);game.updateMirror(.04);
assert.equal(renders,0);
mm.position.set(0,0,-1);game.updateMirror(.04);game.updateMirror(.04);assert.equal(renders,1);
mm.position.set(50,0,-1);game.updateMirror(.04);mm.position.x=0;game.updateMirror(.04);assert.equal(renders,2);
console.log('Mobile shader, combined world update and hidden mirror refresh OK');
