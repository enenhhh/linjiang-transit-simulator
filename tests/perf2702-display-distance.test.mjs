import assert from'node:assert/strict';import{createHash}from'node:crypto';
import{buildCity}from'../src/city.js';import{getMetroLayout}from'../src/metro/layout.js';import{prepLine,SEG,K,isUndergroundSection}from'../src/metro/render_track.js';import{MetroInterest}from'../src/metro/interest.js';
import{displayDistanceBelow as below,displayDistanceAbove as above,nearestDisplayPoint as near}from'../src/metro/render_distance.js';
let seed=20331;const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);Math.random=rnd;
let checks=0;for(let i=0;i<200000;i++){const r=.01+1200*rnd(),a=rnd()*6.283185307179586,t=i%3===0?r*(1+(rnd()-.5)*1e-13):r*rnd()*2,x=Math.sin(a)*t,z=Math.cos(a)*t;assert.equal(below(x,z,r),Math.hypot(x,z)<r);assert.equal(above(x,z,r),Math.hypot(x,z)>r);checks+=2;}
for(const x of [0,1e-300,1e-154,1e150,1e307,Infinity,NaN])for(const z of [0,1e-300,42,1e150,-1e308,Infinity,NaN])for(const r of [0,1e-300,1,1e8,1e150,1e307,Infinity,NaN,-1]){assert.equal(below(x,z,r),Math.hypot(x,z)<r);assert.equal(above(x,z,r),Math.hypot(x,z)>r);checks+=2;}
const city=buildCity(),LA=getMetroLayout(city),segInfo=[];
for(const P of [...LA.lines.values()].map(LL=>prepLine(LA,LL)))for(let k=0;k<P.nSeg;k++){const C=P.LL.C,s0=k*SEG,s1=Math.min(C.length,(k+1)*SEG),pts=[];for(let s=s0;s<=s1;s+=25){const p=C.at(s);pts.push([p.x,p.y,p.z])}let ug=false,surf=false;for(const R of P.runs)if(R.b>s0&&R.a<s1){if(isUndergroundSection(R.kind))ug=true;else surf=true}segInfo.push({key:P.LL.id+':'+k,pts,ug,surf});}
const interest=new MetroInterest(segInfo),places=[{x:3741,z:4701},...city.metro.stations.filter((_,i)=>i%4===0)],cam=[];
for(let i=0;i<1100;i++){const p=places[i%places.length];cam.push({x:p.x+(rnd()-.5)*400,z:p.z+(rnd()-.5)*400,surfaceOnly:i%3===0,under:i%3===1,hasMode:i%2===0,stR:i%5===0?450:340});}
const out={};let pointChecks=0;const loaded=new Map(segInfo.filter((_,i)=>i%37===0).map(I=>[I.key,{I}]));const hLoaded=new Set(city.metro.stations.filter((_,i)=>i%7===0).map(S=>S.id));
function scan(c,fast,check=false){const vals=[],jobs=[],free=[];for(const I of interest.ordered(c.x,c.z,770,loaded)){
 let d=Infinity,np=null;
 if(fast){const q=near(I.pts,c.x,c.z,out);d=q.d;np=q.np}else for(const p of I.pts){const dd=Math.hypot(p[0]-c.x,p[2]-c.z);if(dd<d){d=dd;np=p;}}
 vals.push([I.key,d,np]);if(check)pointChecks+=I.pts.length;
 }
 for(const S of city.metro.stations){
  const el=S.kind==='elevated',has=c.hasMode&&hLoaded.has(S.id),dx=S.x-c.x,dz=S.z-c.z;
  if(fast){if(has){if(above(dx,dz,el?800:c.stR+120))free.push(S.id)}else if((el||!c.surfaceOnly)&&below(dx,dz,el?700:c.stR))jobs.push([S.id,Math.hypot(dx,dz)]);}
  else{const d=Math.hypot(dx,dz),need=el?d<700:(!c.surfaceOnly&&d<c.stR);if(need&&!has)jobs.push([S.id,d]);else if(!need&&has&&d>(el?800:c.stR+120))free.push(S.id);}
 }
 return [vals,jobs,free];
}
for(const c of cam)assert.deepEqual(scan(c,true,true),scan(c,false));const cpu=()=>{const c=process.threadCpuUsage();return(c.user+c.system)/1000};const runs=[];
for(const k of 'ABBAABBAABBA'){const t=cpu();let n=0,s=0;for(const c of cam){const r=scan(c,k==='B');n+=r[0].length+r[1].length+r[2].length;for(const [_,d]of r[0])s+=d;}runs.push({k,ms:cpu()-t,n,s})}
assert(runs.every(r=>r.n===runs[0].n&&r.s===runs[0].s));
// Production-like paired loops: don't allocate a synthetic array for each
// geometry result just to time the arithmetic. Each side owns its grid
// cursor; alternating equal chronological camera blocks removes cache bias.
const grids={A:new MetroInterest(segInfo),B:new MetroInterest(segInfo)},scratch={};
function lean(c,fast,k){let n=0,sum=0;
 for(const I of grids[k].ordered(c.x,c.z,770,loaded)){
  let d=Infinity,np=null;
  if(fast){const q=near(I.pts,c.x,c.z,scratch);d=q.d;np=q.np}
  else for(const p of I.pts){const dd=Math.hypot(p[0]-c.x,p[2]-c.z);if(dd<d){d=dd;np=p}}
  if(np)sum+=d+np[0]*.0001+np[2]*.0001;n++;
 }
 for(const S of city.metro.stations){const el=S.kind==='elevated',has=c.hasMode&&hLoaded.has(S.id),dx=S.x-c.x,dz=S.z-c.z;
  if(fast){if(has){if(above(dx,dz,el?800:c.stR+120))n++}else if((el||!c.surfaceOnly)&&below(dx,dz,el?700:c.stR)){sum+=Math.hypot(dx,dz);n++;}}
  else{const d=Math.hypot(dx,dz),need=el?d<700:(!c.surfaceOnly&&d<c.stR);if(need&&!has){sum+=d;n++;}else if(!need&&has&&d>(el?800:c.stR+120))n++;}
 }
 return[n,sum];
}
for(const k of ['A','B'])for(let i=0;i<150;i++)lean(cam[i],k==='B',k);
const paired=[];
for(let j=0;j<100;j++){const from=(j*11)%cam.length,o={j};for(const k of j%2===0?'AB':'BA'){let n=0,sum=0,t=cpu();for(let z=0;z<44;z++){const r=lean(cam[(from+z)%cam.length],k==='B',k);n+=r[0];sum+=r[1]}o[k]={ms:cpu()-t,n,sum};}assert.equal(o.A.n,o.B.n);assert.equal(o.A.sum,o.B.sum);paired.push(o);}
const v={exact:true,thresholdChecks:checks,cameras:cam.length,segCount:segInfo.length,pointChecks,stations:city.metro.stations.length,runs,paired};console.log(JSON.stringify(v));
