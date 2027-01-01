// Visual-only direction lamps. SignalSystem remains the sole source of phase,
// direction, rail restriction, countdown and red-right permission.
import * as THREE from 'three';
import {GeoBuilder,hex} from './city_geo.js';
import {mat} from './city_props.js';
import {getTurnExits} from './lane_rules.js';
import {instanceStream,uploadPrefix} from './visible_geometry.js';

export const ARROW_TURNS=['uturn','left','straight','right'];
export const ARROW_COLORS=['none','red','yellow','green'];
const CENTER=5.36,TIMER_Y=6.51;
export const HEAD_WIDTH=.62,HEAD_HEIGHT=1.50,TIMER_WIDTH=.68,TIMER_HEIGHT=.38;

// Directional heads are mounted independently; the original circular signal
// has its own cabinet. Along the arm, larger offset is toward driver's left.
export function directionalHeadLayout(city,s,bank){
  if(!bank)return [];
  let turns=bank==='right-main'?['right']:bank==='stem-uturn'?['uturn']:bank==='natural-left'?['left']:ARROW_TURNS;
  const e=city.edges[s.edge],dir=e.b===s.node?1:-1;
  const legal=new Set(getTurnExits(city,e,dir).map(t=>t.turn));
  turns=turns.filter(t=>legal.has(t));
  if(!turns.length)return [];
  const rail=bank==='rail-signal'||bank==='rail-only';
  const hi=rail?s.arm-.48:s.arm+(bank==='right-main'?-3.5:.84);
  const lo=rail?(bank==='rail-signal'?3.18:.72):hi;
  const positions=turns.map((turn,index)=>({
    turn,bank,node:s.node,edge:s.edge,
    offset:turns.length===1?hi:hi-(hi-lo)*index/(turns.length-1),
    // All ordinary supplementary left/U-turn lamps extend a short arm to
    // driver's left; a right-turn lamp sits to right of the circle+counter.
    extension:bank==='natural-left'||bank==='stem-uturn',
  }));
  for(const h of positions){
    h.x=s.x-s.lx*h.offset;h.z=s.z-s.lz*h.offset;h.h=s.h;
    h.y=CENTER;h.timerY=TIMER_Y;
  }
  return positions;
}

// A dedicated arrow in a dynamic indication has no fabricated countdown:
// the old controller deliberately declares unknown overlap/clear intervals.
export function directionDisplay(signals,h,locked=signals.tramLocks?.has(h.node)){
  const rail=h.bank==='rail-signal'||h.bank==='rail-only';
  if(rail&&!locked)return {color:'none',remain:null};
  const st=signals.rawState(h.node,h.edge,h.turn);
  if(!st||h.bank==='right-main'&&!st.arrow||!ARROW_COLORS.includes(st.color))return {color:'none',remain:null};
  const known=!st.uncertain&&!(st.tram&&st.color==='red')&&Number.isFinite(st.remain);
  return {color:st.color,remain:known?Math.min(99,Math.max(0,Math.ceil(st.remain))):null};
}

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
  const g=new GeoBuilder(),body=hex('#1e2225'),steel=hex('#555b60'),rim=hex('#d8dadd');
  g.box(0,CENTER-HEAD_HEIGHT/2,0,HEAD_WIDTH,HEAD_HEIGHT,.30,0,body);
  g.box(0,6.11,0,.15,.2,.18,0,steel);
  g.box(0,TIMER_Y-TIMER_HEIGHT/2,0,TIMER_WIDTH,TIMER_HEIGHT,.28,0,body);
  g.box(0,TIMER_Y-.25,0,.16,.11,.15,0,steel);
  // Thin front rim of the independent numeric display.
  g.box(0,TIMER_Y-TIMER_HEIGHT/2,0.145,TIMER_WIDTH,TIMER_HEIGHT,.025,0,rim);
  return g.build();
}
const form=(w,h)=>new THREE.PlaneGeometry(w,h);

