// 两座对外客运枢纽。静态车、机只作场景布置，不注册为可上客的运行车辆。
// 所有面都进入城市原有三类大网格，由世界分块裁剪，不为每根钢轨或每个窗户建 Mesh。
import * as THREE from 'three';
import { GeoBuilder, hex } from './city_geo.js';
import { FONT } from './metro/render_util.js';
import { wallRuns, DOOR, LINTEL } from './hub_layout.js';
import { GATES } from './airport.js';
import { railPoint } from './rail_hubs.js';

const white='#f2f6f6', steel='#b0bfc6', dark='#304353', navy='#154475', sky='#64899d', teal='#008c91', yellow='#ffc84d', warm='#fff1c9';
const colors = new Map(), C = col => { if(!colors.has(col)) colors.set(col,hex(col)); return colors.get(col); };
const zero=[0,0], up=[0,1,0];
function frame(origin, {g,glass,lit}) {
  const P = (a,b,y) => { const {x,z}=railPoint(origin,a,b); return [x,y,z]; };
  const box=(a,b,y,w,h,d,col,target=g,rot=0) => target.box(...P(a,b,y),w,h,d,origin.rot+rot,C(col),{bottom:y>1});
  const cyl=(a,b,y,r1,r2,h,col,target=g,n=12) => target.cyl(...P(a,b,y),r1,r2,h,n,C(col));
  const beam=(a,b,y,x,z,v,width,col,target=g) => target.beam(P(a,b,y),P(x,z,v),width,C(col));
  const quad=(p,q,r,t,col,hint=up,target=g) => {
    const c=Math.cos(origin.rot), s=Math.sin(origin.rot);
    target.quad(P(...p),P(...q),P(...r),P(...t),zero,zero,zero,zero,C(col),[c*hint[0]+s*hint[2],hint[1],-s*hint[0]+c*hint[2]]);
  };
  // 道面、标线、枕木用平面而非整块长方体。
  function strip(a,b,x,z,y,width,col,target=g) {
    const t=.5*width/(Math.hypot(x-a,z-b)||1), da=(z-b)*t, db=(a-x)*t;
    quad([a+da,b+db,y],[x+da,z+db,y],[x-da,z-db,y],[a-da,b-db,y],col,up,target);
  }
  return {box,cyl,beam,quad,strip,g,glass,lit};
}

// The old glass material is opaque. Split only the street face of the shell,
// leaving the back, sides and top as single planes (no internal partition).
export function hubShell(origin,targets,air) {
  const {quad,glass,g}=frame(origin,targets);
  const doors=air?[-17,17]:[3,47],dir=air?-1:1;
  function hull(width,front,rear,y,top,col,mat) {
    const lo=-width/2,hi=width/2;
    const face=(l,r,a,b)=>quad([l,front,a],[r,front,a],[r,front,b],[l,front,b],col,[0,0,dir],mat);
    for(const [l,r] of wallRuns(lo,hi,doors)) face(l,r,y,Math.min(top,LINTEL));
    if(top>LINTEL)face(lo,hi,LINTEL,top);
    quad([lo,rear,y],[hi,rear,y],[hi,rear,top],[lo,rear,top],col,[0,0,-dir],mat);
    for(const i of [lo,hi])quad([i,front,y],[i,rear,y],[i,rear,top],[i,front,top],col,[i,0,0],mat);
    // T1 plinth must also be open on top. Its interior is below the hall floor.
    if(top>LINTEL)quad([lo,front,top],[hi,front,top],[hi,rear,top],[lo,rear,top],col,up,mat);
    else for(const [l,r] of wallRuns(lo,hi,doors))quad([l,front,top],[r,front,top],[r,front+.26,top],[l,front+.26,top],col,up,mat);
  }
  if(air){
    hull(260,-35,35,0,18.1,'#6893a3',glass);
    hull(260.33,-35.165,35.165,.05,.58,steel,g);
  }else hull(240,25,-85,0,22,'#9fc0d8',glass);
}

