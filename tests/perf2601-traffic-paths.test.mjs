// Exact planar sampling versus the normal full-pose path, including roundabout
// wrap, connected bus turn curves, live lane shift and predicted lane shifts.
import assert from 'node:assert/strict';
import { Traffic } from '../src/traffic.js';
const T=Object.create(Traffic.prototype);
T.city={edges:[{dir:{x:.6,z:.8}},{dir:{x:0,z:-1}}]};
const pts=[{x:0,y:2,z:0,edge:0,grade:.01},{x:6,y:2.2,z:8,edge:0},
  {x:12,y:2.4,z:16,edge:0},{x:15,y:3,z:20,edge:1},{x:14,y:3.1,z:23,edge:1},
  {x:8,y:2.8,z:18,edge:1},{x:0,y:2,z:0,edge:0}];
const polyLen=p=>p.reduce((c,q,i)=>(c.push(i?c[i-1]+Math.hypot(q.x-p[i-1].x,q.z-p[i-1].z):0),c),[]);
const same=(a,b)=>{for (const key of ['x','z','h','i']) assert.equal(a[key],b[key],key+' mismatch');};
let count=0;
for (const loop of [false,true]) {
  const cum=polyLen(pts),length=cum.at(-1),geo={pts,cum,length,loop};
  if(loop)cum._period=length;
  const jcPts=[{x:15,y:3,z:20},{x:14.5,y:3.05,z:22},{x:13,y:3,z:24},{x:7,y:2.8,z:18},{x:0,y:2,z:0}];
  const jcCum=polyLen(jcPts),L={s:loop?length-23:20,sExit:loop?length:38,closing:loop,edge:0,edgeOut:1,dirIn:1,dirOut:-1};
  const jc={L,cum:jcCum,pts:jcPts,len:jcCum.at(-1),offStart:-3.2,offEnd:-2.8,frozen:true};
  const sVals=[-10,-0,0,10-1e-9,10,10+1e-9,L.s,L.sExit,length,length+20,...cum,...cum.map(s=>s-1e-12),...cum.map(s=>s+1e-12)];
  for(const pi of [0,1,2,4,5])for(const off of [0,-3.2,.037,1.9])for(const predict of [false,true])for(const turn of [null,jc])for(const s0 of [0,25,length-6]) {
    const b={geo,_jc:turn,s:s0,pi,len:12,laneOffset:off,laneStep:-3.2,_meetOffset:.1};
    for(const s of sVals) {
      const full=T._busXZ(b,s,predict), scratch={sentinel:true};
      assert.equal(T._busXZ(b,s,predict,scratch,true),scratch);
      same(full,scratch);
      assert.equal(scratch.sentinel,true);
      count++;
    }
  }
  for(const pi of [0,1,2,4,5])for(const latExtra of [-1.1,0,.4])for(const latExtraOut of [-1.3,0,1.2]) {
    const a={pts,cum,pi,latExtra,latExtraOut};
    for(const s of sVals) {
      const full={}, plan={};
      T._turnPos(a,s,full);T._turnPos(a,s,plan,true);
      same(full,plan);
      count++;
    }
  }
}
console.log('PASS: '+count+' exact planar/full-pose x,z,heading,segment comparisons, including endpoints/negative distances/wrap/lateral offsets.');
