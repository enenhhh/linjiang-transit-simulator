// Headless production mesh transforms vs road-index obstacle poses, including both terminal crossovers.
// For a matched 2908 reference: node tests/tram-body-2909.test.mjs --baseline=/path/to/2908
import assert from 'node:assert/strict';
import {resolve,dirname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const old=process.argv.find(x=>x.startsWith('--baseline='))?.slice(11);
const root=old?resolve(old):resolve(dirname(fileURLToPath(import.meta.url)),'..');
const imp=n=>import(pathToFileURL(root+'/src/'+n+'.js'));
const [{T1,pose,createTrain,tramBodyParts},{updateTrain,THREE},{TramNetwork},{SpatialHash}]=await Promise.all(['tram/ops','tram/model','tram/network','traffic'].map(imp));
const traffic={signals:{},city:{nodes:[]},obstacles:[],extraObstacles:[],hash:new SpatialHash()},net=new TramNetwork(traffic);
const shape=()=>({people:[],dest:{draw(){}},parts:[-1,0,1].map(end=>({end,g:new THREE.Group(),doors:[]}))});
const mesh=shape(),t=createTrain(0,1,true),stats={normal:{n:0,h:0,center:0},cross:{n:0,h:0,center:0}};
const dh=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b))),tol=1e-9;
function sample(s,dir,cross,stats){
 Object.assign(t,{s,dir,cross});traffic.extraObstacles.length=0;
 net._submitBody(t);updateTrain(mesh,t,36000);assert.equal(traffic.extraObstacles.length,3);
 for(const [i,obs] of traffic.extraObstacles.entries()){
  const g=mesh.parts[i].g,l=pose(t,i*10-15),r=pose(t,i*10-5);
  const hr=Math.atan2(r.x-l.x,r.z-l.z);
  assert(dh(g.rotation.y,hr)<tol&&Math.hypot(g.position.x-(l.x+r.x)/2,g.position.z-(l.z+r.z)/2)<tol,'visible geometry moved');
  assert.equal(obs.len,10);assert.equal(obs.wid,2.56);
  stats.n++;stats.h=Math.max(stats.h,dh(obs.h,g.rotation.y)*180/Math.PI);stats.center=Math.max(stats.center,Math.hypot(obs.x-g.position.x,obs.z-g.position.z));
 }
}
for(const dir of [1,-1]){
 for(let s=0;s<=T1.len;s+=5)sample(s,dir,false,stats.normal);
 for(let k=0;k<=115;k+=.25)sample(dir===1?k:T1.len-k,dir,true,stats.cross);
}
if(old){assert(stats.cross.h>8);assert(stats.normal.h>2)}else for(const v of Object.values(stats)){assert(v.h<tol&&v.center<tol)}
Object.assign(t,{s:44.25,dir:1,cross:true});traffic.extraObstacles.length=0;net._submitBody(t,true);
const shots=traffic.obstacles.slice(),original=shots.map(o=>[o.h,o.x,o.z]);assert.equal(shots.length,3);
for(const o of shots)assert(traffic.hash.query(o.x,o.z,6,[]).includes(o),'late road hash missing a section');
// Snapshot geometry may be retained by road users while the tram moves or reverses.
if(tramBodyParts){const first=tramBodyParts(t);assert.equal(first,tramBodyParts(t));}
t.s+=4;t.dir=-1;t.cross=false;updateTrain(mesh,t,36001);
assert.deepEqual(shots.map(o=>[o.h,o.x,o.z]),original);
for(const s of [44.25,5200.5])for(const dir of [1,-1]){
 const pr={s,dir,cross:false},back=pose(pr,-5),front=pose(pr,5);
 const x=(front.x+back.x)*.5,z=(front.z+back.z)*.5,h=Math.atan2(front.x-back.x,front.z-back.z);
 const intruder={x,z,h,len:.6,wid:.5,kind:'ped'};
 traffic.obstacles=[intruder];traffic.extraObstacles=[];assert.equal(net._clear(s,dir),false);
 intruder.x=x+Math.cos(h)*9;intruder.z=z-Math.sin(h)*9;assert.equal(net._clear(s,dir),true);
}
console.log(JSON.stringify({scope:'two-way full line, 5m; terminal 0..115m, 0.25m; three 10m sections. Degrees, metres.',baseline:!!old,stats,lateHash:shots.length,keptSnapshots:true,spawnClearanceProbes:8}));