// Only the two operating bays receive a walk-through opening. Store their
// reveals, canopies and inlaid guidance in the existing city batches.
function openPortal(m,x,door,air) {
  const {box,glass,lit,strip}=m, side=air?-1:1, face=air?-35:25;
  const z=d=>face+side*d;
  const accent=air&&door<0?teal:navy;
  for (const [l,r] of wallRuns(x-8,x+8,[door])) {
    const a=(l+r)/2, w=r-l;
    box(a,z(.34),.08,w,4.47,.54,dark);
    const n=Math.max(1,Math.round(w/2.85));
    for(let j=0;j<n;j++) box(l+(j+.5)*w/n,z(.65),.28,w/n-.13,3.84,.12,sky,glass);
    box(a,z(.735),1.18,w,.23,.065,accent);
    box(a,z(.747),1.42,w,.043,.05,white);
  }
  box(door,z(.26),LINTEL,3.6,.45,1.24,dark);
  for(const k of [-1,1]){
    box(door+k*(DOOR+.09),z(.27),.1,.18,4.1,1.18,steel);
    box(door+k*(DOOR+.047),z(.89),.22,.092,3.84,.06,warm,lit);
    box(door+k*1.38,z(1.15),.147,.056,.016,2.6,yellow);
    box(door+k*3.6,z(5),6.43,.18,.34,8.4,steel);
  }
  box(door,z(.92),4.16,3.89,.15,.12,'#7bffbf',lit);
  box(door,z(2.3),6.56,7.6,.15,.38,warm,lit);
  box(door,z(6.1),6.56,7.6,.15,.38,warm,lit);
  // Direction stripes follow the two previously surveyed approaches.
  const height=air?.124:.145;
  strip(door,z(.3),door,z(air?23:55),height,.44,accent);
  strip(door,z(air?23:55),air?-20:75,air?-73:95,height,.44,accent);
  for(let n=0;n<3;n++){
    const b=3.4+n*3.4;
    for(const k of [-1,1])strip(door+k*.28,z(b+.36),door,z(b),height+.008,.095,white);
  }
}

