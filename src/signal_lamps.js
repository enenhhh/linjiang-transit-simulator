// Visual-only direction lamps. SignalSystem remains the sole source of phase,
// direction, rail restriction, countdown and red-right permission.
import * as THREE from 'three';
import {GeoBuilder,hex} from './city_geo.js';
import {mat} from './city_props.js';
import {directionHeadLayout,directionDisplay,ARROW_TURNS,ARROW_COLORS,HEAD_WIDTH,HEAD_HEIGHT,HEAD_Y,TIMER_WIDTH,TIMER_HEIGHT} from './signal_lamp_layout.js';
import {instanceStream,uploadPrefix} from './visible_geometry.js';
export {directionHeadLayout as directionalHeadLayout,directionDisplay,ARROW_TURNS,ARROW_COLORS,HEAD_WIDTH,HEAD_HEIGHT,TIMER_WIDTH,TIMER_HEIGHT};
const CENTER=HEAD_Y;

// One 512×1024 atlas: 4 movements × 4 colors. Every cabinet contains three
// separate lenses, but only its actual red/amber/green LED glyph lights.
// The atlas is built once, then all animation uses an integer instance cell.
function arrowFaceAtlas(){
  const c=document.createElement('canvas');c.width=512;c.height=1024;
  const g=c.getContext('2d');const CW=128,CH=256;
  const glow=['','#ff4139','#ffd538','#28ff89'];
  for(let ty=0;ty<4;ty++)for(let st=0;st<4;st++){
    g.save();g.translate(st*CW,ty*CH);
    g.fillStyle='#d8dadd';g.fillRect(4,2,120,252);
    g.fillStyle='#16191b';g.fillRect(9,7,110,242);
    g.fillStyle='#111315';g.fillRect(13,11,102,234);
    for(let k=0;k<3;k++){
      const y=49+k*79,active=st===k+1;
      // Shape is circular in world space despite non-square atlas cells.
      g.beginPath();g.ellipse(64,y,43,34,0,0,Math.PI*2);g.fillStyle='#060708';g.fill();
      g.beginPath();g.ellipse(64,y,38,30,0,0,Math.PI*2);g.fillStyle=active?['#501912','#514116','#143d2a'][k]:['#291b1a','#292319','#17251f'][k];g.fill();
      g.strokeStyle='#45484a';g.lineWidth=2;g.stroke();
      // Dark glyph silhouettes make the three unlit lenses recognizably
      // directional without suggesting there is a live green indication.
      g.save();g.translate(64,y);g.scale(1,.82);
      g.strokeStyle=active?glow[st]:'#3a3c3b';g.fillStyle=active?glow[st]:'#3a3c3b';
      g.lineWidth=8;g.lineCap='round';g.lineJoin='round';
      const turn=ARROW_TURNS[ty];
      if(turn==='uturn'){
        g.beginPath();g.moveTo(17,21);g.lineTo(17,-5);g.arc(0,-5,17,0,-Math.PI,true);g.lineTo(-17,17);g.stroke();
        g.beginPath();g.moveTo(-28,5);g.lineTo(-17,21);g.lineTo(-6,5);g.closePath();g.fill();
      }else{
        g.rotate(turn==='left'?-Math.PI/2:turn==='right'?Math.PI/2:0);
        g.beginPath();g.moveTo(-6,25);g.lineTo(6,25);g.lineTo(6,-3);g.lineTo(23,-3);g.lineTo(0,-28);g.lineTo(-23,-3);g.lineTo(-6,-3);g.closePath();g.fill();
      }
      g.restore();
    }
    g.restore();
  }
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.minFilter=THREE.LinearFilter;t.magFilter=THREE.LinearFilter;t.generateMipmaps=false;return t;
}
function cabinetGeometry(){
  const g=new GeoBuilder(),body=hex('#1e2225'),steel=hex('#555b60');
  g.box(0,CENTER-HEAD_HEIGHT/2,0,HEAD_WIDTH,HEAD_HEIGHT,.30,0,body);
  g.box(0,6.11,0,.15,.2,.18,0,steel);
  return g.build();
}
function yieldPlateAtlas(){
  const c=document.createElement('canvas');c.width=256;c.height=64;const g=c.getContext('2d');
  g.fillStyle='#eee';g.fillRect(0,0,256,64);g.strokeStyle='#151515';g.lineWidth=5;g.strokeRect(3,3,250,58);
  g.fillStyle='#101010';g.textAlign='center';g.textBaseline='middle';g.font='bold 39px "Microsoft YaHei","Noto Sans CJK SC",sans-serif';g.fillText('灯灭让行',128,33);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.generateMipmaps=false;t.minFilter=THREE.LinearFilter;return t;
}
const form=(w,h)=>new THREE.PlaneGeometry(w,h);

