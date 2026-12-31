// node tests/perf-driving-cab.test.mjs — no city, renderer or wall-time threshold.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { registerHooks } from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const hooks=registerHooks({load(url,ctx,next){return url.endsWith('.css')?{format:'module',source:'',shortCircuit:true}:next(url,ctx);}});
const root=resolve(process.env.PERF3109_BASE||'../../public3108-prep/public-source');
const {Game:Previous}=await import(pathToFileURL(root+'/src/game.js'));
const baseline=await import(pathToFileURL(root+'/src/vehicles.js'));
const {Game}=await import('../src/game.js');
const current=await import('../src/vehicles.js');
hooks.deregister();

// Record the glyph commands before the LED mask is sampled, not just the
// texture version. Each canvas has its own font/alignment state.
const noop = () => {}, gradient = () => ({ addColorStop: noop });
const image = (w,h) => ({ width:w, height:h, data:new Uint8ClampedArray(w*h*4) });
let draw, now = 0;
globalThis.document = {createElement() {
  const canvas = {};
  const ctx = new Proxy({canvas, createImageData:image, getImageData:(x,y,w,h)=>image(w,h),
    createLinearGradient:gradient, createRadialGradient:gradient,
    measureText:t=>({width:String(t).length*14}),
    fillText(...args) { draw?.push([canvas.width,canvas.height,this.font,this.fillStyle,...args]); },
  }, {get:(o,k)=>o[k] ?? noop});
  canvas.getContext=()=>ctx; return canvas;
}};
const counts = () => ({setLights:0, updateLights:0, setRearStatus:0, signKeys:0, matrices:0, instances:0, released:0, sharedDisposals:0});
const before=counts(), after=counts();
const route={lineName:'102路',origin:'临江大学东校区第一公交枢纽',destination:'西城地铁站人民医院东广场'};
function fixture(V,Class,type,stats){
  const mesh=V.createBusMesh(type,{...route,lights:true}), u=mesh.userData;
  const scene=new THREE.Scene();scene.add(mesh);
  const game=Object.assign(Object.create(Class.prototype),{mesh,scene,revLight:{},driverPower:{lv:true},
    renderer:{setAnimationLoop:noop,renderLists:{dispose:noop}},audio:{},ui:{},ann:{dispose:noop}});
  for(const key of ['setLights','updateLights','setRearStatus']){
    const orig=u[key];u[key]=function(...args){stats[key]++;return orig.apply(this,args);};
  }
  const parts=[], geometries=new Set();
  mesh.traverse(o=>{
    parts.push(o);if(o.geometry)geometries.add(o.geometry);
    const update=o.updateMatrix;
    o.updateMatrix=function(){stats.matrices++;return update.call(this);};
    if(o.isInstancedMesh){stats.instances++;o.addEventListener('dispose',()=>stats.released++);}
  });
  // Recycling an unrelated bus must not discard the player's cached wheel buffers.
  const spare=V.createBusMesh(type), shared=new Set();
  spare.traverse(o=>{if(geometries.has(o.geometry))shared.add(o.geometry);});
  const onDispose=()=>stats.sharedDisposals++;
  for(const g of shared)g.addEventListener('dispose',onDispose);
  V.disposeObject3D(spare);
  for(const g of shared)g.removeEventListener('dispose',onDispose);
  return {game,u,mesh,parts,stats};
}
const input={}, ctrl={}, cabin={mode:'run',line:route.lineName,dest:route.destination,next:'西城地铁站',cur:'',
  routeStops:['临江大学','西城地铁站','人民医院'],routeIndex:1,load:.4,bell:false,date:'2026-12-30',tod:8};
