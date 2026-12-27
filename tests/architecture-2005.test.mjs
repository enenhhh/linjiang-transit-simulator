// Logic, rendering geometry and collision tests. Does not need a browser.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildCity } from '../src/city.js';
import { buildLandmarks } from '../src/city_landmarks.js';
import { WorldQuery } from '../src/explore/world_query.js';
import { resolveSpawn } from '../src/explore/spawn.js';
import { publicHalls,hallPoint,hallLocal,visitHall,DOOR } from '../src/hub_layout.js';
import { room,trim,furniture } from '../src/hub_models.js';
import { streetGeometry } from '../src/street_fronts.js';
import { buildBuildings,storefrontHeight } from '../src/city_build.js';
const city=buildCity(), w=new WorldQuery(city);
const finish=it=>{for(;;){const q=it.next();if(q.done)return q.value}};
const halls=publicHalls(city);assert.equal(halls.length,2);
const solid=buildLandmarks(city);
const mat=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
const shells=['main','glass','lit'].map(k=>new THREE.Mesh(solid[k],mat));
let walkSteps=0, rays=0, checks=0;
for(const h of halls){
  const pt=(x,z)=>hallPoint(h,x,z), query=(x,z,r=.32,bike=false)=>{
    const p=pt(x,z);return w.pushOutLots(p.x,p.z,r,0,bike).hit;
  };
  const go=(a,b)=>{
    const n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.16);
    let p=pt(...a);
    for(let i=1;i<=n;i++){
      const x=a[0]+(b[0]-a[0])*i/n,z=a[1]+(b[1]-a[1])*i/n;
      const q=pt(x,z);
      const r=w.moveCircle(p.x,p.z,q.x,q.z,.4,0);
      assert(!r.blocked&&Math.hypot(r.x-q.x,r.z-q.z)<.001,h.id+' blocked at '+[x,z]);
      assert(!w.metroEntryAt(r.x,r.z));p=r;walkSteps++;
    }
  };
  for(const x of h.doors){
    const spawn=resolveSpawn(w,{hall:h.id});
    const pos=hallLocal(h,spawn);
    assert(Math.abs(pos.x-h.gap)<1e-5&&pos.z>10);
    assert(Math.abs(Math.cos(spawn.h-h.rot)+1)<1e-6);
    for(const v of [-1.15,0,1.15]){
      go([x+v,8],[x+v,-2]);go([x+v,-2],[x+v,8]);
      for(const y of [.25,1,1.6,2.6,3.8]){
        const a=pt(x+v,2),dir=new THREE.Vector3(-h.s,0,-h.c);
        const ray=new THREE.Raycaster(new THREE.Vector3(a.x,y,a.z),dir,0,3.5);
        assert.equal(ray.intersectObjects(shells,false).length,0,'shell across '+h.id+' door '+[x,v,y]);
        rays++;
      }
    }
    for(const side of [-1,1])assert(query(x+side*DOOR,.18));
    assert(!query(x,-1)&&query(x,-1,.42,true));
    const a=pt(x,-1),b=pt(x,2);
    assert(w.lotObbsNear(a.x,a.z,3).some(l=>l.wid===h.shell.w&&l.len===h.shell.d));
    assert.equal(w.rayLots(a.x,1.6,a.z,b.x,2,b.z),1);
    assert(w.rayLots(a.x,1.6,a.z,b.x,8,b.z)<1);
    const wall=pt(x+2.2,2);
    assert(w.rayLots(a.x,1.6,a.z,wall.x,1.7,wall.z)<1);
    assert(w.rayLots(a.x,1.6,a.z,a.x,15,a.z)<1);
  }
  const start=h.air?[20,38]:[50,70], turn=h.air?23:55;
  for(const sign of [1,-1]){
    const gap=sign*h.gap;
    const route=[start,[gap,turn],[gap,-7.25],[-gap,-7.25],[-gap,turn],start];
    for(let i=1;i<route.length;i++)go(route[i-1],route[i]);
  }
  for(let x=-31.7;x<=31.7;x+=.19){
    assert(query(x,-h.depth-.3));assert(query(x,.25)===!(Math.abs(Math.abs(x)-h.gap)<DOOR-.32));checks++;
  }
  for(const item of h.items)assert(query(item.x,item.z),item.type);
  for(const service of h.service){
    const p=pt(service.x,service.z+service.d/2+.84);
    assert(!w.pushOutLots(p.x,p.z,.32).hit,service.tag);
    assert.equal(visitHall(city,p)?.service,service);
  }
  // Reachability flood-fill for the central walk, both thresholds and every help desk.
  const open=[[h.gap,0]],seen=new Set([h.gap+',0']);
  for(let i=0;i<open.length;i++){
    const [x,z]=open[i];
    for(const [dx,dz] of [[.5,0],[-.5,0],[0,.5],[0,-.5]]){
      const a=x+dx,b=z+dz,k=a+','+b;
      if(Math.abs(a)>32||b>0||b< -h.depth||seen.has(k)||query(a,b,.34))continue;
      open.push([a,b]);seen.add(k);
    }
  }
  assert(seen.has(-h.gap+',0'));
  for(const s of h.service)assert(open.some(([x,z])=>Math.abs(x-s.x)<.7&&z>s.z&&z<s.z+1.9));
  const meshes=[room(h),trim(h),...[-1,0,1].map(s=>furniture(h,s))].map(finish);
  let triangles=8;
  for(const geo of meshes){
    for(const a of Object.values(geo.attributes))assert(a.array.every(Number.isFinite));
    triangles+=(geo.userData.insideCount||geo.attributes.position.count)/3;geo.dispose();
  }
  assert(triangles<12000);
  console.log(h.id,'walkable cells',open.length,'interior triangles',triangles,'help points',h.service.length);
}
assert.equal(resolveSpawn(w,{hall:'unlisted'}),null);
console.log({walkSteps,rays,checks});
const types=['residential','midrise','oldres','shop','arcade','office','tower','hotel','warehouse','factory'];
let max=0,n=0;
for(const type of types){
  const lots=city.buildingLots.filter(l=>l.type===type&&l.w>=6&&l.h>=5).slice(0,50);
  if(!lots.length)continue;
  let t=7;const rand=()=>((t=Math.imul(t,1664525)+1013904223>>>0)/4294967296);
  buildBuildings(lots,rand,{uv:()=>[0,0,1,1],count:8});
  for(const l of lots){
    const g=streetGeometry(l);
    for(const arr of [g.p,g.u,g.c])assert(arr.every(Number.isFinite));
    assert(g.nv/3<=200,[type,l.w,storefrontHeight(l),g.nv/3].join('/'));
    max=Math.max(max,g.nv/3);n++;
  }
}
assert(n>250);console.log('street samples',n,'max triangles',max);
