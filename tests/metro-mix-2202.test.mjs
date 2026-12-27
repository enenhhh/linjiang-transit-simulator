import assert from 'node:assert/strict';
import { updateMetroSound } from '../src/metro/sound.js';

function levels(kmh, distance, tunnel=true) {
  const param = () => ({setTargetAtTime(value) { this.value = value; }});
  const node = () => ({gain:param(),pan:param(),frequency:param()});
  const bed = () => ({g:node(),src:{playbackRate:param()}});
  const a = {
    bus:{_narrating:false},out:node(),amb:node(),spatial:node(),motorPan:node(),
    reflect:node(),railEdge:node(),scrub:node(),floor:bed(),shell:bed(),rail:bed(),air:bed(),
    voices:Array.from({length:8},()=>({amp:param(),hz:param()})),travel:distance,nextJoint:Infinity,platform:false
  };
  updateMetroSound(a,{v:kmh/3.6,inside:true,dt:1/60,tunnel},0);
  return [a.floor.g.gain.value,a.shell.g.gain.value,a.air.g.gain.value,a.amb.gain.value];
}

const sweep = (kmh,tunnel) => Array.from({length:600},(_,m)=>levels(kmh,m,tunnel));
const span = (samples,i) => {
  const channel=samples.map(s=>s[i]);
  assert(channel.every(x=>Number.isFinite(x)&&x>=0));
  return Math.max(...channel)-Math.min(...channel);
};
const moving=sweep(75,true);
assert(span(moving,0)>.05);
assert(span(moving,1)>.1);
assert(span(moving,2)>.005);
assert.equal(span(moving,3),0);
assert.equal(span(sweep(0,true),0),0);
assert.equal(span(sweep(75,false),0),0);
console.log('PASS tunnel rumble, resonance and airflow variation at speed, stable master, stopped & surface bass');