export class DirectionalSignalView{
  constructor(root,city,sigs,signals,digitMaterial){
    this.root=root;this.bySignal=new Array(sigs.length);this.heads=[];this.visible=[];this.ext=[];
    // One static layout pass, no new SignalSystem, no changes to its data.
    for(let i=0;i<sigs.length;i++){
      const s=sigs[i],bank=signals.arrowBank?.(s.node,s.edge);if(!bank)continue;
      const heads=directionalHeadLayout(city,s,bank);
      if(!heads.length)continue;
      this.bySignal[i]=heads.map(h=>{
        h.id=this.heads.length;this.heads.push(h);
        if(h.extension){h.extId=this.ext.length;this.ext.push({s,h});}
        return h;
      });
    }
    const N=this.heads.length;
    const dark=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.58,metalness:.22});
    this.cabinets=new THREE.InstancedMesh(cabinetGeometry(),dark,N);
    const faceGeo=form(HEAD_WIDTH,HEAD_HEIGHT),faceMat=new THREE.MeshBasicMaterial({map:arrowFaceAtlas(),toneMapped:false});
    this.faceCells=new THREE.InstancedBufferAttribute(new Float32Array(N*2),2);
    faceGeo.setAttribute('arrowCell',this.faceCells);
    faceMat.onBeforeCompile=sh=>{
      sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute vec2 arrowCell;')
        .replace('#include <uv_vertex>','#include <uv_vertex>\nvMapUv=(uv+arrowCell)*.25;');
    };
    this.faces=new THREE.InstancedMesh(faceGeo,faceMat,N);
    const timerGeo=form(.62,.33);
    this.timerCells=new THREE.InstancedBufferAttribute(new Float32Array(N*2),2);
    timerGeo.setAttribute('cell',this.timerCells);
    // Timer shares exactly the same glyph atlas and shader as the original
    // ordinary signal counter. Set instance color to black when unknown.
    this.timers=new THREE.InstancedMesh(timerGeo,digitMaterial,N);
    this.timerColors={none:new THREE.Color(0),red:new THREE.Color(4,.15,.1),yellow:new THREE.Color(3.5,2.2,.1),green:new THREE.Color(.1,3,.9)};
    for(const h of this.heads){
      const fx=Math.sin(h.h),fz=Math.cos(h.h);
      this.cabinets.setMatrixAt(h.id,mat(h.x,0,h.z,h.h));
      this.faces.setMatrixAt(h.id,mat(h.x+fx*.155,CENTER,h.z+fz*.155,h.h));
      this.timers.setMatrixAt(h.id,mat(h.x+fx*.166,TIMER_Y,h.z+fz*.166,h.h));
      this.timers.setColorAt(h.id,this.timerColors.none);
    }
    this.extensions=new THREE.InstancedMesh(new THREE.BoxGeometry(1.44,.18,.18),
      new THREE.MeshStandardMaterial({color:0x555b60,roughness:.58,metalness:.25}),this.ext.length);
    this.ext.forEach(({s,h},i)=>this.extensions.setMatrixAt(i,mat(h.x+s.lx*.52,6.29,h.z+s.lz*.52,h.h)));
    this.faceCells.setUsage(THREE.DynamicDrawUsage);this.timerCells.setUsage(THREE.DynamicDrawUsage);
    this.meshes=[this.cabinets,this.faces,this.timers,this.extensions];
    this.streams=this.meshes.map(m=>instanceStream(m));
    for(const m of this.meshes){m.count=0;m.frustumCulled=false;root.add(m);}
    this.lastFace=new Int16Array(N).fill(-1);this.lastTimer=new Int16Array(N).fill(-1);
    this.colorCodes=new Int8Array(N).fill(-1);
    this.visibleCount=0;this.extensionCount=0;
  }
  begin(){this.visibleCount=0;this.extensionCount=0;this.facesDirty=this.timersDirty=this.colorsDirty=false;}
  select(j,signals){
    const heads=this.bySignal[j];if(!heads)return;
    const locked=signals.tramLocks?.has(heads[0].node);
    for(const h of heads){
      const slot=this.visibleCount++,st=directionDisplay(signals,h,locked);
      const state=ARROW_COLORS.indexOf(st.color),turn=ARROW_TURNS.indexOf(h.turn),code=turn*4+state;
      this.streams[0].put(h.id,slot);this.streams[1].put(h.id,slot);this.streams[2].put(h.id,slot);
      if(h.extension)this.streams[3].put(h.extId,this.extensionCount++);
      if(code!==this.lastFace[slot]){
        this.lastFace[slot]=code;this.faceCells.array[slot*2]=state;this.faceCells.array[slot*2+1]=3-turn;this.facesDirty=true;
      }
      const num=st.remain??0,color=st.remain==null?0:state;
      if(num!==this.lastTimer[slot]){
        this.lastTimer[slot]=num;this.timerCells.array[slot*2]=num%10;this.timerCells.array[slot*2+1]=9-Math.floor(num/10);this.timersDirty=true;
      }
      if(color!==this.colorCodes[slot]){
        this.colorCodes[slot]=color;this.timers.setColorAt(slot,this.timerColors[ARROW_COLORS[color]]);this.colorsDirty=true;
      }
      // Reuse descriptors for screenshot/debug inspection instead of
      // constructing a formatted string or CanvasTexture each camera pass.
      h.color=st.color;h.remain=st.remain;this.visible[slot]=h;
    }
  }
  finish(){
    for(let i=0;i<3;i++)this.streams[i].finish(this.visibleCount);
    this.streams[3].finish(this.extensionCount);this.visible.length=this.visibleCount;
    if(this.facesDirty)uploadPrefix(this.faceCells,this.visibleCount*2);
    if(this.timersDirty)uploadPrefix(this.timerCells,this.visibleCount*2);
    if(this.colorsDirty)uploadPrefix(this.timers.instanceColor,this.visibleCount*3);
  }
}
