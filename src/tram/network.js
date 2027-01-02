import {renew,clearing} from './priority.js';
import {FlowTramPassengers} from '../flow_tram_passengers.js';
import {accessBodiesOverlap} from '../bus_depot_access.js';
import {T1,stops,limits,clamp,pose,pos,advance,createTrain,endIndex,SPEC,tramBodyParts} from './ops.js';
import { TramView } from './view.js';
import {tramPedStopGap} from './ped_access.js';
import {tramArrivalStatus} from './public_info.js';
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const DAY=86400;
const MARGIN = 4.5;
const stopPoints=stops.map(st=>pos(st.s));
const orderedGates=limits.every((g,i)=>!i||limits[i-1].s<=g.s);
// Distant trains accumulate dt between physical updates. Reuse only the
// track pose, never a visibility decision or a clearance check.
function currentPose(t){
 const a=t._chainPose;
 if(a&&a.s===t.s&&a.dir===t.dir&&a.cross===t.cross)return a.point;
 const point=pose(t);
 const entry=a??(t._chainPose={});
 entry.s=t.s;entry.dir=t.dir;entry.cross=t.cross;entry.point=point;
 return point
}
function isLocal(t,p){
 const q=currentPose(t),dx=q.x-p.x,dz=q.z-p.z;
 return Math.abs(dx)<=465&&Math.abs(dz)<=465&&Math.hypot(dx,dz)<465;
}
const minuteTime=(st,dir)=>dir>0?st.a:st.b;
export class TramNetwork {
 constructor(traffic){
  this.traffic=traffic;this.city=traffic.city;this.locks=traffic.signals.tramLocks=new Map();
  this.live=[];this.time=0;this.serial=0;this.focal=null;this.view=new TramView(traffic.scene,this);
  this.queues=stops.map((s,i)=>[4+(i*7)%14,6+(i*3)%11]);this.sources=new Set();
  this.pending=new Map();this.runs=new Map();this.retryAt=0;this.calls=[];
  this.serviceScale=clamp(traffic.settings ? traffic.settings.timeScale||4 : 1,1,4);
  // These hooks capture the network only. Keep a fresh braking context per
  // train; neither a previous hardBlock nor a door callback can leak across.
  this._onTrainEvent=(name,car)=>{
   if(car.tripId&&(name==='stop'||name==='open'||name==='closed'||name==='depart')){
    const run=this.runs.get(car.tripId);
    if(run)this.calls.push({run,name,car,i:name==='depart'?car.i-car.dir:car.i})
   }else if(name==='open'&&car!==this.focal&&car.i!==endIndex(car.dir)){
    car.hold=Math.max(car.hold,Math.min(65,car.serviceStart+minuteTime(stops[car.i],car.dir)+stops[car.i].wait-this.time-2));
    car.initial=car.hold;
   }
   if(name==='reverse')this.complete(car);
   if(car===this.focal)this.event?.(name,car)
  };
  this._onLedgerOpen=car=>this.passengers.awaitOpen(car);
  this._onFinish=car=>{if(car===this.focal)return false;this.complete(car);car.finished=true;return true};
  this._takeQueue=(i,dir,room)=>{const j=dir>0?0:1,q=this.queues[i],take=Math.min(room,q[j]);q[j]-=take;return take};
 }
 // Bind once, before seed, regardless of which view is active.
 bindPassengerLedger(flow){if(this.seeded||this.live.length||this.runs.size)throw Error('bind tram passengers before seed');
  this.passengers=new FlowTramPassengers(this,flow);return this.passengers
 }
 nearby(p,d=23){let i=-1;for(let n=0;n<19;n++){const m=dist(p,stopPoints[n]);if(m<d){i=n;d=m}}return i}
 platform(p){
  const i=this.nearby(p,21);if(i<0||Math.abs(p.y||0)>2)return null;
  const a=stopPoints[i],x=p.x-a.x,z=p.z-a.z,k=Math.sin(a.h),l=Math.cos(a.h);
  if(Math.abs(x*l-z*k)>1.72)return null;
  const m=Math.abs(x*k+z*l);if(m>20.44)return null;
  return {i,y:m<19?.485:.48-.12*Math.ceil((m-19)/.48)}
 }
 // Local display time is derived from the session's T1 service day. Lighting
 // can change independently. Traffic supplies the absolute operating time.
 get seconds(){return this.absoluteSeconds==null?undefined:this.absoluteSeconds%DAY}
 // Keep the existing test/initialisation API without resetting the service day.
 set seconds(local){this.absoluteSeconds=this.serviceDay*DAY+local}
 get serviceDay(){return Math.floor((this.absoluteSeconds??0)/DAY)}
 _insert(i,dir,auto,kind){
  const t=createTrain(i,dir,auto,++this.serial);
  t.entityId=t.id;t.operation=kind;t.tripId=null;t.serviceId=null;t.plannedDepartureSec=null;
  t.times=0;t.serviceStart=this.time-minuteTime(stops[i],t.dir)+t.hold;
  if(this.passengers)t.load=0;
  this.live.push(t);return t
 }
 _clear(s,dir,player=false){
  // Preserve both original spacing margins and the shared terminal approach.
  if(this.live.some(t=>!t.finished&&Math.abs(t.s-s)<(t===this.focal?520:player?200:95)&&
      (t.dir===dir||t.cross||Math.min(s,T1.len-s)<115)))return false;
  // Three physical sections, as submitted to the traffic hash in tick().
  // Check both the current road snapshot and unindexed extra obstacles.
  const probe={s,dir},front=pose(probe),traffic=this.traffic;
  let parts;
  const blocks=o=>{
   if(!o||o.noHash||o.kind==='tram'||o.tram||o.ref?.tram||Math.abs(o.y||0)>2)return false;
   const r=18+Math.hypot(o.len||.55,o.wid||.55)/2;
   if(Math.abs(o.x-front.x)>r||Math.abs(o.z-front.z)>r)return false;
   const body=o.len&&o.wid&&Number.isFinite(o.h)?o:
     {x:o.x,z:o.z,h:o.h||0,len:o.len||.55,wid:o.wid||.55};
   parts??=tramBodyParts(probe);
   return parts.some(p=>accessBodiesOverlap(p,10,2.56,body,(o.kind==='ped'||o.ped) ? .9 : .45));
  };
  return !blocks(traffic.player)&&!traffic.obstacles?.some(blocks)&&!traffic.extraObstacles?.some(blocks)
 }
 add(i,dir,auto,player=false){
  if(i===endIndex(dir))dir=-dir;
  const s=stops[i].s;
  if(player){
   const here=this.live.find(a=>!a.finished&&a.dir===dir&&a.stopped===i&&
    a.phase==='open'&&a.door>=.96&&a.v===0&&Math.abs(a.s-s)<.5);
   if(here){here.auto=auto;this.focal=here;return here}
  }
  // Do not let a new practice car jump ahead of a queued departure.
  if(player&&i===endIndex(-dir)&&this.pending.size){
   for(const run of this.pending.values())if(run.dir===dir)return null;
  }
  if(!this._clear(s,dir,player))return null;
  const t=this._insert(i,dir,auto,player?'practice':'extra');
  if(player)this.focal=t;
  return t
 }
 seed(tod,scale=this.serviceScale){
  if(this.seeded)return;
  this.seeded=true;
  this.absoluteSeconds??=((tod*3600%DAY)+DAY)%DAY;
  this.serviceScale=clamp(scale,1,4);
  // Day zero may open after midnight with services dispatched on day -1.
  // Only initial reconstruction may place an entity between stops.
  // Restore in chronological order across BOTH directions. A train about
  // to finish must claim the shared approach before the opposite departure.
  // Only the departure may have to queue at its own origin.
  for(const day of [this.serviceDay-1,this.serviceDay])for(const m of T1.departures){
   const dep=day*DAY+m*60,age=(this.absoluteSeconds-dep)/this.serviceScale;
   if(age<0)break;
   for(const dir of [1,-1])if(age<minuteTime(stops[endIndex(dir)],dir))
    this.dispatch(m,dir,age,dep)
  }
  this.passengers?.flow.closeWarmTram?.(this.runs);
 }
 dispatch(m,dir,age=0,plannedDepartureSec=this.serviceDay*DAY+m*60){
  if(!T1.departures.includes(m)||(dir!==1&&dir!==-1)||
     !Number.isInteger((plannedDepartureSec-m*60)/DAY))return;
  const serviceId='tram:T1:'+dir,tripId=serviceId+'@'+plannedDepartureSec;
  const existing=this.runs.get(tripId);
  if(existing){
   if(existing.state==='pending')return this._launch(existing,0);
   return;
  }
  const run={tripId,serviceId,plannedDepartureSec,scheduleScale:this.serviceScale,dir,state:'pending',
    requestedAt:this.absoluteSeconds??plannedDepartureSec,attempts:0};
  this.runs.set(tripId,run);this.pending.set(tripId,run);
  return this._launch(run,age)
 }
 _launch(run,age){
  const {dir,tripId,plannedDepartureSec,serviceId}=run;
  run.attempts++;
  let i=endIndex(-dir);
  while(stops[i+dir]&&minuteTime(stops[i+dir],dir)<=age)i+=dir;
  if(i===endIndex(dir)){this._cancel(run,'outside-service-window');return}
  const here=stops[i],next=stops[i+dir],elapsed=age-minuteTime(here,dir);
  const wait=i===endIndex(-dir)?0:here.wait;
  const f=clamp((elapsed-wait)/(minuteTime(next,dir)-minuteTime(here,dir)-wait),0,1);
  const s=here.s+(next.s-here.s)*f;
  if(!age){
   for(const older of this.pending.values()){
    if(older===run)break;
    if(older.dir===dir){run.reason='earlier-trip';return}
   }
  }
  if(!this._clear(s,dir)){run.reason='occupied';return}
  const t=this._insert(i,dir,true,'scheduled');
  Object.assign(t,{serviceId,tripId,plannedDepartureSec,scheduleScale:run.scheduleScale});
  t.serviceStart=this.time-age;t.hold=Math.max(1,wait-elapsed-2);
  if(f>0){t.s=s;t.i+=dir;t.stopped=-1;t.phase='run';t.door=0;t.load=this.passengers?0:22+i;t.v=Math.min(5,Math.sqrt(1.8*Math.abs(next.s-s)))}
  // A mid-trip cold restore has no prior clearance time. Bound only the
  // initial velocity by the available braking distance to the first line.
  if(this.passengers&&f>0){
   for(const gate of limits){
    const gap=(gate.s-t.s)*dir-Math.max(gate.turn?36:23,this.city.nodes[gate.node]?.surfaceRadius||0)-16;
    if(gap>=0&&gap<20)t.v=Math.min(t.v,Math.sqrt(2*1.16*Math.max(0,gap-.9)));
   }
  }
  this.pending.delete(tripId);this.sources.add(tripId);
  // A newly admitted train is stationary at its origin. If this is a
  // post-dispatch admission, include it in this step's local road hash too.
  const road=this.traffic;
  if(this.syncing && road.hash && road.player && dist(pose(t),road.player)<465){
   this._submitBody(t,true)
  }
  Object.assign(run,{state:'active',reason:null,entityId:t.entityId,
   materializedAt:this.absoluteSeconds??plannedDepartureSec,seedAge:age});
  this.passengers?.claim(t,run,this.absoluteSeconds??plannedDepartureSec);
  return t
 }
 _cancel(run,reason){
  this.pending.delete(run.tripId);
  Object.assign(run,{state:'cancelled',reason,endedAt:this.absoluteSeconds})
 }
 complete(t){
  const run=this.runs.get(t.tripId);
  if(run?.state!=='active'||run.entityId!==t.entityId)return;
  if(this.inTick)this.calls.push({run,name:'finish'});
  else {run.state='completed';run.endedAt=this.absoluteSeconds;this.passengers?.finish(run,this.absoluteSeconds)}
  // A driver may turn back with the same car. Never present its new
  // direction as the previous scheduled trip or invent a return slot.
  if(t.dir!==run.dir){
   t.lastTripId=t.tripId;t.tripId=t.serviceId=t.plannedDepartureSec=null;
   t.scheduleScale=null;t.operation='turnback';t.serviceStart=this.time+t.hold;
  }
 }
 _rollDay(){
  for(const r of this.pending.values())this._cancel(r,'end-of-service-day');
  const cutoff=(this.serviceDay-1)*DAY;
  for(const [id,r]of this.runs)if(r.state!=='active'&&r.plannedDepartureSec<cutoff){
   this.sources.delete(id);this.runs.delete(id)
  }
 }
 _retry(){
  // Queued trips start from the first platform even after a long delay.
  // At most one clearance check per direction per retry interval.
  let seen=0;
  for(const r of this.pending.values()){
   const bit=r.dir===1?1:2;
   if(seen&bit)continue;
   this._launch(r,0);seen|=bit;
   if(seen===3)break
  }
 }
 eta(i,dir){return tramArrivalStatus(this,i,dir).sec??Infinity}
 // Reserve the conflict area before the tram reaches its service braking point.
 // Vehicles already committed clear first. Locks are renewed only while progressing.
 reserve(train, ctx) {
    const accessGap=tramPedStopGap(this.city,this.traffic.cwOcc,train);
    if(accessGap<ctx.block){ctx.block=accessGap;ctx.hardBlock=Math.min(ctx.hardBlock??Infinity,accessGap);ctx.reason='行人过街';}
    const remaining = (stops[train.i].s - train.s) * train.dir;
    train.priority = null;
    for (const o of limits) {
      const a = (o.s - train.s) * train.dir;
      // Only the forward bound is fixed. Never assume an upper bound on the
      // node radius behind the train; read it afresh for every candidate.
      if(a>320){if(orderedGates&&train.dir>0)break;continue;}
      const r = this.city.nodes[o.node],
        l = Math.max(o.turn ? 36 : 23, r?.surfaceRadius || 0);
      if (a < -l - 19) continue;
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
      if(train.v<.1 && a>l+12 && (train.staticTime>9 || train.panic || (!train.auto&&!train.lever)))continue;
      if(!u)this.locks.set(key,u={since:this.time});
      const claim=renew(u,train,this.city,o,l,this.time,this.traffic.signals);
      const wait=clearing(this.traffic,claim);
      const ready=claim.age>=MARGIN&&!wait;
      if(!train.priority||a<train.priority.d)train.priority={d:a,node:key,ready};
      if(!ready && pass>=0 && pass<ctx.block){
        ctx.reason=wait||'路口清空';ctx.block=pass;
        if(wait)ctx.hardBlock=Math.min(ctx.hardBlock??Infinity,pass);
      }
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
 _submitBody(t,late=false){
  const road=this.traffic;
  for(const p of tramBodyParts(t)){
   // These records are a snapshot: the shared carriage poses may advance next tick.
   const a={x:p.x,z:p.z,h:p.h,tram:true,kind:'tram',len:10,wid:2.56,speed:t.v,v:t.v,height:3.4};
   road.extraObstacles.push(a);
   if(late){
    const q={...a,ref:a};road.hash.add(q);road.obstacles.push(q)
   }
  }
 }
 _commitCalls(now){
  for(const {run,name,i,car} of this.calls){
   if(name==='finish'){run.state='completed';run.endedAt=now;this.passengers?.finish(run,now);continue}
   const planned=run.plannedDepartureSec+minuteTime(stops[i],run.dir)*run.scheduleScale;
   const call=(run.stops??=[])[i]??={planned,plannedLeave:planned+stops[i].wait*run.scheduleScale};
   if(name==='stop'){call.arrivedAt=now;call.delaySec=now-planned}
   if(name==='open'){
    call.openedAt??=now;
    this.passengers?.open(car,run,i,now);
    // Never compress physical boarding, braking or travel to make up delay.
    if(car!==this.focal&&i!==endIndex(run.dir)&&car.phase==='open'){
     // The arrival ledger keeps its published scale. Holds use the
     // original physical timetable, even across a live speed change.
     const remain=car.serviceStart+minuteTime(stops[i],run.dir)+stops[i].wait-this.time-2;
     car.hold=Math.max(car.hold,Math.min(65,remain));car.initial=car.hold
    }
   }
   if(name==='closed')call.closedAt=now;
   if(name==='depart'){
    call.departedAt=now;
    if(i===endIndex(-run.dir))run.departedAt??=now
   }
  }
  this.calls.length=0
 }
 syncSchedule(now,scale){
  if(!Number.isFinite(now))return;
  const prev=this.absoluteSeconds,day=this.serviceDay;
  if(prev!=null&&now<prev)return;
  // Explicit owner scale avoids floating-point drift on minute boundaries.
  // Standalone simulators may provide just the clock sample.
  if(Number.isFinite(scale))this.serviceScale=clamp(scale,1,4);
  else if(prev!=null&&now>prev&&this.stepDt>0)
   this.serviceScale=clamp(Math.round((now-prev)/this.stepDt*1e6)/1e6,1,4);
  this.absoluteSeconds=now;
  const flow=this.passengers?.flow;
  if(flow&&flow.tramScale!==this.serviceScale)flow.setTramScale(this.serviceScale,this);
  this._commitCalls(now);
  if(this.serviceDay!==day)this._rollDay();
  this.syncing=true;
  if(this.pending.size&&this.time>=this.retryAt){this.retryAt=this.time+.5;this._retry()}
  const m=Math.floor(this.seconds/60);
  if(this.min!==m||this.minDay!==this.serviceDay){
   this.min=m;this.minDay=this.serviceDay;
   if(T1.departures.includes(m))for(const d of [1,-1])this.dispatch(m,d,0);
  }
  this.syncing=false;this.passengers?.updateQueues()
 }
 tick(dt,p,tod){
  if(!this.seeded)this.seed(tod);
  this.stepDt=dt;this.inTick=true;
  this.time+=dt;
  // Legacy illustrative platform queues grow in physical time, not 4x demand.
  const minute=Math.floor(((this.queueStart??=this.seconds)+this.time)/60)%1440;
  if(!this.passengers&&this.queueMinute!==minute){
   this.queueMinute=minute;
   for(let i=0;i<19;i++)for(let j=0;j<2;j++)this.queues[i][j]=Math.min(56,this.queues[i][j]+1+(i*19+minute+j)%5)
  }
  // A distant update may span the 0.19 s batch plus one render tick.
  const maxClaimAge=Math.max(.23,.19+dt+1e-6);
  for(const [key,h] of this.locks){
   for(const [train,c] of h.claims)if(train.finished||!this.live.includes(train)||this.time-c.at>maxClaimAge)h.claims.delete(train);
   if(!h.claims.size)this.locks.delete(key);
  }
  const visible=[];
  for(const t of this.live){
   const local=t===this.focal||isLocal(t,p);
   t.times+=dt;if(!local&&t.times<.19)continue;
   let left=t.times;t.times=0;
   const ctx={block:Infinity,reason:'',event:this._onTrainEvent,
    ledgerOpen:this.passengers?this._onLedgerOpen:null,finish:this._onFinish,take:this._takeQueue};
   t.staticTime=t.v<.1?t.staticTime+left||left:0;
   // A scheduled train still approaches real intersections outside view.
   // Keep the same yellow/clearance interval across LOD transitions. Local
   // obstacle scans still use only bodies submitted by road simulation.
   if(local || (this.passengers&&t.tripId))this.reserve(t,ctx);
   if(local){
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
   while(left>1e-6){
    const step=Math.min(.05,left),before=t.s;
    advance(t,step,ctx);left-=step;
    // The approach distance belongs to the start of this batch.
    if(left>1e-6&&Number.isFinite(ctx.block))ctx.block=Math.max(0,ctx.block-Math.abs(t.s-before));
   }
   if(!local)continue;
   visible.push(t);
   this._submitBody(t)
  }
  this.inTick=false;
  this.live=this.live.filter(t=>!t.finished);
  this.nearbyCars=visible;this.view.update(p,visible,dt)
 }
 dispose(){
  const flow=this.passengers?.flow;
  if(flow?.tramOwner===this)flow.tramOwner=null;
  this.locks.clear();this.view.dispose()
 }
}
