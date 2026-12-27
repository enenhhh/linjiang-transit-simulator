import assert from 'node:assert/strict';import {AdditiveBlending} from 'three';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const noop=()=>{}, pix=(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),grad=()=>({addColorStop:noop});
const ctx=new Proxy({createImageData:pix,getImageData:(x,y,w,h)=>pix(w,h),createLinearGradient:grad,createRadialGradient:grad,measureText:t=>({width:t.length*9})},{get:(o,k)=>o[k]??noop});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const A=await import(process.argv[2]?pathToFileURL(resolve(process.argv[2],'src/vehicles.js')).href:'../src/vehicles.js'),B=await import('../src/vehicles.js');let comparisons=0,black=0,color=0;
for(const name of ['e12','b8','b18','sedan','suv']){
 const playerCar=['sedan','suv'].includes(name),make=({createBusMesh,createPlayerCarMesh})=>playerCar?createPlayerCarMesh(name):createBusMesh(name,{lights:true}),va=make(A),vb=make(B);
 const grab=v=>{const a=[];v.traverse(o=>{const m=o.material;if(o.isMesh&&m?.blending===AdditiveBlending&&m.transparent&&m.map&&!m.depthWrite)a.push({o,m});});return a;};
 const aa=grab(va),bb=grab(vb);assert.equal(aa.length,bb.length);assert(aa.length>=3);
 for(const state of [{head:false,reverse:false},{head:true,glow:.0001},{head:true,headBeam:true,glow:.25},{head:true,glow:0,reverse:true},{head:false,reverse:true},{head:false,reverse:false},{head:true,interior:true}]){
   va.userData.setLights(state);vb.userData.setLights(state);
   for(let i=0;i<aa.length;i++){
     const ref=aa[i].m,{m,o}=bb[i];assert.equal(m.opacity,ref.opacity);
     assert(!o.castShadow&&!m.stencilWrite&&!m.depthWrite&&!m.premultipliedAlpha);
     assert.equal(m.visible,m.opacity!==0);if(m.opacity!==0)color++;else black++;comparisons++;
   }
 }
}
console.log(JSON.stringify({comparisons,zeroContributionsSkipped:black,nonzeroDrawsRetained:color,source:'five production bus/car models; real material state vs supplied baseline, including min nonzero/low beam/high/reverse/off. Browser pixels tested separately.'}));
