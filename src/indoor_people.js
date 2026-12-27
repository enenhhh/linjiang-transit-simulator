import * as THREE from 'three';
import {sample} from './indoor_flow.js';

// A single indexed, articulated person, facing +Z. Joints, shading and colour
// regions are baked once. All poses, skin tones and bags share the same draw.
function figure(distant=false){
  const v=[],attrs=[],indices=[];
  function band(part,dye,x,z,y,top,w,d,W=w,D=d,n=4,cap=false){
    const at=v.length/3,scale=n===4?Math.SQRT2:1;
    for(let j=0;j<n;j++){
      const t=(j+.5)*Math.PI*2/n,s=Math.sin(t),c=Math.cos(t);
      const light=.86+.105*c-.085*s;
      v.push(x+w*s*.5*scale,y,z+d*c*.5*scale,x+W*s*.5*scale,top,z+D*c*.5*scale);
      attrs.push(part,dye,light*.90,part,dye,light*1.09);
      const a=at+2*j,b=at+2*((j+1)%n);
      indices.push(a,b,a+1,b,b+1,a+1);
    }
    if(cap)for(let i=1;i<n-1;i++)indices.push(at+1,at+2*i+1,at+2*i+3);
  }
  function badge(part,dye,x,y,z,w,h,tone=1){
    const at=v.length/3;
    v.push(x-w/2,y,z,x+w/2,y,z,x+w/2,y+h,z,x-w/2,y+h,z);
    for(let i=0;i<4;i++)attrs.push(part,dye,tone);
    indices.push(at,at+1,at+2,at,at+2,at+3);
  }
  if(distant){
    // Keep the same joints and silhouette beyond 14 m. Drop facial
    // details, bag trim and internal caps that are subpixel there.
    band(0,0,0,0,.824,1.413,.36,.24,.404,.257,4,true);
    band(1,1,0,.018,1.393,1.67,.161,.139,.205,.211);
    band(1,2,0,-.018,1.63,1.75,.238,.25,.201,.221,4,true);
    band(9,2,0,-.11,1.38,1.66,.17,.097);
    for(const q of [-1,1]){
      band(2*q,3,.104*q,0,.46,.90,.137,.156,.172,.218);
      band(3*q,3,.104*q,0,.053,.513,.118,.139,.151,.162);
      band(3*q,4,.104*q,.057,.018,.12,.148,.25,.139,.231,4,true);
      band(4*q,0,.233*q,0,1.047,1.381,.099,.114,.123,.153,4,true);
      band(5*q,7,.233*q,0,.751,1.088,.075,.086,.107,.115);
    }
    band(6,5,0,-.185,.921,1.353,.281,.205,.239,.18,4,true);
    band(7,6,.326,-.196,.037,.602,.278,.242,.269,.238,4,true);
    band(7,4,.322,-.181,.58,.844,.032,.032);
  }else{
    // jacket, collar and neck
    band(0,0,0,0,.824,1.313,.402,.276,.457,.295,6);
    band(0,0,0,0,1.313,1.43,.457,.295,.30,.19,6,true);
    band(0,1,0,0,1.404,1.53,.133,.127);
    // tapered head, hair cap and back
    band(1,1,0,.012,1.482,1.574,.148,.157,.226,.222,6);
    band(1,1,0,.012,1.574,1.671,.226,.222,.225,.21,6);
    band(1,2,0,.002,1.65,1.756,.262,.28,.222,.251,6,true);
    band(1,2,0,-.063,1.539,1.689,.189,.097,.219,.134);
    band(9,2,0,-.125,1.32,1.605,.188,.127,.197,.114);
    for(const k of [-1,1]){
      badge(1,2,k*.045,1.594,.1106,.017,.017,.76);
      badge(1,2,k*.045,1.62,.111,.029,.006,.88);
      badge(6,5,k*.132,1.12,.13,.034,.269);
    }
    badge(1,1,0,1.526,.107,.05,.007,.32);
    badge(0,0,0,.916,.13,.016,.425,.61);
    badge(0,8,-.087,1.212,.131,.074,.041,1.);
    // A small nose on the front face.
    band(1,1,0,.112,1.544,1.603,.038,.044,.028,.031,4,true);
    for(const s of [-1,1]){
      const x=.102*s;
      band(2*s,3,x,0,.483,.91,.141,.154,.19,.233,4,true);
      band(3*s,3,x,0,.086,.517,.112,.122,.148,.161,4,true);
      band(3*s,4,x,.046,.018,.136,.145,.27,.137,.204,4,true);
      band(4*s,0,.235*s,0,1.068,1.382,.099,.121,.12,.151,4,true);
      band(5*s,7,.235*s,0,.841,1.093,.076,.082,.105,.111);
      band(5*s,1,.235*s,0,.738,.865,.083,.098,.082,.082,4,true);
    }
    band(6,5,0,-.193,.927,1.334,.302,.197,.273,.164,4,true);
    band(6,4,0,-.282,.962,1.132,.225,.082,.225,.073,4,true);
    band(7,6,.332,-.225,.064,.604,.294,.232,.277,.228,4,true);
    band(7,4,.321,-.207,.584,.84,.021,.029);
    band(7,4,.315,-.207,.824,.85,.139,.045,.139,.045,4,true);
    badge(7,5,.333,.071,-.106,.039,.523);
    for(const x of [.225,.436])band(7,4,x,-.201,.018,.097,.067,.101);
  }
  const g=new THREE.InstancedBufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position',new THREE.Float32BufferAttribute(v,3));
  g.setAttribute('style',new THREE.Float32BufferAttribute(attrs,3));
  return g;
}
const vert=`
attribute vec3 style;
attribute vec4 place,pose,look,dye;
uniform vec3 lighting;
varying vec3 outCol;
vec2 rotate2(vec2 p,float r){
  float s=sin(r),c=cos(r);
  return vec2(c*p.x-s*p.y,s*p.x+c*p.y);
}
void main(){
  float joint=abs(style.x),side=sign(style.x),sit=pose.w;
  vec3 p=position;
  float part=style.y;
  vec3 cloth=dye.rgb;
  vec3 skin=mix(vec3(.65,.405,.28),vec3(1.,.839,.69),dye.w);
  vec3 hair=mix(vec3(.10,.11,.145),vec3(.28,.205,.184),look.w);
  vec3 col=cloth;
  if(part==1.)col=skin;
  if(part==2.)col=hair;
  if(part==3.)col=mix(vec3(.128,.169,.239),vec3(.30,.315,.362),look.w);
  if(part==4.)col=look.w>.72?vec3(.808,.81,.77):vec3(.105,.119,.149);
  if(part==5.)col=vec3(.13,.205,.273)+.29*cloth;
  if(part==6.)col=mix(vec3(.93,.47,.193),vec3(.132,.60,.62),step(.49,look.w));
  if(part==8.)col=mix(cloth,vec3(.97,.98,.93),.79);
  if(part==7.)col=look.w<.31?skin:cloth*.94;
  if((joint==6.&&look.z!=1.)||(joint==7.&&look.z!=2.)||(joint==9.&&look.w<.68)){
    gl_Position=vec4(-2.,-2.,-2.,1.);outCol=vec3(0.);return;
  }
  if(joint==1.||joint==9.){
    p.xz=rotate2(p.xz,look.x);
    p.yz=rotate2(p.yz-vec2(1.48,0.),.095*sit)+vec2(1.48,0.);
  }
  if(joint==2.||joint==3.){
    // The supporting leg travels back while its opposite arm swings back.
    // Lift the recovering knee. A cubic evens out foot speed on the floor.
    float lifting=max(0.,-side*pose.y);
    float hip=mix(side*pose.x*(.242+.108*pose.x*pose.x)-.232*lifting,-1.55,sit);
    if(joint==3.){
      float knee=mix(.54*lifting+.041*abs(pose.x),1.55,sit);
      p.yz=rotate2(p.yz-vec2(.5,0.),knee)+vec2(.5,0.);
    }
    p.yz=rotate2(p.yz-vec2(.889,0.),hip)+vec2(.889,0.);
  }
  if(joint==4.||joint==5.){
    float elbow=mix(-.14-.24*abs(pose.x),-1.25,sit);
    float arm=mix(-.39*side*pose.x+.08,-.28,sit);
    if(side>0.&&look.z==2.){arm=.33;elbow=-.09;p.x+=.037;}
    if(joint==5.)p.yz=rotate2(p.yz-vec2(1.075,0.),elbow)+vec2(1.075,0.);
    p.yz=rotate2(p.yz-vec2(1.34,0.),arm)+vec2(1.34,0.);
  }
  if(joint!=7.)p.y+=pose.z-.338*sit;
  p.y*=mix(look.y,1.,sit);
  p.x*=.93+.13*look.w;
  p.xz=vec2(place.w*p.x+place.z*p.z,place.w*p.z-place.z*p.x)+place.xy;
  outCol=col*col*lighting*style.z;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`;
