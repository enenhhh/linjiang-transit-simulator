import assert from 'node:assert/strict';
import { LANDMARKS } from '../src/city_plan.js';
import { buildLandmarks } from '../src/city_landmarks.js';
import { facadeGeometry, facadeVisible, FACADE_IDS } from '../src/city_facades.js';

const info = [];
for (const id of FACADE_IDS) {
  const lm = LANDMARKS.find(l => l.id===id);
  assert.ok(lm,id);
  const {geom,signs} = facadeGeometry(lm);
  const p=geom.getAttribute('position'), v=p.array;
  assert.ok(p.count>0 && p.count%3===0);
  assert.ok(p.count/3<1500,id+' near geometry');
  for (let i=0;i<v.length;i+=3) {
    assert(Number.isFinite(v[i]+v[i+1]+v[i+2]));
    const c=Math.cos(lm.rot||0),s=Math.sin(lm.rot||0),x=v[i]-lm.x,z=v[i+2]-lm.z;
    assert(x*c-z*s>=lm.res[0][0]-1 && x*c-z*s<=lm.res[0][1]+1,id+' outside footprint');
    assert(x*s+z*c>=lm.res[1][0]-1 && x*s+z*c<=lm.res[1][1]+1,id+' outside footprint');
  }
  assert(signs.length&&signs.every(s=>s.text[0]&&s.y>3));
  const far = {lm,radius:310,root:{visible:false}};
  assert(facadeVisible(far,{x:lm.x+195,z:lm.z},false));
  assert(!facadeVisible(far,{x:lm.x+750,z:lm.z},false));
  assert(!facadeVisible(far,{x:lm.x,z:lm.z},true));
  assert(!facadeVisible(far,{x:lm.x+317,z:lm.z},false));
  far.root.visible=true;
  assert(facadeVisible(far,{x:lm.x+317,z:lm.z},false),'hysteresis');
  for(const m of signs)assert(!m.text[0].includes('undefined'));
  info.push([lm.name,p.count/3,signs.length]);
  geom.dispose();
}
for(const id of ['mall','mall2','hosp']) {
 const lm=LANDMARKS.find(l=>l.id===id), L=buildLandmarks({landmarks:[lm],edges:[]});
 assert.equal(L.lit.getAttribute('position').count,0,id+' exterior not full-size emissive');
 L.lit.dispose(); L.main.dispose(); L.glass.dispose();
}
console.log('facades [landmark, near triangles, labels]:', info);

const tower=LANDMARKS.find(l=>l.id==='tv'), mesh=buildLandmarks({landmarks:[tower],edges:[]});
let sum=0, high=0;
for(const layer of ['main','glass','lit']){
 const p=mesh[layer].getAttribute('position'), a=p.array;
 for(let q=0;q<a.length;q+=9){
   const [x,y,z,xx,yy,zz,xxx,yyy,zzz]=a.subarray(q,q+9);
   const ux=xx-x,uy=yy-y,uz=zz-z,vx=xxx-x,vy=yyy-y,vz=zzz-z;
   assert(Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx)>1e-5,layer+' degenerate');
   high=Math.max(high,y,yy,yyy);
   for(const [x0,z0] of [[x,z],[xx,zz],[xxx,zzz]])
     assert(Math.abs(x0-tower.x)<=80&&Math.abs(z0-tower.z)<=80,'unchanged reserve');
 }
 sum+=p.count/3;
 mesh[layer].dispose();
}
assert.equal(high,tower.h);
assert(sum<=842,'no greater far silhouette geometry density');
console.log('Phoenix tower height '+high+' m, '+sum+' non-degenerate triangles (original 842).');