const stringify=JSON.stringify;
function frame({game,u,mesh,stats},i){
  const dt=1/60;draw=[];
  game.tod=i<70?12:i<165?20:10;game.weather=i>=165&&i<190?'fog':'clear';
  game.driverPower.lv=i<190||i>=225;
  if(i===190)u.setDisplay({off:true});
  if(i===225||i===300)u.setDisplay(route);
  // Driver path only: a second setRearStatus here could hide a missed refresh.
  JSON.stringify=function(value,...args){if(value?.mode)stats.signKeys++;return stringify(value,...args);};
  try { game.updateLights(input,ctrl); } finally { JSON.stringify=stringify; }
  u.setPassengers(i<20?3:8,17,{cabinClock:i*dt,cabinSeq:i<20?0:5,cabinKey:1});
  u.setDoor(0,Math.max(0,1-Math.abs(i-40)/30));
  u.setWheels(Math.sin(i*.02)*.2,i*.03);u.setArticulation?.(Math.sin(i*.01)*.2);
  u.updateCabin(cabin,dt,true);u.updateDisplays(dt);
  if(i%15===0)u.updateDash({speed:i/12,soc:.73,gear:ctrl.gear,blink:game.blink,indicator:input.indicator,doors:[u.getDoor(0),0]});
  u.setRoadDetail(i>=255&&i<265?2:i>=245&&i<280?1:0);
  mesh.position.set(i*.1,0,4);mesh.rotation.y=i*.001;mesh.updateMatrixWorld();
  const commands=draw;draw=null;
  return [game.blink,game.blinkPrev,game.lightsOn,game.revLight.intensity,u.headLight.intensity,u.interiorLight.intensity,commands];
}
let matrices=0;
function compare(a,b){
  assert.equal(a.parts.length,b.parts.length);
  for(let i=0;i<a.parts.length;i++){
    const x=a.parts[i], y=b.parts[i];
    assert.equal(x.visible,y.visible);assert(x.matrixWorld.equals(y.matrixWorld),`world matrix ${i}`);matrices++;
    if(x.isInstancedMesh){
      assert.equal(x.count,y.count);assert.deepEqual(x.instanceMatrix.array,y.instanceMatrix.array);
      assert.deepEqual(x.instanceColor?.array,y.instanceColor?.array);
    }
    const m=x.material,n=y.material;if(!m)continue;
    assert.equal(m.type,n.type); assert.equal(m.visible,n.visible); assert.equal(m.opacity,n.opacity);
    assert.equal(m.userData.cabinFill,n.userData.cabinFill);if(m.color)assert(m.color.equals(n.color));
    if(m.map){assert.equal(m.map.version,n.map.version);assert(m.map.offset.equals(n.map.offset)&&m.map.repeat.equals(n.map.repeat));}
  }
}
// A real clock can cross the blink boundary between the two sections. The
// driver must still see the first sample, even with a cached input state.
let clockStep=0;
function edgeBlink(V,Class){
  const mesh=V.createBusMesh('b18',{lights:true}), game=Object.assign(Object.create(Class.prototype),
    {mesh,driverPower:{lv:true},tod:12,weather:'clear'});
  const state={indicator:'left',gear:'D',brake:0,handbrake:false};
  now=100;game.updateLights(state,state);
  now=379.9;clockStep=.2;
  try { game.updateLights(state,state); } finally { clockStep=0; }
  const colors=[];
  mesh.traverse(o=>{if(o.userData.part)colors.push(o.userData.lamps.turnL[0].material.color.getHex());});
  V.disposeObject3D(mesh);
  return [game.blink,...colors];
}

// AI sends rear status directly. Keep this independent of the driving counts.
function aiRear(V){
  const mesh=V.createBusMesh('b18',route), u=mesh.userData;
  const result={signKeys:0,commands:[]};
  for(let i=0;i<160;i++){
    draw=[];
    if(i===45)u.setDisplay({off:true});
    if(i===80)u.setDisplay(route);
    JSON.stringify=function(value,...args){if(value?.mode)result.signKeys++;return stringify(value,...args);};
    try { u.setRearStatus(i<20?null:i<60?'left':i<90?'right':null,i>=40&&i<120); }
    finally { JSON.stringify=stringify; }
    u.updateDisplays(1/60);result.commands.push(draw);draw=null;
  }
  V.disposeObject3D(mesh);return result;
}
const clock=Object.getOwnPropertyDescriptor(performance,'now');
Object.defineProperty(performance,'now',{configurable:true,value:()=>{const t=now;now+=clockStep;return t;}});
const models=['b12','b18','r10','d11','city_electric_6m'],frames=360;
try {
  const edge=edgeBlink(baseline,Previous);
  assert.equal(edge.length,3);assert.equal(edge[0],true);assert.notEqual(edge[1],edge[2]);
  assert.deepEqual(edgeBlink(current,Game),edge,'front and rear must retain driver sampling order');
  const aRear=aiRear(baseline), bRear=aiRear(current);
  assert.deepEqual(bRear.commands,aRear.commands);
  assert(bRear.signKeys<aRear.signKeys/10);
  before.aiSignKeys=aRear.signKeys;after.aiSignKeys=bRear.signKeys;
  for(const type of models){
    now=0;route.destination='西城地铁站人民医院东广场';
    const a=fixture(baseline,Previous,type,before), b=fixture(current,Game,type,after);
    for(let i=0;i<frames;i++){
      now=i*1000/60; // mutate the same objects; identity alone is not a cache key
      input.lightMode=i<35?'auto':i<145?'on':i<275?'auto':'off';
      input.indicator=i<40?null:i<130?'left':i<200?'hazard':i<260?'right':null;input.highBeam=i>=80&&i<125;
      ctrl.gear=i>=155&&i<180?'R':'D';ctrl.handbrake=i>=265&&i<280;ctrl.brake=i>=105&&i<150?.11:.1;
      cabin.bell=i>=120&&i<145;cabin.mode=i>=190&&i<225?'off':'run';
      if(i===300)route.destination='东站';
      assert.deepEqual(frame(a,i),frame(b,i),`${type} tick ${i}`);compare(a,b);
    }
    a.game.dispose();b.game.dispose();
  }
} finally { if(clock)Object.defineProperty(performance,'now',clock);else delete performance.now; }
assert(after.setLights<before.setLights/10 && after.signKeys<before.signKeys/10);
assert(after.matrices<before.matrices && after.updateLights>0);
assert(before.sharedDisposals>0);assert.equal(after.sharedDisposals,0);
assert.equal(after.instances,before.instances);assert.equal(after.released,after.instances);
console.log(JSON.stringify({models,framesPerModel:frames,matricesCompared:matrices,before,after}));