const frag=`
varying vec3 outCol;
void main(){
 gl_FragColor=vec4(outCol,1.);
 #include <colorspace_fragment>
}`;
function contacts(){
  const g=new THREE.InstancedBufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute([-1,0,-1,-1,0,1,1,0,1,1,0,-1],3));
  g.setIndex([0,1,2,0,2,3]);
  return g;
}
const contactMaterial=()=>new THREE.ShaderMaterial({
 transparent:true,depthWrite:false,toneMapped:false,polygonOffset:true,polygonOffsetUnits:-1,polygonOffsetFactor:-1,
 vertexShader:`
 attribute vec4 place;
 varying vec2 d;
 void main(){
   d=position.xz;
   vec2 v=position.xz*vec2(.51,.66);
   vec2 p=vec2(place.w*v.x+place.z*v.y,place.w*v.y-place.z*v.x)+place.xy;
   gl_Position=projectionMatrix*modelViewMatrix*vec4(p.x,.024,p.y,1.);
 }`,
 fragmentShader:`
 varying vec2 d;
 void main(){
   float a=max(0.,1.-dot(d,d));
   gl_FragColor=vec4(.075,.105,.144,.34*a*a);
 }`
});
const colors=[0x416690,0xd1a44e,0x44615f,0xc0503a,0x657e9f,0xe4e6dc,0x588e8b,0x263e57,
  0xc88273,0x9d574f,0x90a6c0,0x435164,0xfff3d7,0x3892a1,0x847399,0xbfa588,0x40587e,0x6a8260];
