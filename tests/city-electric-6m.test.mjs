import assert from 'node:assert/strict';
import {BUS_TYPES,createBusMesh,createBusShell,disposeObject3D} from '../src/vehicles.js';
import {BusPhysics,obbOverlap} from '../src/physics.js';

const key='city_electric_6m', t=BUS_TYPES[key];
const noop=()=>{},pix=(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),grad=()=>({addColorStop:noop});
const ctx=new Proxy({createImageData:pix,getImageData:(x,y,w,h)=>pix(w,h),createLinearGradient:grad,
  createRadialGradient:grad,measureText:v=>({width:v.length*8})},{get:(o,k)=>o[k]??noop});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const near=(a,b,tol=.0001)=>assert(Math.abs(a-b)<tol,[a,b].join(' ≠ '));
const report={}, round=x=>Number(x.toFixed(3));
const dt=1/120;

function measure(id) {
  const T=BUS_TYPES[id],bus=createBusMesh(id),ud=bus.userData,shell=createBusShell(id);
  const stats=g=>{
    let meshes=0,tris=0;
    g.traverseVisible(o=>{
      if(!o.isMesh||o.isInstancedMesh&&!o.count)return;
      meshes++;
      tris+=(o.geometry.index||o.geometry.attributes.position).count/3*(o.isInstancedMesh?o.count:1);
    });
    return {meshes,tris};
  };
  const detail=stats(bus),far=stats(shell);
  if(id===key){
    assert(far.tris<2000);
    near(t.length,t.frontOverhang+t.wheelbase+t.rearOverhang);
    assert.deepEqual(ud.doorLocal.map(p=>p.z),t.doorAt);
    assert.deepEqual(shell.userData.doorLocal.map(p=>p.z),t.doorAt);
    assert.equal(ud.seats.length,12);assert.equal(t.maxPassengers,18);
    const front=bus.getObjectsByProperty('name','frontWheel'),rear=bus.getObjectsByProperty('name','rearWheel');
    assert.equal(front.length,2);assert.equal(rear.length,2);
    for(const w of front)near(w.position.z,t.length/2-t.frontOverhang);
    for(const w of rear)near(w.position.z,-t.length/2+t.rearOverhang);
    ud.setWheels(t.maxSteer,2);
    for (const w of front) near(t.wheelbase/Math.tan(-w.rotation.y)-w.position.x,4.95);
    for(const w of rear)near(w.rotation.y,0);
    ud.setPassengers(t.maxPassengers,5);assert.equal(bus.getObjectByName('busPaxSit').count,12);
    assert.equal(bus.getObjectByName('busPaxStand').count,6);
    ud.setPassengers(0);assert.equal(bus.getObjectByName('busPaxSit').count,0);
    ud.setLights({head:true,brake:true,turnL:true,blink:false});assert.equal(ud.lamps.head.length,4);
    for(const level of [1,2,0])ud.setRoadDetail(level);
    assert.equal(shell.getObjectsByProperty('name','farLOD').length,1);
    assert.equal(bus.getObjectByName('farLOD').geometry,shell.getObjectByName('farLOD').geometry);
    assert.equal(ud.doors[0].leaves.length,2);
    for(let i=0;i<=50;i++){
      ud.setDoor(0,i/50);
      for(const l of ud.doors[0].leaves){
        const q=l.pivot.children[0];
        for(let k=0;k<=20;k++){
          const z=q.position.z+l.lw*(k/20-.5), x=l.pivot.position.x+Math.sin(l.pivot.rotation.y)*z;
          const y=l.pivot.position.z+Math.cos(l.pivot.rotation.y)*z;
          for(const seat of ud.seats)assert(Math.abs(x-seat.x)>.24||Math.abs(y-seat.z)>.27);
        }
      }
    }
  }
  disposeObject3D(bus);disposeObject3D(shell);
  const car=new BusPhysics(T);
  const o=car.getOBB();
  for(const heading of [0,.7,Math.PI/2])for(const sign of [-1,1])for(const end of [false,true]){
    car.h=heading;
    const sample=d=>{const s=sign*((end?o.len:o.wid)*.5+d);
      return obbOverlap(car.getOBB(),{x:s*(end?Math.sin(heading):Math.cos(heading)),
        z:s*(end?Math.cos(heading):-Math.sin(heading)),len:.02,wid:.02,h:heading});
    };
    assert(sample(.005));assert(!sample(.015));
  }
  car.reset(0,0,0);car.speed=2;
  assert(car.collideWith([{x:0,z:o.len/2+.04,h:0,wid:4,len:.1,mass:1e6}])>1);
  assert(car.speed<.1);
  // 平路，停车打满，闭环油门保持 2 m/s。逐帧取四角在路面上的外包络。
  car.reset(0,0,0);
  for(let i=0;i<240;i++)car.step(dt,{steer:1,handbrake:true});
  let minX=0,maxX=0,maxZ=0,quarter,offset;
  for(let i=0;i<4000&&car.h>-Math.PI;i++){
    car.step(dt,{steer:1,throttle:Math.min(1,.16+Math.max(0,2-car.speed)*2)});
    if(!quarter&&car.h<=-Math.PI/2){quarter=car.rollDist;offset=car.x;}
    for(const x of [-o.wid/2,o.wid/2])for(const z of [-o.len/2,o.len/2]){
      const u=car.x+Math.cos(car.h)*x+Math.sin(car.h)*z;
      minX=Math.min(minX,u);maxX=Math.max(maxX,u);
      maxZ=Math.max(maxZ,car.z-Math.sin(car.h)*x+Math.cos(car.h)*z);
    }
  }
  assert(car.h<=-Math.PI);
  const turn={quarterArc:round(quarter),lateral90:round(-offset),span180:round(maxX-minX),
    centerShift180:round(-car.x),noseReach:round(maxZ),tailSwing:round(maxX-o.wid/2)};
  function brake(grip) {
    const c=new BusPhysics(T); c.speed=40/3.6;
    for(let i=0;i<1200&&c.speed>.001;i++)c.step(dt,{brake:1},{grip});
    assert.equal(c.speed,0); return round(c.rollDist);
  }
  function launch(pax){
    const c=new BusPhysics(T);
    for(let i=0;i<480;i++)c.step(dt,{throttle:1},{loadMass:pax*65});
    return round(c.speed*3.6);
  }
  const data={obb:[o.len,o.wid,o.height],steerDeg:round(car.maxSteer*180/Math.PI),...turn,
    dryStop40:brake(1),wetStop40:brake(.52),emptyAt4s:launch(0),fullAt4s:launch(T.maxPassengers),detail,far};
  assert(data.wetStop40>data.dryStop40&&data.emptyAt4s>data.fullAt4s);
  return data;
}
for(const k of [key,'b8','e10'])report[k]=measure(k);
for(const k of ['b8','e10'])for(const m of ['span180','noseReach','quarterArc','tailSwing'])
  assert(report[key][m]<report[k][m],m);
console.log(JSON.stringify(report,null,2));
