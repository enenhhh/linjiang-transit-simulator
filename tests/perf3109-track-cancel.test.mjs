// Isolate per-yield ownership for one real twin-bore segment. No road city or GL.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {buildMetro} from '../src/city_metro.js';
import {MetroLayout} from '../src/metro/layout.js';
import {prepLine, K, SEG} from '../src/metro/render_track.js';
import {MetroView} from '../src/metro/render.js';
import { resolve } from 'node:path';
const {MetroView:Before}=await import(resolve(process.env.PERF_BASELINE||'../../public3108-prep/public-source','src/metro/render.js'));
import {FrameBuildBudget} from '../src/frame_build_budget.js';

const city={landmarks:[],stops:[],nodes:[],edges:[],edgesNear:()=>[],nodesNear:()=>[]};
city.metro=buildMetro(city,{dist:()=>Infinity},{ch:()=>'X'},true);
const LA=new MetroLayout(city);
let I;
for(const line of LA.lines.values()){
  const P=prepLine(LA,line);
  const run=P.runs.find(r=>r.kind===K.TUBE && (Math.ceil(r.a/SEG)+1)*SEG<r.b);
  if(!run)continue;
  const k=Math.ceil(run.a/SEG);
  I={P,k,key:`${line.id}:${k}`,ug:true,surf:false};break;
}
assert(I);
const mats={glyph:{uv:()=>[0,0,1,1]}};
let freed=0,shared=0;
for(const key of ['lin','con','rail','det']){
  mats[key]=new THREE.MeshBasicMaterial();
  mats[key].addEventListener('dispose',()=>shared++);
}
function make(T){return Object.assign(Object.create(T.prototype),{LA,mats,root:new THREE.Group()});}
function digest(g){
  const h=createHash('sha256');
  g.traverse(o=>{
    if(!o.geometry)return;
    h.update(JSON.stringify([o.layers.mask,o.receiveShadow,o.castShadow,o.userData.detail]));
    for(const a of [...Object.values(o.geometry.attributes),o.geometry.index])if(a)h.update(a.array);
  });
  return h.digest('hex');
}
const old=make(Before),ref=old._buildSeg(I),hash=digest(ref.g);
old._freeGroup(ref.g);
const stages=[];
function exercise(stop){
  const view=make(MetroView),gen=view._buildSegSteps(I);
  view._freeGroup=function(g){
    const counts=new Map();
    g.traverse(o=>{
      if(!o.geometry)return;
      const geo=o.geometry;counts.set(geo,0);
      geo.addEventListener('dispose',()=>counts.set(geo,counts.get(geo)+1));
    });
    MetroView.prototype._freeGroup.call(this,g);
    for(const count of counts.values()){assert.equal(count,1);++freed;}
  };
  for(let i=1;;i++){
    const r=gen.next();
    if(r.done){
      assert.equal(stop,0);assert.equal(r.value.g.parent,view.root);
      assert.equal(digest(r.value.g),hash);view._freeGroup(r.value.g);break;
    }
    if(!stop)stages.push(r.value);
    assert.equal(view.root.children.length,0);
    if(i===stop){assert(gen.return().done);assert(gen.next().done);break;}
  }
  assert.equal(view.root.children.length,0);assert.equal(shared,0);
}
exercise(0);for(let i=1;i<=stages.length;i++)exercise(i);
for(const s of ['tube','rail','detail','cull'])assert(stages.includes(s));
assert(freed>ref.g.children.length);


console.log(JSON.stringify({segment:I.key,cancelPoints:stages.length,geometriesFreed:freed,sharedDisposals:shared,meshHash:hash}));