const capacity=80;
export class IndoorPeople{
  constructor(root,plan,metro=false){
    this.plan=plan;this.clock=0;this.active=false;
    this.group=new THREE.Group();this.group.name='concourse-travellers';
    this.group.position.set(plan.x||0,plan.y||0,plan.z||0);
    this.group.matrixAutoUpdate=false;this.group.updateMatrix();
    root.add(this.group);
    const light=this.light=new THREE.Vector3(1,1,1);
    const g=figure(),low=figure(true),flat=contacts();
    const create=(name,geo,mat)=>{
      geo.instanceCount=0;
      const m=new THREE.Mesh(geo,mat);m.name='lj-'+name;m.frustumCulled=false;
      m.matrixAutoUpdate=false;m.updateMatrix();if(metro)m.layers.enable(1);
      this.group.add(m);return m;
    };
    this.people=create('travellers',g,new THREE.ShaderMaterial({vertexShader:vert,fragmentShader:frag,toneMapped:false,uniforms:{lighting:{value:light}}}));
    this.distant=create('distant-travellers',low,this.people.material);
    this.shadows=create('contact',flat,contactMaterial());
    const field=()=>new THREE.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(THREE.DynamicDrawUsage);
    const layout=geo=>['place','pose','look','dye'].map(k=>{
      const attr=field();geo.setAttribute(k,attr);return attr;
    });
    this.fields=layout(g);this.farFields=layout(low);
    this.contacts=field();flat.setAttribute('place',this.contacts);
    this.visibleCount=0;
    this.frustum=new THREE.Frustum();this.clip=new THREE.Matrix4();this.point=new THREE.Vector3();
    this.inv=new THREE.Matrix4();this.eye=new THREE.Vector3();
    this.group.visible=false;
    for(const a of plan.people){
      a.bag??=a.role==='seat'||a.role==='staff'||a.role==='reader'||a.role==='gate'?0:a.k%3===0?1:0;
      const col=a.role==='staff'?0x2478a7:colors[(a.k>>>9)%colors.length];
      a.red=(col>>>16)/255;a.green=(col>>8&255)/255;a.blue=(col&255)/255;
      a.scale=.90+((a.k>>>20)&255)*.00068;
      a.style=((a.k>>>2)&255)/255;
      a.tone=.19+((a.k>>>13)&127)/160;
      sample(a,0);
    }
  }
  advance(dt,x,z,dark,rec){
    this.clock+=dt;
    this.active=true;this.focusX=x;this.focusZ=z;
    this.light.set(1.04-.11*dark,1.04-.16*dark,1.04-.21*dark);
    // No real gate or fare state is shared with the visual queue.
    for(const q of this.plan.gates)if(rec?.gates[q.idx])rec.gates[q.idx].flowOpen=false;
    for(const a of this.plan.people){
      if(!a.route)continue;
      sample(a,this.clock);
      if(rec&&a.role==='gate'){
        for(const q of this.plan.gates){
          if(a.route!==q.route||!rec.gates[q.idx])continue;
          const d2=(a.x-q.x)**2+(a.z-q.z)**2;
          if(d2<1.01**2||(d2<1.22**2&&a.mode==='tap'&&a.until<.34))rec.gates[q.idx].flowOpen=true;
        }
      }
    }
  }
  forView(camera){
    if(!this.active||!this.group.parent)return;
    const world=this.group.matrixWorld;
    this.frustum.setFromProjectionMatrix(this.clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(world));
    const eye=this.eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.inv.copy(world).invert());
    let near=0,far=0;
    for(const a of this.plan.people){
      const dx=a.x-eye.x,dz=a.z-eye.z,d2=dx*dx+dz*dz;
      if(d2>48*48||(d2<.23&&eye.y<2.08)||Math.abs(eye.y)>12)continue;
      if((a.x-this.focusX)**2+(a.z-this.focusZ)**2<.32)continue;
      this.point.set(a.x,.89,a.z);
      let visible=true;
      for(const f of this.frustum.planes)if(f.distanceToPoint(this.point)<-1.08){visible=false;break}
      if(!visible)continue;
      const movement=Math.min(1,a.speed*.86),s=Math.sin(a.stride)*movement,c=Math.cos(a.stride)*movement;
      const idle=Math.sin(this.clock*(1.06+a.style*.38)+a.phase);
      const distant=d2>196,fields=distant?this.farFields:this.fields;
      const sn=Math.sin(a.yaw),cs=Math.cos(a.yaw);
      this.contacts.setXYZW(near+far,a.x,a.z,sn,cs);
      const i=distant?far++:near++,P=fields[0],A=fields[1],B=fields[2],C=fields[3];
      P.setXYZW(i,a.x,a.z,sn,cs);
      A.setXYZW(i,s,c,.005*idle-.014*s*s,a.sit);
      B.setXYZW(i,idle*(.36-.28*movement),a.scale,a.bag,a.style);
      C.setXYZW(i,a.red,a.green,a.blue,a.tone);
      if(near+far===capacity)break;
    }
    const total=this.visibleCount=near+far;
    this.group.visible=total>0;
    this.people.visible=near>0;this.distant.visible=far>0;
    this.people.geometry.instanceCount=near;this.distant.geometry.instanceCount=far;
    this.shadows.geometry.instanceCount=total;
    if(total)upload(this.contacts,total);
    if(near)for(const a of this.fields)upload(a,near);
    if(far)for(const a of this.farFields)upload(a,far);
  }
  dispose(){
    this.group.removeFromParent();
    this.distant.geometry.dispose();
    for(const m of [this.people,this.shadows]){m.geometry.dispose();m.material.dispose()}
    this.group.clear();
  }
}