// 高速站在原有 384 × 148 m 封闭站场内。六座岛式站台、十二股道、两端有盖咽喉。
export function highSpeedYard(lm,targets) {
  const m=frame({...lm,rot:lm.rot||0},targets), {box,beam,strip,glass,lit}=m;
  // 进站门廊、分组玻璃门与柱头斜撑。
  box(0,34,6.8,232,.65,18,white);
  box(0,43,6.83,232,.52,.25,navy);
  box(0,42.75,6.71,231,.09,.2,warm,lit);
  for(let k=-5;k<=5;k++) {
    const x=k*240/11;
    beam(x,31,16.2,x,25,21.8,.72,white);
    beam(x,31,5,x,41,6.84,.45,steel);
    beam(x,31,5,x,26,6.84,.45,steel);
  }
  for(const x of [-88,-44,0,44,88]) {
    if(x===0||x===44){
      openPortal(m,x,x+3,false);
      box(x,25.81,4.6,17.6,1.33,.3,navy);
      continue;
    }
    box(x,25.45,.1,16,4.6,.52,dark);
    for(let j=-2;j<=2;j++) box(x+j*3,25.73,.35,2.82,3.87,.1,'#659aaa',glass);
    box(x,25.8,1.23,15.9,.29,.08,navy);
    box(x,25.81,4.6,17.6,1.33,.3,navy);
  }
  // 轨道、接触网和站台限界。
  box(0,-159,0,384,.18,148,'#737e83');
  for(let i=0;i<6;i++) {
    const b=-100-23.4*i;
    box(0,b,.18,358,1.34,11.6,'#aeb6b7');
    for(const side of [-1,1]) {
      const track=b+side*7.6;
      strip(-191,track,191,track,.2,3.8,'#565d62');
      for(let x=-182;x<=182;x+=1.15) strip(x,track-1.29,x,track+1.29,.22,.28,'#979e9f');
      for(const r of [-.7175,.7175]) box(0,track+r,.23,382,.19,.125,'#d1d7d7');
      box(0,b+5.31*side,1.523,357,.03,.24,yellow);
      box(0,b+4.89*side,1.524,357,.029,.12,white);
      box(0,track,6.42,380,.045,.046,dark);
      box(0,track,7.41,380,.055,.055,dark);
      for(const x of [-168,-112,-56,0,56,112,168]) beam(x,track,6.4,x,track,8.95,.068,dark);
    }
    // 站台顶棚、悬挑遮雨结构、灯带。
    box(0,b,7.73,272,.5,12.6,'#dde6e8');
    for(const s of [-1,1]) {
      box(0,b+s*5.97,7.58,272,.17,.23,warm,lit);
      box(0,b+s*6.25,7.8,272,.32,.23,navy);
      strip(-134,b+s*2.2,134,b+s*2.2,8.24,1.24,'#90aebd',glass);
    }
    for(let x=-126;x<=126;x+=21) {
      box(x,b,1.5,.46,6.24,.46,steel);
      for(const side of [-1,1]) beam(x,b,5.43,x,b+side*5.3,7.75,.25,white);
    }
    for(const x of [-149,149]) {
      box(x,b,1.51,.24,3.23,.24,dark);
      box(x,b,4, .35,1.54,4.42,navy);
    }
    for(const x of [-168,-112,-56,0,56,112,168]) box(x,b,1.5,.27,7.52,.28,dark);
  }
  for(const x of [-168,-112,-56,0,56,112,168]) box(x,-158.5,8.93,.22,.23,143,dark);
  // 站厅跨线天桥下接每座站台。端头压入遮盖廊道，不将钢轨画进既有城市道路。
  for(const side of [-1,1]) {
    const x=side*62;
    box(x,-153,9.4,13,1.14,142,steel);
    box(x,-153,10.54,12.55,4.78,142,'#4e8195',glass);
    box(x,-153,15.3,14.5,.48,144,white);
    for(let b=-220;b<-84;b+=6) box(x,b,10.48,12.73,4.86,.24,white);
    for(let i=0;i<6;i++) box(x,-100-i*23.4,1.5,9.8,7.98,5.7,'#8b9da8');
    const end=side*187.25;
    box(end,-159,9.4,9.48,.62,148,'#a2b4b9');
    box(side*191.6,-159,.18,.78,9.24,148,dark);
    for(let i=0;i<6;i++) box(end,-100-i*23.4,.2,9.4,9.2,1.5,steel);
  }
  box(0,-232.74,.15,384,2.2,.48,'#9aaeb4');
  for(const side of [-1,1]) box(side*156,-85.38,.14,72,2.2,.58,'#9aaeb4');
  highSpeedTrain(m,-224.6,-43);
  highSpeedTrain(m,-139.2,57);
}