export class DirectionalSignalView{
  constructor(root,city,sigs,signals){
    this.root=root;this.bySignal=new Array(sigs.length);this.heads=[];this.visible=[];this.yieldHeads=[];
    for(let i=0;i<sigs.length;i++){
      const s=sigs[i],bank=signals.arrowBank?.(s.node,s.edge);if(!bank)continue;
      const heads=directionHeadLayout(city,s,bank);if(!heads.length)continue;
      this.bySignal[i]=heads.map(h=>{
        h.id=this.heads.length;this.heads.push(h);
        // The fixed sign explicitly explains an unlit right arrow. Actual
        // red arrows still prohibit turning, never show misleading red.
        const info=signals.nodes.get(h.node),e=city.edges[h.edge];
        if(h.turn==='right'&&!e.noRightOnRed&&!info?.noRightOnRed?.has?.(h.edge)&&!info?.pedOnlyB){
          h.yieldId=this.yieldHeads.length;this.yieldHeads.push(h);
        }
        return h;
      });
    }
    const N=this.heads.length;
    const dark=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.58,metalness:.22});
    this.cabinets=new THREE.InstancedMesh(cabinetGeometry(),dark,N);
    const faceGeo=form(HEAD_WIDTH,HEAD_HEIGHT),faceMat=new THREE.MeshBasicMaterial({map:arrowFaceAtlas(),toneMapped:false});
    this.faceCells=new THREE.InstancedBufferAttribute(new Float32Array(N*2),2);faceGeo.setAttribute('arrowCell',this.faceCells);
    faceMat.onBeforeCompile=sh=>{
      sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute vec2 arrowCell;')
        .replace('#include <uv_vertex>','#include <uv_vertex>\nvMapUv=(uv+arrowCell)*.25;');
    };
    this.faces=new THREE.InstancedMesh(faceGeo,faceMat,N);
    const plateGeo=form(.78,.26),plateMat=new THREE.MeshBasicMaterial({map:yieldPlateAtlas(),toneMapped:false,side:THREE.DoubleSide});
    this.plates=new THREE.InstancedMesh(plateGeo,plateMat,this.yieldHeads.length);
    for(const h of this.heads){
      const fx=Math.sin(h.h),fz=Math.cos(h.h);
      this.cabinets.setMatrixAt(h.id,mat(h.x,0,h.z,h.h));
      this.faces.setMatrixAt(h.id,mat(h.x+fx*.155,CENTER,h.z+fz*.155,h.h));
      if(h.yieldId!==undefined)this.plates.setMatrixAt(h.yieldId,mat(h.x+fx*.155,4.45,h.z+fz*.155,h.h));
    }
    this.faceCells.setUsage(THREE.DynamicDrawUsage);
    this.meshes=[this.cabinets,this.faces,this.plates];this.streams=this.meshes.map(m=>instanceStream(m));
    for(const m of this.meshes){m.count=0;m.frustumCulled=false;root.add(m);}
    this.lastFace=new Int16Array(N).fill(-1);this.visibleCount=0;this.plateCount=0;
  }
  begin(){this.visibleCount=0;this.plateCount=0;this.facesDirty=false;}
  select(j,signals){
    const heads=this.bySignal[j];if(!heads)return;
    const locked=signals.tramLocks?.has(heads[0].node);
    for(const h of heads){
      const slot=this.visibleCount++,st=directionDisplay(signals,h,locked);
      const state=ARROW_COLORS.indexOf(st.color),turn=ARROW_TURNS.indexOf(h.turn),code=turn*4+state;
      this.streams[0].put(h.id,slot);this.streams[1].put(h.id,slot);
      if(h.yieldId!==undefined)this.streams[2].put(h.yieldId,this.plateCount++);
      if(code!==this.lastFace[slot]){this.lastFace[slot]=code;this.faceCells.array[slot*2]=state;this.faceCells.array[slot*2+1]=3-turn;this.facesDirty=true;}
      h.color=st.color;h.remain=st.remain;h.permissive=st.permissive;this.visible[slot]=h;
    }
  }
  finish(){
    this.streams[0].finish(this.visibleCount);this.streams[1].finish(this.visibleCount);
    this.streams[2].finish(this.plateCount);this.visible.length=this.visibleCount;
    if(this.facesDirty)uploadPrefix(this.faceCells,this.visibleCount*2);
  }
}
