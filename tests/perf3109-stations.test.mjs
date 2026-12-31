// Run real rail layouts and station generators without city generation or WebGL.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {buildMetro} from '../src/city_metro.js';
import {MetroLayout} from '../src/metro/layout.js';
import {MetroView} from '../src/metro/render.js';
import { resolve } from 'node:path';
const {MetroView:Before}=await import(resolve(process.env.PERF_BASELINE||'../../public3108-prep/public-source','src/metro/render.js'));
import {FrameBuildBudget} from '../src/frame_build_budget.js';

const stub = () => ({});
function visibility() {
  const pis=[], gates=[], psd=[], camera=new THREE.PerspectiveCamera();
  camera.layers.enable(6);
  const rec=(id,kind)=>({S:{id,kind,x:0,z:0},g:new THREE.Group(),_pisT:0,
    psd:[{lamp:0,id}], miscMat:{userData:{uE:[]}}});
  const ug=rec(0,'underground'), el=rec(1,'elevated');
  const view=Object.assign(Object.create(MetroView.prototype),{
    time:0,stats:{buildMs:0},stations:new Map([[0,ug],[1,el]]),segs:new Map(),views:new Map(),
    city:{metro:{stations:[ug.S,el.S]}},ops:{trains:[]},opts:{noStationCrowd:true},
    _segInterest:{ordered:()=>[]},_tunnelExposure(){},ugAmb:{},ugDir:{},ugHemi:{},
    far:stub(),bogM:stub(),bogT:stub(),wheels:stub(),paxS:stub(),paxSit:stub(),
    mats:{door:{userData:{uE:[]}},riders:{userData:{uE:[],cabinCount:{}}},
      stepsUp:{map:{offset:{y:0}}},stepsDown:{map:{offset:{y:0}}}},
    _setPSD(o){psd.push(o.id);},_updateGates(r){gates.push(r.S.id);},_updatePIS(r){pis.push(r.S.id);}
  });
  function frame(mode,dt,ids,refresh) {
    gates.length=psd.length=pis.length=0;
    view.classify=()=>({mode,k:mode==='under'?1:0});
    view.update(dt,camera,8);
    assert.equal(ug.g.visible,ids.includes(0));assert(el.g.visible && camera.layers.isEnabled(6));
    assert.deepEqual(gates,ids);assert.deepEqual(psd,ids);assert.deepEqual(pis,refresh);
  }
  frame('surface',1,[1],[1]);frame('surface',1,[1],[1]);
  frame('under',0,[0,1],[0]);frame('under',1,[0,1],[0,1]);
  frame('surface',0,[1],[]);frame('transition',0,[0,1],[0]);
  ug.S.entrances=[{x:7,z:1}];frame('surface',0,[0,1],[]);
  camera.position.x=140;frame('surface',0,[1],[]);
  ug.surfaceLift=true;frame('surface',0,[0,1],[0]);
}

function hysteresis() {
  const perf = Object.getOwnPropertyDescriptor(globalThis,'performance'); let time=0;
  Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>time}});
  try {
    for (const [job,limit,mode] of [
      [{S:{id:1,x:0,z:0}},440,'surface'],[{S:{id:2,x:0,z:0,kind:'elevated'}},800,'surface'],
      [{I:{key:'s',surf:true,pts:[[0,0,0]]}},750,'surface'],
      [{I:{key:'u',ug:true,pts:[[0,-10,0]]}},180,'surface'],
      [{I:{key:'u',ug:true,pts:[[0,-10,0]]}},520,'under']
    ]) {
      let steps=0,closed=0;
      function* build(){try{while(true){++steps;time+=2;yield;}}finally{++closed;}}
      const m=Object.assign(Object.create(MetroView.prototype),{mode,stats:{buildMs:0},segs:new Map(),stations:new Map(),
        _buildStationSteps:build,_buildSegSteps:build});
      const run=jobs=>m._runJobs(jobs,time,1);
      run([{...job,key:'A',p:0}]); assert.equal(steps,1);
      m._lastCp={x:limit-.01,z:0};run([]);assert.equal(steps,2);assert.equal(closed,0);
      m._lastCp.x=limit; m._frameBuildBudget=new FrameBuildBudget(0);run([]);
      assert.equal(m._job,null);assert.equal(closed,1);assert.equal(m.stats.jobsCancelled,1);
      m._frameBuildBudget=null;run([{...job,key:'B',p:0}]);m._lastCp.x=5000;run([]);assert.equal(closed,2);
      run([{...job,key:'C',p:0}]);delete m._lastCp;run([]);assert.equal(m._job,null);assert.equal(closed,3);
    }
    const m={stats:{buildMs:0},segs:new Map(),stations:new Map(),_frameBuildBudget:new FrameBuildBudget(0),
      *_buildStationSteps(S){yield;return {S};}};
    MetroView.prototype._runJobs.call(m,[{key:'st:7',S:{id:7}}],time,Infinity);
    assert(m.stations.has(7));
  } finally { Object.defineProperty(globalThis,'performance',perf); }
}