function highSpeedTrain({box,quad,glass,lit},b,center) {
  const blue='#1565a4';
  for(let i=0;i<8;i++) {
    const x=center+(i-3.5)*24, left=i===0?7:0,right=i===7?7:0, a=x+(left-right)/2, w=23.78-left-right;
    box(a,b,.5,w-.8,.65,2.93,dark);
    box(a,b,1.1,w,2.92,3.28,white);
    box(a,b,4.02,w-.12,.28,2.69,'#e0e6e9');
    box(a,b,4.3,6,.22,1.75,steel);
    box(a,b,1.39,w,.25,3.3,blue);
    box(a,b,2.28,w-.4,1,3.3,'#203447',glass);
    for(let j=1;j<w/2.6;j++) box(a-w/2+2.6*j,b,2.22,.15,1.1,3.32,white);
    if(i!==7) box(x+12,b,1,.32,2.9,3.04,dark);
    if(!left && !right) continue;
    const side=left?-1:1, root=center+side*89.1;
    const rings=[[0,1.64,1.1,4.02],[2.6,1.55,1.1,3.87],[4.5,1.36,1.15,2.84],[6.5,.78,1.25,2.1],[7,.12,1.42,1.8]];
    for(let k=1;k<rings.length;k++) {
      const [x0,r,l,t]=rings[k-1],[x1,u,m,v]=rings[k],A=root+x0*side,B=root+x1*side;
      quad([A,b-r,t],[A,b+r,t],[B,b+u,v],[B,b-u,v],k===2?'#203447':white,up,k===2?glass:undefined);
      for(const s of [-1,1]) quad([A,b+s*r,l],[A,b+s*r,t],[B,b+s*u,v],[B,b+s*u,m],white,[0,0,s]);
    }
    box(root+side*6.45,b,1.78,.28,.2,1.67,warm,lit);
  }
}

