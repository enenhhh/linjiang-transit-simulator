// 附加外立面与入口识别。所有构件均为静态外壳，近景一栋一批次，不新增灯或室内空间。
import * as THREE from 'three';
import { busHeadquartersDetails } from './city_bus_hq.js';
import { GeoBuilder, hex } from './city_geo.js';

const C=hex, colors={
 stone:'#c6c0b0', light:'#e3e2d9', metal:'#aab9c1', dark:'#233949',
 glass:'#446879', blue:'#345d79', gold:'#c09b61', warm:'#80644d',
};
const CO=Object.fromEntries(Object.entries(colors).map(([k,v])=>[k,C(v)]));

export const FACADE_IDS = Object.freeze(['mall','mall2','opera','expo','hosp']);
const TITLES={
 mall:['万象城','MIXC','主入口  /  MAIN ENTRANCE'],
 mall2:['国贸中心','TRADE CENTER','商务入口  /  LOBBY'],
 opera:['临江大剧院','LINJIANG GRAND THEATRE','演出入口  /  FOYER'],
 expo:['临江国际会展中心','LINJIANG EXPO CENTRE','中央大厅  /  CENTRAL HALL'],
 hosp:['市第一医院','LINJIANG FIRST HOSPITAL','门诊入口  /  OUTPATIENT'],
};
const wpos=(lm,a,b)=>{const r=lm.rot||0,c=Math.cos(r),s=Math.sin(r);return [lm.x+c*a+s*b,lm.z-s*a+c*b];};

