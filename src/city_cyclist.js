// Local bicycle coordinates: forward +z, left +x, floor y=0.
// Sole, grip, crank and sleeve share endpoints. No physics or vehicle state is
// written here. Bake the rider into one dynamic indexed draw instead of one
// scene node per limb. All buffers are retained until the vehicle is recycled.
import * as THREE from 'three';
const PI=Math.PI,wrap=2*PI;
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);

// Intersection of two joint spheres in the plane of the wheel. Knees bend
// towards the handlebar, elbows towards the body. Account for grip width.
export function joint(A,B,mid,upper,lower,bend){
  const x=B.x-A.x,y=B.y-A.y,z=B.z-A.z;
  const d2=x*x+y*y+z*z, t=.5+(upper*upper-lower*lower)/(2*d2);
  const q=bend*Math.sqrt(Math.max(0,upper*upper-t*t*d2)/Math.max(1e-8,y*y+z*z));
  return mid.set(A.x+t*x,A.y+t*y+z*q,A.z+t*z-y*q);
}
function assembly(){
  const v=[],col=[],norm=[],idx=[],tmp=new THREE.Color();
  // Reuse the same topology for subtly tapered sleeves, body panels and shoes.
  const cube=new THREE.BoxGeometry(1,1,1),P=cube.attributes.position,N=cube.attributes.normal;
  const part=(color,w,d,w2=w,d2=d)=>{
    const start=v.length/3;
    tmp.set(color);
    for(let k=0;k<P.count;k++){
      v.push(P.getX(k)*(P.getY(k)<0?w:w2),P.getY(k)+.5,P.getZ(k)*(P.getY(k)<0?d:d2));
      norm.push(N.getX(k),N.getY(k),N.getZ(k));
      col.push(tmp.r,tmp.g,tmp.b);
    }
    for(let j=0;j<cube.index.count;j++)idx.push(start+cube.index.getX(j));
    return start*3;
  };
  let p,n,mesh;
  function finish(mat){
    const geo=new THREE.BufferGeometry();
    geo.setIndex(idx);
    for(const [key,arr] of [['position',v],['normal',norm],['color',col]]){
      const attr=new THREE.Float32BufferAttribute(arr,3);
      if(key!=='color')attr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(key,attr);
    }
    geo.boundingSphere=new THREE.Sphere(V(0,.93,0),1.3);
    mesh=new THREE.Mesh(geo,mat);mesh.userData.bakeColors=true;mesh.name='citizen-rider';mesh.castShadow=true;
    p=geo.attributes.position.array;n=geo.attributes.normal.array;
    cube.dispose();return mesh;
  }
  // x is transverse, y is longitudinal along a bone. For a fixed block the
  // longitudinal axis is vertical. No matrices, geometries or vectors per pose.
  function put(at,x,y,z,dx,dy,dz){
    const s=1/Math.sqrt(dx*dx+dy*dy+dz*dz);
    const t=1/Math.sqrt(Math.max(1e-9,dy*dy+dz*dz));
    const by=-dz*t,bz=dy*t,ax=(dy*bz-dz*by)*s,ay=-dx*bz*s,az=dx*by*s;
    for(let i=at,end=at+72;i<end;i+=3){
      const u=v[i],l=v[i+1],w=v[i+2];
      p[i]=x+ax*u+dx*l;p[i+1]=y+ay*u+dy*l+by*w;p[i+2]=z+az*u+dz*l+bz*w;
      const a=norm[i],b=norm[i+1]*s,c=norm[i+2];
      n[i]=ax*a+dx*b;n[i+1]=ay*a+dy*b+by*c;n[i+2]=az*a+dz*b+bz*c;
    }
  }
  const bar=(at,a,b)=>put(at,a.x,a.y,a.z,b.x-a.x,b.y-a.y,b.z-a.z);
  const block=(at,x,y,z,h)=>put(at,x,y-h*.5,z,0,h,0);
  const commit=()=>{mesh.geometry.attributes.position.needsUpdate=mesh.geometry.attributes.normal.needsUpdate=true};
  return {part,finish,bar,block,put,commit};
}

