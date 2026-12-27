import assert from 'node:assert/strict';
import * as THREE from 'three';
import {spanSelector,exactStaticSelector} from '../../src/visible_geometry.js';
const S=new Float32Array(8000*8);let seed=67432;
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
for(let i=0;i<8000;i++){let j=i*8,x=rand()*1600-800,z=rand()*1600-800,y=rand()*10;S[j+2]=x;S[j+3]=y;S[j+4]=z;S[j+5]=x+5+rand()*35;S[j+6]=y+2+rand()*55;S[j+7]=z+5+rand()*35;}
const base=spanSelector(S),memo=exactStaticSelector(S),camera=new THREE.PerspectiveCamera(55,2,.05,600),fr=new THREE.Frustum(),m=new THREE.Matrix4();
const pose=i=>{camera.position.set(Math.sin(i)*150,2+Math.cos(i)*1.5,Math.cos(i)*150);camera.lookAt(Math.sin(i+.6)*180,4,Math.cos(i+.6)*180);camera.updateMatrixWorld();return fr.setFromProjectionMatrix(m.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)).planes;}
const seq=Array.from({length:220},(_,i)=>i%8<6?i%2:i);let total=0;
for(const i of seq){const q=pose(i);assert.deepEqual(memo(q),base(q));total+=base(q).length}
function bench(fn,repeated){const start=performance.now();let n=0;for(let i=0;i<5000;i++)n+=fn(pose(repeated?i%2:i)).length;return {ms:performance.now()-start,n};}
const data={fixed:[bench(base,true),bench(memo,true),bench(memo,true),bench(base,true)],moving:[bench(base,false),bench(memo,false),bench(memo,false),bench(base,false)]};for(const group of Object.values(data))assert(group.every(v=>v.n===group[0].n));console.log(JSON.stringify({checked:seq.length,ordinals:total,bench:data}));
