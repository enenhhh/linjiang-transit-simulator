import {hubPlan} from './indoor_flow.js';
import {IndoorPeople} from './indoor_people.js';
import * as THREE from 'three';
import { GeoBuilder,hex } from './city_geo.js';
import { publicHalls,hallLocal,DOOR } from './hub_layout.js';
import { makeHubAtlas,UV } from './hub_atlas.js';
import { room,trim,furniture } from './hub_models.js';


// One analytic ceiling highlight projected onto polished terrazzo. Only
// floor triangles evaluate it. No reflection camera, lights or extra sampler.
function hallMaterial(h,map){
  const mat=new THREE.MeshBasicMaterial({map,vertexColors:true,toneMapped:false});
  const night=mat.userData.night={value:0};
  mat.onBeforeCompile=sh=>{
    sh.uniforms.ljNight=night;
    sh.vertexShader='varying vec3 ljBeam; uniform float ljNight;\n'+sh.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      ljBeam=vec3(0.);
      if(position.y==0. && normal.y>.99 && uv.x>.6666 && uv.y>.5){
        vec3 viewDelta=cameraPosition-modelMatrix[3].xyz;
        vec3 eye=vec3(dot(viewDelta,modelMatrix[0].xyz),dot(viewDelta,modelMatrix[1].xyz),dot(viewDelta,modelMatrix[2].xyz));
        vec2 ray=position.xz-eye.xz;
        vec2 hit=position.xz+ray*(${h.height.toFixed(2)}/max(eye.y,.75));
        ljBeam=vec3(hit,1.);
      }
      #ifdef USE_COLOR
      if(uv.x<.6666 && uv.y>.253 && uv.y<.999){
        vColor*=vec3(1.09)+ljNight*vec3(.14,.18,.26);
      }else if(position.y>7.2 && uv.x>.6666){
        vColor*=vec3(1.075,1.055,1.02)+ljNight*.135;
      }
      #endif
    `);
    sh.fragmentShader='varying vec3 ljBeam;uniform float ljNight;\n'+sh.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      if(ljBeam.z>.5){
        float s=abs(fract(ljBeam.x*.25+.5)-.5);
        float strip=1.-smoothstep(.008,.053,abs(s-.126));
        float edge=max(abs(ljBeam.x)/32.,abs(ljBeam.y+${(h.depth/2).toFixed(1)})/${(h.depth/2).toFixed(1)});
        float gloss=(1.-smoothstep(.62,1.26,edge))*(strip*.15+.045);
        diffuseColor.rgb+=vec3(1.,.958,.865)*gloss*(1.+.85*ljNight);
      }
    `);
  };
  mat.customProgramCacheKey=()=>h.air?'ljTerminal6':'ljStation6';
  return mat;
}
function mesh(root,name,geo,mat) {
  const m=new THREE.Mesh(geo,mat);
  m.name='lj-'+name;
  m.matrixAutoUpdate=false;m.updateMatrix();
  root.add(m);
  return m;
}
function distant(h,root) {
  const g=new GeoBuilder(24);
  for(const x of h.doors){
    g.panel(x,0,.17,0,3.21,4.15,[0,0,1,1],hex('#46728c'));
    g.panel(x,1.08,.19,0,3.21,.21,[0,0,1,1],hex('#174871'));
  }
  return mesh(root,h.id+'-far',g.build(),new THREE.MeshBasicMaterial({vertexColors:true}));
}

function automaticDoors(h,root,map) {
  const g=new GeoBuilder(24);
  for(const x of h.doors) for(const s of [-1,1])
    g.panel(x+s*DOOR/2,.015,.17,0,DOOR,3.97,UV.glass);
  const geo=g.build(), pos=geo.attributes.position, home=pos.array.slice(), slide=[0,0];
  geo.boundingSphere.radius+=DOOR+.16;
  const mat=new THREE.MeshBasicMaterial({map,side:THREE.DoubleSide,transparent:true,depthWrite:false,toneMapped:false});
  mat.forceSinglePass=true;
  const doors=mesh(root,'sliding-glass',geo,mat);
  function update(x,z,walk,dt) {
    let dirty=false;
    for(let i=0;i<2;i++){
      const range=Math.max(Math.abs(x-h.doors[i])*1.35,Math.abs(z-.17));
      const opened=walk && range<(slide[i]>.001?7:5.8);
      // Keep the visual leaf ahead even for a sprint or an instantaneous relocation.
      const f=opened?Math.max(Math.min(1,(5.8-range)/2.8),Math.min(1,slide[i]+dt*2.6)):Math.max(0,slide[i]-dt*1.55);
      if(slide[i]===f)continue;
      slide[i]=f;dirty=true;
      for(let j=0;j<12;j++){
        const n=(i*12+j)*3;
        pos.array[n]=home[n]+(j<6?-1:1)*f*(DOOR+.09);
      }
    }
    if(dirty)pos.needsUpdate=true;
  }
  return {doors,update,slide};
}

function clearGroup(group) {
  const mats=new Set(),maps=new Set();
  group.traverse(m=>{if(m.isMesh){m.geometry.dispose();mats.add(m.material);if(m.material.map)maps.add(m.material.map)}});
  for(const m of mats)m.dispose();
  for(const t of maps)t.dispose();
  group.clear();
}

// The project uses a separate pass for the mirrors. Test that pass against
// the actual door, not against the player's camera. No draw/Lod arrays per frame.
const clip=new THREE.Frustum(),projection=new THREE.Matrix4();
function visibleDoor(h,root,camera){
  projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(root.matrixWorld);
  clip.setFromProjectionMatrix(projection);
  return clip.intersectsBox(h.windows[0])||clip.intersectsBox(h.windows[1]);
}

