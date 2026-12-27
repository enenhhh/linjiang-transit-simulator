// Static, local coordinates. The renderer consumes one sheet and at most three
// furniture sectors per site. All forms are merged before uploading.
import { GeoBuilder,hex } from './city_geo.js';
import {UV} from './hub_atlas.js';
import {wallRuns} from './hub_layout.js';

const color=new Map();
const C=s=>{if(!color.has(s))color.set(s,hex(s));return color.get(s)};
const navy='#173e65', sea='#057c7e', coal='#213542', brass='#edba5b', warm='#ffefc9',
  white='#f4f6ef',silver='#b3c4cc',dark='#4b6575',wood='#b78053',slate='#7193a6',PI=Math.PI;
const whiteUV=[.01,.005,.01,.005];
function kit(h,size) {
  const g=new GeoBuilder(size);
  const box=(x,z,y,w,d,t,col,r=0)=>g.box(x,y,z,w,t,d,r,C(col),{bottom:y>.01});
  const face=(x,z,y,w,t,col,r=0,key)=>g.panel(x,y,z,r,w,t,UV[key]||whiteUV,C(col));
  const tile=(x,z,y,w,d,col,key,r=0)=>g.decal(x,z,r,d,w,y,UV[key]||whiteUV,C(col));
  const beam=(a,b,w,c)=>g.beam(a,b,w,C(c));
  const cyl=(x,z,y,r,r2,t,c,n=8)=>g.cyl(x,y,z,r,r2,t,n,C(c));
  const screen=(x,z,y,w,t,key,r=0)=>face(x,z,y,w,t,'#ffffff',r,key);
  const ambient=(x,z,w,d)=>tile(x,z,.006,w,d,'#ffffff','shade');
  function finish(){
    // Approximate a broad skylight without per-pixel lights. Keep atlas panels unlit.
    for(let i=0;i<g.nv;i++){
      const n=i*3,u=2*i;
      if(g.u[u]===0&&g.u[u+1]===0){g.u[u]=.01;g.u[u+1]=.005}
      const x=g.p[n],y=g.p[n+1],z=g.p[n+2];
      if(g.u[u+1]>.01) {
        if(y===0) {
          const value=.97-.29*(Math.abs(x)>31.8||z< -h.depth+.2?1:0)-.10*(z< -9?1:0);
          for(let j=0;j<3;j++)g.c[n+j]*=value;
        }
        continue;
      }
      // Sky-facing caps, cool indirect light along the base and occluded
      // junctions. Applied once to vertex colours, including the furniture.
      const q=.80+.24*g.n[n+1]+.105*g.n[n]+.11*g.n[n+2];
      const floor=y<.015?.57:y<.42?.79:1;
      const lamp=.91+.095*Math.cos((x+.32)*.7854)+.04*Math.cos(z*1.55);
      g.c[n]*=lamp*(h.air?1.09:1);
      g.c[n+1]*=lamp;
      g.c[n+2]*=lamp*(h.air?.95:1.055);
      for(let k=0;k<3;k++)g.c[n+k]*=q*floor;
    }
    return g.build();
  }
  return {box,face,tile,screen,beam,cyl,ambient,finish,g};
}
function hang(k,x,z,y,w,key,back,H){
  const {box,screen}=k, t=w/8;
  for(const a of [-.38,.38])box(x+a*w,z,y+t,.046,.046,H-y-t,coal);
  box(x,z,y-.055,w+.11,.18,t+.11,coal);
  screen(x,z+.098,y,w,t,key);
  screen(x,z-.098,y,w,t,back,PI);
}
export function* room(h){
  const k=kit(h,3000),{box,face,screen,tile,g}=k;
  const {depth:D,height:H,air}=h;
  // The floor is made of broad tiles with a single repeating region in the sheet.
  for(let i=0;i<8;i++)for(let j=0;j<3;j++){
    const x=8*i-28,z=-(j+.5)*D/3;
    tile(x,z,0,8,D/3,'#ffffff','floor',PI);
  }
  for(const side of [-1,1]){
    const x=side*h.gap, tone=air&&side===1?sea:navy;
    tile(x,-3.43,.011,.57,8.16,tone);tile(x+side*.34,-3.5,.012,.075,8.38,brass);
    tile(x/2,-7.25,.013,h.gap,.52,tone);tile(x/2+side*.17,-7.65,.014,h.gap+.34,.075,brass);
    tile(x,.55,.008,3.2,1.55,dark);
    for(let i=0;i<3;i++) tile(x,-.68-i*.1,.015,3.12,.04,silver);
    // Deep reveals on the interior side and room-facing exit lights.
    for(const d of [-1,1])box(x+1.7*d,-.23,0,.18,.18,4.1,coal);
    box(x,-.25,3.94,3.6,.21,.22,coal);
    screen(x,-.37,3.98,3.42,.42,12,PI);
    face(side*31.98,-D/2,0,D,H,'#cdd9db',-side*PI/2);
    screen(side*31.93,-D/2,2.24,D-2.8,4.4,'mural',-side*PI/2);
    face(side*31.9,-D/2,.02,D,.34,coal,-side*PI/2);
    face(side*31.9,-D/2,2.09,D,.1,air?wood:navy,-side*PI/2);
  }
  for(const [l,r] of wallRuns(-32,32,h.doors)){
    const a=(l+r)/2;
    face(a,-.14,0,r-l,4.2,'#708b97',PI);
    face(a,-.165,0,r-l,.46,coal,PI);
    face(a,-.168,1.32,r-l,.14,white,PI);
    const n=Math.round((r-l)/3.4);
    for(let i=0;i<n;i++){
      const w=(r-l)/n;
      face(l+(i+.5)*w,-.16,.46,w-.052,3.72,'#a3bdc4',PI,'pane');
      if(i>0)face(l+i*w,-.18,.45,.12,3.75,silver,PI);
    }
  }
  face(0,-.14,4.17,64,H-4.17,'#becdd1',PI);
  face(0,-.19,4.48,64,.52,air?sea:navy,PI);
  screen(0,-.225,5.18,11,1.375,11,PI);
  face(0,-D,0,64,H,'#c4d3d7');
  face(0,-D+.035,0,64,.37,dark);
  face(0,-D+.04,.46,64,3.5,'#435e70');
  face(0,-D+.05,4,64,.26,air?sea:navy);
  screen(0,-D+.09,H-3,13,1.63,10);
  for(const s of [-1,1]) {
    screen(s*20,-D+.09,4.54,9,1.12,(air?s>0:s<0)?14:7);
    for(let i=0;i<8;i++){
      const x=s*(i*4+2);
      face(x,-D+.07,.58,3.78,3.18,i%2?'#85a7b4':'#8ea5b3',0,'pane');
      face(x,-D+.08,1.29,3.78,.11,silver);
    }
  }
  yield;
  // Shallow waves in the terminal, straight bays above the railway concourse.
  const high=x=>H+(air?.33*Math.cos(x*PI/8):0);
  for(let i=0;i<16;i++){
    const x=i*4-32, p=high(x),q=high(x+4);
    const [a,b,c,d]=UV.ceiling;
    g.quad([x,p,0],[x+4,q,0],[x+4,q,-D],[x,p,-D],[a,b],[c,b],[c,d],[a,d],C('#ffffff'),[0,-1,0]);

  }
  for(let j=0;j<3;j++) {
      const z=-D*(j+.5)/3;
      box(0,z,H-.52,64,.14,.48,white);
  }
  // Close the top of the side walls even at the high points of the wave.
  if(air){
    for(const r of [0,PI])face(0,r?-.14:-D,H-.04,64,.5,white,r);
    for(const s of [-1,1])face(s*31.98,-D/2,H-.04,D,.5,white,-s*PI/2);
  }
  for(const s of [-1,1]){
    hang(k,s*h.gap,-3.55,3.62,6.9,s<0?0:1,2,H);
    hang(k,s*9.4,-12,4.44,6.1,s<0?5:6,11,H);
  }
  hang(k,0,-11.6,3.36,6.3,3,13,H);
  // One opaque draw outdoors. A shorter draw range excludes the relief indoors.
  const count=g.nv;
  g.addRaw(relief(h));
  const geometry=k.finish();
  geometry.userData.insideCount=count;
  return geometry;
}
export function* trim(h) {
  const k=kit(h,6500),{box,face,screen,beam,tile}=k;
  const {depth:D,height:H,air}=h;
  // Tall reveal around the mural, ribs above the service area and transfer desk.
  for(let i=-15;i<=15;i++){
    const x=i*2;
    if(Math.abs(x)<7)continue;
    box(x,-D+.11,6.28,.13,.26,H-6.56,air?wood:silver);
    box(x,-D+.17,.04,.09,.12,3.87,silver);
  }
  for(const s of [-1,1]){
    for(const z of [-1,-6,-12,-18,-D+.6])box(s*31.85,z,0,.22,.18,H-.3,silver);
    for(const y of [1.18,6.75])box(s*31.78,-D/2,y,.27,D,.12,air?brass:navy);
    box(s*31.3,-D/2,.36,.72,D-1,.41,'#c4b299');
    for(const x of [s*11.8,s*27.5]){
      box(x,-9.8,0,.89,.89,H-.22,white);
      box(x,-9.8,0,.97,.97,.42,coal);
      for(const z of [-10.27,-9.33])screen(x,z,1.45,.8,1.25,'poster',z< -10?PI:0);
      box(x,-9.8,3.6,.93,.93,.31,air&&s>0?sea:navy);
      for(const t of [-1,1]){
        beam([x,H-3.6,-9.8],[x+t*(air?3.4:2.1),H-.34,-9.8],.25,silver);
        box(x+t*.32,-9.32,.42,.049,.042,2.88,brass);
      }
    }
    const xx=s*19;
    for(let j=0;j<3;j++){
      box(xx,-4.15-j*D/3,H-.55,25.95,.21,.42,silver);
      box(xx,-4.15-j*D/3,H-.59,25.46,.15,.04,warm);
    }
    yield;
  }
  // Framed interior lighting under each suspended side beam.
  for(const sign of [-1,1]){
    for(let j=0;j<2;j++){
      const x=sign*(6+j*5);
      screen(x,-.22,1.76,1.24,1.93,'poster',PI);
      box(x,-.24,3.75,1.41,.18,.071,warm);
    }
    for(const x of [sign*11.8,sign*27.5]){
      k.ambient(x,-9.8,2.77,2.22);
      box(x,-9.8,.44,1.02,.99,.058,air?brass:slate);
      box(x,-9.8,H-1.47,1,1,.17,air?wood:silver);
    }
  }
  // Gate silhouettes, behind the public boundary only.
  for(let i=0;i<8;i++){
    const x=(air?-1:1)*(10.5+2.52*i);
    box(x,-D+1.04,0,.46,1.52,1.04,dark);
    box(x,-D+1.04,1.04,.49,1.55,.11,silver);
    face(x,-D+1.83,.68,.32,.13,'#fd8954');
    if(i<7)box(x+(air?-1:1)*1.26,-D+.66,.27,2.13,.12,.63,slate);
  }
  for(let i=-4;i<=4;i++){
    const x=3.55*i;box(x,-D+.6,4.46,.12,.19,.26,brass);
  }
  for(const x of [-9,9]){
    box(x,-3.37,0,.6,.5,.97,coal);
    box(x,-3.37,.91,.66,.56,.14,silver);
    tile(x,-3.37,1.056,.42,.22,coal);
  }
  return k.finish();
}
function bench(k,o,tone) {
  const {box,beam,ambient}=k,{x,z}=o, s=o.tag==='back'?-1:1;
  ambient(x,z,6.1,1.93);
  box(x,z,.34,4.16,.12,.09,coal);
  for(const d of [-1,1]){
    box(x+1.56*d,z,.02,.09,.21,.35,dark);
    box(x+1.56*d,z,.015,.21,.69,.042,dark);
  }
  for(let i=-2;i<=2;i++){
    const a=x+i*.83,col=i===2?'#c9944d':tone;
    box(a,z,.43,.76,.69,.09,col);
    box(a,z-s*.315,.514,.76,.09,.53,col);
    box(a,z-s*.25,.884,.68,.04,.028,silver);
    beam([a-.39,.45,z-s*.16],[a-.39,.665,z+s*.16],.047,silver);
  }
}
function counter(k,o,tone){
  const {box,face,screen,ambient}=k,{x,z,w,d}=o;
  ambient(x,z,w*1.44,d*2.3);
  box(x,z,.035,w-.1,d-.1,1.01,wood);
  box(x,z,0,w-.04,d,.16,coal);
  box(x,z,1.04,w,d,.125,white);
  face(x,z+d/2,.82,w-.11,.12,brass);
  screen(x,z+d/2+.013,.25,w-.4,(w-.4)/8,o.tag==='行李查询'||o.tag==='换乘服务'?4:3);
  for(const j of [-.3,.29]){
    const a=x+w*j;
    box(a,z,1.16,.09,.11,.23,dark);
    box(a,z,1.35,.69,.08,.41,coal);
    face(a,z+.043,1.58,.09,.037,silver);
    face(a,z-.043,1.39,.61,.32,'#62c2cf',PI);
    box(a+.64,z+.36,1.16,.31,.24,.08,tone);
  }
}
function checkIn(k,o,tone){
  const {box,screen,face,ambient}=k,{x,z,w,d}=o;
  ambient(x,z,10.2,5);
  box(x,z,0,w,d,.15,dark);
  for(const a of [-2,2]){
    const u=x+a;
    box(u+.64,z,.15,2.5,2.8,1.03,white);
    box(u+.64,z,1.18,2.54,2.94,.09,tone);
    face(u+.64,z+1.43,.29,2.44,.61,tone);
    box(u+.64,z+.33,1.27,.69,.09,.4,coal);
    box(u-1.26,z,.15,1.28,d,.14,coal);
    for(let i=-2;i<=2;i++)box(u-1.26,z+i*.62,.29,1.06,.065,.04,silver);
    for(const sign of [-1,1])box(u-1.26+sign*.61,z,.25,.075,d,.18,silver);
    box(u,z-.36,1.24,.086,.09,2.97,dark);
    box(u,z-.36,2.65,2.81,.21,.8,coal);
    screen(u,z-.241,2.79,2.74,.54,o.tag==='A'?8:9);
    face(u,z-.24,2.72,2.71,.05,brass);
    // Baggage scales, status lamps and a case on each island's conveyor.
    box(u+.72,z+.97,1.25,.49,.25,.2,coal);
    face(u+.72,z+1.102,1.31,.37,.058,'#5ceed6');
    if((o.tag==='A')===(a<0)){
      const v=u-1.26, c=a<0?'#ba6041':'#2f8279';
      box(v,z+.74,.36,.81,.52,.9,c);
      for(const side of [-1,1]){
        box(v+side*.31,z+.75,.29,.1,.13,.105,coal);
        box(v+side*.26,z+.74,.35,.05,.54,.93,coal);
        box(v+side*.14,z+.74,1.25,.032,.041,.29,silver);
      }
      box(v,z+.74,1.53,.36,.055,.075,coal);
      face(v,z+1.014,.94,.19,.11,brass);
    }
  }
}
export function* furniture(h,sector){
  const k=kit(h,6000),{box,face,tile,ambient,beam,cyl,screen,g}=k;
  for(const o of h.items){
    const {type,x,z,t,w,d}=o;
    if((x<-10?-1:x>10?1:0)!==sector||type==='pier')continue;
    const tone=h.air&&x>0?sea:navy;
    if(type==='bench')bench(k,o,tone);
    if(type==='desk')counter(k,o,tone);
    if(type==='island')checkIn(k,o,tone);
    if(type==='kiosk'){
      ambient(x,z,2.4,1.9);
      box(x,z,0,1.45,.8,1.92,white);box(x,z,.01,1.46,.82,.23,tone);
      box(x,z+.37,1,.18,.22,.06,dark);
      face(x,z+.41,1.01,1.24,.77,coal);screen(x,z+.424,1.05,1.04,.68,'kiosk');
      box(x,z+.41,.88,1.48,.22,.08,coal);face(x,z+.42,.55,.61,.06,dark);
      face(x,z+.416,1.82,1.27,.071,tone);
    }
    if(type==='screen'){
      ambient(x,z,w+2,2.4);
      for(const i of [-.38,.38])box(x+i*w,z,0,.23,.36,2.18,coal);
      box(x,z,1.12,w,.49,3.88,coal);
      screen(x,z+.256,1.29,w-.3,3.52,'board');
      box(x,z,4.93,w+.08,.56,.08,brass);
      screen(x,z-.257,2.28,w-.54,1.37,13,PI);
    }
    if(type==='belt'){
      for(const offset of [-.48,0,.48]) {
        cyl(x,z+d*offset,.013,.15,.13,.05,silver,6);
        cyl(x,z+d*offset,.05,.046,.046,.93,dark,6);
      }
      box(x,z,.83,.045,d,.11,tone);
    }
    if(type==='planter'){
      ambient(x,z,w+1.4,d+1.1);box(x,z,.035,w,d,.55,white);box(x,z,.55,w+.04,d+.04,.071,wood);
      box(x,z,.62,w-.14,d-.15,.07,'#344b40');
      for(let j=-1;j<=1;j++)g.sphere(x+j*w*.26,.88+(j?0:.22),z,.425,4,C(j?'#498865':'#31735a'),j?.94:1.32);
    }
    if(type==='security'){
      for(const v of [-6,-2,2,6]){
        const a=x+v;
        for(const j of [-1,1])box(a+j*.69,z,0,.16,.63,2.35,white);
        box(a,z,2.33,1.54,.64,.27,dark);face(a,z+.33,2.4,.69,.098,'#fc9b63');
        box(a+1.73,z,.04,1.3,1.57,1.38,slate);
        box(a+1.73,z,.52,1.21,2.52,.14,coal);
        face(a+1.73,z+.8,.69,.94,.55,coal);
      }
      for(const u of [-8,-4,0,4,8]){
        box(x+u,z+1.16,0,.079,.079,1.13,dark);
        box(x+u,z+1.16,0,.33,.33,.055,silver);
      }
      box(x,z+1.16,.84,w,.095,.19,'#bd4232');
      screen(x,z+1.23,.64,3,.43,7);
    }
    if(type==='carts'){
      for(const dx of [-1.22,0,1.22]){
        for(const s of [-.35,.35]){
          for(const b of [-.44,.45])box(x+dx+s,z+b,.02,.13,.18,.17,coal);
          beam([x+dx+s,.19,z+.44],[x+dx+s,1.13,z+.57],.05,silver);
        }
        box(x+dx,z,.18,.85,1.23,.085,dark);box(x+dx,z+.41,.79,.78,.37,.26,silver);
        box(x+dx,z+.57,1.1,.84,.081,.081,tone);
        for(const i of [-1,0,1])box(x+dx,z+.21,.92+i*.07,.8,.04,.028,dark);
      }
      hang(k,x,z,3,4.6,15,15,h.height);
    }
    yield;
  }
  return k.finish();
}

// Low relief silhouettes are only visible through the two narrow apertures.
// Switching sectors cannot affect traversal or the exterior geometry.
function relief(h) {
  const k=kit(h,1050),{box,screen,face}=k;
  for(const o of h.items){
    const {x,z,w,d,t,type}=o;
    if(type==='belt'||type==='planter'||type==='carts')continue;
    if(type==='pier'){box(x,z,0,w,d,t,white);continue}
    const tone=h.air&&x>0?sea:navy;
    if(type==='screen')screen(x,z+.2,1.25,w,3.57,'board');
    else if(type==='bench')face(x,z,.35,w,.62,tone);
    else if(type==='island'){
      box(x,z,0,w,d,t,white);
      screen(x,z,2.67,5,.67,o.tag==='A'?8:9);
    }else if(type==='security')screen(x,z,1.9,11,1.34,7);
    else box(x,z,0,w,d,t,type==='desk'?wood:slate);
  }
  return k.g;
}
