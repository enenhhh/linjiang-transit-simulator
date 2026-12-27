// node tests/bus-liveries.test.mjs — 车贴、车门避让、换漆、存档和双档 LOD。
import assert from 'node:assert/strict';
import { mergeStored, resetSettings, settings } from '../src/settings.js';
import { BUS_TYPES, createBusMesh, createBusShell, disposeObject3D } from '../src/vehicles.js';
import { BUS_WRAPS, CITY_WRAPS, COACH_WRAPS, bodyPaint, fleetBusWrap, playerBusWrap, wrapChoice } from '../src/bus_liveries.js';

const one={name:'1路',id:0}, tour={name:'游1',id:37,type:'tourist'}, coach={heritage:true};
mergeStored({rev:11, busByLine:{0:'b12'}});
assert.equal(playerBusWrap(settings,one),'river');
mergeStored({rev:11, wrapByLine:{0:'star',37:'soda','coach:37':'coach-red'}});
assert.equal(playerBusWrap(settings,one),'star');
assert.equal(playerBusWrap(settings,tour),'soda');
assert.equal(playerBusWrap(settings,tour,coach,'coach-green'),'coach-red');
assert.equal(bodyPaint(coach,'#123456','coach-red'),'#861f25');
assert.equal(bodyPaint(coach,'#123456','star'),'#09513d');
assert.equal(wrapChoice({wrapByLine:{0:'old-id'}},one),'auto');
assert(resetSettings().includes('wrapByLine'));
assert.equal(playerBusWrap(settings,tour,coach,'coach-green'),'coach-green');
assert.equal(playerBusWrap(settings,one),'river');
for (const line of [one,tour,{name:'游2',id:38,type:'tourist'}]) {
  const type=line===one?{}:coach;
  const ids=Array.from({length:100},(_,i)=>'ai'+i);
  const first=ids.map(id=>fleetBusWrap(line,id,type));
  assert.deepEqual(first,ids.map(id=>fleetBusWrap({...line},id,type)));
  if (line===one) assert(first.includes('river')&&first.includes('plain'));
  else assert.deepEqual(new Set(first),new Set(['coach-green','coach-red']));
}

assert.equal(CITY_WRAPS.length,12);
assert.equal(new Set(BUS_WRAPS.map(w=>w.id)).size,BUS_WRAPS.length);
assert.equal(new Set(CITY_WRAPS.map(w=>w.service)).size,CITY_WRAPS.length);
for (const ad of CITY_WRAPS) {
  const route={name:ad.service,id:90,type:'normal'};
  assert.equal(playerBusWrap({},route),ad.id);
  const fleet=Array.from({length:100},(_,i)=>fleetBusWrap(route,'ai'+i));
  assert(fleet.includes('plain') && fleet.includes(ad.id),ad.name+' 与原厂车混跑');
  assert(fleet.every(id=>id==='plain'||id===ad.id));
  assert.equal(playerBusWrap({wrapByLine:{90:'plain'}},route),'plain');
}
const sample = Array.from({length:2000},(_,n)=>fleetBusWrap({name:'76路',type:'normal'},'ai'+n));
const plain = sample.filter(w=>w==='plain').length;
assert(plain>1200&&plain<1500,'通用车队保留原厂车为主');
assert(!sample.includes('rice'));
for (const route of [tour,{name:'游2',type:'tourist'},{name:'社区3'},{name:'12路'}]) {
  for (let i=0;i<100;i++)assert.notEqual(fleetBusWrap(route,'ai'+i),'rice');
}
const noDraw=()=>{};
const pixels=(w,h)=>({data:new Uint8ClampedArray(w*h*4)});
const gradient=()=>({addColorStop:noDraw});
const ctx=new Proxy({
  createImageData:pixels,getImageData:(x,y,w,h)=>pixels(w,h),
  createLinearGradient:gradient,createRadialGradient:gradient,
  measureText:text=>({width:String(text).length*8}),
},{get:(obj,key)=>obj[key]??noDraw});
globalThis.document={createElement:()=>({getContext:()=>ctx})};

