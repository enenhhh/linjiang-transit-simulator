// Actual city map and bus depot presentation differential. No GPU/browser.
// Records original Canvas2D command stream, including dash phase, colors,
// labels, transform order. Compares full original active instance matrices.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {buildCity} from '../src/city.js';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const base=process.env.BUSSIM_BASE?pathToFileURL(resolve(process.env.BUSSIM_BASE)+'/'):new URL('../../baseline/',import.meta.url);
const {Minimap:OldMap}=await import(new URL('src/minimap.js',base));
import {Minimap as NewMap,nearMapStops} from '../src/minimap.js';
const {BusDepotScene:OldDepot}=await import(new URL('src/bus_depot_scene.js',base));
import {BusDepotScene as NewDepot} from '../src/bus_depot_scene.js';
import {StaticViewIndex} from '../src/static_view_index.js';

const city=buildCity(), maps=[new OldMap(city),new NewMap(city)]; 
const dimensions=[196,256,410], points=city.stops;
const num=points.length, baseStops=city.lines[0].stops.map(id=>city.stops[id]);
let rng=2601,rand=()=>((rng=Math.imul(1664525,rng)+1013904223>>>0)/4294967296);
let cases=[[0,0],[-480,-480],[480,480],[-12000,11999],[11999,-12000]];
for(let i=0;i<420;i++){const p=points[Math.floor(rand()*num)];cases.push([p.x+(rand()-.5)*1200,p.z+(rand()-.5)*1200]);}
const stats=x=>{x.sort((a,b)=>a-b);return {p50:x[x.length>>1],p95:x[Math.floor(.95*(x.length-1))],mean:x.reduce((a,b)=>a+b,0)/x.length};};
const times=[[],[]],stopTimes=[[],[]],candidateCounts=[];
for(let i=0;i<cases.length;i++){
  const [x,z]=cases[i],r=600+i%13*37;let arr=[],sarr=[];
  for(const j of i%2?[1,0]:[0,1]){
    const m=maps[j],t=performance.now();m._near=null;const q=m._roadsNear(x,z,r);times[j].push(performance.now()-t);arr[j]=q;
    const t2=performance.now();sarr[j]=j?nearMapStops(city,x,z,500):city.stops.filter(st=>Math.abs(st.x-x)<500&&Math.abs(st.z-z)<500&&st.lines.length);stopTimes[j].push(performance.now()-t2);
  }
  assert.deepEqual(arr[0],arr[1],`road near order case ${i}`);assert.deepEqual(sarr[0],sarr[1]);
  candidateCounts.push([...arr[1].values()].reduce((n,a)=>n+a.length,0));
}
// Long object, exact edges, negatives and same coordinates.
const boxes=[[-19000,-19000,19000,19000],[-480,-480,0,0],[0,0,0,0],[480,480,480,480],[-16000,500,-15950,800]];
const ix=new StaticViewIndex(boxes,a=>a);
for(const box of [...boxes,[-480,-480,-480,-480],[480,480,480,480],[0,0,0,0],[-40000,-40000,40000,40000]]){
  const [a,b,c,d]=box;
  assert.deepEqual(ix.rect(...box),boxes.filter(([x,z,u,v])=>!(u<a||x>c||v<b||z>d)));
}
function ctx(){
  const data=[],handler={get(o,k){
    if(k in o)return o[k];
    if(k==='measureText')return s=>{data.push(['measureText',s]);return {width:String(s).length*5.75};};
    return (...args)=>data.push([k,...args]);
  },set(o,k,v){data.push(['=',k,v]);o[k]=v;return true;}};
  return {data,ctx:new Proxy({},handler)};
}
let drawCommands=0,hash=createHash('sha256');
for(let i=0;i<27;i++){
  const [x,z]=cases[i*13],w=dimensions[i%3],h=dimensions[(i+1)%3];
  const big=i%3!==0,mode=['route','city','free'][Math.floor(i/3)%3];
  const opt={player:{x,z,h:i*.22,speed:i%19},route:baseStops.map(p=>({x:p.x,z:p.z})),stops:baseStops.map((p,j)=>({x:p.x,z:p.z,name:p.name,done:j<i,next:j===i%baseStops.length})),metro:true,view:{mode,cx:x,cz:z,scale:[.02,.04,.12,1.5][i%4]}};
  const a=ctx(),b=ctx(),oa=structuredClone(opt),ob=structuredClone(opt);
  maps[0].draw(a.ctx,w,h,big,oa);
  maps[1].draw(b.ctx,w,h,big,ob);
  assert.deepEqual(a.data,b.data,'Canvas command stream '+i);
  assert.deepEqual(oa.view,ob.view);
  hash.update(JSON.stringify(a.data));drawCommands+=a.data.length;
}
console.log(JSON.stringify({roads:city.edges.length,stops:num,centers:cases.length,candidateMean:stats(candidateCounts).mean,mapMs:times.map(stats),stopMs:stopTimes.map(stats),drawCases:27,drawCommands,drawSHA256:hash.digest('hex'),mapParity:true}));

