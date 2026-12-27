import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {getMetroLayout} from '../src/metro/layout.js';
import {prepLine, SEG, isUndergroundSection} from '../src/metro/render_track.js';
import {MetroInterest} from '../src/metro/interest.js';
// This is a search/geometry parity test against a literal full-scan oracle,
// not a GPU or FPS number. Real network, two directions, open ends and teleports.
const city=buildCity(),la=getMetroLayout(city), infos=[];
const stations=city.metro.stations;
let sampleN=0,positionChecks=0;
for(const LL of la.lines.values()){
  const P=prepLine(la,LL),C=LL.C;
  for(let i=0;i<P.nSeg;i++){
    const a=i*SEG,b=Math.min(C.length,a+SEG),pts=[];
    for(let s=a;s<=b;s+=25){const q=C.at(s);pts.push([q.x,q.y,q.z]);sampleN++;}
    let surf=false,ug=false;
    for(const r of P.runs)if(r.b>a&&r.a<b){if(isUndergroundSection(r.kind))ug=true;else surf=true;}
    infos.push({id:infos.length,pts,surf,ug});
  }
  for(const dir of [1,-1]){
    const k=dir>0?'+':'-',path=la.tripPath(LL.id,dir,k,k);
    for(let i=-2;i<=512;i++){
      const d=path.length*i/510,a=path.pointAt(d),b=path.positionAt(d,{});
      for(const k of ['x','y','z'])assert.equal(a[k],b[k]); positionChecks++;
    }
    for(const p of path.pieces)assert.deepEqual(path.byElement.get(p.elem),path.pieces.filter(x=>x.elem===p.elem));
  }
}
const index=new MetroInterest(infos);
let rng=7331,ran=()=>((rng=Math.imul(1664525,rng)+1013904223>>>0)/4294967296);
const cameras=[[0,0],[-1e-10,0],[384,384],[-384,-384],[12000,12000],[-12000,-12000]];
for(let i=0;i<540;i++){const st=stations[i%stations.length],o=i%3?250:5800;cameras.push([st.x+(ran()-.5)*o,st.z+(ran()-.5)*o]);}
let total=0,scheduled=0,unloads=0,exactCount=0,max=0;
const loadedById=new Map(),oracleLoaded=new Map();
function steps(list,loaded,x,z,segR,ugR,under,surfaceOnly,actual){
  const jobs=[],unloaded=[],details=[];
  for(const I of list){
    let d=Infinity,nearest=-1;
    for(let i=0;i<I.pts.length;i++){const p=I.pts[i],q=Math.hypot(p[0]-x,p[2]-z);if(q<d){d=q;nearest=i;}}
    const need=(I.surf&&d<segR)||(I.ug&&!surfaceOnly&&d<ugR&&(under||d<140)),has=loaded.has(I.id);
    if(need){if(!has){jobs.push([I.id,d,nearest]);loaded.set(I.id,{I});}}
    else if(has&&(d>(I.surf?segR:ugR)+120||(!(I.surf&&d<segR+120)&&I.ug&&!under&&d>200))){unloaded.push(I.id);loaded.delete(I.id);}
    if(loaded.has(I.id)&&d<180)details.push(I.id);
  }return [jobs,unloaded,details];
}
cameras.forEach(([x,z],i)=>{
  const segR=[650,650,120,800,900][i%5],ugR=420;
  const list=index.ordered(x,z,Math.max(segR,ugR)+120,loadedById);
  assert.equal(new Set(list).size,list.length);
  assert(list.every((v,j)=>!j||list[j-1].id<v.id));
  total+=list.length;max=Math.max(max,list.length);
  const A=steps(infos,oracleLoaded,x,z,segR,ugR,i%3===0,i%4===0,false);
  const B=steps(list,loadedById,x,z,segR,ugR,i%3===0,i%4===0,true);
  assert.deepEqual(B,A);assert.deepEqual([...loadedById.keys()],[...oracleLoaded.keys()]);
  scheduled+=A[0].length;unloads+=A[1].length;exactCount+=A[2].length;
});
console.log(JSON.stringify({lines:la.lines.size,segments:infos.length,samples:sampleN,cameras:cameras.length,fullScanCandidates:cameras.length*infos.length,indexCandidates:total,worstCandidates:max,scheduled,unloads,visibleDetailCount:exactCount,positionChecks,result:'exact: job order, nearest sample/tie, distances, retire decisions, loaded membership, detail visibility & both directions'}));