const visible=(root,name)=>{
  const out=[];
  root.traverseVisible(m=>{if(m.isMesh&&(!name||m.name===name))out.push(m);});
  return out;
};
const shared=new Map();
let sections=0;
for (const [key,type] of Object.entries(BUS_TYPES)) {
  const paint='#7c3465';
  const bus=createBusMesh(key,{color:paint,lineName:tour.name});
  const shell=createBusShell(key,{color:paint,lineName:tour.name});
  const user=bus.userData, parts=type.artic?2:1;
  const nearSize=visible(bus).length, shellSize=visible(shell).length;
  user.setFar(true);
  const farSize=visible(bus).length;
  assert.equal(visible(bus,'farLOD').length,parts,key);
  user.setFar(false);
  const catalog=type.heritage?COACH_WRAPS:BUS_WRAPS.slice(1);
  for (const skin of catalog) {
    user.setLivery(paint,skin.id);
    shell.userData.setLivery(paint,skin.id);
    assert.equal(user.wrapId,skin.id);
    assert.equal(shell.userData.wrapId,skin.id);
    const stickers=visible(bus,'busWrap');
    const n=type.heritage?0:parts;
    assert.equal(stickers.length,n,key+' 近景每节新加至多一个网格');
    assert.equal(visible(bus).length,nearSize+n);
    for (const m of stickers) {
      if(!shared.has(skin.id))shared.set(skin.id,m.material);
      assert.equal(shared.get(skin.id),m.material);
      assert.equal(m.material.userData.wrapId,skin.id);
      assert(m.material.userData.shared&&m.geometry.userData.shared&&m.material.map.userData.shared);
      if(skin.id!=='star')continue;
      sections++;
      const unit=m.parent.parent.userData;
      const {position:v,normal,uv}=m.geometry.attributes;
      assert.equal(v.count%4,0);
      for(let i=0;i<v.count;i++)assert(uv.getX(i)>=0&&uv.getX(i)<=1&&uv.getY(i)>=0&&uv.getY(i)<=1);
      for(let i=0;i<v.count;i+=4){
        const side=normal.getX(i);
        if(!side){assert.equal(normal.getZ(i),-1);continue;}
        const a=Math.min(v.getZ(i),v.getZ(i+1)),b=Math.max(v.getZ(i),v.getZ(i+1));
        assert.equal(Math.sign(v.getZ(i)-v.getZ(i+1)),side,key+' 文字左右方向');
        assert(v.getY(i+2)<1.12||v.getY(i)>2.2,key+' 不跨玻璃');
        if(side<0)for(const d of unit.doors){
          const span=d.leaves.reduce((n,l)=>n+l.lw,0)/2;
          assert(b<=d.localZ-span||a>=d.localZ+span,key+' 不跨车门');
        }
      }
    }
    user.setFar(true);
    assert.equal(visible(bus,'busWrap').length,0);
    assert.equal(visible(bus).length,farSize);
    assert.equal(visible(shell).length,shellSize);
    const full=visible(bus,'farLOD'), lite=visible(shell,'farLOD');
    assert.equal(lite.length,parts);
    for(const [i,m] of lite.entries())assert.equal(m.geometry,full[i].geometry,key+' 远近共用同一涂装外壳');
    user.setFar(false);
    if(!type.heritage){
      // 即使线路色和旧广告底色相同，也必须在回池时去掉图案。
      user.setLivery(skin.color,'plain');
      assert.equal(visible(bus,'busWrap').length,0);
      assert.equal(visible(bus).length,nearSize);
    }
  }
  user.lcd?.dispose?.();disposeObject3D(bus);disposeObject3D(shell);
}
assert.equal(shared.size,18);
let addedPixels=0;
for (const skin of CITY_WRAPS) {
  const map=shared.get(skin.id).map;
  addedPixels+=map.image.width*map.image.height;
}
assert(addedPixels*4<=6*1024*1024,'新图集像素总量上限 6 MiB');
console.log('OK:',Object.keys(BUS_TYPES).length,'bus models,',sections,'wrapped units,',shared.size,'shared atlases, no additional distant meshes.');