// _static stub avoids building a Canvas texture: active site selection and
// exact 180/320/440 m transitions still execute the real controller.
const depots=city.busDepots,sets=[new OldDepot(new THREE.Group(),city),new NewDepot(new THREE.Group(),city)];
for(const m of sets){
  m._static=q=>{
    let r=m.groups.get(q.id);if(!r){r={g:new THREE.Group(),fine:{visible:false},batches:new Map()};r.g.name=q.id;m.groups.set(q.id,r);}
    if(!r.g.parent)m.root.add(r.g);return r;
  };
}
const selectTimes=[[],[]];
let selects=0;
for(let k=0;k<depots.length;k++){
  const site=depots[k];
  for(let i=0;i<50;i++){
    const x=site.x+([0,170,180,190,310,320,330,430,440,450,800][Math.floor(i/3)%11]),z=site.z+((i%9===0)?-50:0);
    const under=i%13===12,q={x,z};
    for(const j of i%2?[1,0]:[0,1]){
      const t=performance.now();sets[j].update(1/60,q,'low',under);selectTimes[j].push(performance.now()-t);
    }
    const report=m=>({active:m.active?.id??null,staticYards:m.stats.staticYards,groups:[...m.groups].map(([id,v])=>[id,!!v.g.parent,v.fine.visible]),root:m.root.children.map(g=>g.name)});
    assert.deepEqual(report(sets[0]),report(sets[1]),`depot selection ${k} ${i}`);
    selects++;
  }
}
console.log(JSON.stringify({depots:depots.length,selects,selectionMs:selectTimes.map(stats),siteParity:true}));

// Keep complete lot and all bus types. Test varying viewer/quality, roster
// identity changes and short range; override only full-asset synthesis so the
// geometry, instance fills, culling registrations and obstacle rows are real.
const site=[...depots].sort((a,b)=>b.bays.length-a.bays.length)[0];
const lot=[new OldDepot(new THREE.Group(),city),new NewDepot(new THREE.Group(),city)];
const yards=lot.map(m=>({g:m.root,batches:new Map(),capacity:site.bays.length}));
const count=[0,0];
for(let j=0;j<2;j++){
  const m=lot[j],old=m._batch;
  m._model=()=>null; // all rows use their actual mid/far prototype
  m._batch=(...args)=>{
    const pair=old.apply(m,args);
    for(const mesh of pair)if(!mesh._perfProbe){
      const set=mesh.setMatrixAt;mesh._perfProbe=true;mesh.setMatrixAt=(...a)=>{count[j]++;return set.apply(mesh,a);};
    }
    return pair;
  };
}
const types=['e12','b12','b8','e10'];
const rows=site.bays.map((bay,i)=>({id:10000+i,fleetId:10000+i,bayIndex:i,x:bay.x,z:bay.z,y:bay.y,h:bay.h,color:i%2?'#e28b22':'#248b46',typeKey:types[i%types.length]}));
const parkTimes=[[],[]];
for(let i=0;i<150;i++){
  const live=new Set(rows.filter((r,j)=>(j+i)%13===0).map(r=>String(r.fleetId)));
  const snapshot={buses:i%10===0?rows.slice(0,Math.ceil(rows.length*.8)):rows};
  const x=site.x+120*Math.sin(i*.04),z=site.z+105*Math.cos(i*.031),quality=i%3===0?'low':'high';
  for(const j of i%2?[1,0]:[0,1]){
    const t=performance.now();lot[j]._park(site,yards[j],snapshot,x,z,quality,live);parkTimes[j].push(performance.now()-t);
  }
  function page(m,y){
    return {key:m.key,stats:m.stats,obs:m.obstacles,mesh:[...y.batches].map(([key,pair])=>[key,pair.map(mesh=>({count:mesh.count,matrix:Array.from(mesh.instanceMatrix.array.subarray(0,mesh.count*16)),color:Array.from(mesh.instanceColor?.array.subarray(0,mesh.count*3)||[])}))])};
  }
  assert.deepEqual(page(lot[0],yards[0]),page(lot[1],yards[1]),'park matrices & obstacles '+i);
}
console.log(JSON.stringify({largestYard:site.name,bays:site.bays.length,parkSteps:150,parkMs:parkTimes.map(stats),matrixWrites:count,lotParity:true,scope:'full model synthesis stub, actual mid/far prototypes, no GPU'}));

// Exact full-asset state setters, using two prebuilt pose containers.
const full=[new OldDepot(new THREE.Group(),city),new NewDepot(new THREE.Group(),city)], calls=[[],[]];
for(let j=0;j<2;j++){
  const g=new THREE.Group(),f=full[j];let data={};
  for(const fn of ['setLivery','setFleetId','setDoor','setDriver','setLights','setDisplay'])g.userData[fn]=(...args)=>{data[fn]=args;calls[j].push(fn);};
  f.large.push({id:'test',type:'e12',group:g,used:false,data});
}
for(let i=0;i<200;i++){
  const bay=site.bays[0],row={...bay,color:i<80?'red':'blue',wrapId:'default',phase:i%40<20?'board':'wait',door:i%40<20?0:.45,driverOnboard:i%30<15};
  for(const f of full){f.runTime+=.14;f._model({id:'test',kind:'e12',bay,row},null,{canBuild:false});}
  const receipt=f=>{const a=f.large[0];return {data:a.data,pos:a.group.position.toArray(),rot:a.group.rotation.toArray(),id:a.id,used:a.used,stamp:a.stamp};};
  assert.deepEqual(receipt(full[0]),receipt(full[1]));
}
console.log(JSON.stringify({fullModelSetterCalls:calls.map(a=>a.length),fullPoseParity:true}));