function upload(a,count){
  a.clearUpdateRanges();a.addUpdateRange(0,count*4);a.needsUpdate=true;
}

// Reuse the airport mesh for rigid instancing and articulated street groups.
// Keep joint IDs in the source mesh so poses never need their own body model.
const bakedPeople=new Map();
export function personGeometry({sit=false,far=false,section='all'}={}){
  const key=[sit,far,section].join('/');
  if(bakedPeople.has(key))return bakedPeople.get(key);
  const src=figure(far),{position:p,style:s}=src.attributes;
  const pos=[],colors=[],tint=[],emit=[],ids=[],indices=[];
  const palette=[0xffffff,0xe2b48f,0x302a2b,0x394459,0x202531,0x2d4360,0xc97935,0xffffff,0xe4e9ec].map(hex=>new THREE.Color(hex));
  for(let i=0;i<p.count;i++){
    const k=s.getX(i),j=Math.abs(k),d=s.getY(i);
    if(j>=6)continue;
    const piece=j<2?0:Math.sign(k)*(j<4?2:4);
    if(section!=='all'&&section!==piece)continue;
    ids[i]=pos.length/3;
    let x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const bend=(pivot,angle)=>{
      const a=y-pivot,b=z,c=Math.cos(angle),sn=Math.sin(angle);
      y=pivot+a*c-b*sn;z=a*sn+b*c;
    };
    if(sit){
      if(j===3)bend(.5,1.55);
      if(j===2||j===3)bend(.889,-1.55);
      if(j===5)bend(1.075,-1.25);
      if(j===4||j===5)bend(1.34,-.28);
      y-=.338;
    }
    if(section!== 'all' && piece){x-=Math.sign(k)*(j<4?.102:.235);y-=j<4?.889:1.34}
    pos.push(x,y,z);
    const cloth=d===0||d===7;
    const color=far&&cloth?new THREE.Color(0x5678a2):palette[d];
    colors.push(...color.toArray().map(v=>v*s.getZ(i)));
    tint.push(+cloth);emit.push(+sit);
  }
  for(const i of src.index.array)if(ids[i]!=null)indices.push(ids[i]);
  const g=new THREE.BufferGeometry();
  g.setIndex(indices);
  for(const [name,data,n] of [['position',pos,3],['color',colors,3],['tint',tint,1],['emit',emit,1]])g.setAttribute(name,new THREE.Float32BufferAttribute(data,n));
  g.computeVertexNormals();g.userData.shared=true;
  bakedPeople.set(key,g);src.dispose();return g;
}