export function airportExterior(city,targets) {
  const A=city.airport;
  if(!A?.frame) return;
  const m=frame(A.frame,targets), {box,beam,cyl,quad,strip,g,glass,lit}=m;
  // 航站楼：通高玻璃幕墙、到发分区、波浪折板顶与连续挑檐。
  box(0,-58,0,292,.105,63,'#c2c9cc');
  for(let a=-143;a<=143;a+=7) strip(a,-89,a,-35,.113,.09,'#939fa7');
  for(let b=-89;b<-36;b+=8) strip(-146,b,146,b,.113,.08,'#939fa7');
  hubShell(A.frame,targets,true);
  for (const side of [-1,1]) {
    for(let x=-128;x<=128;x+=4) {
      const y=side<0 && Math.abs(x)===16 ? LINTEL : .1;
      box(x,side*35.1,y,.21,18.1-y,.28,white);
    }
    for(let z=-33;z<=33;z+=6) box(side*130.1,z,.1,.28,18,.2,white);
    for(const h of [4.25,9,13.5,17.85]) {
      box(0,side*35.1,h,260.5,.28,.29,steel);
      box(side*130.1,0,h,.29,.28,70.5,steel);
    }
    for(const x of [-105,-63,-21,21,63,105]){
      if(side<0 && Math.abs(x)===21){
        openPortal(m,x,Math.sign(x)*17,true);
        box(x,side*35.5,4.65,16.3,1.45,.34,dark);
        continue;
      }
      box(x,side*35.3,.1,16,4.55,.51,dark);
      for(let j=-2;j<=2;j++) box(x+3*j,side*35.58,.23,2.8,4.2,.1,sky,glass);
      box(x,side*35.65,1.18,16,.3,.08,teal);
      box(x,side*35.5,4.65,16.3,1.45,.34,dark);
    }
  }
  const roofY=a=>21.9+3.2*Math.cos(a*Math.PI/45);
  const edge=a=>46+2.5*Math.cos(a*Math.PI/45);
  for(let k=0;k<36;k++) {
    const x=-135+k*7.5,z=x+7.5,y=roofY(x),v=roofY(z),r=edge(x),t=edge(z);
    for(const side of [-1,1]) {
      quad([x,side*r,y],[z,side*t,v],[z,side*7,v+.7],[x,side*7,y+.7],k%3===1?'#d4e2e7':white);
      quad([x,side*r,y],[z,side*t,v],[z,side*t,v-.92],[x,side*r,y-.92],white,[0,0,side]);
      quad([x,side*35,y],[z,side*35,v],[z,side*35,17.79],[x,side*35,17.79],sky,[0,0,side],glass);
      quad([x,side*r,y-.92],[z,side*t,v-.92],[z,side*35,v-.25],[x,side*35,y-.25],steel,[0,-1,0]);
      beam(x,side*r,y-.9,z,side*t,v-.9,.16,'#8bfcf1',lit);
    }
    quad([x,-7,y+.7],[z,-7,v+.7],[z,7,v+.7],[x,7,y+.7],'#6b9daf',up,glass);
    beam(x,-7,y+.79,x,7,y+.79,.19,white);
  }
  box(0,-35.66,10.3,67,9.26,1.04,dark);
  box(0,-42,7.05,264,.52,15,white);
  box(0,-49.51,7.05,264,.57,.13,teal);
  box(0,-49.58,7,264,.087,.16,warm,lit);
  for(let x=-120;x<=120;x+=20) {
    cyl(x,-46,.1,.42,.38,7,white,g,8);
    for(const s of [-1,1]) {
      beam(x,-46,4.9,x+s*3,-46,7.1,.36,white);
      if (Math.abs(x)>34) beam(x,-35.27,9.15,x+s*4,-42,roofY(x+s*4)-1,.51,white);
    }
  }
  // 连接 B 口和机场公交站。分段雨廊在道路外收口；接驳路斑马线不设虚构的信号灯。
  for(const [a,b,x,z] of A.walkways || []) {
    const d=x===a ? 1:0;
    strip(a,b,x,z,.124,8.1,'#c5cfd1');
    strip(a,b,x,z,.14,.34,yellow);
    box((a+x)/2,(b+z)/2,4.22,Math.abs(x-a)+7*d,.26,Math.abs(z-b)+7*(1-d),steel);
    for(const s of [-3.5,3.5]) beam(a+s*d,b+s*(1-d),4.32,x+s*d,z+s*(1-d),4.32,.3,teal);
  }
  for(const l of A.solids) {
    if (l.type==='walkPost') box(l.a,l.b,.09,l.w,4.15,l.d,white);
    if (l.type!=='fence') continue;
    const rot=l.rot-A.frame.rot;
    for(const y of [.12,1.09,2.35]) box(l.a,l.b,y,l.w,.14,l.d,steel,g,rot);
    const n=Math.ceil(l.w/8);
    for(let i=0;i<n;i++) {
      const a=l.w*(i/n-.5);
      box(l.a+a*Math.cos(rot),l.b-a*Math.sin(rot),0,.17,2.49,.17,dark);
    }
  }
  if(A.hub) {
    const [mouth,p,q,r]=A.hub.access[0].points;
    const path=(u,v,w,y,col) => {
      const a=Math.atan2(v.x-u.x,v.z-u.z);
      g.box((u.x+v.x)/2,y,(u.z+v.z)/2,w,.015,Math.hypot(v.x-u.x,v.z-u.z),a,C(col));
    };
    for(const [u,v] of [[mouth,p],[q,r]]) {
      path(u,v,5,.05,'#bdc9ce');path(u,v,.3,.071,yellow);
    }
    const zebra=(p,q,n)=>{
      const h=Math.atan2(q.x-p.x,q.z-p.z);
      for(let i=1;i<n;i++) g.box(p.x+(q.x-p.x)*i/n,.045,p.z+(q.z-p.z)*i/n,4.8,.01,.52,h,C(white));
    };
    zebra(p,q,16);
    for(const sidewalk of [A.brtBoardwalk || [], A.brtMetroSpur || [], A.hireKerb?.path || [], ...(A.brtZebraApproaches||[])]) {
      for(let i=1;i<sidewalk.length;i++){
        path(sidewalk[i-1],sidewalk[i],3.0,.073,'#c3cccd');
        path(sidewalk[i-1],sidewalk[i],.22,.091,yellow);
      }
      // Cover the small wedge between every two real paved strips.
      if((A.brtZebraApproaches||[]).includes(sidewalk))for(const p of sidewalk)g.cyl(p.x,.073,p.z,1.5,1.5,.015,16,C('#c3cccd'));
      if(sidewalk===A.brtMetroSpur||sidewalk===A.hireKerb?.path)for(let i=1;i<sidewalk.length-1;i++){
        const p=sidewalk[i];g.cyl(p.x,.073,p.z,1.5,1.5,.015,16,C('#c3cccd'));
      }
    }
  }
  // 紫外线镀膜的塔台指挥层与分层外挑。
  cyl(197,60,0,7,5.8,5,steel);
  cyl(197,60,5,4.5,3.52,37,white);
  cyl(197,60,42,3.6,8.3,4.6,steel);
  cyl(197,60,46.6,9,9,.88,white);
  cyl(197,60,47.48,7.7,9.1,5,navy,glass);
  cyl(197,60,52.48,9.8,8.9,1.21,white);
  cyl(197,60,53.69,4,3.4,1.9,steel);
  cyl(197,60,55.59,.34,.14,8,dark);
  cyl(197,60,63.58,.4,.4,.5,'#ff4538',lit);
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6, c=Math.cos(a),s=Math.sin(a);
    beam(197+7.76*c,60+7.76*s,47.48,197+9.2*c,60+9.2*s,52.5,.18,white);
  }
  airfield(m,A);
}

