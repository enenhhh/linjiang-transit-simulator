// Near street fronts share one material, a fixed upload buffer and the world's
// existing chunk index. No mesh, update loop or random draw per city building.
import * as THREE from 'three';
import { GeoBuilder,hex } from './city_geo.js';
import { chunkKey,CHUNK } from './city_furniture.js';
import { storefrontHeight } from './city_build.js';

const limit=12, maxTri=2400;
const retail=['江畔咖啡','邻里便利','青禾花店','巷口面馆','晴川书屋','临江药房','一屿烘焙','春晓茶室','拾光照相','果蔬小铺','东街文具','湖岸食堂'];
const subtitles=['RIVER COFFEE','DAILY MART','QINGHE FLORIST','NOODLES','BOOKS','PHARMACY','BAKERY','TEA HOUSE','STUDIO','FRESH MARKET','PAPER & PEN','KITCHEN'];
const colors=['#783d2d','#147569','#386544','#a44932','#234f77','#067975','#ad6935','#39674b','#3f5162','#52713a','#226476','#973733'];
const uv=(x,y,w,h)=>[(x+1)/1024,1-(y+h-1)/768,(x+w-1)/1024,1-(y+1)/768];
const logos=retail.map((_,i)=>uv(i%4*256,(i>>2)*72,256,72)), windows=[0,1,2,3].map(i=>uv(i*256,216,256,242));
const door=uv(0,464,200,288), ac=uv(208,464,192,133), shutter=uv(408,464,348,286),
 arch=uv(764,464,260,286), lobby=uv(208,607,192,90),load=uv(208,699,192,50),solid=[.004,.005,.004,.005];