class Site {
  constructor(h,world){
    this.h=h;
    this.root=new THREE.Group();this.root.name='public-'+h.id;
    this.root.position.set(h.x,h.ground,h.z);this.root.rotation.y=h.rot;
    this.root.updateMatrix();this.root.matrixAutoUpdate=false;world.add(this.root);
    this.far=distant(h,this.root);
    this.base=new THREE.Group();this.full=new THREE.Group();
    this.root.add(this.base,this.full);
    this.base.visible=this.full.visible=false;
    this.windows=h.doors.map(x=>new THREE.Box3(new THREE.Vector3(x-1.68,0,-.32),new THREE.Vector3(x+1.68,4.18,.88)));
  }
  *prepare(){
    const map=yield* makeHubAtlas(this.h);
    this.mat=hallMaterial(this.h,map);
    const geo=yield* room(this.h);
    this.opaque=mesh(this.base,'hall',geo,this.mat);

    this.gate=automaticDoors(this.h,this.base,map);
    this.ready=true;
  }
  *detail(){
    mesh(this.full,'trusses',yield* trim(this.h),this.mat);
    for(const n of [-1,0,1]){
      const geo=yield* furniture(this.h,n);
      mesh(this.full,'furniture-'+n,geo,this.mat);
      yield;
    }
    this.people=new IndoorPeople(this.full,hubPlan(this.h));
    this.detailed=true;
  }
  dropFull(){
    this.people?.dispose();this.people=null;
    for(const m of this.full.children) m.geometry.dispose();
    this.full.clear();
    this.detailed=false;this.fullJob=null;
  }
  release(){
    this.dropFull();
    if(!this.ready&&this.mat){this.mat.map.dispose();this.mat.dispose()}
    clearGroup(this.base);
    this.mat=this.job=this.opaque=this.gate=null;
    this.active=this.ready=this.base.visible=this.full.visible=false;this.far.visible=true;
  }
  step(target,walk,dt,dark,fast) {
    const h=this.h,{x,z}=hallLocal(h,target);
    const inside=z<.7&&z> -h.depth-.5&&Math.abs(x)<32.2;
    const d2=(Math.abs(x)-h.gap)**2+z*z;
    if(!inside&&(d2>(this.active?145:120)**2||z< -2)){
      if(this.active)this.release();
      return false;
    }
    this.active=true;
    const need=inside||(walk&&d2<(this.fullJob?55:40)**2);
    // Doorway spawn and fast travel are allowed to finish synchronously before
    // the first visible frame. Normal approaches use small incremental jobs.
    const immediate=fast||inside||d2<64;
    const end=immediate?Infinity:performance.now()+.82;
    if(!this.ready){
      this.job ||= this.prepare();
      do { if(this.job.next().done)break }while(performance.now()<end);
    }
    if(!need && this.fullJob)this.dropFull();
    if(!this.ready)return false;
    if(need&&!this.detailed){
      this.fullJob ||= this.detail();
      while(performance.now()<end&&!this.fullJob.next().done){}
    }
    this.mat.userData.night.value=dark;
    this.mat.color.setRGB(1-.19*dark,1-.26*dark,1-.35*dark);
    this.far.visible=false;
    this.gate.update(x,z,walk||inside,dt);
    if(this.people){
      if(inside||d2<144)this.people.advance(dt,x,z,dark);
      else this.people.active=this.people.group.visible=false;
    }
    this.inside=inside;this.near=inside||d2<49;
    return inside;
  }
  forView(camera){
    if(!this.ready)return;
    const h=this.h,m=camera.matrixWorld.elements,dx=m[12]-h.x,dz=m[14]-h.z;
    const x=dx*h.c-dz*h.s,z=dx*h.s+dz*h.c;
    const inView=z<.9&&z> -h.depth-.3&&Math.abs(x)<32.1&&m[13]<h.height+.4;
    const open=inView||(z>=-.25&&visibleDoor(this,this.root,camera));
    const detail=open&&this.detailed&&(inView||this.near||z<6);
    this.base.visible=open;
    this.full.visible=detail;
    if(detail)this.people?.forView(camera);
    const geo=this.opaque.geometry;
    geo.setDrawRange(0,detail?geo.userData.insideCount:geo.attributes.position.count);
    // Only shelter the exterior when the camera is physically inside the
    // opaque envelope and neither opening intersects this pass. Conservative
    // margins cover the near plane, threshold, roof waves and camera blending.
    return detail && z<-.9 && z>1-h.depth && Math.abs(x)<31.4 &&
      m[13]>.48 && m[13]<h.height-.8 && !visibleDoor(this,this.root,camera);
  }
}
export class HallRenderer {
  constructor(city,root){
    this.sites=publicHalls(city).map(h=>new Site(h,root));
    this.inside=false;
  }
  update(pos,walk,under,dt,dark,fast=false){
    this.inside=false;this.current=null;
    for(const site of this.sites){
      const h=site.h;
      site.root.visible=!under && Math.abs(h.x-pos.x)<650 && Math.abs(h.z-pos.z)<650;
      if(under||Math.abs(h.x-pos.x)>184||Math.abs(h.z-pos.z)>184||Math.abs(pos.y)>26){
        if(site.active)site.release();
        continue;
      }
      if(site.step(pos,walk,dt,dark,fast))this.inside=true;
      if(site.active)this.current=site;
    }
  }
  forView(camera){return this.current?.forView(camera)}
  dispose(){for(const s of this.sites)s.release()}
}
