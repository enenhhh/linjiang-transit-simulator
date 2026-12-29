// Production physics/driver radar + actual b18 shell transforms + traffic spatial index.
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {BusPhysics,obbOverlap} from '../src/physics.js';
import {BUS_TYPES,createBusMesh} from '../src/vehicles.js';
import {Game} from '../src/game.js';
import {Traffic,SpatialHash} from '../src/traffic.js';
import {advanceArticulation} from '../src/player_artic.js';
import {localDoors} from '../src/door_geometry.js';
const pixels=(w,h)=>({data:new Uint8ClampedArray(w*h*4),width:w,height:h}),noop=()=>{},gradient=()=>({addColorStop:noop});
const ctx=new Proxy({createImageData:pixels,getImageData:(x,y,w,h)=>pixels(w,h),createLinearGradient:gradient,createRadialGradient:gradient,measureText:t=>({width:t.length*8})},{get:(o,k)=>o[k]??noop});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const T=BUS_TYPES.b18,A=T.artic,p=new BusPhysics(T),dt=1/60,rad=x=>x*Math.PI/180,deg=x=>x*180/Math.PI;
const drive=(v,phi)=>{for(let i=0;i<120;i++)phi=advanceArticulation(phi,v,0,A,dt);return deg(phi)};
const forward=drive(2,rad(20)),reverse=drive(-2,rad(20));assert(forward>9&&forward<9.2&&reverse>42&&reverse<42.5);
for(const speed of [-2,2]) {
 p.reset(0,0,0);p.speed=speed;p.artAngle=rad(20);for(let k=0;k<120;k++)p.step(dt,{gear:'N'});
 assert(speed>0?p.artAngle<rad(20):p.artAngle>rad(20));assert.equal(Math.sign(p.speed),Math.sign(speed));
}
p.reset(0,0,0);assert.equal(p.artAngle,0);p.artAngle=.52;p.step(1/30,{gear:'N',handbrake:true});assert.equal(p.artAngle,.52);
const m=createBusMesh('b18'),parts=m.children,rpart=parts[1].children[0];
let maxDeviation=0,geometryCases=0;
for(const h of [0,1.3,2.9])for(const pitch of [-.1,0,.13])for(const phi of [-.87,-.4,0,.5,.88]){
 p.reset(21,-73,h,2,pitch);p.artAngle=phi;m.rotation.set(-pitch,h,0,'YXZ');m.position.set(21,2,-73);m.userData.setArticulation(phi);m.updateMatrixWorld(true);
 const boxes=p.articulatedBodies();
 for (const [mesh,box,len] of [[parts[0],boxes[0],A.front],[rpart,boxes[1],A.rear]]) {
   const center=mesh.localToWorld(new Vector3());const tip=mesh.localToWorld(new Vector3(0,0,len/2));
   maxDeviation=Math.max(maxDeviation,Math.hypot(center.x-box.x,center.y-box.y,center.z-box.z),Math.hypot(tip.x-box.x-Math.sin(box.h)*box.len/2,tip.z-box.z-Math.cos(box.h)*box.len/2));
 }
 geometryCases++;
}
assert(maxDeviation<1e-9,maxDeviation);
const obstacle=(x,z,h=0)=>({x,z,h,y:0,wid:.15,len:.15,height:2,mass:1e9,kind:'barrier'});
const place=()=>{p.reset(0,0,0);p.artAngle=rad(30)};
const post=obstacle(-3.5,-7.712177826491072),ghost=obstacle(0,-8.4);
const g={phys:p,_radarT:1,audio:{}}; 
function testPost(o,goal){
 place();const old=!!obbOverlap(p.getOBB(),o);
 Game.prototype.updateRadar.call(g,[o],'R',dt);const rear=g.radar.rear;
 p.collideWith([o]);const shift=Math.hypot(p.x,p.z);
 assert.equal(shift>1e-6,goal);assert.equal(rear===0,goal);assert.notEqual(old,goal);
 return {singleBox2908:old,corrected:shift>1e-6,rearRadarM:rear};
}
const contact=testPost(post,true),clear=testPost(ghost,false);
place();const B=p.articulatedBodies()[1];const behind=obstacle(B.x-Math.sin(B.h)*(B.len/2+2+.075),B.z-Math.cos(B.h)*(B.len/2+2+.075),B.h);
Game.prototype.updateRadar.call(g,[behind],'R',dt);assert.equal(g.radar.rear,2);
behind.y=10;Game.prototype.updateRadar.call(g,[behind],'R',dt);assert.equal(g.radar.rear,null);
const joint=obstacle(0,-1.65);p.artAngle=0;p.collideWith([joint]);assert(Math.hypot(p.x,p.z)>.01);
place();const t=Object.assign(Object.create(Traffic.prototype),{cars:[],buses:[],bikes:[],peds:[],obstacles:[],extraObstacles:[],hash:new SpatialHash(22)}),player={...p,len:18,wid:T.width,bodyParts:p.articulatedBodies()};
t._rebuildHash(player);const found=t.hash.query(0,0,22,[]).filter(o=>o.kind==='player');assert.equal(found.length,3);assert(found.some(o=>obbOverlap(o,post)));assert(!found.some(o=>obbOverlap(o,ghost)));
const rigid=new BusPhysics(BUS_TYPES.b12);assert.equal(rigid.articulatedBodies(),null);assert.equal(rigid.collideWith([post]),0);
console.log(JSON.stringify({actualForwardDeg:forward,actualReverseDeg:reverse,meshCases:geometryCases,maxMeshDeviationM:maxDeviation,rearOccupied:contact,foldedEmpty:clear,bumperGapM:2,otherDeckSuppressed:true,spatialHashPlayerParts:found.length}));
