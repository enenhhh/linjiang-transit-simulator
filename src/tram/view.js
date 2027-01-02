import {T1,stops,limits,pos,pose,clamp} from './ops.js';
import {ACCESS_WIDTH,ACCESS_Y,METRO_ACCESS_Y,metroApronRects,metroApronPoint} from './ped_access.js';
import {tramArrivalStatus,tramArrivalLabel} from './public_info.js';
import {THREE,MB,C,group,finish,white,dark,ink,red,steel,gold,aqua,screen,text,person,dispose,TrainShapes,buildTrain,updateTrain} from './model.js';
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const at=(p,u,y)=>[p.x+Math.cos(p.h)*u,y,p.z-Math.sin(p.h)*u];
const rail=C(0xa6b0b5),slab=C(0x87928e),turf=C(0x748b68);
function rails(m,a,b){
 for(const k of [-.7175,.7175]){
  m.beam(at(a,k,.082),at(b,k,.082),.19,.044,dark);
  m.beam(at(a,k,.113),at(b,k,.113),.085,.026,rail);
 }
 m.beam(at(a,0,5.46),at(b,0,5.46),.031,.03,ink)
}
function section(scene,lo,hi){
 const m=new MB();
 for(let s=lo;s<hi;s+=4){
  const e=Math.min(hi,s+4),a=pos(s),b=pos(e),mixed=s>T1.mixed[0]-15&&s<T1.mixed[1]+12;
  const gate=limits.some(g=>Math.abs(g.s-s)<(g.turn?34:21));
  const platform=stops.some(x=>Math.abs(x.s-s)<30);
  if(!mixed&&!gate){
   m.beam(at(a,0,.037),at(b,0,.037),9.36,.04,platform?slab:turf);
   for(const k of [-1,1])m.beam(at(a,k*4.7,.105),at(b,k*4.7,.105),.16,.18,white)
  }
  for(const k of [-1,1]){
   const u=pos(s,k),v=pos(e,k);
   if(!mixed&&!gate)m.beam(at(u,0,.055),at(v,0,.055),2.13,.029,slab);
   rails(m,u,v)
  }
  if(s%32===0&&!gate&&!mixed){
   const k=s%64?1:-1;
   m.beam(at(a,4.62*k,.07),at(a,4.62*k,6.15),.16,.16,steel);
   m.beam(at(a,4.62*k,5.76),at(a,-3.67*k,5.76),.075,.09,dark);
   m.beam(at(a,4.62*k,6.14),at(a,-2*k,5.76),.042,.044,steel);
   for(const j of [-1,1]){const p=pos(s,j);m.beam(at(p,0,5.46),at(p,0,5.8),.05,.05,ink)}
  }
  for(const dir of [1,-1]){
   const start=dir===1?0:T1.len;
   if((s-start)*dir<24||(s-start)*dir>82)continue;
   const t={s,dir,cross:true};rails(m,pose(t),pose(t,dir*(e-s)))
  }
 }
 return finish(scene,m)
}
function station(scene,i,access){
 const st=stops[i],p=pos(st.s),r=group(scene),m=new MB(),B=(...a)=>m.box(...a);
 r.position.set(p.x,0,p.z);r.rotation.y=p.h;
 B(0,.257,0,3.48,.45,38,C(0xb8bfbb));
 B(0,3.41,0,3.54,.145,28,white);
 B(0,3.53,0,2.85,.11,27.8,C(0x647b84));
 for(const k of [-1,1]){
  B(1.7*k,.49,0,.08,.025,38,white);B(k*1.39,.494,0,.22,.027,38,gold);
  B(k*1.75,3.425,0,.068,.195,28.06,red);
  B(k*1.07,3.315,0,.1,.045,27.9,white);
  for(let j=-18;j<=18;j++)B(k*1.385,.509,j,.216,.007,.044,C(0xce882c));
  for(let j=0;j<3;j++)B(0,.36-.12*j,k*(19.24+.48*j),3.48,.24,.485,slab);
  for(const z of [-6,6]){
   B(k*.376,.962,z,.44,.083,2.25,C(0xb6804c));B(k*.17,1.26,z,.08,.56,2.25,dark);
   for(const d of [-.8,.8])B(k*.36,.728,z+d,.09,.48,.08,dark)
  }
  B(0,2.89,13.2*k,2.95,.726,.12,dark);
  B(0,2.3,16.6*k,.09,3.7,.09,dark);
  B(0,3.99,16.6*k,.88,.74,.18,red)
 }
 for(let z=-12;z<=12;z+=4){
  B(0,1.92,z,.19,2.92,.19,dark);
  for(const j of [-1,1])m.beam([0,2.69,z],[1.48*j,3.37,z],.069,.09,steel)
 }
 if(access){
  const loc=(p0,y)=>{const dx=p0.x-p.x,dz=p0.z-p.z;return [dx*Math.cos(p.h)-dz*Math.sin(p.h),y,dx*Math.sin(p.h)+dz*Math.cos(p.h)]};
  const a=loc(access.a,ACCESS_Y-.047),b=loc(access.b,ACCESS_Y-.047);
  // Continuous real walkway in safe center between the two tracks, top .12m.
  m.beam(a,b,ACCESS_WIDTH,.094,C(0xb8bfbb));
  const d=Math.hypot(b[0]-a[0],b[2]-a[2]),ux=(b[0]-a[0])/d,uz=(b[2]-a[2])/d,side=(v,r,y)=>[a[0]+ux*v+uz*r,y,a[2]+uz*v-ux*r];
  m.beam(side(0,0,ACCESS_Y+.006),side(d,0,ACCESS_Y+.006),.25,.013,gold);
  for(const k of [-1,1])m.beam(side(0,.69*k,ACCESS_Y+.012),side(d,.69*k,ACCESS_Y+.012),.07,.018,white);
  // Complete the zebra's existing median section through the rails. Paint
  // remains below the rail head and is only in the pre-existing rectangle.
  const c=access.cw,fx=Math.sin(c.h),fz=Math.cos(c.h),rx=Math.cos(c.h),rz=-Math.sin(c.h);
  for(let lateral=-4.15;lateral<=4.151;lateral+=.85){if(Math.abs(lateral)<1.0)continue;
   const x=c.x+rx*lateral,z=c.z+rz*lateral;
   const q=v=>loc({x:x+fx*v,z:z+fz*v},.071);
   m.beam(q(-c.width/2),q(c.width/2),.41,.008,white);
  }
  m.beam(side(d-.36,-.66,ACCESS_Y+.025),side(d-.36,.66,ACCESS_Y+.025),.29,.014,gold);
  // Real paved path from the old sidewalk edge to the old metro kiosk.
  for(const w of access.metroConnections||[])for(const R of metroApronRects(w.ent)){
   const b=(R.b0+R.b1)/2,y=METRO_ACCESS_Y-.005-.035;
   m.beam(loc(metroApronPoint(w.ent,R.f0,b),y),loc(metroApronPoint(w.ent,R.f1,b),y),R.b1-R.b0,.070,C(0xb9b4a8));
  }
 }
 const tag=screen(896,216),line=screen(200,160),info=screen(1024,212);
 tag.draw(c=>{c.fillStyle='#0a3446';c.fillRect(0,0,896,216);c.fillStyle='#de4529';c.fillRect(0,0,188,216);text(c,'T1',94,109,111,'white','center');text(c,st.name,536,87,87,'#fff','center');text(c,'LINJIANG TRAM    /    '+String(i+1).padStart(2,'0'),536,167,33,'#a5d9d7','center')});
 line.draw(c=>{c.fillStyle='#d53b23';c.fillRect(0,0,200,160);text(c,'T1',100,82,117,'white','center')});
 for(const k of [-1,1]){
  const h=k<0?Math.PI:0;
  tag.mount(r,0,2.89,13.275*k,2.95,.72,h);line.mount(r,0,3.99,16.71*k,.89,.74,h);
  tag.mount(r,k*1.802,3.277,-9.75*k,3.08,.74,k*Math.PI/2);
  info.mount(r,k*.14,2.76,0,3.82,.79,k*Math.PI/2)
 }
 finish(r,m);
 const people=[];
 for(let j=0;j<10;j++){
  const g=new MB(),k=j%2?1:-1;
  person(g,0,0,0,k,7*i+j);const body=finish(r,g);body.position.set(k*(.78+.12*(j%3)),.485,[-11,10,1,-3,-8.7,8.4,3,-1.6,-10.1,2.6][j]);people.push(body)
 }
 return {r,info,people}
}
function stationInfo(o,net,i){
 const statuses=[1,-1].map(k=>tramArrivalStatus(net,i,k));
 const labels=statuses.map(tramArrivalLabel),key=labels.join('/');
 if(o.key!==key){
  o.key=key;o.info.draw(c=>{
   c.fillStyle='#091e28';c.fillRect(0,0,1024,212);
   for(let j=0;j<2;j++){
    const y=55+j*102; text(c,'T1',28,y,57,'#ff8655');text(c,'往 '+stops[j?0:18].name,171,y,52);
    const status=statuses[j];text(c,labels[j],985,y,46,status.kind==='pending'||status.kind==='held'?'#ffbd75':'#96edd8','right')
   }
  })
 }
 const q=net.queues[i];
 for(let j=0;j<10;j++){
  const k=j%2?1:-1,d=net.live.find(t=>t.stopped===i&&(t.cross?-t.dir:t.dir)===-k&&t.door>.9);
  const person=o.people[j],walk=d&&d.board>j/2&&d.hold>d.initial-2.9;
  person.visible=walk||q[k>0?1:0]>j/2;
  person.position.x=k*(.78+.12*(j%3));if(walk){const f=clamp((d.initial-d.hold-j*.089)/2,0,1);
   person.position.x+=k*1.86*f;person.visible=f<1;person.position.z=Math.sign(person.position.z)*(Math.abs(person.position.z)>7?11.43:2.55)+.23*((j%3)-1)}
 }
}
// The depot fan is a scenic, non-revenue spur. It never becomes a shortcut for line trains.
function yard(scene){
 const m=new MB(),a=pos(1085.1),pts=[a,{x:-2502,z:964},{x:-2617,z:944},{x:-2773,z:901},{x:-2820,z:932},{x:-2830,z:996}];
 for(let i=1;i<pts.length;i++){const x=pts[i-1],y=pts[i],h=Math.atan2(y.x-x.x,y.z-x.z);rails(m,{...x,h},{...y,h})}
 m.box(-2830,.034,1095,171,.058,200,slab);
 for(let j=-4;j<=4;j++){
  const x=-2830+7*j;
  rails(m,{x:-2830,z:996,h:0},{x,z:1050,h:0});rails(m,{x,z:1050,h:0},{x,z:1188,h:0});
  for(const k of [-1,1])m.box(x+3.4*k,3.75,1150,.21,7.5,77,steel);
  m.box(x,7.54,1150,7,.25,77,white);m.box(x,7.26,1111.6,7,.42,.18,red);
  if(j%2===0){m.box(x,1.76,1106,2.59,3.22,30,white);m.box(x,2.0,1106,2.63,1.39,30.07,dark);m.box(x,.74,1106,2.66,.65,30.09,aqua)}
 }
 return finish(scene,m)
}
// Suspended tram indicators, independent from the motor traffic signal heads.
function indicators(parent,g){
 const r=group(parent),m=new MB(),boards=[];
 for(const d of [1,-1]){
  const s=g.s-d*(g.turn?37:25);
  if(s<0||s>T1.len)continue;
  const p=pos(s,d),h=p.h+(d===1?Math.PI:0);
  const x=p.x-Math.cos(h)*.74,z=p.z+Math.sin(h)*.74;
  m.beam([x,4.26,z],[x,5.75,z],.068,.068,dark);
  m.beam([x,5.71,z],at(p,0,5.71),.051,.051,steel);
  const board=screen(192,296);
  board.mount(r,x,4.19,z,.642,.984,h);
  board.dir=d;
  boards.push(board)
 }
 finish(r,m);
 return {r,g,boards}
}
function aspect(o,n){
 for(const b of o.boards){
  // A claim (even an old one) is not permission for either direction.
  const sig=n.gateAspect?.(o.g.node,b.dir) ?? 0;
  if(sig===b.sig)continue;
  b.sig=sig;
  b.draw(c=>{
   c.fillStyle='#102332';c.fillRect(0,0,192,296);
   c.fillStyle='#e3e3dc';c.fillRect(5,5,182,286);
   c.fillStyle='#10191f';c.fillRect(12,12,168,271);
   text(c,'T1',94,49,52,'#f8f5ed','center');
   c.fillStyle=sig===2?'#9affe2':sig===1?'#ffc24f':'#ff5930';
   if(sig===2)c.fillRect(84,88,24,103);else c.fillRect(41,130,109,24);
   text(c,String(o.g.kmh),96,237,63,'#ffdd75','center')
  })
 }
}
const gates=limits.map(g=>({p:pos(g.s),g}));
const tiles=[];for(let lo=-24;lo<T1.len+24;lo+=192)tiles.push({lo,p:pos(lo+96)});
const stations=stops.map(st=>pos(st.s));
export class TramView{
 constructor(scene,net){
  this.scene=scene;this.net=net;this.shapes=new TrainShapes();
  this.models=new Map();this.tiles=new Map();this.stations=new Map();this.heads=new Map();this.delay=0
 }
 update(p,live,dt){
  const n=this.net;
  if((this.delay-=dt)<=0||!this.where||dist(this.where,p)>55){
   this.where={x:p.x,z:p.z};this.delay=.32;
   for(const tile of tiles){
    const d=dist(tile.p,p),o=this.tiles.get(tile);
    if(d<520&&!o)this.tiles.set(tile,section(this.scene,tile.lo,Math.min(tile.lo+192,T1.len+24)));
    if(d>680&&o){dispose(o);this.tiles.delete(tile)}
   }
   for(const [i,pt] of stations.entries()){
    const d=dist(pt,p);let o=this.stations.get(i);
    if(d<330&&!o){o=station(this.scene,i,n.city.tramPedAccess?.find(a=>a.station===i));this.stations.set(i,o)}
    if(o&&d>410){dispose(o.r);this.stations.delete(i)}
    else if(o)stationInfo(o,n,i)
   }
   for(const a of gates){
    const d=dist(p,a.p);let o=this.heads.get(a);
    if(d<175&&!o){o=indicators(this.scene,a.g);this.heads.set(a,o)}
    if(d>230&&o){dispose(o.r);this.heads.delete(a)}
   }
   const d=dist(p,{x:-2770,z:1050});
   if(d<550&&!this.yard)this.yard=yard(this.scene);
   if(d>750&&this.yard){dispose(this.yard);this.yard=null}
  }
  for(const o of this.heads.values())aspect(o,n);
  for(const [t,o] of this.models)if(!live.includes(t)){dispose(o.r);this.models.delete(t)}
  let prepare=false;
  for(const t of live){
   let o=this.models.get(t);const d=dist(pose(t),p),fine=t===n.focal||d<(o?.fine?105:75);
   if(!o||o.fine!==fine){
    if(o)dispose(o.r);
    o=buildTrain(this.scene,fine,this.shapes);this.models.set(t,o)
   }else if(!fine&&d<105)prepare=true;
   updateTrain(o,t,n.seconds)
  }
  // Only in the existing LOD overlap, once per tick, never on first sight.
  if(prepare)this.shapes.prepare(dt)
 }
 dispose(){
  for(const map of [this.tiles,this.stations,this.models,this.heads]){for(const o of map.values())dispose(o.r||o);map.clear()}
  if(this.yard)dispose(this.yard);
  this.shapes.dispose()
 }
}