/** 近处立面：分批挂在 World；无需给全城每块玻璃或檐板单独建 Mesh。 */
export function facadeGeometry(lm) {
 const g=new GeoBuilder(), signs=[], rot=lm.rot||0;
 const P=(a,b)=>wpos(lm,a,b);
 const box=(a,b,y,w,h,d,col)=>{const [x,z]=P(a,b);g.box(x,y,z,w,h,d,rot,col);};
 const front=(a,b,y,w,h,col)=>{const [x,z]=P(a,b+.15);g.panel(x,y,z,rot,w,h,[0,0,1,1],col);};
 const side=(sign,a,b,y,w,h,col)=>{const [x,z]=P(a,b);g.panel(x,y,z,rot+sign*Math.PI/2,w,h,[0,0,1,1],col);};
 const sign=(a,b,y,w,h,text,paint)=>{
   box(a,b-.095,y-.04,w+.09,h+.08,.16,CO.dark);
   const [x,z]=P(a,b);signs.push({x,z,y,w,h,rot,text,paint});
 };
 const canopy=(a,b,y,w,d,col=CO.dark)=>{
   box(a,b,y,w,.46,d,col);
   box(a,b+d/2+.025,y+.08,w,.14,.06,CO.metal);
 };
 const entrance=(a,b,w,h,col=CO.dark)=>{
   front(a,b+.09,.26,w,h,CO.glass);
   box(a,b+.16,h+.15,w+.45,.46,.32,col);
   for(let j=0;j<=Math.round(w/4);j++){
     const n=Math.round(w/4);box(a-w/2+w*j/n,b+.26,.25,.13,h,.30,CO.metal);
   }
   box(a,b+.28,.15,w,.085,.34,CO.stone);
 };
 const {w:W,d:D,h:H,id}=lm,title=TITLES[id];
 if (lm.kind==='busHQ') busHeadquartersDetails({box,sign});
 if (!title) return {geom:g.build(),signs};
 if(id==='mall'||id==='mall2'){
   const city=id==='mall', b=D/2, trim=city?CO.gold:CO.metal;
   for(const sd of [-1,1]){
     const c=sd*(W/2-28);
     front(c,b+.04,2.2,46,6.3,CO.glass);
     front(c,b+.045,11.6,44,8,city?CO.warm:CO.blue);
     front(c,b+.046,23.5,44,H-27.5,CO.stone);
     for(const y of [24.8,27.1,29.4]) if(y<H-4.0) front(c,b+.12,y,44,.15,city?CO.warm:CO.dark);
     for(let i=0;i<7;i++){
       const a=c-20+i*6.65;
       box(a,b+.28,1.9,city?.30:.48,18.8,city?.48:.66,trim);
       if(i%2===0)front(a+1.2,b+.1,3.6,2.15,2.7,CO.dark);
     }
     side(sd,sd*(W/2+.04),8,6,D-25,5.2,CO.glass);
     side(sd,sd*(W/2+.045),8,26,D-25,3.6,CO.metal);
   }
   const face=b+(city?34.05:30.34);
   canopy(0,face+.8,8.7,42,1.9,city?CO.warm:CO.dark);
   entrance(0,face,35,7.2);
   sign(0,face+1.78,9.15,27,4.2,title);
   front(0,face+0.05,16.2,28,1.3,trim);
   for(const a of [-14,-7,0,7,14])box(a,face+.075,10.0,.16,H-8,.36,trim);
 } else if(id==='opera'){
   // 保留两片贝壳；入口是低处暖色门厅，不把大片建筑做成发光体。
   for(const [a,b,w] of [[-35,46.15,68],[48,46.15,43]]){
     // 门厅延伸到曲面最大进深以外；正面不会被旧贝壳遮住。
     box(a,b-5.4,.28,w,9.1,10.5,CO.dark);
     box(a,b-.12,.28,w,13,.32,CO.dark);
     entrance(a,b,w-4,6.4,CO.warm);
     front(a,b+.10,8.1,w-3.5,4.1,CO.glass);
     for (let k=-4;k<=4;k++)box(a+k*(w*.112),b+.21,7.6,.24,5,.30,CO.gold);
     canopy(a,b+2.0,7.28,w+1,5.8,CO.warm);
   }
   sign(-35,51.11,8.7,32,5,title);
   sign(48,51.11,8.7,19.6,3.05,['小剧场','STUDIO THEATRE','演出入口']);
   const ribs=[.25,.36,.48,.60,.72];
   // 屋面五道细接缝，只画靠广场可见的半幅。沿原网格的采样点做出同一条曲线。
   for(const [a,sc] of [[-35,1],[48,.72]])for(const u of ribs){
     let prev=null;
     for(let k=1;k<=7;k++){
       const th=u*Math.PI,ph=(k/20)*Math.PI;
       const [x,z]=P(a+Math.cos(th)*60*sc,Math.cos(ph)*45*sc);
       const y=Math.sin(th)*Math.sin(ph)*40*sc+.27;
       if(prev)g.beam(prev,[x,y,z],.105,CO.metal);
       prev=[x,y,z];
     }
   }
 } else if(id==='expo'){
   const b=D/2-10, bay=W/5;
   for(let k=0;k<5;k++){
     const a=(k-2)*bay;
     front(a,b+.34,1.0,bay-11,10, k===2?CO.blue:CO.glass);
     for(let j=-4;j<=4;j++)box(a+j*(bay-12)/9,b+.42,.3,.24,12,.46,CO.metal);
     canopy(a,b+2.5,9.7,bay-6,7.6,k===2?CO.dark:CO.metal);
     if(k!==2)sign(a,b+6.34,10.45,11.0,2.1,[`${k+1} 号展厅`,`HALL 0${k+1}`,'展厅入口']);
   }
   entrance(0,b+.46,37,7);
   sign(0,b+6.40,11.0,34,4.0,title);
   for(const a of [-2*bay+2,-bay+2,bay-2,2*bay-2]){
     front(a,b+.39,13.1,24,2.6,CO.stone);
     front(a,b+.42,16.2,17.6,.60,CO.gold);
   }
 } else if(id==='hosp'){
   // 三段明确分流：中间门诊、左急诊、右住院。沿原裙楼外墙加浅层构件。
   const b=50.1;
   for(const [a,w] of [[-52,25],[0,38],[52,25]]){
     entrance(a,b,w,3.05,CO.dark);
     front(a,b+.10,5.0,w-1.2,3.65,CO.glass);
     for(let j=-3;j<=3;j++)box(a+j*w/7.8,b+.22,4.8,.18,4.1,.28,CO.metal);
     front(a,b+.11,10.3,w-1.0,3.7,CO.blue);
   }
   sign(0,62.08,4.1,29,4,title);
   sign(-52,b+.56,3.55,16,3.1,['急诊','EMERGENCY','急诊入口']);
   sign(52,b+.56,3.55,16,3.1,['住院部','INPATIENT','患者入口']);
   for(const sd of [-1,1])for(let y=20;y<H-4;y+=7){
     const a=sd*45;
     front(a,10.09,y,24.8,2.65,CO.glass);
     front(a,10.11,y-.23,25,.2,CO.metal);
     for (const off of [-8,0,8])front(a+off,10.12,y,.16,2.65,CO.metal);
   }
 }
 return {geom:g.build(),signs};
}

