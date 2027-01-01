import assert from 'node:assert/strict';
import {createPlayerCarMesh,disposeObject3D} from '../src/vehicles.js';
const noop=()=>{},gradient=()=>({addColorStop:noop});globalThis.document={createElement(){const canvas={};const ctx=new Proxy({canvas,createLinearGradient:gradient,createRadialGradient:gradient,measureText:t=>({width:String(t).length*14})},{get:(o,k)=>o[k]??noop});canvas.getContext=()=>ctx;return canvas;}};
const a=createPlayerCarMesh();a.userData.fadeIn(.01);
const ms=a.userData._fadeMats;assert(ms.length>0&&ms.every(m=>!m.userData.shared&&m.transparent));const initial=ms.map(m=>m.version);
for(const k of [.1,.2,.35,.5,.6,.8,.99]){a.userData.fadeIn(k);assert(ms.every((m,i)=>m.version===initial[i]&&m.opacity===k&&m.depthWrite===(k>.5)&&m.transparent));}
a.userData.fadeIn(1);assert(ms.every((m,i)=>m.version===initial[i]+1&&m.opacity===1&&m.depthWrite&&!m.transparent));
const freed=new Set();for(const m of ms)m.addEventListener('dispose',()=>freed.add(m));disposeObject3D(a);assert.equal(freed.size,ms.length);
console.log(JSON.stringify({materials:ms.length,fadeUpdates:8,variantChanges:1,disposed:freed.size}));
