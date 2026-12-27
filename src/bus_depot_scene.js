import { depotTripLabel } from './depot_boarding.js';
import { BUS_TEXT_FONT } from './bus_display_fonts.js';
import { cullInstances } from './visible_geometry.js';
import { StaticViewIndex } from './static_view_index.js';
// Surface-only rendering of the real depot roster. No helper depots or dummy buses.
import * as THREE from 'three';
import { GeoBuilder, hex } from './city_geo.js';
import { BUS_TYPES, createBusMesh, createPedestrianMesh, disposeObject3D } from './vehicles.js';
import { bodyPaint } from './bus_liveries.js';
import { IS_MOBILE } from './settings.js';
import { DEPOT_BAY_WIDTH, DEPOT_PARKING_LENGTH, DEPOT_SPINE_X, depotLocal, depotFootprint, depotSurfaceDistance } from './bus_depot_layout.js';

const C = Object.fromEntries(Object.entries({
  white: '#e1e6e2', yellow: '#efbd47', quiet: '#78828b', wall: '#d6dad5',
  fascia: '#23627e', rail: '#4c686c', dark: '#22333e', asphalt: '#a3a6aa',
  concrete: '#999d9e', repair: '#667078', pavement: '#aeb3ad', glass: '#55717f',
  roof: '#343f48', light: '#f3ce8e', charger: '#b6d2d0', green: '#758065', tar: '#474d51',
}).map(([k,v]) => [k,hex(v)]));
const UV=[0,0,1,1], WHITE=[1,1,1];

function mesh(builder, mat, receives = false) {
  const m = new THREE.Mesh(builder.build(),mat);
  m.receiveShadow = receives;
  return m;
}
function signsTexture(name, satellite = false) {
  const c=document.createElement('canvas'); c.width=640; c.height=256;
  const g=c.getContext('2d'); g.fillStyle='#e8ebe2'; g.fillRect(0,0,640,256);
  g.fillStyle=satellite?'#2a655b':'#155572';g.fillRect(0,0,640,128);g.fillStyle='#163b51';g.fillRect(0,128,320,128);
  g.fillStyle='#303c49';g.fillRect(320,128,320,128);
  g.textAlign='center';g.textBaseline='middle';
  text(g,satellite?'临 江 公 交  ·  停 车 分 场':'临 江 公 交  ·  LINJIANG TRANSIT',320,30,24,'#bcdeed');
  text(g,name,320,83,55,'#fcfeeb');
  text(g,'司机休息室',160,169,36,'#f0fcff');
  text(g,'CREW ROOM',160,230,20,'#bcd9db');
  text(g,'检修 / 充电',480,169,36,'#fff5d6');
  text(g,'SERVICE BAYS',480,230,20,'#b2bfc6');
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;
  return t;
}
function text(g,str,x,y,size,color){
  g.fillStyle=color;g.font='700 '+size+'px "Source Han Sans CN","Noto Sans SC",sans-serif';g.fillText(str,x,y);
}