const cellW=416,cellH=82,cols=2;
function signMesh(records, atlas) {
 const b=new GeoBuilder();
 records.forEach(({x,z,y,w,h,rot,i,span})=>{
   const x0=i%cols*cellW,y0=Math.floor(i/cols)*cellH;
   b.panel(x,y,z,rot,w,h,[(x0+2)/atlas.w,1-(y0+cellH-2)/atlas.h,(x0+cellW*span-2)/atlas.w,1-(y0+2)/atlas.h]);
 });
 const m=new THREE.Mesh(b.build(),atlas.mat);m.name='LandmarkFacadeNames';m.matrixAutoUpdate=false;m.updateMatrix();
 return m;
}
function makeAtlas(all,cells) {
 const c=document.createElement('canvas');c.width=cellW*cols;c.height=Math.ceil(cells/cols)*cellH;
 const x=c.getContext('2d'),tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;
 const mat=new THREE.MeshBasicMaterial({map:tex,toneMapped:false});
 const draw=()=>{
   for(const {text,i,paint,span} of all){
     const px=(i%cols)*cellW,py=Math.floor(i/cols)*cellH;
     if(paint){x.save();x.translate(px,py);paint(x,cellW*span,cellH,text);x.restore();continue;}
     x.fillStyle='#183547';x.fillRect(px,py,cellW,cellH);
     x.fillStyle=text[0]==='急诊'?'#fe9484':'#e0bd7e';x.fillRect(px+8,py+9,5,64);
     x.fillStyle='#faf7ed';x.textAlign='left';x.textBaseline='middle';
     x.font='bold 31px "Noto Sans CJK SC","Microsoft YaHei",sans-serif';x.fillText(text[0],px+24,py+24,369);
     x.font='bold 14px Arial,sans-serif';x.fillText(text[1],px+25,py+49,369);
     x.fillStyle='#c7dbe3';x.font='12px "Noto Sans CJK SC","Microsoft YaHei",sans-serif';x.fillText(text[2],px+25,py+69,369);
   }
   tex.needsUpdate=true;
 };
 draw();document.fonts?.ready.then(draw);
 return {w:c.width,h:c.height,mat};
}

/** 附加层以裙楼边缘距离启闭，远处继续只看原来的地标主体。 */
export function buildFacadeDetails(city,mat) {
 const data=city.landmarks.filter(l=>l.kind==='busHQ'||FACADE_IDS.includes(l.id)).map(l=>({...facadeGeometry(l),lm:l}));
 // 超宽横匾占满一行，使每个字在远看时仍可辨识；仍与其它标牌共用同一图集。
 const signs=data.flatMap(d=>d.signs);
 let cells=0;
 for(const s of signs){
   s.span=s.paint&&s.w/s.h>8?cols:1;
   if(cells%cols+s.span>cols) cells+=cols-cells%cols;
   s.i=cells;cells+=s.span;
 }
 const atlas=signs.length?makeAtlas(signs,cells):null;
 return data.map(({geom,signs,lm})=>{
   const root=new THREE.Group();root.name='LandmarkFacade:'+lm.id;root.visible=false;
   const me=new THREE.Mesh(geom,mat);me.receiveShadow=true;me.matrixAutoUpdate=false;me.updateMatrix();root.add(me);
   if(atlas&&signs.length)root.add(signMesh(signs,atlas));
   return { root, lm, radius:Math.max(lm.w,lm.d)*.5+195 };
 });
}
export function facadeVisible(record,target,under) {
 return !under && Math.hypot(target.x-record.lm.x,target.z-record.lm.z) <= record.radius+(record.root.visible?18:0);
}
