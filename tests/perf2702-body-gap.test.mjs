import assert from'node:assert/strict';import{bodyWithinGap as fast}from'../src/traffic.js';
function original(a,len,wid,b){const delta=b.h-a.h,si=Math.sin(delta),co=Math.cos(delta),s=Math.abs(si),c=Math.abs(co),dx=b.x-a.x,dz=b.z-a.z,sn=Math.sin(a.h),cs=Math.cos(a.h),u=dx*sn+dz*cs,v=dx*cs-dz*sn;return Math.max(Math.abs(u)-(len+b.len*c+b.wid*s)*.5,Math.abs(v)-(wid+b.wid*c+b.len*s)*.5,Math.abs(u*co+v*si)-(b.len+len*c+wid*s)*.5,Math.abs(v*co-u*si)-(b.wid+wid*c+len*s)*.5);}
let s=55819;const r=()=>((s=Math.imul(s,1664525)+1013904223>>>0)/2**32),cpu=()=>{const x=process.threadCpuUsage();return(x.user+x.system)/1000};
const groups=[];let count=0,hit=0;
for(let i=0;i<1400;i++){
 const a={x:(r()-.5)*24000,z:(r()-.5)*24000,h:r()*6.28-3.14},len=[8,12,18][i%3],wid=2.55,sn=Math.sin(a.h),cs=Math.cos(a.h),limit=i%2?.35:.10,bs=[];
 for(let j=0;j<80;j++){
  const radius=j%5===0?8:40,b={x:a.x+(r()-.5)*radius,z:a.z+(r()-.5)*radius,h:r()*6.28-3.14,len:[4.7,1.8,7.2,12,18][j%5],wid:[1.8,.6,2.3,2.55,2.55][j%5]};
  const exp=original(a,len,wid,b)<limit,res=fast(a,len,wid,b,limit,sn,cs);assert.equal(exp,res);count++;if(exp)hit++;bs.push(b);
 }
 groups.push({a,len,wid,sn,cs,limit,bs});
}
for(const len of [0,-1,NaN,Infinity,4.7])for(const wid of [0,-1,NaN,Infinity,2])for(const h of [0,NaN,Infinity,Math.PI/2]){
 const a={x:0,z:0,h},b={x:3,z:1,h:0,len:4.7,wid:1.82};assert.equal(original(a,len,wid,b)<.1,fast(a,len,wid,b,.1));count++;
}
const runs=[];for(const k of 'ABBAABBAABBA'){let hits=0,t=cpu();for(let j=0;j<4;j++)for(const g of groups)for(const b of g.bs){if(k==='A'?original(g.a,g.len,g.wid,b)<g.limit:fast(g.a,g.len,g.wid,b,g.limit,g.sn,g.cs))hits++;}runs.push({k,ms:cpu()-t,hits});}
assert(runs.every(x=>x.hits===runs[0].hits));const out={count,hit,runs,exact:true};
console.log(JSON.stringify(out));