const frontageTypes=new Set(['residential','midrise','oldres','shop','arcade','office','tower','hotel','warehouse','factory']);
const metal='#b9c4c5',matte='#283844',pearl='#f1eddf',navy='#264860';
function atlas() {
  const cv=document.createElement('canvas');
  cv.width=1024;cv.height=768;
  const c=cv.getContext('2d');
  function rect(x,y,w,h,col){c.fillStyle=col;c.fillRect(x,y,w,h)}
  function text(x,y,v,size,col,max=244){
    c.font='bold '+size+'px "Noto Sans CJK SC","Microsoft YaHei",sans-serif';
    c.textAlign='center'; c.textBaseline='middle'; c.fillStyle=col;c.fillText(v,x,y,max);
  }
  rect(0,0,1024,768,'white');
  for(let i=0;i<12;i++){
    const x=(i%4)*256,y=(i>>2)*72;
    rect(x,y,256,72,colors[i]);rect(x+7,y+8,3,56,'#efc694');
    text(x+130,y+27,retail[i],36,pearl);text(x+130,y+56,subtitles[i],14,'#fae6c1');
  }
  for(let j=0;j<4;j++){
    c.save();c.translate(j*256,216);c.beginPath();c.rect(0,0,256,242);c.clip();
    const g=c.createLinearGradient(0,0,0,242);g.addColorStop(0,'#172b38');g.addColorStop(1,'#87989a');rect(0,0,256,242,g);
    rect(9,13,238,219,['#755c4a','#46586a','#6d846d','#8b7062'][j]);
    if(j===0){
      // Coffee counter with suspended pendants, cups and a chalkboard.
      rect(37,55,181,83,'#ccb095');rect(42,60,171,73,'#243c40');
      text(128,86,'COFFEE',23,pearl);
      for(let k=0;k<3;k++)rect(66,106+k*7,124-k*8,2,'#dad6b0');
      rect(11,178,235,50,'#a9784b');rect(11,171,235,10,'#e2bd86');
      for(const u of [38,78,158,191]){
        rect(u,151,18,21,pearl);rect(u-3,148,24,4,'#874731');
      }
    }else if(j===2){
      rect(8,180,240,47,'#684832');rect(8,180,240,4,pearl);
      for(const u of [40,92,170,211]){
        rect(u-14,138,28,42,'#e2b881');
        for(let i=0;i<6;i++){
          const x=u+Math.sin(i*8)*21,y=106+Math.cos(i*u)*23;
          c.beginPath();c.moveTo(u,146);c.lineTo(x,y);c.strokeStyle='#296542';c.lineWidth=4;c.stroke();
          c.beginPath();c.arc(x,y,11,0,Math.PI*2);c.fillStyle=['#f2d56d','#d37c51','#edf1c5'][i%3];c.fill();
        }
      }
    } else for(let i=0;i<3;i++){
      const y=85+i*61;
      rect(14,y,225,7,'#392d29');rect(14,y,225,2,'#efc596');
      for(let k=0;k<11;k++){
        if(j===3){
          c.beginPath();c.arc(26+20*k,y-10,9+(k%3),0,Math.PI*2);
          c.fillStyle=['#f7d448','#a5bc58','#ed8b46'][i];c.fill();continue;
        }
        const t=14+((i*5+k*13+j*7)%27);
        rect(19+20*k,y-t,15,t,['#d2a778','#889f9b','#b07658','#e4c89c','#825745'][(k+i+j)%5]);
        rect(19+20*k,y-t+3,15,4,'#f0d8aa99');
      }
    }
    for(const x of [55,189]){rect(x,6,2,23,matte);rect(x-19,26,40,6,'#ffedab')}
    rect(0,0,256,242,'#16354953');
    for(const x of [36,159,200]){
      c.beginPath();c.moveTo(x,0);c.lineTo(x+31,0);c.lineTo(x-51,242);c.lineTo(x-82,242);c.fillStyle='#c1e0ec32';c.fill();
    }
    for(const x of [55,189]){
      const beam=c.createRadialGradient(x,29,7,x,63,111);
      beam.addColorStop(0,'#ffebafba');beam.addColorStop(.44,'#ffcb7556');beam.addColorStop(1,'#ffc46c00');
      rect(0,10,256,205,beam);rect(x-19,26,40,5,'#ffefc6');
    }
    for(const i of [0,124,249])rect(i,0,7,242,matte);
    rect(0,0,256,7,matte);rect(0,231,256,11,matte);c.restore();
  }
  function entrance(x,w) {
    rect(x,464,w,288,matte);const b=w/2;
    for(const j of [0,1]){
      const a=x+j*b+7;
      rect(a,474,b-14,268,'#345465');rect(a,480,b-14,36,'#78939e');rect(a,521,b-14,7,matte);
      rect(a,675,b-14,7,'#b2a993');rect(a,711,b-14,31,'#6c838d');rect(a+(j?8:b-28),581,6,60,pearl);
      rect(a,538,10,164,'#8dabb645');
    }
  }
  entrance(0,200);entrance(764,260);
  rect(208,464,192,133,'#d9dad5');rect(212,468,184,125,metal);
  for(let j=0;j<14;j++)rect(218,474+j*8,126,5,'#47545b');
  for(let j=0;j<4;j++)rect(222+j*37,474,2,110,metal);
  rect(355,486,33,9,navy);rect(355,498,22,4,'#fff');
  rect(408,464,348,286,'#435464');
  for(let i=0;i<25;i++)rect(415,469+i*11,334,9,i<2?'#708992':'#9aadb6');
  rect(208,607,192,90,navy);text(304,635,'单元入口',31,pearl);text(304,672,'ENTRANCE',17,'#edca96');
  rect(208,699,192,50,matte);text(304,724,'装 卸 区   02',25,'#ffcf61');
  const map=new THREE.CanvasTexture(cv);map.colorSpace=THREE.SRGBColorSpace;map.name='lj-street-atlas';map.anisotropy=2;
  return map;
}
const palette=new Map();
const color=s=>{if(!palette.has(s))palette.set(s,hex(s));return palette.get(s)};
function seed(l){
  let a=Math.imul(Math.round(l.x*10),73856093)^Math.imul(Math.round(l.z*10),19349663);
  a=Math.imul(a^(a>>>16),0x45d9f3b);return (a^(a>>>16))>>>0;
}
// Determine shop identities once per nearby block. Re-entering from the other
// direction must not change signs or consume the city's simulation RNG.
const logosForLot=new WeakMap(),assigned=new WeakSet();
function assignLogos(lots) {
  if(assigned.has(lots))return;
  const placed=[];
  for(const l of lots){
    if(!storefrontHeight(l)||!['shop','arcade','midrise','oldres','residential'].includes(l.type))continue;
    const n=Math.min(3,Math.max(1,Math.floor(l.w/8.7)));
    let logo=(seed(l)>>>4)%12;
    const avoid=new Set();
    for(const v of placed)if(Math.abs(l.x-v.l.x)+Math.abs(l.z-v.l.z)<(l.w+v.l.w)*.6+15
        &&Math.cos(l.rot-v.l.rot)>.84)for(let j=0;j<v.n;j++)avoid.add((v.logo+5*j)%12);
    for(let k=0;k<12;k++){
      let good=true;
      for(let j=0;j<n;j++)if(avoid.has((logo+5*j)%12)){good=false;break}
      if(good)break;
      logo=(logo+1)%12;
    }
    placed.push({l,n,logo});logosForLot.set(l,logo);
  }
  assigned.add(lots);
}
export function streetGeometry(l) {
  const H=storefrontHeight(l),g=new GeoBuilder(540),s=Math.sin(l.rot),c=Math.cos(l.rot),W=l.w;
  const id=seed(l), style=id%3, factory=l.type==='factory'||l.type==='warehouse', arcade=l.type==='arcade';
  const office=['office','hotel','tower'].includes(l.type);
  const p=(x,z)=>[l.x+x*c+(l.d/2+z)*s,l.z-x*s+(l.d/2+z)*c];
  const panel=(x,z,y,w,h,map,col='#ffffff',r=0)=>{
    const [a,b]=p(x,z);g.panel(a,y,b,l.rot+r,w,h,map||solid,color(col));
  };
  const box=(x,z,y,w,d,h,col,base=false)=>{
    const [a,b]=p(x,z);g.box(a,y,b,w,h,d,l.rot,color(col),{bottom:base});
  };
  if(factory) {
    const width=Math.min(8,W*.3);
    panel(0,.24,.1,width,4.9,shutter);box(0,.9,5.06,width+1.44,2.01,.24,navy,true);
    for(const k of [-1,1]){
      box(k*(width/2+.14),.14,.02,.27,.36,5.04,metal);
      for(let i=0;i<3;i++)panel(k*(width/2+.14),.335,.45+i*.53,.26,.24,null,'#ecc045');
      panel(k*W*.32,.056,3.2,Math.min(W*.18,4),1.34,ac);
    }
    panel(0,.27,5.42,3.4,.89,load);
  } else if(H||l.type==='shop'||arcade||office) {
    const base=H||(arcade?3:3.3), n=office?1:Math.min(3,Math.max(1,Math.floor(W/8.7)));
    const bay=W*.92/n,depth=arcade?-1.94:.054;
    const faceTop=base-.66, logo=office?10:(logosForLot.get(l)??(id>>>4)%12);
    // Retain the original storefront hue as a thin frame. Shopfront glass is
    // recessed behind the projected canopy. The arcade keeps its clear passage.
    for(let i=0;i<n;i++) {
      const x=bay*(i-(n-1)/2), index=(logo+5*i)%12, tone=colors[index];
      const ww=Math.min(2.41,bay*.43), side=(bay-ww)/2;
      panel(x,depth,.15,ww,faceTop-.12,office?arch:door);
      for(const k of [-1,1])panel(x+k*(ww+side)/2,depth,.24,side-.08,faceTop-.25,windows[[0,1,2,0,1,1,0,0,1,3,1,0][index]]);
      box(x-bay*.5,depth+.035,.13,.15,.16,faceTop,pearl);
      box(x,depth+.02,.1,bay,.14,.18,matte);
      panel(x,.349,base+.024,bay-.05,.906,null,tone);
      if(office)panel(x,.36,base+.09,3.55,.76,null,navy);
      else panel(x,.368,base+.035,Math.min(5.15,bay-.1),.884,logos[index]);
      box(x,1.67,base-.77,bay-.06,.135,.25,tone,true);
      if(n<3)box(x,1.48,base-.71,bay*.9,.065,.047,'#ffdc95',true);
      if(n===1&&!office){
        for(let j=0;j<7;j++)panel(x+bay*(j-3)/7,1.748,base-.753,bay*.065,.21,null,pearl);
      }
    }
    box(W*.46,depth+.035,.13,.15,.16,faceTop,pearl);
    if(arcade){
      box(0,3.62,4.19,W,.23,.12,metal,true);
      box(0,2.52,3.92,W*.94,.13,.06,'#ffe6ae',true);
    } else if(office){
      for(const k of [-1,1])box(k*1.56,.25,0,.24,.54,5.4,metal);
      box(0,1.3,4.34,Math.min(8,W*.9),2.8,.21,navy,true);
      panel(0,.369,base+.08,2.93,.8,lobby);
    } else if(l.corner||style===2){
      const x=W*.43;
      box(x,.93,3.5,.14,1.69,.87,matte,true);
      for(const j of [-1,1])panel(x+j*.08,.93,3.62,1.57,.62,logos[logo],pearl,j*Math.PI/2);
    }
  } else {
    const w=Math.min(W*.6,3.25+style*.38),center=(style-1)*W*.093;
    panel(center,.036,.08,w,2.63,arch);
    for(const k of [-1,1]){
      box(center+k*(w/2+.07),.18,.04,.22,.38,2.79,style===2?matte:metal);
      const a=k*(W*.34);
      if(l.h>7){
        box(a,.3,5.44,1.34,.62,.79,metal,true);
        panel(a,.63,5.48,1.29,.7,ac);
        box(a,.38,5.35,1.53,.84,.105,matte,true);
        panel(a,.046,.3,Math.min(W*.22,3.7),1.68,door,'#91a9ae');
      }
    }
    box(center,.68,2.68,w+.88,1.53,.18,style===1?'#79513c':navy,true);
    panel(center,.408,2.07,1.42,.53,lobby);
    box(center,.42,.04,w+.51,.84,.11,metal);
    box(center,1.47,2.69,w+.82,.05,.037,'#ffeac4');
  }
  // Bake skylight variation. Untextured vertices point at the unused white gutter.
  for(let i=0;i<g.nv;i++){
    const j=i*3,v=i*2;
    if(g.u[v]===0&&g.u[v+1]===0) {g.u[v]=.004;g.u[v+1]=.005}
    if(g.u[v+1]>.01)continue;
    const light=.68+.21*g.n[j+1]-.08*g.n[j]+.08*g.n[j+2];
    for(let n=0;n<3;n++)g.c[j+n]*=light;
  }
  return g;
}

