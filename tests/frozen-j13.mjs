// node tests/frozen-j13.mjs <1912 telemetry.json>
// Replay the exact pre-step pedestrian and bus pose from the browser. No continued simulation.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildCity} from '../src/city.js';
import {Traffic} from '../src/traffic.js';
import {SignalSystem} from '../src/signals.js';
const rows=JSON.parse(readFileSync(process.argv[2])),k=rows.findIndex(a=>Math.abs(a.t-60.95)<.001);
const pre=rows[k-1],step=rows[k],p0=pre.info.ped.find(p=>p.id==='p539');
const c=buildCity(20261029),T=new Traffic(null,c,new SignalSystem(c,365102),{driverSeed:365102});
const b=T.addRideBus(c.lines.find(l=>l.name==='102路').id,'auto','b12',false,{pace:8,lane:5,horn:6});
const L=b.geo.lines.find(l=>l.node===6780);
Object.assign(b,{s:pre.s,x:pre.x,z:pre.z,h:pre.h,v:pre.v,pi:0,laneOffset:pre.info.lane,laneStep:pre.info.step});
const e=c.edges[p0.e],A=c.nodes[e.a],u=(p0.x-A.x)*e.dir.x+(p0.z-A.z)*e.dir.z;
const p={...p0,e,u,du:Math.sign(Math.sin(p0.h)*e.dir.x+Math.cos(p0.h)*e.dir.z)};
T.peds.push(p);
function check(label,keep,bend=L) {
 T._rebuildHash(null);
 const q=T.probe(b,b.x,b.z,b.h,40,b.wid,b.len,0,false,bend);
 console.log(label,q.obj?.ref.id,q.gap);
 assert.equal(!!q.obj,keep);
 return q;
}
const raw=check('legacy tangent',true,null);
assert(Math.abs(raw.gap-step.info.probes[0][7])<1e-8);
check('verified walkway',false);
for(const mode of ['cross','waitCross']){p.mode=mode;check(mode,true);}
p.mode='walk';p.directed=true;check('directed',true);p.directed=false;
for(const key of ['artic','laneOffset','_latV','_jc','_meetOffset','_roadSeam']){
 const old=b[key];b[key]=1;check(key,true);b[key]=old;
}
const f=T._flowBend;T._flowBend=()=>false;check('not a continuous bend',true);T._flowBend=f;
T.extraObstacles.push({id:'next parked car',kind:'sedan',x:b.x+21*Math.sin(b.h),z:b.z+21*Math.cos(b.h),h:b.h,y:0,len:4.7,wid:1.82});
assert.equal(check('next candidate',true).obj.ref.id,'next parked car');