export function citizenRider(kind,seed,mat){
  const pedal=kind==='bicycle',moto=kind==='moto';
  const waistY=pedal?1.004:moto?.844:.847,waistZ=pedal?-.203:moto?-.32:-.222;
  const gripY=pedal?1.06:moto?1.02:1.19,gripZ=pedal?.443:.42,gripW=pedal?.225:moto?.287:.263;
  const top=[0x344d77,0xb5483b,0x4c6966,0xddd8cb,0x875383,0x4b5972,0xc18e37][seed%7];
  const denim=[0x1c2736,0x384764,0x3a4141,0x655e54][(seed>>4)%4],skin=0xe6ae83,black=0x202934;
  const {part,finish,bar,block,put,commit}=assembly();
  const chest=part(top,.34,.22,.392,.224),seat=part(denim,.312,.238),neck=part(skin,.115,.116);
  const face=part(skin,.159,.162,.208,.209),hair=part(0x2f2423,.213,.216,.191,.188);
  const cap=part(pedal&&seed%2?0x393b40:0xe0d9c7,.25,.274,.186,.186),peak=part(black,.217,.108);
  const straps=seed%3!==2?part(0x2f3948,.28,.137,.237,.12):null;
  const sides=[-1,1].map(s=>({
    s,hip:V(),knee:V(),ankle:V(),foot:V(),grip:V(),elbow:V(),shoulder:V(),pin:V(),
    thigh:part(denim,.141,.147,.128,.133),leg:part(denim,.126,.136,.096,.099),
    shoe:part(black,.125,.243,.106,.168),upper:part(top,.108,.125,.091,.1),lower:part(skin,.087,.095,.072,.074),
    hand:part(skin,.094,.092),eye:part(black,.024,.014),
    arm:pedal?part(0x44505b,.025,.026):null,platform:pedal?part(black,.112,.082):null
  }));
  const mesh=finish(mat),a=V(),bb=V(0,.311,-.018);
  const state=mesh.userData;
  state.legs=sides;state.crank=0;state.rest=0;state.coast=false;state.pedalling=pedal;
  let phase=(seed%97)*wrap/97,last=NaN,owner=null,rest=0,coast=0,steering=0,lean=0,prevH=0,effort=0;
  let saved=-1;
  function sync(steer,roll=0,agent=null,dt=.033){
    const speed=agent?.v??4,acc=agent?.acc||0;
    const identity=agent?.id??agent;
    const reset=owner!==identity||!Number.isFinite(last)||roll<last||roll-last>3;
    const ds=reset?0:roll-last;last=roll;owner=identity;
    dt=clamp(dt||.033,.002,.18);
    const h=agent?.h||0;
    if(reset){
      phase=((seed%97)*wrap/97+roll/.785)%wrap;
      rest=agent&&speed<.12?1:0;prevH=h;coast=lean=steering=0;saved=-1;
    }
    const delta=Math.atan2(Math.sin(h-prevH),Math.cos(h-prevH));prevH=h;
    const target=ds>.006&&Math.abs(delta)<.32?clamp(delta*1.1/ds,-.32,.32):-steer;
    steering+=(target-steering)*(1-Math.exp(-9*dt));
    lean+=(clamp(-steering*speed*speed/10.8,-.185,.185)-lean)*(1-Math.exp(-5*dt));
    const standing=speed<.31?1:0;
    rest+=clamp(standing-rest,-dt*3.7,dt*2.9);
    if(pedal){
      // Rear freewheel, 2.31:1 gearing. Wheel motion continues on overrun.
      if(acc<-.34||speed>5.8)coast=1;
      else if(acc>.12||speed<3.1||acc>-.07)coast=0;
      if(!coast&&ds>0)phase=(phase+Math.min(ds/.785,dt*9.1))%wrap;
      if(!agent)phase=(roll/.785)%wrap;
    }
    effort+=(clamp(acc*.9,0,1)-effort)*(1-Math.exp(-4.5*dt));
    state.crank=phase;state.rest=rest;state.coast=!!coast;
    state.turn=steering;state.lean=lean;
    if(saved===phase&&state.lastRest===rest&&Math.abs(state.lastTurn-steering)<.001&&Math.abs(state.lastEffort-effort)<.01)return state;
    saved=phase;state.lastRest=rest;state.lastTurn=steering;state.lastEffort=effort;
    const sin=Math.sin(phase),cos=Math.cos(phase),motion=pedal&&!coast?1-rest:0;
    const hipY=waistY-(pedal?.081:.021)*rest,hipZ=waistZ+.038*rest;
    const tilt=(pedal?.445:moto?.433:.252)+.056*effort-.06*rest;
    const shY=hipY+.496*Math.cos(tilt),shZ=hipZ+.496*Math.sin(tilt);
    const sway=.012*motion*sin+.022*rest;
    block(seat,0,hipY+.017,hipZ,.149);
    put(chest,0,hipY+.039,hipZ,sway,shY-hipY-.004,shZ-hipZ+.008);
    if(straps!=null)put(straps,0,hipY+.164,hipZ-.114,sway,.327*Math.cos(tilt),.327*Math.sin(tilt));
    block(neck,sway,shY+.056,shZ+.023,.133);
    block(face,sway,shY+.183,shZ+.071,.186);
    block(hair,sway,shY+.267,shZ+.063,.082);
    block(cap,sway,shY+.304,shZ+.064,.085);
    block(peak,sway,shY+.264,shZ+.184,.021);
    for(const l of sides){
      const s=l.s,down=s===1?rest:0;
      l.hip.set(s*(pedal?.106:.139),hipY,hipZ);
      const py=pedal?bb.y-.166*s*cos:moto?.243:.273;
      const pz=pedal?bb.z-.166*s*sin:moto?-.074:.163;
      l.foot.set(s*(pedal?.148:.218),py,pz);
      l.foot.x+=(.264-l.foot.x)*down;l.foot.y+=(.001-py)*down;l.foot.z+=(-.107-pz)*down;
      l.ankle.set(l.foot.x,l.foot.y+.102,l.foot.z-.048);
      joint(l.hip,l.ankle,l.knee,.451,.431,1);
      bar(l.thigh,l.hip,l.knee);bar(l.leg,l.knee,l.ankle);
      block(l.shoe,l.foot.x,l.foot.y+.0575+(pedal?.013*(1-down):0),l.foot.z,.115);
      if(pedal){
        a.set(s*.091,bb.y,bb.z);l.pin.set(s*.091,py,pz);
        bar(l.arm,a,l.pin);block(l.platform,s*.148,py,pz,.026);
      }
      l.shoulder.set(s*.195+sway,shY,shZ);
      l.grip.set(s*gripW*Math.cos(steering),gripY,gripZ-s*gripW*Math.sin(steering));
      joint(l.shoulder,l.grip,l.elbow,.319,.324,-1);
      bar(l.upper,l.shoulder,l.elbow);bar(l.lower,l.elbow,l.grip);
      block(l.hand,l.grip.x,l.grip.y,l.grip.z,.084);
      block(l.eye,sway+s*.041,shY+.191,shZ+.17,.019);
    }
    commit();return state;
  }
  state.sync=sync;sync(0,0);
  return mesh;
}