function meshHash(g) {
  const h=createHash('sha256');
  g.traverse(o=>{
    if (!o.geometry) return;
    h.update(JSON.stringify([o.name,o.count,o.layers.mask,o.castShadow,o.receiveShadow]));
    for (const attr of [...Object.values(o.geometry.attributes),o.geometry.index,o.instanceMatrix])
      if(attr) h.update(attr.array);
  });
  return h.digest('hex');
}

const city={landmarks:[],stops:[],nodes:[],edges:[],edgesNear:()=>[],nodesNear:()=>[]};
city.metro=buildMetro(city,{dist:()=>Infinity},{ch:()=>'X'},true);
const LA=new MetroLayout(city), oldDoc=globalThis.document;
const ctx=new Proxy({measureText:()=>({width:10})},{get:(o,k)=>o[k]??(()=>ctx)});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const mats=Object.fromEntries(['floor','wall','ceil','glass','stepsUp','stepsDown','tact','conc'].map(k=>[k,new THREE.MeshBasicMaterial()]));
const sheet={mat:new THREE.MeshBasicMaterial({map:new THREE.Texture()}),dispose(){assert.fail('shared sheet disposed');}};
let sharedDisposals=0;
for(const m of [...Object.values(mats),sheet.mat,sheet.mat.map])m.addEventListener('dispose',()=>sharedDisposals++);
function make(T){return Object.assign(Object.create(T.prototype),{LA,root:new THREE.Group(),mats,mode:'surface',fontsOK:1,
  stations:new Map(),_networkSheet:sheet,world:{buriedLeaves:new Map([['other',1]])}});}
function station(S){
  const before=make(Before), original=before._buildStation(S), hash=meshHash(original.g);
  before._freeStation(original);
  let disposed=0,instances=0,geometries=0,atlas=0;
  const stages=[];
  function run(stop) {
    const view=make(MetroView), gen=view._buildStationSteps(S);
    const seen=new Map();let frees=0;
    const watch=o=>{if(o&&!seen.has(o)){seen.set(o,0);o.addEventListener('dispose',()=>seen.set(o,seen.get(o)+1));}};
    view._freeStation=function(rec){
      frees++;watch(rec.atlas.tex);atlas++;watch(rec.signMat);watch(rec.miscMat);
      for(const p of rec.pis){watch(p.mat);watch(p.tex);}
      rec.g?.traverse(o=>{if(o.isInstancedMesh){watch(o);instances++;}if(o.geometry){watch(o.geometry);geometries++;}});
      MetroView.prototype._freeStation.call(this,rec);
    };
    for(let i=1;;i++){
      const r=gen.next();
      if(r.done){
        assert.equal(stop,0);const rec=r.value;view.stations.set(S.id,rec);
        assert.equal(rec.g.parent,view.root);assert.equal(meshHash(rec.g),hash);
        assert(rec.pis.length && rec.psd.length && rec.lifts);
        if(S.kind==='underground'){
          assert(rec.buried.length);assert(rec.g.visible);
          for(const o of rec.buried)assert.equal(view.world.buriedLeaves.get(o).root,rec.g);
        }else assert(rec.g.visible);
        view._freeStation(rec);view.stations.delete(S.id);break;
      }
      if(!stop)stages.push(r.value);
      assert.equal(view.root.children.length,0);assert.equal(view.world.buriedLeaves.size,1);
      if(i===stop){assert(gen.return().done);assert(gen.next().done);break;}
    }
    assert.equal(frees,1);assert.equal(view.root.children.length,0);
    assert.deepEqual([...view.world.buriedLeaves],[['other',1]]);
    for(const [o,n] of seen){assert.equal(n,1,`${S.kind} yield ${stop}: ${o.type} not disposed exactly once`);disposed++;}
    assert.equal(sharedDisposals,0);
  }
  run(0);for(let i=1;i<=stages.length;i++)run(i);
  for(const key of ['mesh','cull','gates','psd','pis','lifts'])assert(stages.includes(key));
  assert(instances>0&&geometries>0&&atlas===stages.length+1);
  return {kind:S.kind,id:S.id,cancelPoints:stages.length,disposed,instances,geometries,atlas,meshHash:hash};
}
try {
  hysteresis();
  const results=['underground','elevated'].map(kind=>station(city.metro.stations.find(s=>s.kind===kind&&s.lines.length===1)));
  console.log(JSON.stringify({stationGeometryPreserved:true,hysteresis:true,sharedDisposals,results}));
} finally {if(oldDoc===undefined)delete globalThis.document;else globalThis.document=oldDoc;}