function makeYard(q, materials) {
  const g = new THREE.Group(), fine = new THREE.Group();
  g.name = 'Depot:' + q.name;
  g.position.set(q.x,q.y||0,q.z);g.rotation.y=q.h;g.add(fine);
  const slab=new GeoBuilder(), marks=new GeoBuilder(), base=new GeoBuilder(), detail=new GeoBuilder(), signs=new GeoBuilder();
  const road = depotLocal(q,q.gate), w=q.w, A=q.approachZ, E=q.returnZ, rz=q.roomZ;
  const footprint=depotFootprint(q), width=footprint.r-footprint.l, depth=footprint.b-footprint.a;
  const mx=(footprint.l+footprint.r)/2,mz=(footprint.a+footprint.b)/2;
  const b=(G,x,y,z,ww,hh,dd,col)=>G.box(x,y,z,ww,hh,dd,0,col);
  const m=(x,z,xx,zz,width,col=C.white)=>marks.strip(x,z,xx,zz,width,.069,col);
  const top=(W,D,x,z,y,col)=>slab.strip(x,z-D/2,x,z+D/2,W,y,col,11);
  top(width,depth,mx,mz,.054,C.asphalt);
  // Approach slab overlaps the existing walk edge at the dropped curb, not the opposing carriageway.
  const leftRoad = road.x-1.15;          // stop near edge of outside lane
  slab.strip(w/2-2,(A+E)/2,leftRoad,(A+E)/2,E-A+9,.161,C.concrete,8);
  top(25,17,-25,rz,.064,C.repair); top(22,15,18,rz,.067,C.pavement);
  top(4.5,depth-10,footprint.l+3.2,mz,.068,C.pavement);
  m(37,footprint.a+5,37,q.gateLow,.18,C.yellow);m(37,q.gateHigh,37,footprint.b-5,.18,C.yellow);
  m(30,footprint.a+6,30,footprint.b-5,.18,C.yellow);
  m(DEPOT_SPINE_X,footprint.a+5,DEPOT_SPINE_X,footprint.b-5,.11,C.quiet);
  if(q.extraCols||q.extraRows){
    for(let z=-54;z<footprint.b-12;z+=16) m(-43,z,-43,z+7,.18,C.yellow);
    for(let x=footprint.l+6;x<26;x+=16)m(x,78,x+7,78,.15,C.yellow);
  }
  m(w/2-1,A,leftRoad-1,A,.16,C.white);m(w/2-1,E,leftRoad-1,E,.16,C.white);
  // The last strip backs right onto the perimeter wall. Mark it as
  // manoeuvring clearance, not a row of unreachable charging bays.
  const parking=q.bays.filter(v=>v.row<4+(q.extraRows||0));
  const rear=footprint.b-14;
  m(footprint.l+6,rear-9,23,rear-9,.18,C.yellow);
  for(let x=footprint.l+6;x<15;x+=6.6) m(x,rear-8,x+6,rear+8,.27,C.yellow);
  for(const row of parking.filter(v=>v.col===0)) {
    const a=row.localZ + DEPOT_PARKING_LENGTH/2 + 3;
    for(let x=footprint.l+7;x<DEPOT_SPINE_X-2;x+=4)m(x,a,x+1.8,a,.11,C.quiet);
  }
  for(const bay of parking){
    const {localX:x,localZ:z,col}=bay, br=DEPOT_BAY_WIDTH/2, bz=DEPOT_PARKING_LENGTH/2;
    const guest=bay.index===q.guestBayIndex;
    const paint=guest?C.fascia:bay.row===0?C.yellow:C.white;
    if (guest) {
      m(x-1.6,z-7,x+1.6,z-7,.28,C.fascia);
      m(x-1.6,z+7,x+1.6,z+7,.28,C.fascia);
      m(x-.93,z+1,x,z-1,.25,C.fascia);
      m(x,z-1,x+.93,z+1,.25,C.fascia);
    }
    m(x-br,z-bz,x-br,z+bz,.15,paint);
    if (col===13) m(x+br,z-bz,x+br,z+bz,.15,paint);
    m(x-br,z-bz,x+br,z-bz,.15,paint);
    m(x-.48,z+bz+.78,x+.48,z+bz+.78,.15,C.yellow);
    if (bay.row % 2 === 0 && col % 2 === 0) {
      b(detail,x+1.58,.07,z-bz-.58,.34,1.17,.48,C.charger);
      b(detail,x+1.77,.84,z-bz-.58,.05,.23,.27,C.dark);
      b(detail,x+1.81,1.05,z-bz-.56,.035,.065,.08,C.light);
    }
  }
  // Gate-side crew room: visible windows, awning, entry and lit noticeboard.
  for(const l of q.solids){
    const p=depotLocal(q,l);
    if(l.h<2.6) continue;
    b(base,p.x,.066,p.z,l.w,l.h,l.d,l.h>4?C.quiet:C.wall);
  }
  b(base,19,3.66,rz,17,.34,11.8,C.roof);
  b(base,26.95,2.62,rz,1.05,.17,7.7,C.fascia);
  for(const s of [-1,1]) {
    b(detail,27.07,1.12,rz+s*3.46,.05,1.35,2.0,C.glass);
    b(detail,27.10,1.05,rz+s*3.46,.06,.08,2.17,C.rail);
    b(detail,27.10,1.12,rz+s*3.46,.056,1.42,.06,C.rail);
  }
  b(detail,26.33,.08,rz-.94,1.54,.17,.36,C.pavement);
  b(detail,26.33,.08,rz+.94,1.54,.17,.36,C.pavement);
  b(detail,22.35,.08,rz+3.65,3.8,.48,.65,C.fascia);         // crew bench visible through entry
  b(detail,21.85,.55,rz+3.86,3.45,.28,.12,C.dark);
  b(detail,27.0,2.12,rz,.12,.1,1.8,C.light);
  // Maintenance block and a bank of roller shutters.
  const shed=q.shed, sz=shed.z+shed.d/2;
  b(base,shed.x,shed.h,shed.z,shed.w+1.4,.33,shed.d+1.6,C.roof);
  b(base,shed.x,3.62,sz+.32,shed.w+.6,.2,.66,C.fascia);
  b(base,shed.mouth,4.97,shed.z,.61,.83,7.4,C.roof);
  b(base,shed.mouth-5.1,.08,shed.z,6.42,.015,5.90,C.tar);
  b(base,shed.mouth+.06,4.69,shed.z,.78,.13,6.74,C.light);
  for(const x of [-37,-29,-21,-13]) {
    b(base,x,.19,sz+.21,5.84,3.48,.075,C.repair);
    for(let y=.5;y<3.6;y+=.31)b(detail,x,y,sz+.265,5.68,.035,.029,C.quiet);
    b(detail,x+2.9,.15,sz+.25,.10,3.42,.13,C.rail);
    b(detail,x-2.9,.15,sz+.25,.10,3.42,.13,C.rail);
  }
  // Perimeter low plinth + upper fence rails/pickets. A slightly wider mouth has entry and exit lanes.
  const fence=(x,z,xx,zz)=>{
    const len=Math.hypot(xx-x,zz-z), h=Math.atan2(xx-x,zz-z), mx=(x+xx)/2,mz=(z+zz)/2;
    base.box(mx,.05,mz,.29,.49,len,h,C.concrete);
    for(const y of [.63,2.06]) base.box(mx,y,mz,.11,.085,len,h,C.rail);
    for(let v=0;v<=len;v+=2.05) {
      const px=x+Math.sin(h)*v,pz=z+Math.cos(h)*v;
      b(detail,px,.49,pz,.085,1.65,.085,C.rail);
    }
  };
  const l=footprint.l+1,r=w/2-1,t=footprint.a+1,o=footprint.b-1;
  fence(l,t,l,o);fence(l,t,r,t);fence(l,o,r,o);
  fence(r,t,r,q.gateLow);fence(r,q.gateHigh,r,o);
  for(const z of [q.gateLow,q.gateHigh]) {
    b(base,r,.07,z,.72,3.4,.68,C.wall);b(base,r,3.47,z,.88,.14,.84,C.fascia);
  }
  const span=q.gateHigh-q.gateLow;
  b(base,r,5.12,(q.gateHigh+q.gateLow)/2,.37,.63,span+.5,C.fascia);
  for(const z of [q.gateLow+.7,q.gateHigh-.7]){
    b(base,r,.08,z,.29,5.28,.29,C.rail);b(detail,r,4.9,z,.36,.12,.34,C.light);
  }
  b(base,r-1.1,3.30,A-7,4.32,.24,4.32,C.roof);
  b(detail,r+1.01,1.15,A-7,.10,1.57,2.65,C.glass);
  for(let z=-48;z<footprint.b-8;z+=51){
    b(base,footprint.l+2,.06,z,.20,7.6,.20,C.rail);
    b(base,footprint.l+2.56,7.46,z,1.25,.11,.16,C.rail);
    b(detail,footprint.l+3.1,7.42,z,.51,.08,.25,C.light);
  }
  signs.panel(r+.193,5.15,(q.gateHigh+q.gateLow)/2,Math.PI/2,8.75,.7,[0,.5,1,1]);
  signs.panel(27.505,2.85,rz,Math.PI/2,3.34,.54,[0,0,.5,.5]);
  signs.panel(shed.x,4.42,sz+.34,0,4.75,.75,[.5,0,1,.5]);
  let boardingSign=null;
  if(q.boarding) {
    const x=q.boarding.localX,z=q.boarding.localZ;
    // Raised passenger island on the gate's central strip, never in either
    // vehicle lane. Keep both sides and the footway approach visible.
    top(13.8,4.4,x+2,z+4.55,.183,C.pavement);
    marks.strip(x-4.8,z+2.65,x+8.75,z+2.65,.16,.191,C.yellow);
    marks.strip(x-4.8,z+6.48,x+8.75,z+6.48,.16,.191,C.fascia);
    const wm=depotLocal(q,q.boarding.wait);
    b(detail,wm.x-1.8,.18,z+6,.11,2.6,.13,C.rail);
    b(detail,wm.x+1.8,.18,z+6,.11,2.6,.13,C.rail);
    b(detail,wm.x,2.76,z+5.3,4.1,.14,1.9,C.roof);
    const canvas=document.createElement('canvas'); canvas.width=384; canvas.height=128;
    const tex=new THREE.CanvasTexture(canvas); tex.colorSpace=THREE.SRGBColorSpace;
    tex.generateMipmaps=false; tex.minFilter=THREE.LinearFilter;
    const mat=new THREE.MeshBasicMaterial({map:tex,toneMapped:false,side:THREE.DoubleSide});
    const sign=new THREE.Mesh(new THREE.PlaneGeometry(3.6,1.19),mat);
    sign.position.set(wm.x,2.06,z+5.96); g.add(sign);
    boardingSign={canvas,tex,mat,key:null,update(bus){
      const active=!!bus?.depotBoarding && !bus.depotBoarding.closing;
      const row=bus ? bus.line.name+'　始发站 '+depotTripLabel(bus.opsTrip) : '请在黄线内候车';
      const key=Number(active)+row;
      if (this.key===key) return;
      this.key=key;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#07394a';ctx.fillRect(0,0,384,128);
      ctx.fillStyle=active?'#7ceec7':'#ffd276';ctx.font='700 40px '+BUS_TEXT_FONT;ctx.textAlign='center';
      ctx.fillText(active?'场站上车':'场站候车区',192,48,360);
      ctx.fillStyle='#f3fdff';ctx.font='700 28px '+BUS_TEXT_FONT;
      ctx.fillText(row,192,99,360); tex.needsUpdate=true;
    }};
    boardingSign.update(null);
  }
  g.add(mesh(slab,materials.ground,true),mesh(marks,materials.mark,true),mesh(base,materials.build,true));
  fine.add(mesh(detail,materials.build,true));
  const signage=new THREE.MeshLambertMaterial({map:signsTexture(q.name,!!q.parentId),color:0xffffff,emissive:0xd4edf5,emissiveIntensity:.15});
  g.add(mesh(signs,signage));
  return {g,fine,signage,boardingSign,batches:new Map(),capacity:q.bays.length,snapshot:null};
}

