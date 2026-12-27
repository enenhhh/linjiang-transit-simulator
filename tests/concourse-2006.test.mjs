// Whole-city procedural layouts, service cycles, clearance and render ownership.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {buildCity} from '../src/city.js';
import {getMetroLayout} from '../src/metro/layout.js';
import {stationWalk} from '../src/metro/walk.js';
import {metroPlan,hubPlan,sample,clearSegment} from '../src/indoor_flow.js';
import {publicHalls} from '../src/hub_layout.js';
import {IndoorPeople} from '../src/indoor_people.js';
const city=buildCity(),LA=getMetroLayout(city);
const report={halls:[],stations:0,concoursePlans:0,gateBanks:0,expectedBanks:0,maxPlan:0,gateSegments:0};
function survey(p,name,steps,dt,hall=null){
  const modes=new Set(),n=p.people.length;
  let closest=Infinity,maxSpeed=0,samples=0,minPair='';
  for(let i=0;i<steps;i++){
    for(const a of p.people){
      const x=a.x,z=a.z;
      sample(a,i*dt);samples++;
      assert(Number.isFinite(a.yaw)&&Number.isFinite(a.x+a.z+a.sit));
      if(i>0)assert((a.x-x)**2+(a.z-z)**2<(dt*2.35)**2,name+' position jump');
      modes.add(a.mode);maxSpeed=Math.max(maxSpeed,a.speed);
      if(hall)for(const o of hall.items){
        if(o.type==='bench'&&(a.role==='seat'||a.role==='reader'))continue;
        if(Math.abs(o.x-a.x)<o.w*.5+.29&&Math.abs(o.z-a.z)<o.d*.5+.29)
          throw Error(name+' furniture '+o.type+' / '+a.id);
      }
      for(let j=0;j<a.id;j++){
        const b=p.people[j],dx=b.x-a.x,dz=b.z-a.z,d2=dx*dx+dz*dz;
        if(d2<closest){closest=d2;minPair=a.role+' '+a.id+' / '+b.role+' '+b.id}
      }
    }
  }
  if(closest<.48**2)throw Error(name+' clearance '+Math.sqrt(closest)+' '+minPair);
  assert(modes.has('walk'));assert(modes.has('queue'));assert(modes.has('wait'));
  return {name,people:n,minimumSpacing:Math.sqrt(closest),maxSpeed,samples,modes:[...modes]};
}
function verifyRender(p){
  const root=new THREE.Group(),crowd=new IndoorPeople(root,p);
  root.updateMatrixWorld(true);
  const cam=new THREE.PerspectiveCamera(64,1.9,.1,85);
  cam.position.set(1,1.68,1);cam.lookAt(0,1.56,-13);cam.updateMatrixWorld();
  crowd.advance(.05,1,1,0);
  crowd.forView(cam);
  const near=crowd.people.geometry,far=crowd.distant.geometry;
  assert(crowd.visibleCount>0&&near.instanceCount>0&&far.instanceCount>0);
  assert.equal(crowd.visibleCount,near.instanceCount+far.instanceCount);
  assert.equal(crowd.visibleCount,crowd.shadows.geometry.instanceCount);
  assert(near.index.count<1000&&far.index.count<near.index.count*.6);
  assert.equal(crowd.group.children.length,3);
  report.geometry={near:near.index.count/3,far:far.index.count/3,contact:crowd.shadows.geometry.index.count/3};
  cam.position.z=140;cam.updateMatrixWorld();crowd.forView(cam);
  assert.equal(crowd.visibleCount,0);
  let disposed=0;
  for(const g of [near,far,crowd.shadows.geometry,crowd.people.material,crowd.shadows.material])g.addEventListener('dispose',()=>disposed++);
  crowd.dispose();assert.equal(disposed,5);assert.equal(root.children.length,0);
}
for(const h of publicHalls(city)){
  const p=hubPlan(h),result=survey(p,h.id,2700,.08,h);
  assert(result.modes.includes(h.air?'checkin':'security'));
  assert(result.modes.includes('seat'));
  const reader=p.people.find(a=>a.role==='reader'),poses=new Set();
  for(let i=0;i<700;i++)poses.add(sample(reader,i*.1).mode);
  assert(poses.has('seat')&&poses.has('walk')&&poses.has('wait'));
  report.halls.push(result);verifyRender(p);
}
let samples=0,closest=Infinity,maxSpeed=0;
for(const st of LA.stations){
  const sw=stationWalk(LA,st.id,city);
  report.stations++;
  const original=sw.gates.map(g=>g.flap?.on);
  for(const lid of st.lines){
    const expected=new Set(sw.gates.filter(g=>g.kind==='line'&&g.lineId===lid).map(g=>g.u)).size;
    const p=metroPlan(sw,lid),F=sw.per[lid].F;
    report.concoursePlans++;report.expectedBanks+=expected;report.gateBanks+=p.banks;
    assert.equal(p.banks,expected,st.name+' '+lid);
    report.maxPlan=Math.max(report.maxPlan,p.people.length);
    assert(p.people.length<=80);
    for(const r of p.routes)for(const a of r.nodes){
      const b=a.next;
      assert(clearSegment(sw,p.y,F.x+a.x,F.z+a.z,F.x+b.x,F.z+b.z,r.bank?.[0],r.bank?.[1],.276),st.name+' '+lid+' / '+r.role);
      if(r.bank)report.gateSegments++;
    }
    const record=survey(p,st.name+'/'+lid,640,.125);
    assert(record.modes.includes('tap'));
    samples+=record.samples;closest=Math.min(closest,record.minimumSpacing);
    maxSpeed=Math.max(maxSpeed,record.maxSpeed);
  }
  assert.deepEqual(sw.gates.map(g=>g.flap?.on),original);
}
Object.assign(report,{metroSamples:samples,metroMinimumSpacing:closest,maxMetroSpeed:maxSpeed});
assert.equal(report.stations,116);assert.equal(report.concoursePlans,149);
assert.equal(report.gateBanks,279);
console.log(JSON.stringify(report,null,2));
