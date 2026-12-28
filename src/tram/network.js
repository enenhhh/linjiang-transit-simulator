import {T1,stops,limits,clamp,pose,pos,advance,createTrain,endIndex,SPEC} from './ops.js';
import { TramView } from './view.js';
import {tramPedStopGap} from './ped_access.js';
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const MARGIN = 4.5;
const stopPoints=stops.map(st=>pos(st.s));
const minuteTime=(st,dir)=>dir>0?st.a:st.b;
function waitTime(seconds,dir,i){
 const at=minuteTime(stops[i],dir);
 return T1.departures.map(m=>m*60+at-seconds).find(x=>x>=0);
}
export class TramNetwork {
 constructor(traffic){
  this.traffic=traffic;this.city=traffic.city;this.locks=traffic.signals.tramLocks=new Map();
  this.live=[];this.time=0;this.serial=0;this.focal=null;this.view=new TramView(traffic.scene,this);
  this.queues=stops.map((s,i)=>[4+(i*7)%14,6+(i*3)%11]);this.sources=new Set();
 }
 nearby(p,d=23){let i=-1;for(let n=0;n<19;n++){const m=dist(p,stopPoints[n]);if(m<d){i=n;d=m}}return i}
 platform(p){
  const i=this.nearby(p,21);if(i<0||Math.abs(p.y||0)>2)return null;
  const a=stopPoints[i],x=p.x-a.x,z=p.z-a.z,k=Math.sin(a.h),l=Math.cos(a.h);
  if(Math.abs(x*l-z*k)>1.72)return null;
  const m=Math.abs(x*k+z*l);if(m>20.44)return null;
  return {i,y:m<19?.485:.48-.12*Math.ceil((m-19)/.48)}
 }
 add(i,dir,auto,player=false){
  const t=createTrain(i,dir,auto,++this.serial);
  t.times=0;t.serviceStart=this.time-minuteTime(stops[i],t.dir)+t.hold;
  if(player){this.focal=t;this.live=this.live.filter(a=>Math.abs(a.s-t.s)>200||a.dir!==t.dir)}
  this.live.push(t);return t
 }
 seed(tod){
  this.seconds=Math.round(tod*3600);
  // Materialize the trips already in service, once per session.
  for(const dir of [1,-1])for(const m of T1.departures){
   const age=this.seconds-m*60;
   if(age<0||age>2040)continue;
   this.dispatch(m,dir,age)
  }
 }
 dispatch(m,dir,age){
  const key=m+':'+dir;if(this.sources.has(key))return;
  this.sources.add(key);
  let i=dir>0?0:18;
  while(stops[i+dir]&&minuteTime(stops[i+dir],dir)<=age)i+=dir;
  if(i===endIndex(dir))return;
  const here=stops[i],next=stops[i+dir],elapsed=age-minuteTime(here,dir);
  const wait=i===endIndex(-dir)?0:here.wait;
  const f=clamp((elapsed-wait)/(minuteTime(next,dir)-minuteTime(here,dir)-wait),0,1);
  const s=here.s+(next.s-here.s)*f;
  if(this.live.some(t=>Math.abs(t.s-s)<(t===this.focal?520:95)&&(t.dir===dir||Math.min(s,T1.len-s)<115)))return;
  const t=this.add(i,dir,true);t.serviceStart=this.time-age;t.hold=Math.max(1,wait-elapsed-2);
  if(f>0){t.s=s;t.i+=dir;t.stopped=-1;t.phase='run';t.door=0;t.load=22+i;t.v=Math.min(5,Math.sqrt(1.8*Math.abs(next.s-s)))}
 }
 eta(i,dir){
  let v=Infinity;for(const t of this.live)if(t.dir===dir&&!t.finished){
   const d=dir*(stops[i].s-t.s);if(d<-.2)continue;
   v=Math.min(v,t.stopped===i?0:Math.max(1,Math.round(d/9+Math.abs(t.i-i)*22)))
  }
  const x=waitTime(this.seconds??0,dir,i);return Math.min(v,x??Infinity)
 }
 // Reserve the conflict area before the tram reaches its service braking point.
 // Vehicles already committed clear first. Locks are renewed only while progressing.
 reserve(train, ctx) {
    const accessGap=tramPedStopGap(this.city,this.traffic.cwOcc,train);
    if(accessGap<ctx.block){ctx.block=accessGap;ctx.hardBlock=Math.min(ctx.hardBlock??Infinity,accessGap);ctx.reason='行人过街';}
    const remaining = (stops[train.i].s - train.s) * train.dir;
    train.priority = null;
    for (const o of limits) {
      const a = (o.s - train.s) * train.dir,
        r = this.city.nodes[o.node],
        l = Math.max(o.turn ? 36 : 23, r?.surfaceRadius || 0);
      if (a < -l - 19 || a > 320) continue;
      const c = Math.max(train.v, Math.min(50 / 3.6, train.v + Math.max(0, train.a) * MARGIN)),
        h = l + 16 + c * MARGIN + (c * c) / (2 * 1.17) + 7;
      if (
        a > Math.max(82, train.v * 9 + 43, h) ||
        (a > remaining + 3 && a > l + 16) ||
        (train.phase !== 'run' && a > l + 15)
      )
        continue;
      const pass = a - l - 16,
        key = o.node;
      let u = this.locks.get(key);
      if (
        ((o.node === 1242 && train.dir > 0) || (o.node === 1241 && train.dir < 0)) &&
        a > 34 &&
        train.obs?.block < a - 28 &&
        train.risk !== 'ped'
      ) {
        if (pass >= 0 && pass < ctx.block) {
          ctx.reason = '共道清空';
          ctx.block = pass;
        }
        continue;
      }
      (train.v < 0.1 &&
        a > l + 12 &&
        (train.staticTime > 9 || train.panic || (!train.auto && !train.lever))) ||
        (u ||
          ((u = {
            since: this.time,
            age: 0,
          }),
          this.locks.set(key, u)),
        (u.at = this.time),
        (u.age = this.time - u.since),
        (!train.priority || a < train.priority.d) &&
          (train.priority = {
            d: a,
            node: o.node,
            ready: u.age >= MARGIN,
          }),
        u.age < MARGIN && pass >= 0 && pass < ctx.block && ((ctx.reason = '路口清空'), (ctx.block = pass)));
    }
  }
 // Project the nearest road bodies onto short chords of this train's actual track.
 scan(t,ctx){
  let gap=Infinity;
  const list=this.traffic.obstacles||[];
  const p=pose(t,15);
  const stopD=Math.min(146,Math.max(30,t.v*t.v/2.0+18)),near=this.nearObs??=[];near.length=0;
  for(const o of list){
   if(o.ref?.tram||o.kind==='tram'||Math.abs(o.y||0)>2||Math.abs(o.x-p.x)>stopD+14||Math.abs(o.z-p.z)>stopD+14)continue;
   near.push(o)
  }
  const pl=this.traffic.player;
  if(pl&&!pl.noHash&&Math.abs(pl.y||0)<2&&Math.hypot(pl.x-p.x,pl.z-p.z)<stopD+14)
   near.push({...pl,kind:pl.ped?'ped':'player'});
  if(!near.length)return;
  let a=p;
  for(let i=0;i<stopD&&i<gap+10;i+=6){
   const b=pose(t,21+i),len=dist(a,b)||1,dx=(b.x-a.x)/len,dz=(b.z-a.z)/len;
   for(const o of near){
    const x=o.x-a.x,z=o.z-a.z,s=x*dx+z*dz,l=Math.abs(x*dz-z*dx);
    if(s< -9||s>len+9||l>12)continue;
    const ux=Math.sin(o.h||0),uz=Math.cos(o.h||0),k=Math.abs(ux*dx+uz*dz),q=Math.abs(ux*dz-uz*dx);
    const half=(o.len||.55)/2,w=(o.wid||.55)/2,span=k*half+q*w;
    const width=1.58+q*half+k*w;
    let along=s;
    if(l>width){
     // Look ahead for people and committed turning or crossing vehicles.
     // Cars travelling along the adjacent lane are not a crossing threat.
     const speed=o.speed||0,closing=-Math.sign(x*dz-z*dx)*(ux*dz-uz*dx)*speed;
     if(closing<.25||(q<.28&&o.kind!=='ped'&&o.ref?.mode!=='turn'))continue;
     const enter=(l-width)/closing;
     if(enter>(o.kind==='ped'?2.15:1.65))continue;
     along+=(ux*dx+uz*dz)*speed*enter;
     if(i+along+span<Math.max(0,t.v*enter-.65*enter*enter)-.5)continue;
    }
    if(along< -span||along>len+span)continue;
    const clearance=o.kind==='ped'?3.3:2.5;
    const face=Math.max(0,i+along-span),d=Math.max(0,face-clearance);
    // Keep the planned stand-off separate from the physical collision boundary.
    if(d<gap||d===gap&&face<(ctx.face??Infinity)){gap=d;t.risk=o.kind;ctx.face=face}
   }
   a=b
  }
  if(gap<ctx.block){ctx.block=gap;ctx.reason=t.risk==='ped'?'行人优先':'轨道占用'}
 }
 tick(dt,p,tod){
  if(this.seconds==null)this.seed(tod);
  this.time+=dt;this.seconds+=dt;
  if(this.seconds>=86400){this.seconds-=86400;this.sources.clear()}
  const m=Math.floor(this.seconds/60);
  if(this.min!==m){this.min=m;
   if(T1.departures.includes(m))for(const d of [1,-1])this.dispatch(m,d,0);
   for(let i=0;i<19;i++)for(let j=0;j<2;j++)this.queues[i][j]=Math.min(56,this.queues[i][j]+1+(i*19+m+j)%5)
  }
  for(const [key,h] of this.locks)if(this.time-h.at>.23)this.locks.delete(key);
  const visible=[];
  for(const t of this.live){
   const local=t===this.focal||dist(pose(t),p)<465;
   t.times+=dt;if(!local&&t.times<.19)continue;
   let left=t.times;t.times=0;
   const ctx={block:Infinity,reason:'',event:(name,car)=>{
    if(name==='open'&&car!==this.focal&&car.i!==endIndex(car.dir)){
     car.hold=Math.max(car.hold,Math.min(65,car.serviceStart+minuteTime(stops[car.i],car.dir)+stops[car.i].wait-this.time-2));
     car.initial=car.hold;
    }
    if(car===this.focal)this.event?.(name,car)
   },finish:car=>{if(car===this.focal)return false;car.finished=true;return true},
   take:(i,dir,room)=>{const j=dir>0?0:1,q=this.queues[i],take=Math.min(room,q[j]);q[j]-=take;return take}};
   t.staticTime=t.v<.1?t.staticTime+left||left:0;
   if(local){
    this.reserve(t,ctx);
    if(t.phase==='run'){
     t.scanIn=(t.scanIn||0)-left;
     if(t.scanIn<=0){const obs={block:Infinity};this.scan(t,obs);t.obs=obs;t.scanIn=.09}
     const obs=t.obs;
     if(obs?.block<ctx.block){
      ctx.block=obs.block;ctx.reason=obs.reason;
      ctx.hardBlock=Math.min(ctx.hardBlock??Infinity,Math.max(0,obs.face-(t.risk==='ped'?.9:.45)));
      if(t.v<.5&&obs.block<1)t.waitClear=this.time+1.15;
      obs.block=Math.max(0,obs.block-t.v*left);obs.face=Math.max(0,obs.face-t.v*left)
     }
     if(t.waitClear>this.time&&t.v<.05){ctx.block=0;if(!Number.isFinite(obs?.block))ctx.reason='确认净空'}
    }
   }
   for(const a of this.live){
    if(a===t||a.finished)continue;
    let d=(a.s-t.s)*t.dir;
    if(d<0||d>220)continue;
    if(a.dir!==t.dir&&!a.cross&&!t.cross)continue;
    if(a.dir!==t.dir&&Math.min(a.s,T1.len-a.s)>120&&Math.min(t.s,T1.len-t.s)>120)continue;
    if(a.dir!==t.dir&&t.cross)continue;
    if(d-38<ctx.block){ctx.block=Math.max(0,d-38);ctx.hardBlock=ctx.block;ctx.reason='前车间隔'}
   }
   while(left>1e-6){const step=Math.min(.05,left);advance(t,step,ctx);left-=step}
   if(!local)continue;
   visible.push(t);
   for(const u of [-10,0,10]){
    const a=pose(t,u);this.traffic.extraObstacles.push({...a,tram:true,kind:'tram',len:10,wid:2.56,speed:t.v,v:t.v,height:3.4})
   }
  }
  this.live=this.live.filter(t=>!t.finished);
  this.nearbyCars=visible;this.view.update(p,visible,dt)
 }
 dispose(){this.locks.clear();this.view.dispose()}
}