export class StreetFronts {
  constructor(root){
    this.root=root;this.members=new Map();this.lastX=Infinity;this.count=0;
    const geo=new THREE.BufferGeometry();
    for(const [key,n] of [['position',3],['color',3],['uv',2]]){
      geo.setAttribute(key,new THREE.BufferAttribute(new Float32Array(n*3*maxTri),n).setUsage(THREE.DynamicDrawUsage));
    }
    geo.setDrawRange(0,0);
    const mat=new THREE.MeshBasicMaterial({map:atlas(),vertexColors:true,toneMapped:false});
    // Only the lit windows and fascia are in the upper part of the atlas.
    // Let the metalwork and masonry fall into shade at night in the same batch.
    const night=this.night={value:0};
    mat.onBeforeCompile=sh=>{
      sh.uniforms.ljDusk=night;
      sh.vertexShader='uniform float ljDusk;\n'+sh.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        #ifdef USE_COLOR
        if(uv.y>.4)vColor.rgb*=vec3(1.)+ljDusk*vec3(1.54,1.34,.98);
        #endif
      `);
    };
    mat.customProgramCacheKey=()=>'streetWindows6';
    this.mesh=new THREE.Mesh(geo,mat);this.mesh.name='lj-street-fronts';this.mesh.visible=false;
    // Keep this mutable batch out of freezeCityBlock and the static culling cache.
    const near=new THREE.Group();near.add(this.mesh);root.add(near);
  }
  update(world,dark,hidden) {
    const {x,z}=world.target,m=this.mesh;
    this.night.value=dark;
    m.material.color.setRGB(1-.54*dark,1-.59*dark,1-.61*dark);
    if(hidden){m.visible=false;this.lastX=Infinity;return}
    if((this.lastX-x)**2+(this.lastZ-z)**2<12.25 && this.chunksBuilt===world.stats.chunksBuilt)return;
    this.lastX=x;this.lastZ=z;this.chunksBuilt=world.stats.chunksBuilt;
    const picks=[];
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const key=chunkKey(x+i*CHUNK,z+j*CHUNK);
      if(!world.chunks.has(key))continue;
      for(const l of world.chunkIdx.get(key).lots){
        const dx=x-l.x,dz=z-l.z;
        if(Math.abs(dx)>200||Math.abs(dz)>200||l.inCompound||l.w<6||l.h<5||!frontageTypes.has(l.type))continue;
        const c=Math.cos(l.rot),s=Math.sin(l.rot);
        const fromFace=dx*s+dz*c-l.d/2;
        if(fromFace< -3)continue;
        const lateral=Math.max(0,Math.abs(dx*c-dz*s)-l.w*.5);
        const r=fromFace*fromFace+lateral*lateral, retained=this.members.has(l);
        if(r>(retained?145:120)**2)continue;
        picks.push({l,key,score:retained?r*.77:r});
      }
    }
    picks.sort((a,b)=>a.score-b.score);
    if(picks.length>limit)picks.length=limit;
    m.visible=!!picks.length;
    if(this.members.size===picks.length && picks.every(o=>this.members.has(o.l)))return;
    const next=new Map(),geo=m.geometry;
    let end=0;
    const bounds=new THREE.Box3();
    for(const {l,key} of picks) {
      assignLogos(world.chunkIdx.get(key).lots);
      const g=this.members.get(l) || streetGeometry(l);
      if(end+g.nv>maxTri*3)break;
      for(const [key,src] of [['position',g.p],['color',g.c],['uv',g.u]]){
        const attr=geo.attributes[key];attr.array.set(src.subarray(0,g.nv*attr.itemSize),end*attr.itemSize);
      }
      end+=g.nv;next.set(l,g);
      const rad=(l.w+l.d)*.5+5;
      bounds.expandByPoint(new THREE.Vector3(l.x-rad,0,l.z-rad));
      bounds.expandByPoint(new THREE.Vector3(l.x+rad,9,l.z+rad));
    }
    this.members=next;this.count=next.size;m.visible=end>0;
    geo.setDrawRange(0,end);
    if(!end)return;
    bounds.getBoundingSphere(geo.boundingSphere ||= new THREE.Sphere());
    for(const attr of Object.values(geo.attributes)){
      attr.clearUpdateRanges();attr.addUpdateRange(0,end*attr.itemSize);attr.needsUpdate=true;
    }
  }
}