function airfield(m,A) {
  const {strip,box,beam,cyl,glass,lit}=m;
  const x=A.ra,b=A.rb,L=A.runway.len/2;
  strip(-254,160,254,160,.045,252,'#afb5b8');
  for(let a=-249;a<254;a+=14) strip(a,35,a,284,.052,.12,'#969ea1');
  for(let h=45;h<284;h+=14) strip(-254,h,254,h,.052,.12,'#969ea1');
  // 平行滑行道和机坪的两条联络道。跑道中线与原始规划数据完全同轴。
  const lane=(a,z,u,v)=>{
    strip(a,z,u,v,.055,25,'#7d888d');
    strip(a,z,u,v,.088,.34,yellow);
    const n=Math.ceil(Math.hypot(u-a,v-z)/44);
    for(let i=1;i<n;i++) {
      const h=Math.atan2(u-a,v-z);
      for(const s of [-11.7,11.7]) box(a+(u-a)*i/n+s*Math.cos(h),z+(v-z)*i/n-s*Math.sin(h),.06,.42,.22,.42,'#4eabfb',lit);
    }
  };
  lane(-222,205,222,205);
  lane(-518,484,684,484);
  for(const side of [-1,1]) {
    lane(side*210,205,side*210,484);
    lane(x+side*590,484,x+side*590,b);
    lane(x+side*215,484,x+side*172,b);
  }
  strip(x-L,b,x+L,b,.098,55,'#47545e');
  for(const s of [-1,1]) {
    strip(x-L,b+24*s,x+L,b+24*s,.128,.54,white);
    for(let i=-680;i<=680;i+=34) box(x+i,b+25.8*s,.103,.6,.22,.64,warm,lit);
    for(let j=-7;j<=7;j++) if(j) strip(x+s*(L-11),b+j*3,x+s*(L-40),b+j*3,.127,1.71,white);
    for(const k of [112,168,234]) for(const side of [-1,1]) strip(x+s*(L-k),b+side*12,x+s*(L-k-22),b+side*12,.126,k===168?5:2,white);
  }
  for(let a=-600;a<=600;a+=40) strip(x+a-10,b,x+a+10,b,.125,1.12,white);
  // 六座近机位，三个静态客机模型。廊桥位于机翼之前，空位保留收回状态。
  for(const [i,a] of GATES.entries()) {
    const parked=i===0 || i===2 || i===5;
    strip(a,85,a,207,.115,.3,yellow);
    strip(a-3,85,a+3,85,.117,.25,yellow);
    for(const side of [-1,1]) strip(a+side*20,70,a+side*20,145,.1,.22,'#cc5450');
    strip(a-20,145,a+20,145,.1,.22,'#cc5450');
    const x=a-12;
    box(x,51,4.26,4.2,3.8,32,white);
    box(x,51,5.55,4.24,1.9,32,'#50879d',glass);
    for(let j=39;j<67;j+=4) box(x,j,5.4,4.29,2.4,.2,white);
    cyl(x,67,0,1.16,1,4.5,dark);
    cyl(x,67,4.3,2.96,2.96,4.21,white);
    const end=parked ? a-2:a-9, stop=parked?90:78;
    beam(x,67,6,end,stop,4.9,3.51,steel);
    box(end,stop,3,3.51,3.65,3.42,dark);
    box(end,stop,0,1,3,1,steel);
    for(const dx of [-14,-8]) {
      box(a+dx,128,.18,3.65,1.52,1.96,white);
      box(a+dx,128,1.32,3.71,.39,2.04,teal);
      for(const k of [-1,1]) box(a+dx+k,128,.05,.69,.63,2.09,dark);
    }
    if(parked) jet(m,a,i===2?teal:navy);
  }
}

