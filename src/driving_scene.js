// Inspector-only 3D scene. A single, reusable triangle batch for the local road and tracked agents.
import * as THREE from 'three';
import {smoothPath} from './scope_roads.js';
const finite=Number.isFinite;
const colors=new Map();
function rgb(c){
  if(!colors.has(c))colors.set(c,new THREE.Color(c));
  return colors.get(c);
}
const axis=(x,z,h)=>{
  const sn=Math.sin(h),cs=Math.cos(h);
  return (u,d)=>[x+sn*d-cs*u,z+cs*d+sn*u];
};
export class DrivingScene {
  constructor(){
    const renderer=this.renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
    this.world=new THREE.Scene();
    this.world.background=new THREE.Color('#102f46');
    this.world.fog=new THREE.Fog('#12364f',34,108);
    this.camera=new THREE.PerspectiveCamera(52,1,.3,170);
    this.geom=new THREE.BufferGeometry();
    this.mat=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
    this.mesh=new THREE.Mesh(this.geom,this.mat);
    this.mesh.frustumCulled=false;
    this.world.add(this.mesh);
    this.allocate(32768);
    renderer.domElement.addEventListener('webglcontextlost',()=>{this.lost=true;});
  }
  allocate(n){
    if(this.pos)this.geom.dispose();
    for(const [k,key] of [['pos','position'],['col','color']]){
      const buf=new Float32Array(n*3);
      if(this[k])buf.set(this[k].array);
      this[k]=new THREE.BufferAttribute(buf,3).setUsage(THREE.DynamicDrawUsage);
      this.geom.setAttribute(key,this[k]);
    }
  }
  dispose(){
    this.geom.dispose();this.mat.dispose();
    this.renderer.domElement.remove();
    this.renderer.dispose();this.renderer.forceContextLoss();
  }
  face(points,c,y=0,light=1,top=y){
    const color=rgb(c);
    if(this.i+6>this.pos.count)this.allocate(this.pos.count*2);
    const vert=j=>{
      const p=points[j];
      this.pos.setXYZ(this.i,p[0]-this.x,j<2?y:top,p[1]-this.z);
      this.col.setXYZ(this.i++,color.r*light,color.g*light,color.b*light);
    };
    vert(0);vert(1);vert(2);
    if(points.length===4){vert(0);vert(2);vert(3);}
  }
  line(a,b,w,c,y,dash=false){
    const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
    if(len<.001)return;
    const nx=dz*w/(2*len),nz=-dx*w/(2*len);
    const pt=(t,k)=>[a[0]+t*dx/len+nx*k,a[1]+t*dz/len+nz*k];
    for(let i=0;i<len;i+=dash?6:len){
      const end=dash?Math.min(len,i+3):len;
      this.face([pt(i,-1),pt(i,1),pt(end,1),pt(end,-1)],c,y);
    }
  }
  box(p,u,d,w,l,b,t,c,roof=c){
    const a=p(u-w/2,d-l/2),f=p(u+w/2,d-l/2),g=p(u+w/2,d+l/2),j=p(u-w/2,d+l/2);
    this.face([a,f,f,a],c,b,.68,t);this.face([f,g,g,f],c,b,.48,t);
    this.face([g,j,j,g],c,b,.85,t);this.face([j,a,a,j],c,b,.82,t);
    this.face([a,f,g,j],roof,t);
  }
  actor(p,w,l,c,kind,ego,r){
    const bus=l>7,person=kind==='ped',bike=kind==='bike';
    const box=(...a)=>this.box(p,...a);
    const dark='#081b2b',glass='#163548',roof=ego?'#e3f7ff':c;
    box(.08,-.08,w+.34,l+.32,.084,.09,'#0b2334');
    if(person||bike){
      if(bike)box(0,0,.34,1.6,.12,.55,c);
      for(const k of [-1,1]){
        box(k*.115,k*.085,.17,.19,.05,.81,dark);
        box(k*.26,-k*.06,.12,.19,.84,1.33,c);
      }
      box(0,0,.44,.32,.76,1.4,c);box(0,.04,.28,.3,1.4,1.71,'#ffdfae');
      box(0,.04,.29,.32,1.65,1.76,bike?c:'#483d41');
      return 1.74;
    }
    const H=bus?3.12:1.53;
    box(0,0,w*.95,l*.96,.12,.39,dark);
    box(0,0,w,l,.32,H*.5,ego?'#e8f6ff':c);
    if(bus){
      box(0,0,w+.014,l+.02,H*.47,H*.84,glass);
      box(0,0,w+.02,l+.03,H*.84,H*.96,ego?'#11dcbc':c,roof);
      box(0,0,w*.88,l*.97,H*.96,H,roof);
      for(let d=-l*.38;d<l*.46;d+=1.5)box(0,d,w+.03,.06,H*.49,H*.84,dark);
      box(0,-l*.14,w*.67,l*.34,H,H+.19,ego?'#668795':'#3a6e92',ego?'#accdda':'#6599b7');
      for(let i=-3;i<=3;i++)box(0,-l*.14+i*.29,w*.48,.11,H+.19,H+.21,glass);
      box(0,l*.27,w*.64,1.1,H,H+.16,'#627c89',roof);
      box(0,-l*.5,.95,.065,2.17,2.49,dark);
      box(0,-l*.5,.56,.08,2.25,2.39,'#ffcd72');
      box(0,-l*.5,.51,.065,.5,.68,'#ffc052');
      box(0,0,w+.03,l+.04,.95,1.18,c);
      for(const i of [-1,1]){
        box(i*w*.375,-l*.506,.24,.056,.56,1.39,dark);
        box(i*w*.32,-l*.504,.5,.06,2.7,2.77,'#ff9a70');
      }
      for(let i=0;i<4;i++)box(0,-l*.505,w*.43,.06,1.24+i*.065,1.275+i*.065,glass);
    }else{
      box(0,-l*.04,w*.91,l*.67,.74,1.17,glass);
      box(0,-l*.06,w*.82,l*.46,1.16,H,c,roof);
    }
    for(const i of [-1,1]){
      for(const j of [-1,1])box(i*w*.46,j*l*.31,.24,bus?.8:.56,.1,bus?.79:.52,dark);
      box(i*w*.39,-l*(bus?.508:.5),w*.105,.085,.62,bus?1.21:.76,ego&&r.lights?.brake?'#ff352e':'#e45756');
      if(ego && (i===-1?r.flags?.left:r.flags?.right) && Math.floor(r.time*3)%2)
        box(i*w*.39,-l*.508,w*.105,.1,1.22,1.38,'#ffbf29');
      if(ego&&bus)box(i*(w*.5+.14),l*.44,.22,.18,2.18,2.76,dark);
    }
    return H;
  }
  render(scope,r,surface,lights,others,risk,trail,tagAt,compact){
    if(this.lost)throw new Error('WebGL context lost');
    const {camera,renderer}=this,ctx=scope.scene,{width:w,height:h}=scope.route;
    if(!w||!h)return;
    this.i=0;this.x=r.x;this.z=r.z;
    const ego=axis(r.x,r.z,r.heading||0),scale=1/Math.pow(scope.zoom,.68);
    const dist=17.5*scale+(r.length||4)*.23;
    const sn=Math.sin(r.heading||0),cs=Math.cos(r.heading||0);
    // Slightly offset chase camera, including the side of the bus in the near field.
    const side=3.1*scale;
    camera.position.set(-sn*dist+cs*side,12.9*scale+1.3,-cs*dist-sn*side);
    camera.aspect=w/h;
    const target=11.2*scale;
    const pan=side*target/dist;
    camera.lookAt(sn*target-cs*pan,0,cs*target+sn*pan);
    camera.updateProjectionMatrix();camera.updateMatrixWorld();
    // Let the compositor combine the two layers. No WebGL-to-Canvas2D
    // readback or rescaling. The original overlay owns input and hit tests.
    const canvas=renderer.domElement;
    if(!canvas.parentNode){
      canvas.className='driving-world';canvas.setAttribute('aria-hidden','true');
      scope.route.before(canvas);
    }
    if(canvas.hidden)canvas.hidden=false;
    if(canvas.width!==w||canvas.height!==h)renderer.setSize(w,h,false);
    const project=(x,z,y=0)=>{
      const v=new THREE.Vector3(x-r.x,y,z-r.z).project(camera);
      return v.z>1||v.z< -1?[-200,-200]:[(1+v.x)*w*.5,(1-v.y)*h*.5];
    };
    const labelQueue=[];
    for(let j=-120;j<=120;j+=10){
      const x=Math.floor(r.x/10)*10+j,z=Math.floor(r.z/10)*10+j;
      this.line([x,r.z-130],[x,r.z+130],.044,'#23506a',-.04);
      this.line([r.x-130,z],[r.x+130,z],.044,'#23506a',-.04);
    }
    for(const [pts,c] of surface.faces)this.face(pts,c);
    for(const [a,b,width,c,dash] of surface.strips){
      this.line(a,b,width,c,.021,dash);
      if(width>=.17)this.face([a,b,b,a],'#537589',0,1,.14);
    }
    const path=(pts,width,c,y,dashed=false)=>{
      for(let i=1;i<pts.length;i++)if(!dashed||i%4<2)this.line(pts[i-1],pts[i],width,c,y);
    };
    if(scope.layers.trail)path(trail,.17,'#42d6ce',.04);
    const warning=risk?'#ff7869':r.preview?.kind==='merge'?'#ffc271':'#5dffe1';
    if(r.path?.length>1)path(smoothPath(r.path),r.preview?.points?.length ? .12 : .23,r.preview?'#8fb4ca':warning,.045,!!r.preview);
    if(r.preview?.points?.length>1&&r.speed>.01){
      const pts=smoothPath(r.preview.points);
      let prior;
      for(let i=0;i<pts.length;i++){
        const p=pts[i],a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)];
        const f=axis(...p,Math.atan2(b[0]-a[0],b[1]-a[1])),k=(r.width||2)*.5;
        const ends=[f(-k,0),f(k,0)];
        if(prior){
          this.face([prior[0],prior[1],ends[1],ends[0]],risk?'#913d44':r.preview.kind==='merge'?'#926635':'#097b7d',.055);
          for(const j of [0,1])this.line(prior[j],ends[j],.085,warning,.062);
        }
        prior=ends;
      }
      path(pts,.21,warning,.07);
    }
    for(const l of lights){
      const h=Math.atan2(l.b[1]-l.a[1],l.a[0]-l.b[0]),p=axis(...l.b,h);
      this.line(l.a,l.b,.33,'#ddebf0',.033);
      this.box(p,.35,0,.13,.13,.05,3.3,'#9cb8ca');
      this.box(p,.35,0,.69,.43,3.1,4.98,'#051521');
      ['green','yellow','red'].forEach((key,i)=>{
        const z=3.22+i*.59;
        this.box(p,.35,0,.45,.46,z,z+.41,key===l.phase?({red:'#ff493e',green:'#3bff9b',yellow:'#ffcf53'})[key]:'#2d495b');
      });
    }
    if(scope.layers.traffic){
      for(const side of [-1,1]){
        if(!r.blind?.[side<0?'left':'right']?.length)continue;
        const u=side*r.width/2,f=r.length*.5;
        this.line(ego(u,f),ego(u+side*3.25,f),.1,'#ffa754',.08);
        this.line(ego(u+side*3.25,f),ego(u+side*3.25,-f-4),.11,'#ffa754',.08);
      }
      const list=others.slice(0,32);
      const lead=r.perception;
      if(finite(lead?.x)&&finite(lead?.z)&&!list.some(o=>o.id===lead.id))
        list.unshift({...lead,h:lead.heading??r.heading,len:lead.length,wid:lead.width});
      for(const o of list){
        if(o.id===r.vehicle||!finite(o.h)||Math.abs((o.y||0)-(r.y||0))>2.7)continue;
        const hot=o.id===risk?.id||o.id===r.conflict?.id,front=o.id===lead?.id;
        const c=hot?'#ff7464':front?'#ffbf61':o.kind==='ped'?'#ffdf87':o.kind==='bike'?'#c994ff':'#64b2ee';
        const H=this.actor(axis(o.x,o.z,o.h),o.wid||1.85,o.len||4.4,c,o.kind,false,r);
        const [x,y]=project(o.x,o.z,H*.64);
        if(x<0||x>w||y<0||y>h)continue;
        scope.hits.push({x,y,id:o.id});
        const name=hot?'冲突':front?'前车':o.kind==='ped'?'行人':o.kind==='bike'?'骑行':o.kind==='bus'?'公交':'车辆';
        const d=Math.hypot(o.x-r.x,o.z-r.z);
        labelQueue.push([hot||front?0:d,name+'  '+Math.round(d)+' m',...project(o.x,o.z,H+.45),c]);
      }
    }
    this.actor(ego,r.width||2,r.length||4.6,'#2ee3cf',r.kind,true,r);
    for(const attr of [this.pos,this.col]){
      attr.clearUpdateRanges();attr.addUpdateRange(0,this.i*3);attr.needsUpdate=true;
    }
    this.geom.setDrawRange(0,this.i);renderer.render(this.world,camera);
    ctx.clearRect(0,0,w,h);
    const shade=ctx.createLinearGradient(0,h-54,0,h);
    shade.addColorStop(0,'#04132000');shade.addColorStop(1,'#041320ed');
    ctx.fillStyle=shade;ctx.fillRect(0,h-54,w,54);
    if(scope.layers.labels&&r.preview?.points?.length>1&&w>580){
      const pts=r.preview.points;
      let dist=0,mark=10;
      ctx.font='500 14px system-ui';ctx.fillStyle='#b7ebe8';
      for(let i=1;i<pts.length;i++){
        const [x,z]=pts[i-1],dx=pts[i][0]-x,dz=pts[i][1]-z,ds=Math.hypot(dx,dz);
        if(ds>0&&dist+ds>=mark){
          const f=(mark-dist)/ds,off=(r.width||2)*.5+.36;
          const [u,v]=project(x+dx*f-dz*off/ds,z+dz*f+dx*off/ds,.1);
          if(u>5&&u<w-75&&v>90&&v<h-35 && !(v>h*.45&&Math.abs(u-w/2)<w*.085)){
            ctx.fillStyle='#092239dd';ctx.fillRect(u,v-14,45,18);
            ctx.fillStyle='#b7ebe8';ctx.fillText(mark+' m',u+4,v);
          }
          mark+=10;
        }
        dist+=ds;
      }
    }
    if(risk?.point?.every(finite)){
      const [x,y]=project(...risk.point,.6);
      ctx.strokeStyle='#ff7464';ctx.lineWidth=3;ctx.beginPath();ctx.arc(x,y,12,0,Math.PI*2);ctx.stroke();
    }
    if(finite(r.stopPoint?.x)&&finite(r.stopPoint.z))
      tagAt(r.stopPoint.name||'站台',...project(r.stopPoint.x,r.stopPoint.z,1.5),'#bce9ff');
    for(const [,label,x,y,c] of labelQueue.sort((a,b)=>a[0]-b[0]).slice(0,compact?4:8))tagAt(label,x,y,c);
  }
}
