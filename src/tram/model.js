import {personGeometry} from '../indoor_people.js';
import { notchLabel, notchLever } from '../metro/notches.js';
import { displaySpeed, SPEC } from './ops.js';
import * as THREE from 'three';
import {MB} from '../metro/render_util.js';
import {clamp,stops,terminal,tramBodyParts} from './ops.js';
export {THREE,MB};
const cache=new Map();
export function C(hex){
 if(!cache.has(hex))cache.set(hex,new THREE.Color(hex).toArray());
 return cache.get(hex)
}
export const group=parent=>{const g=new THREE.Group();parent.add(g);return g};
export const white=C(0xeff3ed),dark=C(0x162c39),steel=C(0x7f9197),red=C(0xed4527),ink=C(0x0c1b25),gold=C(0xf5b343),aqua=C(0x138b94);
export function finish(parent,m,options){
 const geo=m.build();m.free();
 return lambert(parent,geo,options)
}
function lambert(parent,geo,options={}){
 const {fill,...props}=options;const mat=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide,...props});
 if(fill){
  mat.onBeforeCompile=shader=>{
   shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n totalEmissiveRadiance+=diffuseColor.rgb*0.34;')
  }
 }
 const o=new THREE.Mesh(geo,mat);o.receiveShadow=true;parent.add(o);return o
}
export function screen(w,h){
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;
 tex.minFilter=THREE.LinearFilter;tex.generateMipmaps=false;tex.anisotropy=4;
 const mat=new THREE.MeshBasicMaterial({map:tex,toneMapped:false});
 return {tex,mat,ctx:canvas.getContext('2d'),draw(fn){fn(this.ctx);tex.needsUpdate=true},
  mount(parent,x,y,z,w,h,a=0){const o=new THREE.Mesh(new THREE.PlaneGeometry(w,h),mat);o.position.set(x,y,z);o.rotation.y=a;parent.add(o);return o}};
}
export function text(c,label,x,y,n,col='#fff',align='left',weight=700){
 c.font=weight+' '+n+'px "Noto Sans CJK SC","Microsoft YaHei",sans-serif';c.textAlign=align;c.textBaseline='middle';c.fillStyle=col;c.fillText(label,x,y)
}
export function dispose(obj){
 obj.removeFromParent();const seen=new Set();
 obj.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material&&!seen.has(o.material)){seen.add(o.material);o.material.map?.dispose();o.material.dispose()}})
}
const palette=[0x446a97,0xe09245,0x966186,0x38887b,0xb5a499,0xabc5d4,0x813d3b,0x355272];
export function person(m,x,y,z,dir,n,sit=false){
 const shirt=C(palette[((n%8)+8)%8]),g=personGeometry({sit});
 const {position:p,normal:f,color:c,tint}=g.attributes;
 for(const i of g.index.array){
   const dye=tint.getX(i)?shirt:[1,1,1];
   m.vtx(x+dir*p.getZ(i),y+p.getY(i),z-dir*p.getX(i),
     dir*f.getZ(i),f.getY(i),-dir*f.getX(i),0,0,
     [dye[0]*c.getX(i),dye[1]*c.getY(i),dye[2]*c.getZ(i)],0);
 }
}
function lcd(c,t,clock){
 const name=stops[t.i],at=t.stopped>=0;
 c.fillStyle='#f5fafa';c.fillRect(0,0,1024,256);
 c.fillStyle='#093147';c.fillRect(0,0,1024,64);
 c.fillStyle='#d43a20';c.fillRect(0,0,124,64);text(c,'T1',62,32,46,'#fff','center',900);
 text(c,'江南文体线     往 '+terminal(t).name,148,32,29);
 text(c,clock,986,33,33,'#b7ecea','right');
 text(c,at?'本站':'下一站',42,122,34,'#207477');text(c,name.name,190,118,53,'#112e40');
 text(c,name.transfer?'换乘地铁 '+name.transfer[3].join(' / ')+' 号线':'请为下车乘客让行',985,119,28,'#0a6869','right');
 const from=clamp(t.i-t.dir, t.dir>0?0:4,t.dir>0?14:18);
 c.fillStyle='#8bb6b9';c.fillRect(100,183,824,7);
 for(let j=0;j<5;j++){
  const k=from+j*t.dir,x=100+j*206,color=k===t.i?'#d43a20':(k-t.i)*t.dir<0?'#799399':'#15384a';
  c.fillStyle=color;c.beginPath();c.arc(x,186,k===t.i?14:10,0,7);c.fill();
  text(c,stops[k].name,x,222,25,color,'center')
 }
}
function displays(model, train, time, s) {
  const clock = [Math.floor(time / 3600) % 24, Math.floor(time / 60) % 60]
      .map(d => String(d).padStart(2, '0'))
      .join(':'),
    key = [train.i, train.dir, train.phase, clock].join();
  if (key !== model.key) {
    model.key = key;
    model.lcd?.draw(d => lcd(d, train, clock));
    if (model.dir !== train.dir) {
      model.dest.draw(d => {
        model.dir = train.dir;
        d.fillStyle = '#08181d';
        d.fillRect(0, 0, 768, 120);
        text(d, 'T1', 72, 60, 77, '#ffbe46', 'center', 900);
        text(d, terminal(train).name, 430, 56, 76, '#ffdc79', 'center');
      });
    }
  }
  const a = displayNotch(train),
    r = [train.phase, train.panic, train.auto, a].join();
  if (model.side && model.health !== r) {
    model.health = r;
    model.side.draw(d => {
      d.fillStyle = '#0d2939';
      d.fillRect(0, 0, 512, 220);
      const f = train.phase === 'run' || train.phase === 'ready' || train.phase === 'parked',
        u = train.panic ? '#ff8056' : f ? '#75eacf' : '#ffb142';
      text(d, 'L J T    /    TCMS', 26, 35, 30, '#75eacf');
      text(d, f ? '门锁闭' : '门释放', 486, 35, 27, u, 'right');
      for (let m = 0; m < 3; m++) {
        d.fillStyle = f ? '#18706f' : '#905729';
        d.fillRect(29 + 157 * m, 74, 136, 54);
        text(d, '0' + (m + 1), 96 + 157 * m, 101, 27, 'white', 'center');
      }
      const p = train.panic
        ? '紧急制动'
        : f
          ? a > 0
            ? '牵引 ' + notchLabel(a)
            : a < 0
              ? '制动 ' + notchLabel(a)
              : '零位'
          : '牵引封锁';
      text(d, (train.auto ? 'ATO' : 'CM') + '　·　' + p, 256, 171, 30, u, 'center');
    });
  }
  const l = displaySpeed(train),
    key2 = [
      l,
      a,
      train.nextSign,
      train.over,
      train.limit,
      train.phase,
      train.i,
      train.auto,
      train.panic,
      train.load,
      train.dir,
      train.permit,
    ].join();
  if (model.cab && model.k !== key2) {
    model.k = key2;
    model.cab.draw(d => {
      d.fillStyle = '#081a25';
      d.fillRect(0, 0, 768, 300);
      d.fillStyle = '#163747';
      d.fillRect(0, 0, 768, 48);
      text(d, 'T1    ' + (train.auto ? 'ATO  自动驾驶' : 'CM  手动驾驶'), 24, 25, 26, '#72ebde');
      text(d, '往 ' + terminal(train).name, 746, 25, 26, 'white', 'right');
      d.lineWidth = 13;
      d.strokeStyle = '#285568';
      d.beginPath();
      d.arc(155, 184, 102, Math.PI * 0.85, Math.PI * 2.15);
      d.stroke();
      d.strokeStyle = train.over || train.trip ? '#ff624c' : '#24e2c6';
      d.beginPath();
      d.arc(155, 184, 102, Math.PI * 0.85, Math.PI * (0.85 + (Math.min(l, 60) / 60) * 1.3));
      d.stroke();
      text(d, l, 155, 166, Number.isInteger(l) ? 88 : 66, '#fff', 'center');
      text(d, 'km/h', 155, 227, 24, '#aed5ea', 'center');
      text(d, '限速  ' + train.limit, 325, 98, 36, '#ffd05d');
      const f = !train.panic && !train.over && train.permit === '线路放行' && train.nextSign;
      text(
        d,
        train.over && !train.trip ? '超速报警' : f || train.permit,
        730,
        98,
        f ? 27 : 29,
        train.over || train.trip ? '#ff8068' : f ? '#ffda85' : '#aee5d2',
        'right'
      );
      text(d, (train.stopped >= 0 ? '本站   ' : '下站   ') + stops[train.i].name, 323, 172, 43);
      text(
        d,
        train.door > 0.01 ? '车门开启' : '车门锁闭',
        328,
        251,
        27,
        train.door > 0.01 ? '#ffbd55' : '#64ead1'
      );
      text(d, '载客 ' + train.load, 727, 251, 26, '#b3ccd2', 'right');
      text(
        d,
        train.panic ? 'EB' : notchLabel(train.notch),
        553,
        251,
        31,
        a < 0 ? '#ffb960' : '#80f3d5',
        'center'
      );
    });
  }
}
const PI=Math.PI,leverX=.563,leverZ=3.697;
// Per view, never per train: 2 LODs x 3 bodies, 2 leaves, a lever and 7 seated groups.
// Keep only MB inputs. build() slices all five arrays and creates a fresh geometry
// (and UUID) at the original call site. No renderer resources or live nodes here.
export class TrainShapes{
 constructor(){this.coarse=[];this.fine=[];this.people=[];this.buffers=[];this.wait=0}
 buffer(cap){const m=new MB(cap);this.buffers.push(m);return m}
 body(end,fine){
  const cars=fine?this.fine:this.coarse;
  return cars[end+1]??=carriageShape(this,end,fine)
 }
 prepare(dt){
  // A catch-up frame can contain six ticks. Spread the three pure CPU jobs
  // across frames; body() always fills any gaps synchronously on a real switch.
  if(this.fine.length===3||(this.wait-=dt)>0)return;
  this.wait=.2;
  this.body(this.fine.length-1,true)
 }
 dispose(){
  for(const m of this.buffers)m.free();
  this.buffers.length=this.coarse.length=this.fine.length=this.people.length=0;
  this.leaves=this.driver=null;this.wait=0
 }
}
function doorShape(shapes,d){
 const w=shapes.buffer(256);
 w.box(0,.78,0,.066,.616,.68,red);w.box(0,2.21,0,.065,.137,.68,red);
 for(const j of [-1,1])w.box(0,1.607,j*.305,.066,1.17,.073,red);
 w.box(0,1.559,-d*.246,.08,1.29,.035,ink);w.box(0,1.058,0,.074,.087,.68,dark);
 w.box(0,.865,-d*.24,.104,.106,.078,C(0x51df88));
 return w
}
function carriageShape(shapes,end,fine){
 const m=shapes.buffer(fine?16384:8192),glass=shapes.buffer(256),glow=shapes.buffer(256);
 if(fine)shapes.leaves??=[doorShape(shapes,-1),doorShape(shapes,1)];
 let knob;
 const B=(...a)=>m.box(...a),T=(a,b,r,col)=>m.tube(a,b,r,8,col);
 const paint=C(0xdddcd0),seat=C(0x137381),rail=C(0xf5b321),floor=C(0x81949b),blue=C(0x123b53);
 const start=end<0?-4.00:-4.86,finishZ=end>0?4.00:4.86;
 const zc=(start+finishZ)/2,L=finishZ-start;
 B(0,.34,zc,2.54,.21,L,dark);B(0,.45,zc,2.47,.04,L,floor);
 B(0,2.75,zc,2.57,.18,L,white);B(0,2.93,zc,2.23,.21,L-.15,steel);
 B(0,3.12,0,1.83,.22,4.4,steel);
 if(fine){
  for(let j=0;j<8;j++){
   const z=zc+(j-3.5)*L/8;
   B(0,2.644,z,1.46,.031,L/8-.022,C(0xe5e2da));
   for(const k of [-1,1]){
    B(k*.626,2.624,z,.081,.011,L/8-.094,dark);
    B(k*.626,2.615,z,.014,.009,L/8-.09,steel);

   }
  }
 }
 for(let k=-2;k<3;k++)B(0,3.232,k*.69,1.42,.026,.49,dark);
 const centers=end?[end*1.43]:[-2.55,2.55];
 for(const k of [-1,1]){
  const x=k*1.262;
  B(x,2.476,zc,.079,.405,L,dark);B(x,2.704,zc,.085,.105,L,red);
  B(x,2.821,zc,.085,.135,L,white);
  let z0=start;
  for(const to of centers.map(v=>v-.695).concat(finishZ)){
   const l=to-z0,p=(z0+to)/2;
   if(l>.01){
    B(x,.777,p,.087,.71,l,white);B(x,.437,p,.1,.255,l,red);
    B(x,.315,p,.115,.108,l,blue);B(x,1.112,p,.102,.075,l,ink);
    glass.box(x,1.70,p,.035,1.117,l,C(0x32596c));
    const n=Math.ceil(l/2.1);
    for(let j=0;j<=n;j++)B(x,1.705,z0+j*l/n,.098,1.17,.092,ink);
    if(fine)for(let j=0;j<n;j++){
     const q=z0+(j+.5)*l/n;
     B(k*1.20,2.12,q,.06,.024,l/n-.08,steel);
    }
   }
   z0=to+1.39
  }
  for(const z of centers){
   B(x,.439,z,.1,.054,1.39,gold);
   if(!fine)for(const d of [-1,1]){
    B(x,.78,z+d*.345,.066,.616,.68,red);B(x,2.21,z+d*.345,.066,.137,.68,red);
    B(x,1.607,z+d*.65,.066,1.17,.073,red);glass.box(x,1.55,z+d*.345,.031,1.18,.625,dark)
   }
  }
  for(const z of [-3.42,3.42]){
   m.tube([k*.82,.337,z],[k*1.105,.337,z],.274,12,ink);
   m.tube([k*1.11,.337,z],[k*1.13,.337,z],.146,10,steel)
  }
  if(fine){
   const reach=4.7;
   glow.box(k*.8,2.638,zc,.143,.033,L-.23,white);
   B(k*.99,2.61,zc,.21,.063,L-.2,steel);
   T([k*.49,2.37,end<0?-2.49:-reach],[k*.49,2.37,end>0?2.49:reach],.023,rail);
   for(let j=0;j<12;j++){
    const z=-3.65+j*.65;
    if(end*z>2.55)continue;
    if(j%3===0)T([k*.49,2.37,z],[k*.49,2.66,z],.021,steel);
    if(centers.some(c=>Math.abs(z-c)<.60)||Math.abs(z-(end?-2.1*end:0))<.86)continue;
    T([k*.49,2.37,z],[k*.49,2.23,z],.014,dark);
    m.beam([k*.49,2.23,z],[k*.49,2.09,z-.086],.022,.022,rail);
    m.beam([k*.49,2.23,z],[k*.49,2.09,z+.086],.022,.022,rail);
    m.beam([k*.49,2.09,z-.086],[k*.49,2.09,z+.086],.025,.025,rail)
   }
   for(const z of centers.flatMap(c=>[c-.80,c+.80])){
    T([k*.63,.47,z],[k*.63,2.61,z],.029,rail);
    B(k*.619,1.55,z,.089,.175,.092,red);B(k*.62,1.54,z,.092,.067,.095,gold)
   }
   const seats=end?[-3.67,-3.15,-2.63,-2.11,-1.59,-1.07,-.55].map(v=>v*end):[-3.82,-1.19,-.67,-.15,.37,.89,1.41,3.8];
   for(const z of seats){
    B(k*.944,.812,z,.32,.37,.37,steel);B(k*.94,.923,z,.499,.106,.469,blue);
    B(k*.935,.982,z,.484,.055,.451,seat);B(k*1.145,1.228,z,.106,.492,.461,seat);
    B(k*1.131,1.485,z,.117,.049,.464,aqua)
   }
   const z=end?-2.1*end:0;
   B(k*1.188,2.375,z,.087,.448,1.735,ink);
  }
 }
 // Through gangway and flexible bellows at the two articulations.
 if(!end)for(const d of [-1,1]){
  B(0,.434,d*4.98,2.23,.069,.83,floor);
  for(let j=0;j<8;j++){
   const z=d*(4.77+j*.072),w=j%2?1.09:1.17;
   for(const k of [-1,1])B(k*w,1.55,z,.136,2.30,.075,j%2?steel:dark);
   B(0,2.634,z,w*2,.127,.077,j%2?steel:dark)
  }
 }
 if(!end){
  for(const k of [-.42,.42]){
   T([k,3.25,-1.66],[k,4.21,1.06],.047,ink);T([k,4.21,1.06],[k,5.43,-.42],.038,ink);
   T([k,3.23,-1.39],[k,4.18,1.21],.021,steel)
  }
  B(0,5.443,-.42,2.02,.064,.24,ink);
  B(0,5.47,-.44,1.61,.025,.068,steel)
 }
 if(end){
  const F=(x,y,z,w,h,l,col)=>B(x,y,z*end,w,h,l,col);
  // Laminated windscreen, rounded corner pillars and striped side skirts.
  glass.quad([-1.2,1.09,end*4.83],[1.2,1.09,end*4.83],[1.1,2.37,end*4.37],[-1.1,2.37,end*4.37],C(0x436681));
  for(const k of [-1,1]){
   glass.quad([1.23*k,1.1,end*3.85],[1.19*k,1.1,end*4.79],[1.108*k,2.42,end*4.35],[1.23*k,2.42,end*3.85],C(0x274758));
   m.beam([1.05*k,.44,end*4.86],[1.28*k,.44,end*3.83],.123,.37,red);
   m.beam([1.058*k,1.003,end*4.889],[1.28*k,1.00,end*3.88],.131,.361,ink);
   m.beam([1.185*k,1.10,end*4.86],[1.096*k,2.67,end*4.31],.055,.092,red);
   F(k*.884,.734,4.924,.459,.05,.04,steel);
   F(k*.851,.643,4.929,.325,.031,.028,dark);
   F(k*.914,.552,4.942,.139,.031,.025,white);
   F(k*1.034,.982,4.946,.044,.224,.037,steel);
   F(k*.837,.851,4.954,.412,.033,.045,red);
   m.beam([k*.565,1.14,end*4.96],[k*1.121,1.17,end*4.899],.047,.044,white)
  }
  F(0,.74,4.39,2.38,.78,.89,white);F(0,.425,4.516,2.32,.322,.813,red);
  F(0,.802,4.936,.465,.125,.031,ink);
  for(const x of [-.086,0,.086])F(x,.804,4.956,.047,.081,.032,white);
  F(0,1.012,4.82,2.23,.296,.21,ink);F(0,.58,4.92,.78,.166,.152,ink);
  F(0,.288,4.73,2.08,.159,.31,blue);F(0,2.579,4.17,2.343,.487,.61,dark);
  F(0,2.84,4.104,2.24,.14,.47,red);
  for(const k of [-1,1]){
   m.beam([1.20*k,1.09,4.82*end],[1.117*k,2.73,4.23*end],.135,.156,ink);
   m.beam([1.22*k,1.09,4.59*end],[1.20*k,2.73,4.09*end],.1,.41,red);
   F(1.172*k,.787,4.30,.165,.823,.715,red);
   F(1.233*k,1.64,3.974,.108,1.24,.101,ink);
   glow.box(k*.844,1.028,end*4.934,.485,.068,.021,end>0?white:red);
   glow.box(k*.729,.928,end*4.934,.237,.04,.02,end>0?white:red);
   F(k*1.31,1.95,3.5,.08,.38,.146,ink);
   F(k*1.41,1.95,3.45,.16,.247,.118,steel);
   F(k*.89,1.53,2.534,.72,2.102,.073,paint);
   F(k*.502,1.52,2.525,.049,2.17,.10,steel)
  }
  // Glazed cab partition, route strip and driver's desk.
  glass.box(0,1.696,2.526*end,.942,.781,.031,C(0x273e4b));
  F(0,2.364,2.535,1.53,.518,.128,ink);
  F(0,.916,2.54,.967,.922,.061,blue);
  F(0,1.16,4.051,2.33,.46,.926,dark);
  F(0,1.339,4.168,2.25,.075,.59,C(0x415964));
  for(const k of [-1,1])F(k*.822,k===1?1.58:1.544,4.051,.571,k===1?.316:.29,.258,ink);
  F(0,1.536,4.061,.96,.395,.25,ink);
  if(fine){
   F(0,1.021,3.023,.493,.153,.48,blue);F(0,1.273,2.77,.482,.688,.107,blue);
   F(0,1.702,2.77,.306,.197,.109,ink);
   F(.953,2.274,4.327,.173,.106,.082,ink);
   F(.953,2.311,4.392,.217,.062,.047,dark);

   for(const k of [-1,1])F(.79*k,2.28,4.233,.463,.066,.092,dark);
  }
  if(fine&&end>0){
   // 主控手柄、刻度、按键和紧急制动按钮
   const panel = C(3623768),
     metal = C(11978442),
     grip = C(3359567);
   F(leverX, 1.376, leverZ, 0.377, 0.08, 0.292, ink);
   F(leverX, 1.418, leverZ, 0.345, 0.011, 0.261, panel);
   F(leverX, 1.425, leverZ, 0.052, 0.006, 0.241, ink);
   for (let i = -7; i <= 4; i++) {
     F(leverX + 0.069, 1.426, leverZ + 0.014 * i, 0.051, 0.004, 0.005, i === 0 ? white : i > 0 ? aqua : gold);
     F(leverX - 0.069, 1.426, leverZ + 0.014 * i, 0.03, 0.004, 0.004, steel);
   }
   F(leverX + 0.067, 1.426, leverZ - 0.113, 0.065, 0.004, 0.009, red);
   knob=shapes.buffer(2048);
   knob.tube([0, 0, 0], [0, 0.137, 0], 0.021, 10, metal);
   knob.tube([0, 0, 0], [0, 0.086, 0], 0.037, 10, grip);
   knob.tube([-0.121, 0.145, 0], [0.121, 0.145, 0], 0.037, 12, grip);
   for (const i of [-1, 1]) {
     knob.tube([0.117 * i, 0.145, 0], [0.127 * i, 0.145, 0], 0.034, 12, steel);
     knob.tube([0.127 * i, 0.145, 0], [0.132 * i, 0.145, 0], 0.029, 10, ink);
     for (let C = 0; C < 4; C++)
       knob.tube(
         [i * (0.065 + C * 0.012), 0.145, 0],
         [i * (0.069 + C * 0.012), 0.145, 0],
         0.038,
         10,
         dark
       );
   }
   knob.box(0, 0.164, -0.032, 0.11, 0.004, 0.007, steel);
   knob.box(0, 0.182, 0, 0.116, 0.009, 0.028, panel);
   knob.box(0, 0.182, 0, 0.009, 0.011, 0.029, white);
   F(0, 1.398, 3.742, 0.679, 0.018, 0.228, ink);
   for (let i = 0; i < 6; i++) F(0, 1.407, 3.665 + 0.029 * i, 0.604, 0.008, 0.01, panel);
   F(-0.672, 1.397, 3.756, 0.53, 0.023, 0.248, panel);
   for (let i = 0; i < 2; i++) {
     const C = -0.526 - i * 0.132;
     T([C, 1.411, 3.773], [C, 1.44, 3.773], 0.048, ink);
     T([C, 1.44, 3.773], [C, 1.453, 3.773], 0.035, i ? gold : aqua);
   }
   T([-0.833, 1.411, 3.735], [-0.833, 1.431, 3.735], 0.083, gold);
   T([-0.833, 1.431, 3.735], [-0.833, 1.46, 3.735], 0.038, dark);
   m.tube([-0.833, 1.46, 3.735], [-0.833, 1.499, 3.735], 0.066, 18, C(12919829));
   m.tube([-0.833, 1.499, 3.735], [-0.833, 1.507, 3.735], 0.063, 18, red);
   m.beam([.76,1.44,4.56],[.245,1.78,4.546],.026,.027,ink);
   m.beam([.792,1.56,4.574],[-.54,1.56,4.576],.024,.04,ink)
  }
 }
 return {m,glass,glow,knob,centers}
}
// Preserve the original per-side order: door leaves, signs, then the end cab.
// Even the first call to personGeometry(sit) may allocate UUIDs, so keep it here.
function carriage(parent,end,fine,displays,shapes){
 const g=group(parent),doors=[];
 const {m,glass,glow,knob,centers}=shapes.body(end,fine);
 if(fine)for(const k of [-1,1]){
  const x=k*1.262,side=k*PI/2;
  for(const z of centers)for(const d of [-1,1]){
   const leaf=group(g);
   lambert(leaf,shapes.leaves[d<0?0:1].build(),{fill:true});
   doors.push({leaf,x,z,d,k})
  }
  displays.lcd.mount(g,k*1.135,2.375,end?-2.1*end:0,1.62,.405,-side);
  displays.dest.mount(g,k*1.31,2.445,end?-1.9*end:0,1.54,.241,side);
  if(!end)displays.brand.mount(g,k*1.31,.831,0,2.56,.344,side)
 }
 if(end){
  displays.dest.mount(g,0,2.535,4.487*end,1.92,.302,end<0?PI:0);
  if(fine)displays.lcd.mount(g,0,2.364,2.461*end,1.46,.365,end>0?PI:0)
 }
 if(fine&&end>0){
  const driver=displays.driver=group(g);
  driver.position.set(0,.543,3.034);driver.rotation.y=-PI/2;
  if(!shapes.driver){
   shapes.driver=shapes.buffer(1024);
   person(shapes.driver,0,0,0,1,8,true)
  }
  lambert(driver,shapes.driver.build(),{fill:true});
  displays.cab.mount(g,0,1.53,3.929,.886,.346,PI);
  displays.lcd.mount(g,-.818,1.563,3.915,.532,.146,PI);
  displays.side.mount(g,.824,1.604,3.916,.515,.221,PI);
  const arm=displays.arm=group(g);
  lambert(arm,knob.build(),{fill:true});
  arm.position.set(leverX,1.394,leverZ)
 }
 if(fine){
  const shade=new THREE.Mesh(new THREE.PlaneGeometry(2.85,9.84),new THREE.MeshBasicMaterial({color:0x0a1520,transparent:true,opacity:.49,depthWrite:false}));
  shade.rotation.x=-Math.PI/2;shade.position.y=.12;g.add(shade)
 }
 lambert(g,m.build(),{fill:true,emissive:0x0c1016});
 lambert(g,glass.build(),{transparent:true,opacity:fine?.17:.69,depthWrite:false});
 g.add(new THREE.Mesh(glow.build(),new THREE.MeshBasicMaterial({vertexColors:true})));
 return {g,doors,end}
}
export function buildTrain(parent,fine=true,sharedShapes){
 const shapes=sharedShapes??new TrainShapes();
 const r=group(parent),o={r,fine,lcd:fine?screen(1024,256):null,dest:screen(768,120),brand:fine?screen(768,104):null};
 if(fine){
  o.cab=screen(768,300);o.side=screen(512,220);
 }
 o.brand?.draw(c=>{c.fillStyle='#eaf0ed';c.fillRect(0,0,768,104);text(c,'临江有轨   LINJIANG TRAM',384,52,47,'#0d4356','center',900)});
 o.parts=[-1,0,1].map(e=>carriage(r,e,fine,o,shapes));
 o.people=[];
 if(fine)for(const p of o.parts)for(const k of [-1,1]){
  const slot=o.people.length;
  let m=shapes.people[slot];
  if(!m){
   m=shapes.people[slot]=shapes.buffer(2048);
   for(let i=0;i<2;i++)person(m,k*.948,.47,p.end?(-3.15+i*1.56)*p.end:(i?1.41:-1.19),-k,7+3*i+2*k+p.end,true)
  }
  o.people.push(lambert(p.g,m.build(),{fill:true,emissive:0x0e100d}))
 }
 if(!sharedShapes)shapes.dispose();
 return o
}
function displayNotch(train) {
  return train.panic
    ? -8
    : train.auto
      ? train.a > 0.1
        ? clamp(Math.round((train.a * 4) / SPEC.accel), 1, 4)
        : train.a < -0.11
          ? -clamp(Math.round((-train.a * 7) / SPEC.brake), 1, 7)
          : 0
      : train.notch;
}
export function updateTrain(model, train, time) {
  const parts = tramBodyParts(train);
  for (const s of model.parts) {
    const p = parts[s.end + 1];
    s.g.position.set(p.x, 0.01, p.z);
    s.g.rotation.y = p.h;
    for (const r of s.doors) {
      const opened = r.k === (train.cross ? -1 : 1) ? train.door : 0;
      r.leaf.position.set(
        r.x + r.k * clamp(opened * 5, 0, 1) * 0.1,
        0,
        r.z + r.d * (0.345 + opened * 0.667)
      );
    }
  }
  model.people.forEach((s, n) => (s.visible = train.load > 2 * n));
  if (model.arm) {
    const s = train.panic ? -8 : train.notch;
    model.arm.rotation.x = s === -8 ? -0.69 : notchLever(s) * 0.535;
  }
  displays(model, train, time);
}
