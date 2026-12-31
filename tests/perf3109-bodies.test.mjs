import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {BusPhysics as New} from '../src/physics.js';
import {BUS_TYPES} from '../src/vehicles.js';
import * as NewT from '../src/traffic.js';
const {BusPhysics:Old}=await import(pathToFileURL(resolve(process.argv[2],'src/physics.js')));
const OldT=await import(pathToFileURL(resolve(process.argv[2],'src/traffic.js')));
let seed=7331; const r=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
let oldReads=0,newReads=0,hits=0;
for(const key of ['b8','b12','b18','city_electric_6m']) for(let i=0;i<160;i++){
 const T=BUS_TYPES[key]; assert(T);
 const a=new Old(T),b=new New(T),h=r()*6.28;
 const z=r()*10,x=r()*10,y=i%3===0?5:0;
 const sample={speed:2+r()*8,lateralVel:r()-.5,yawRate:r()-.5,artAngle:(r()-.5)*.7};
 for(const p of [a,b]){p.reset(x,z,h,y,.02);Object.assign(p,sample);}
 for(const [idx,p] of [a,b].entries()){const original=p.getOBB.bind(p);p.getOBB=()=>{idx?newReads++:oldReads++;return original()};}
 const obbs=Array.from({length:13},(_,j)=>({x:x+(r()-.5)*25,z:z+(r()-.5)*25,y:j%4===0?y+6:y,h:r()*6.28,pitch:0,height:2,len:1+r()*7,wid:.5+r()*2,speed:r()*8,kind:'car'}));
 const sa=a.collideWith(obbs),sb=b.collideWith(obbs);
 if(sa>0)hits++;
 assert.equal(sa,sb,key);
 for(const k of ['x','z','h','y','yawRate','speed','lateralVel','lastYawKick','lastCollision'])assert.deepEqual(a[k],b[k],key+' '+k);
}
assert(newReads<oldReads);
console.log({cases:640,hits,oldReads,newReads});
const actor=(id,x,z)=>({id,x,z,h:.3,v:2,len:5,wid:2});
const car={...actor('c',-26,-12),kind:'sedan'},bike=actor('bike',2,7),bus={...actor('bus',0,20),roadNode:7,state:'dwell'};
const ped={...actor('ped',-19,15),mode:'waitCross',node:7,e:{id:4}},crossing={...actor('access',-8,-29),mode:'cross'},extra={...actor('extra',937,-11),v:99,acc:8};
const pl={...actor('player',1,0),speed:-3,acc:-9,bodyParts:[{x:1,z:0,h:.3,len:4,wid:2},{x:1,z:-4,h:.3,len:4,wid:2},{x:1,z:-2,h:.3,len:1,wid:2}]};
const input={cars:[car],bikes:[bike],buses:[bus],peds:[ped],extraObstacles:[extra],_paxSys:{accessWalkers:[{crossing}]},settings:{},player:pl,_crossLaneStoppedBody:()=>true};
const make=({Traffic,SpatialHash})=>Object.assign(Object.create(Traffic.prototype),input,{hash:new SpatialHash(25),obstacles:[],signals:null});
const a=make(OldT),b=make(NewT),prior=new Set(),fresh=new Set();
const fields=o=>[o.ref.id,o.kind,o.x,o.y,o.z,o.h,o.pitch,o.height,o.len,o.wid,o.speed,o.acc];
for(let i=0;i<5;i++){
 for(const v of [car,bike,bus,ped,crossing]){v.x+=8;v.z-=7;v.v=i*.2;v.h+=.1;v.pitch=i%2?-.12:undefined;v.y=i%2?1:undefined;v.acc=i;}
 for(const t of [a,b])t._rebuildHash(pl);
 assert.deepEqual(b.obstacles.map(fields),a.obstacles.map(fields));
 for(const [x,z,r] of [[0,0,1000],[0,0,60],[7,3,12],[937,-11,2]])for(const v of [false,true]){
  const f=t=>t.hash.query(x,z,r,[],v).map(fields);
  assert.deepEqual(f(b),f(a));
 }
 for(const o of a.hash.query(0,0,1000))prior.add(o);
 for(const o of b.hash.query(0,0,1000))fresh.add(o);
 assert.equal(b.hash.query(0,0,1000).filter(o=>o.ref===pl).length,3);
}
const old=b.obstacles.find(o=>o.ref===car);const replacement={...car};
input.cars[0]=replacement;b._rebuildHash(pl);assert.equal(old.ref,car);assert.notEqual(b.obstacles.find(o=>o.ref===replacement),old);
assert.equal(fresh.size,prior.size);
console.log({snapshots:5,queries:40,oldUnique:prior.size,newUnique:fresh.size,playerParts:3,sameIdReplacement:true});