// 静态窄体客机。截面沿机身收放，控制每架约一千面，保留风挡、舷窗、翼梢、双涡扇和起落架。
function jet({box,quad,beam,cyl,glass,lit},a,livery) {
  function body(x,rings,paint,n) {
    const v=([b,r,y],i)=>[x+r*Math.cos(i*Math.PI*2/n),b,y+r*Math.sin(i*Math.PI*2/n)];
    for(let k=1;k<rings.length;k++) for(let i=0;i<n;i++) {
      const h=(i+.5)*Math.PI*2/n;
      const col=paint(k,i);
      quad(v(rings[k-1],i),v(rings[k-1],i+1),v(rings[k],i+1),v(rings[k],i),col,[Math.cos(h),0,Math.sin(h)]);
    }
  }
  body(a,[[85,0,3.36],[85.65,.84,3.46],[86.8,1.44,3.72],[88.6,1.94,3.94],[90.3,2,4],[115,2,4],[119,1.75,4.24],[123,.87,4.95],[125.8,.08,5.4]],
    (k,i)=>k===3 && i>=1&&i<=4?dark:(i===7||i===10)&&k>3?livery:i===8||i===9?'#b2c3ca':white,12);
  for(const s of [-1,1]) {
    for(let i=0;i<27;i++) if(i!==13) box(a+s*1.97,91.6+i*.91,4.13,.11,.42,.28,navy,glass);
    const x=a+s*17.8;
    quad([a+s*1.6,99,3.12],[a+s*1.63,107,3.2],[x,114.5,4.45],[x,112.65,4.42],'#d5e0e3');
    quad([a+s*2.3,105.6,3.3],[a+s*2.3,107,3.29],[x,114.5,4.5],[x,114,4.5],steel);
    quad([x,112.65,4.42],[x,114.5,4.45],[x+s*.49,115.3,6.06],[x+s*.49,114.86,6.18],livery,[s,0,0]);
    quad([a+s,117,4.66],[a+s,121.6,4.9],[a+7*s,124.1,5.36],[a+7*s,122.3,5.2],white);
    box(x,114.85,5.9,.35,.25,.22,s>0?'#ef3333':'#00b583',lit);
    body(a+s*6,[[98.5,0,1.96],[98.54,1.01,1.96],[98.81,1.18,1.96],[101.8,1.14,1.96],[102.9,.68,1.96],[103.47,.58,1.96]],
      k=>k===1||k===5?dark:k===2?steel:livery,10);
    beam(a+6*s,100,2.8,a+6*s,104,3.7,.74,steel);
    cyl(a+s*2.7,106.3,.08,.21,.2,3.08,steel);
    box(a+s*2.7,106.3,.05,1.03,.87,1.45,dark);
    quad([a+s*.1,115,5.86],[a+s*.1,124.9,5.35],[a+s*.1,124.15,12],[a+s*.1,122.1,12],livery,[s,0,0]);
    quad([a+s*.12,118.7,8.57],[a+s*.12,121,8.45],[a+s*.12,123.9,11.43],[a+s*.12,123.2,11.43],white,[s,0,0]);
  }
  cyl(a,89,.1,.19,.16,2.21,steel);box(a,89,.05,.76,.65,.88,dark);
}

