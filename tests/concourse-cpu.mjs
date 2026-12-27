// Warm microbenchmark, off-screen. Measures JS animation and bounds only,
// never mobile GPU, renderer submission, physics, loading or FPS.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import * as THREE from 'three';
import {createBikeMesh} from '../src/vehicles.js';
import {IndoorPeople} from '../src/indoor_people.js';
import {hubPlan} from '../src/indoor_flow.js';
import {publicHalls} from '../src/hub_layout.js';
import {buildCity} from '../src/city.js';
const prior=process.argv[2]?(await import(pathToFileURL(resolve(process.argv[2]+'/src/vehicles.js')))).createBikeMesh:null;
const run=fn=>{
  for(let k=0;k<500;k++)fn();
  const times=[];
  for(let i=0;i<23;i++){
    const t=performance.now();for(let j=0;j<240;j++)fn();
    times.push((performance.now()-t)/240);
  }
  times.sort((a,b)=>a-b);
  return {medianMs:times[11],p95BlockMs:times[21]};
};
const testBike=f=>{
  const bikes=Array.from({length:8},(_,i)=>({m:f('bicycle'),actor:{id:i,v:3.5+i*.18,h:0,acc:0},s:i}));
  return run(()=>{
    for(const b of bikes){
      b.s+=b.actor.v/30;
      b.m.userData.setWheels(0,b.s,b.actor,1/30);
      b.m.updateMatrixWorld(true);
    }
  });
};
const results={};
if(prior)results.eightBikes2005=testBike(prior);
results.eightBikes2006=testBike(createBikeMesh);
for(const h of publicHalls(buildCity())){
  const scene=new THREE.Group(),crowd=new IndoorPeople(scene,hubPlan(h));
  scene.updateMatrixWorld(true);
  const cam=new THREE.PerspectiveCamera(65,2.16,.1,100);
  cam.position.set(h.air?17:22,1.62,-2);cam.lookAt(4,1.6,-16);cam.updateMatrixWorld(true);
  results[h.id]=run(()=>{crowd.advance(1/30,cam.position.x,-2,0);crowd.forView(cam)});
  results[h.id].total=crowd.plan.people.length;
  crowd.dispose();
}
console.log(JSON.stringify(results,null,2));