/** Produce a 3D, rounded, type-specific medium LOD (≤ ~650 triangles, two meshes per type).
 * Paint varies per vehicle while roof/window/tire colors remain in fixed vertex colors. */
function parkPrototype(t,lite=false) {
  const paint=new GeoBuilder(), fixed=new GeoBuilder();
  const L=t.length,W=t.width,H=t.height,r=t.wheelRadius, hw=W/2;
  const wins=t.decks===2?[[1.28,2.20],[2.76,3.81]]:[[1.29,H-.52]];
  function body(z0,z1) {
    const z=(z0+z1)/2,l=z1-z0;
    paint.box(0,.47,z,W-.10,H-.71,l,0,WHITE);
    paint.box(0,H-.258,z,W-.40,.218,l-.35,0,WHITE);
    for(const [lo,hi] of wins) {
      for(const s of [-1,1]) {
        const gx=s*(hw-.046);
        fixed.box(gx,lo,z,.032,hi-lo,l-.55,0,hex('#31464f'));
        const col=hex('#8f9a98');
        for(let p=z0+1.16;!lite&&p<z1-.86;p+=1.52) fixed.box(gx,lo,p,.046,hi-lo,.047,0,col);
      }
      fixed.box(0,lo,z1+.001,W-.26,hi-lo,.032,0,hex('#455967'));
      fixed.box(0,lo,z0-.001,W-.46,(hi-lo)*.56,.034,0,hex('#394c55'));
    }
  }
  if(t.artic){
    body(-L/2,-L/2+t.artic.rear);body(L/2-t.artic.front,L/2);
    fixed.box(0,.52,-L/2+t.artic.rear+t.artic.gap/2,W-.24,H-.75,t.artic.gap+.065,0,C.dark);
  } else body(-L/2,L/2);
  fixed.box(0,.32,L/2+.01,W-.08,.23,.11,0,C.dark);
  fixed.box(0,.34,-L/2-.014,W-.09,.22,.12,0,C.dark);
  for(const s of [-1,1]){
    fixed.box(s*(hw-.36),.61,L/2+.025,.38,.12,.026,0,hex('#e7edd6'));
    fixed.box(s*(hw-.13),.68,-L/2-.033,.095,.32,.023,0,hex('#721f29'));
  }
  const wheel = (x,z) => {
    if(lite){ fixed.box(x,.045,z,.23,r*1.8,r*1.58,0,C.tar);return; }
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4,b=(i+1)*Math.PI/4, w=.23;
      const P=(dx,a)=>[x+dx,r+r*Math.cos(a),z+r*Math.sin(a)];
      fixed.quad(P(-w/2,a),P(-w/2,b),P(w/2,b),P(w/2,a),UV,UV,UV,UV,C.tar,[0,Math.cos((a+b)/2),Math.sin((a+b)/2)]);
      for(const s of [-1,1])fixed.tri([x+s*w/2,r,z],P(s*w/2,a),P(s*w/2,b),UV,UV,UV,C.dark,[s,0,0]);
    }
    fixed.box(x+(x>0?.122:-.122),r-.095,z,.025,.19,.19,0,C.quiet);
  };
  const ax=L/2-t.frontOverhang;
  for(const x of [hw-.106,-hw+.106])for(const z of [ax,ax-t.wheelbase,...t.artic?[-L/2+t.artic.rearOverhang]:[]])wheel(x,z);
  if(t.style?.roof==='trolley'){
    for(const x of [-.27,.27])fixed.box(x,H-.01,-.78,.052,.08,5.85,0,C.rail);
    fixed.box(0,H-.06,.95,1.33,.25,1.38,0,C.quiet);
  } else if(t.style?.roof!=='none')fixed.box(0,H-.08,t.style?.roof==='h2'?L*.24:0,W*.70,.20,L*.32,0,C.pavement);
  return [paint.build(),fixed.build()];
}