// 整个场景共用一张标识图集；跑道编号按跑道方位角（约 056`/236`）绘制。
export function transportSigns(city) {
  const A=city.airport, T=A?.frame;
  if(!T || typeof document==='undefined') return null;
  const cv=document.createElement('canvas'), W=cv.width=1536,H=cv.height=1024;
  const ctx=cv.getContext('2d'), geo=new GeoBuilder();
  const label=(x,y,w,h,title,sub,color,fg='#ffffff')=>{
    if(color){ctx.fillStyle=color;ctx.fillRect(x,y,w,h);}
    const line=(t,frac,size,col)=>{
      ctx.fillStyle=col;ctx.textBaseline='middle';ctx.textAlign='center';
      ctx.font=`800 ${Math.round(h*size)}px ${FONT}`;
      ctx.fillText(t,x+w/2,y+h*frac,w*.916);
    };
    line(title,sub?.38:.51,sub?.53:.73,fg);
    if(sub) line(sub,.81,.239,'#cdf0fa');
    return [(x+1)/W,1-(y+h-1)/H,(x+w-1)/W,1-(y+1)/H];
  };
  const panel=(o,a,b,y,w,h,uv,r=0)=>{
    const q=railPoint(o,a,b);
    geo.panel(q.x,y,q.z,o.rot+r,w,h,uv);
  };
  const station={x:600,z:-4960,rot:0};
  const airport=label(0,0,1536,216,'临 江 机 场    T1','LINJIANG   AIRPORT','#103852');
  panel(T,0,-36.22,10.35,66.8,9.13,airport,Math.PI);
  const inbound=label(0,216,486,80,'到达   Arrivals',null,teal);
  const outbound=label(486,216,486,80,'出发   Departures',null,navy);
  const gate=label(972,216,564,80,'进站口   ENTRANCE',null,navy);
  for(const x of [-88,-44,0,44,88]) panel(station,x,25.994,4.62,12,1.28,gate);
  for(const [i,a] of GATES.entries()){
    const n=label(i*256,296,256,126,`A0${i+1}`,null,dark,yellow);
    panel(T,a,-35.736,4.67,12,1.39,i<3?inbound:outbound,Math.PI);
    panel(T,a,35.26,10.09,8.4,4.08,n);
    const num=label(i*256,422,256,96,`${i*2+1}   |   ${i*2+2}`,null,navy);
    const b=-100-23.4*i;
    for(const s of [-1,1]) panel(station,149.21*s,b,4,4.38,1.5,num,s*Math.PI/2);
  }
  for(const side of [-1,1]) {
    const uv=label(side===1?0:380,518,380,380,side===1?'06':'24',null,null);
    const q=railPoint(T,A.ra-side*(A.runway.len/2-66),A.rb);
    geo.decal(q.x,q.z,T.rot+side*Math.PI/2,43,22,.156,uv);
  }
  const path=label(768,518,768,115,'↑   T1 航站楼   Terminal 1',null,'#103852',yellow);
  const metro=label(768,633,768,115,'↑   地铁 4 号线    Metro',null,teal);
  const bus=label(768,748,768,115,'↑   公交站   Bus stop',null,navy);
  for(const x of [-185,-50]) {
    panel(T,x,-73,3.04,6.82,1.24,path,-Math.PI/2);
    panel(T,x+.03,-73,3.04,6.82,1.24,metro,Math.PI/2);
  }
  panel(T,-20,-84,3.04,6.82,1.24,path,Math.PI);
  panel(T,-20,-83.95,3.04,6.82,1.24,bus);
  const map=new THREE.CanvasTexture(cv);
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=4;
  const mesh=new THREE.Mesh(geo.build(),new THREE.MeshBasicMaterial({map,alphaTest:.42}));
  mesh.name='transport-signs';
  return mesh;
}
