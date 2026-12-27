// Exercise createBikeMesh and the far/near handoff used by Traffic._render.
import assert from 'node:assert/strict';
import {createBikeMesh} from '../src/vehicles.js';
const approx=(x,y,eps=1e-6)=>assert(Math.abs(x-y)<eps,`${x} vs ${y}`);
let poses=0,turns=0,peak=0,peakArm=0,peakKnee=0;
const results={};
for(const kind of ['bicycle','ebike','moto']){
  const bike=createBikeMesh(kind),u=bike.userData,r=u.rider,pose=r.userData;
  const geom=r.geometry,positions=geom.attributes.position.array;
  const pedal=kind==='bicycle';
  assert.equal(pose.pedalling,pedal);
  const far=u.setFar.lod;
  assert(far.geometry.attributes.color.array.every(Number.isFinite));
  for(const hz of [15,30,60,120]){
    const a={id:kind+hz,h:0,v:0,acc:0};
    const dt=1/hz;
    let dist=0;
    function tick(v,dv,turn=0){
      const before=pose.crank;
      dist+=v*dt;
      Object.assign(a,{h:a.h+turn*dt,v,acc:dv});
      const old={...a};
      u.setWheels(0,dist,a,dt);
      assert.deepEqual(a,old);
      assert.equal(positions,r.geometry.attributes.position.array);
      assert(positions.every(Number.isFinite));poses++;
      assert(Math.abs(pose.turn)<=.321&&Math.abs(pose.lean)<=.186);
      peak=Math.max(peak,Math.abs(pose.lean));
      const [l,rh]=pose.legs;
      for(const k of pose.legs){
        peakKnee=Math.max(peakKnee,Math.abs(k.hip.distanceTo(k.knee)-.451),Math.abs(k.knee.distanceTo(k.ankle)-.431));
        peakArm=Math.max(peakArm,Math.abs(k.shoulder.distanceTo(k.elbow)-.319),Math.abs(k.elbow.distanceTo(k.grip)-.324));
        assert(k.knee.z>Math.min(k.hip.z,k.ankle.z));
        if(pedal&&(k.s<0||pose.rest===0)){
          approx(k.foot.y,k.pin.y);approx(k.foot.z,k.pin.z);
          approx(Math.hypot(k.pin.y-.311,k.pin.z+.018),.166);
        }
        if(!pedal&&pose.rest===0)approx(k.foot.y,kind==='moto'?.243:.273);
        assert(k.foot.y>=0);
      }
      if(pedal){approx(l.pin.z+rh.pin.z,-.036);approx(l.pin.y+rh.pin.y,.622)}
      if(!v&&pose.rest===1){approx(rh.foot.y,.001);assert(l.foot.y>.12)}
      const delta=Math.atan2(Math.sin(pose.crank-before),Math.cos(pose.crank-before));
      return delta;
    }
    tick(0,0);approx(pose.rest,1);
    for(let i=0;i<hz;i++)tick((i+1)*2/hz,2);
    approx(pose.rest,0);
    let crank=0;
    for(let i=0;i<hz*4;i++)crank+=tick(4.2,0,i<hz?.32:i<hz*2?-.32:0);
    approx(crank,pedal?4*4.2/.785:0);
    if(pedal)turns+=crank/(2*Math.PI);
    for(let i=0;i<hz;i++)approx(tick(4.2-2*i/hz,-2),0);
    if(pedal)assert(pose.coast);
    for(let i=0;i<hz;i++)tick(0,-2.2);
    approx(pose.rest,1);
    const rev=geom.attributes.position.version;
    for(let i=0;i<hz;i++)tick(0,0);
    assert.equal(geom.attributes.position.version,rev,'unchanged parked vertex buffer');
    for(let i=0;i<hz;i++)tick(1.1,.4);
    approx(pose.rest,0);
    if(pedal)assert(!pose.coast);
    u.setFar(true);assert(far.visible&&!r.visible);
    u.setFar(false);assert(!far.visible&&r.visible);
    u.setWheels(0,0,{id:'next',v:0,h:2.8,acc:0},dt);
    approx(pose.lean,0);approx(pose.rest,1);
  }
  results[kind]={riderDraws:1,riderTriangles:geom.index.count/3,distantVehicleTriangles:far.geometry.index.count/3};
}
assert(peak>.05);assert(peakKnee<.00001);assert(peakArm<.00001);
console.log(JSON.stringify({poses,turns,peakLeanRad:peak,maxKneeLengthError:peakKnee,maxArmLengthError:peakArm,results},null,2));