const APPROACHING = new Set(['board','boarding','door','starting','check','checked-in']);
function rowId(row){return String(row?.fleetId ?? row?.selfNumber ?? row?.unitId ?? row?.id ?? '');}
function rowType(row){return BUS_TYPES[row.typeKey] ? row.typeKey : 'b12';}
function setPose(model,row,bay){
  const x=row.x??bay.x,y=row.y??bay.y,z=row.z??bay.z,h=row.h??bay.h,p=model.position;
  if(!Object.is(p.x,x)||!Object.is(p.y,y)||!Object.is(p.z,z))p.set(x,y,z);
  if(!Object.is(model.rotation.y,h))model.rotation.y=h;
}
const hash=id=>{let n=0; for(const c of id)n=Math.imul(n,31)+c.charCodeAt(0)|0;return n&0x7fffffff;};
const signedAngle=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));

export class BusDepotScene {
  constructor(root, city, groundTex) {
    this.root=root;this.city=city;this.groups=new Map();this.prototypes=new Map();
    this.large=[];this.peds=[];this.obstacles=[];this.timer=0;this.runTime=0;this.active=null;this.key='';
    this.pose=new THREE.Object3D();this.tint=new THREE.Color();
    this._liveIds=new Set();this._attached=new Set();
    this._yardIndex=new StaticViewIndex(city.busDepots||[],site=>{
      const q=depotFootprint(site),r=Math.max(-q.l,q.r)+Math.max(-q.a,q.b)+440;
      // Bounding square covers the full rotated site and all original near
      // tests, including the smaller 320 and 180 metre radii.
      return [site.x-r,site.z-r,site.x+r,site.z+r];
    });
    this.materials={
      ground:new THREE.MeshStandardMaterial({vertexColors:true,map:groundTex,roughness:1}),
      build:new THREE.MeshStandardMaterial({vertexColors:true,roughness:.85}),
      mark:new THREE.MeshLambertMaterial({vertexColors:true,polygonOffset:true,polygonOffsetFactor:-2}),
      paint:new THREE.MeshStandardMaterial({roughness:.62,metalness:.12}),
      fixed:new THREE.MeshLambertMaterial({vertexColors:true}),
    };
    this.stats={staticYards:0,instanced:0,full:0,drivers:0};
  }
  setTraffic(source){this.traffic=source;}
  _static(site) {
    let obj=this.groups.get(site.id);
    if(!obj){obj=makeYard(site,this.materials);this.groups.set(site.id,obj);}
    if(!obj.g.parent)this.root.add(obj.g);
    return obj;
  }
  _batch(yard,kind,lite) {
    const key=kind+(lite?'-far':'-mid');
    let pair=yard.batches.get(key); if(pair)return pair;
    let proto=this.prototypes.get(key); if(!proto){proto=parkPrototype(BUS_TYPES[kind],lite);this.prototypes.set(key,proto);}
    pair = proto.map((g,i)=>{
      const m=new THREE.InstancedMesh(g, i===0?this.materials.paint:this.materials.fixed, yard.capacity);
      m.count=0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled=false;m.name='depotParked-'+key+(i===0?'-body':'-details');
      // Yard-local coordinates; default geometry is rotated by site parent.
      cullInstances(m);
      yard.g.add(m);return m;
    });
    yard.batches.set(key,pair);return pair;
  }
  _model(want,yard,budget) {
    let slot=this.large.find(s=>s.id===want.id && s.type===want.kind), rebuilt=false;
    if(!slot){
      slot=this.large.find(s=>!s.used&&s.type===want.kind&&!s.group.parent);
      if(!slot){
        if(!budget.canBuild)return null;
        const row=want.row;
        const group=createBusMesh(want.kind,{color:row.color,wrapId:row.wrapId,fleetId:want.id,displayOff:true});
        slot={id:null,type:want.kind,group,used:false}; this.large.push(slot); budget.canBuild=false;rebuilt=true;
        group.name='depotFullVehicle:'+want.id;
        // No scene light; a contact shadow and the game's daylight still show wheel/paint details.
        group.traverse(o=>{if(o.isMesh) o.castShadow=false;});
      }
    }
    const g=slot.group, row=want.row;
    const changed=slot.id!==want.id || slot.wrap!==row.wrapId || slot.color!==row.color || rebuilt;
    if(changed){
      g.userData.setLivery(row.color,row.wrapId);g.userData.setFleetId(want.id);
      slot.wrap=row.wrapId;slot.color=row.color;slot.id=want.id;
      g.name='depotFullVehicle:'+want.id;
    }
    slot.used=true;slot.stamp=this.runTime;
    const door=APPROACHING.has(row.phase) ? .95 : row.door ?? 0,driver=row.driverOnboard===true;
    if(changed||!Object.is(slot.door,door)){g.userData.setDoor?.(0,door);slot.door=door;}
    if(changed||slot.driver!==driver){g.userData.setDriver?.(driver);slot.driver=driver;}
    if(changed||!slot.rest){
      // This private pool never animates road lamps or a route display.
      // Reassert their original off state on identity/livery changes only.
      g.userData.setLights?.({head:false,tail:false,signal:0,left:false,right:false,brake:false,interior:false});
      g.userData.setDisplay?.({off:true});slot.rest=true;
    }
    setPose(g,row,want.bay);
    if(!g.parent)this.root.add(g);
    return g;
  }
  _deactivate(yard) {
    for(const slot of this.large){slot.used=false;slot.group.removeFromParent();}
    for(const slot of this.peds){slot.id=null;slot.group.removeFromParent();}
    if(yard)for(const pair of yard.batches.values()) for(const m of pair)m.count=0;
    this.key='';this.obstacles.length=0;this.stats.instanced=0;this.stats.full=0;this.stats.drivers=0;this.timer=0;
  }
  _activeIds() {
    const active=this._liveIds;active.clear();
    const rows=this.traffic?.buses || this.traffic?.getBuses?.() || [];
    for(const r of rows) if(r.fleetId!=null)active.add(rowId(r));
    return active;
  }
  _park(site,yard,snapshot,cx,cz,quality,liveIds) {
    const low=quality==='low', close=low?43:IS_MOBILE?59:82, cap=low?3:IS_MOBILE?5:9;
    const mid=low?100:IS_MOBILE?143:185, mid2=mid**2;
    for(const s of this.large)s.used=false;
    const all=[];
    const seen=new Set();
    for(const row of snapshot?.buses || []) {
      const id=rowId(row), bay=site.bays[row.bayIndex??row.bay??row.slot];if(!id||!bay||seen.has(id)||liveIds.has(id))continue;
      const x=row.x??bay.x,z=row.z??bay.z, d2=(x-cx)**2+(z-cz)**2;
      if(d2>365*365)continue;seen.add(id);
      all.push({row,id,bay,x,z,d2,kind:rowType(row)});
    }
    all.sort((a,b)=>a.d2-b.d2||a.bay.index-b.bay.index);
    const budgets={canBuild:true}; let full=0, medium=0;
    // Reuse current identity first, so crossing the distance cut doesn't force a burst of rebuilding.
    const old=new Set(this.large.filter(s=>s.group.parent).map(s=>s.id));
    for(const a of all)if(full<cap && a.d2<(old.has(a.id)?close+8:close)**2 && this._model(a,yard,budgets)){a.full=true;full++;}
    for(const s of this.large)if(!s.used)s.group.removeFromParent();
    // Many garages may be visited: retain only a handful of detached full-detail models.
    const idle=this.large.filter(s=>!s.used).sort((a,b)=>b.stamp-a.stamp);
    for(const s of idle.slice(IS_MOBILE?4:7)){disposeObject3D(s.group);this.large.splice(this.large.indexOf(s),1);}
    const key=all.map(a=>a.full?'!'+a.id:a.id+':'+a.bay.index+':'+a.kind+Number(a.d2>mid2)).join('|');
    if(key===this.key)return;
    this.key=key;
    this.obstacles=all.map(a=>{
      const T=BUS_TYPES[a.kind];
      return { kind:'parked-bus', fleetId:a.id, speed:0, static:true, x:a.x,z:a.z, y:a.row.y??a.bay.y, h:a.row.h??a.bay.h,
        len:T.length,wid:T.width,height:T.height,mass:T.mass };
    });
    for(const pair of yard.batches.values())for(const m of pair)m.count=0;
    let far=0;
    for(const a of all){
      if(a.full)continue;
      const lite=a.d2>mid2;
      const pair=this._batch(yard,a.kind,lite), p=depotLocal(site,{x:a.x,z:a.z});
      const o=this.pose,i=pair[0].count;
      o.position.set(p.x,(a.row.y??a.bay.y)-(site.y||0),p.z);o.rotation.y=(a.row.h??a.bay.h)-site.h;o.updateMatrix();
      this.tint.set(bodyPaint(BUS_TYPES[a.kind],a.row.color,a.row.wrapId));
      pair[0].setColorAt(i,this.tint);
      for(const m of pair){m.setMatrixAt(i,o.matrix);m.count=i+1;}
      medium++;if(lite)far++;
    }
    for(const pair of yard.batches.values()){
      for(const m of pair)if(m.count)m.instanceMatrix.needsUpdate=true;
      if(pair[0].count)pair[0].instanceColor.needsUpdate=true;
    }
    this.stats.instanced=medium; this.stats.far=far; this.stats.full=full;
  }
  _driverSample(snapshot,cx,cz) {
    const rows=[];
    for(const d of snapshot?.drivers||[]) if((d.x-cx)**2+(d.z-cz)**2<150**2)rows.push(d);
    rows.sort((a,b)=>(a.x-cx)**2+(a.z-cz)**2-(b.x-cx)**2-(b.z-cz)**2);
    const visible=rows.slice(0,IS_MOBILE?7:12), want=new Set(visible.map(d=>String(d.id)));
    for(const slot of this.peds)if(slot.id&&!want.has(slot.id)){slot.id=null;slot.group.removeFromParent();}
    for(const d of visible){
      const id=String(d.id);
      let s=this.peds.find(p=>p.id===id);
      if(!s){
        s=this.peds.find(p=>!p.id);
        if(!s){s={group:createPedestrianMesh(d.seed??hash(id),{driver:true}),phase:0};s.group.name='depotDriver';this.peds.push(s);}
        s.id=id;s.phase=Number.isFinite(d.phase)?d.phase:0;
        s.group.position.set(d.x,d.y??.063,d.z);s.group.rotation.y=d.h??0;
        this.root.add(s.group);
      }
      s.row=d;
    }
    this.stats.drivers=visible.length;
  }
  _selectSite(cx,cz,under){
    under=!!under;
    const prev=this._siteSelection;
    if(prev&&prev.cx===cx&&prev.cz===cz&&prev.under===under)return prev.site;
    let site=null,best=Infinity,staticYards=0;
    const attached=this._attached,next=new Set();
    if(!under){
      const x=Math.floor(cx/128),z=Math.floor(cz/128);
      let c=this._yardCell;
      if(!c||c.x!==x||c.z!==z){
        // Include every candidate for the full viewer cell; narrow phase
        // uses the current unrounded position on every simulation step.
        c=this._yardCell={x,z,sites:this._yardIndex.rect(x*128,z*128,(x+1)*128,(z+1)*128)};
      }
      for(const q of c.sites){
        const d=depotSurfaceDistance(q,cx,cz);
        if(d<440){const y=this._static(q);y.fine.visible=d<180;staticYards++;next.add(q.id);}
        if(d<320&&d<best){site=q;best=d;}
      }
    }
    for(const id of attached)if(!next.has(id))this.groups.get(id)?.g.removeFromParent();
    this._attached=next;this.stats.staticYards=staticYards;
    this._siteSelection={cx,cz,under,site};
    return site;
  }
  update(dt,target,quality,under) {
    this.runTime+=dt;
    const cx=target.x,cz=target.z,site=this._selectSite(cx,cz,under);
    if(site!==this.active){this._deactivate(this.active&&this.groups.get(this.active.id));this.active=site;}
    if(!site||!this.traffic?.getDepotSnapshot)return;
    const yard=this.groups.get(site.id), liveIds=this._activeIds(), liveKey=[...liveIds].join('/');
    this.timer-=dt;
    if(this.timer<=0 || liveKey!==this.liveKey){
      this.timer=.14;this.liveKey=liveKey;
      if (yard.boardingSign) {
        const rows=this.traffic.buses||[];
        const boarding=rows.find(b=>b.depotBoarding?.site===site&&!b.depotBoarding.closing);
        const out=boarding || rows.find(b=>b.opsTrip?.depot===site && b.opsPhase==='yard-out' && b._yard?.boardS!=null && !b._yard.boardDone && !b.depotBoarding?.closing);
        yard.boardingSign.update(out);
      }
      const snapshot=this.traffic.getDepotSnapshot(site.id);
      this._park(site,yard,snapshot,cx,cz,quality,liveIds);
      this._driverSample(snapshot,cx,cz);
    }
    const a=Math.min(1,dt*14);
    for(const p of this.peds)if(p.id&&p.row){
      const r=p.row,m=p.group;
      const dist=Math.hypot(r.x-m.position.x,r.z-m.position.z);
      m.position.x+=(r.x-m.position.x)*a;m.position.z+=(r.z-m.position.z)*a;
      m.position.y+=((r.y??.065)-m.position.y)*a;
      m.rotation.y+=signedAngle(r.h??0,m.rotation.y)*a;
      if(r.moving!==false&&dist>.035)p.phase+=dt*9.1;
      m.userData.walk?.(p.phase,r.moving===false||dist<.025?0:1);
    }
  }
  addObstacles(x,z,r,out) {
    for(const o of this.obstacles)if(Math.abs(o.x-x)<r+o.len&&Math.abs(o.z-z)<r+o.len)out.push(o);
  }
  dispose(){
    this._deactivate(this.active&&this.groups.get(this.active.id));
    for(const y of this.groups.values()){
      y.g.removeFromParent();
      for(const pair of y.batches.values())for(const m of pair){m.dispose();m.removeFromParent();}
      y.g.traverse(o=>{if(o.geometry)o.geometry.dispose();});
      y.signage.map.dispose();y.signage.dispose();
      y.boardingSign?.tex.dispose(); y.boardingSign?.mat.dispose();
    }
    for(const v of this.large)disposeObject3D(v.group);
    for(const v of this.peds)disposeObject3D(v.group);
    for(const geos of this.prototypes.values())geos.forEach(g=>g.dispose());
    for(const mat of Object.values(this.materials))mat.dispose();
    this.groups.clear();this._attached.clear();this._siteSelection=null;this._yardCell=null;
    this.peds.length=0;this.large.length=0;this.prototypes.clear();
  }
}
