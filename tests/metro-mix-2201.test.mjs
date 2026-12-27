import assert from 'node:assert/strict';
import { updateMetroSound } from '../src/metro/sound.js';

function mix(kmh, extra = {}, speaking = false) {
  const param = () => ({setTargetAtTime(value) { this.value = value; }});
  const node = () => ({gain:param(),pan:param(),frequency:param()});
  const bed = () => ({g:node(),src:{playbackRate:param()}});
  const a = {
    bus:{_narrating:speaking},out:node(),amb:node(),spatial:node(),motorPan:node(),
    reflect:node(),railEdge:node(),scrub:node(),floor:bed(),shell:bed(),rail:bed(),air:bed(),
    voices:Array.from({length:8},()=>({amp:param(),hz:param()})),travel:0,nextJoint:31
  };
  updateMetroSound(a,{v:kmh/3.6,inside:true,dt:1/60,...extra},0);
  return [a.amb.gain.value,a.out.gain.value];
}
for(const speech of [true,false]){
  assert.deepEqual(mix(0,{tunnel:true},speech),[1,1]);
  assert.deepEqual(mix(75,{platform:true,inside:false,k:.3},speech),[.3,.3]);
  assert.deepEqual(mix(75,{inside:false},speech),[1,1]);
  assert.deepEqual(mix(75,{k:0},speech),[0,0]);
}
assert.deepEqual(mix(80,{cab:true,tunnel:true}),mix(80,{tunnel:true}));
assert.deepEqual(mix(80,{tunnel:true}),mix(120,{tunnel:true}));
assert(mix(80,{tunnel:true})[0]>mix(80)[0]);
assert(mix(30)[0]>mix(5)[0] && mix(60)[0]>mix(30)[0]);
for(const kmh of [0,10,30,60,80]){
  const normal=mix(kmh,{tunnel:true}), pa=mix(kmh,{tunnel:true},true);
  assert(pa.every((v,i)=>v*.54<=normal[i]));
  console.log(kmh,normal,pa.map(v=>v*.54));
}
