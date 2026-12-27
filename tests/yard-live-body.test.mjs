/* Real 102/West operations geometry and Traffic.update, no WebGL.
 * node tests/yard-live-body.test.mjs <project root> [--baseline]
 */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root=process.argv[2]||new URL('..',import.meta.url).pathname;
const old=process.argv.includes('--baseline');
const mod=n=>import(pathToFileURL(resolve(root,'src',n+'.js')).href);
const [{buildCity},{Traffic},{yardPathPose},{accessBodiesOverlap},{SignalSystem}]=
 await Promise.all(['city','traffic','bus_depot_ops','bus_depot_access','signals'].map(mod));
const city=buildCity(20261029);
const cfg={maxCars:0,maxBuses:0,maxPeds:0,maxBikes:0,timeScale:1,driverSeed:1793,passengerRate:0};
const common={timeOfDay:12,weather:'clear',grip:1};
function use(depotId,slot,model,returning){
 const sg=new SignalSystem(city),t=new Traffic(null,city,sg,cfg);
 const depot=t._ops.depots.find(d=>d.id===depotId),gate=depot.gate;
 const plan=t._ops.plans.find(p=>p.depot===depot && p.start.edge!==gate.edge);
 assert(plan);
 t._ops.plans=[];
 const b=t._addBus(plan.line,plan.rev,0,0,model),trip={plan,depot,departure:48000,key:'real-yard-test'};
 const bay=depot.bays[slot]; assert(t._opsYard(b,trip,bay,returning));
 const y=b._yard;
 const outside={x:depot.x+55,z:depot.z-55,y:0,h:0,ped:true,noHash:true};
 return {sg,t,depot,b,trip,bay,y,outside,gate};
}
const fmt=x=>Math.round(x*1000)/1000;
function kindAt(mode,y,anchor){
 const pos=yardPathPose(y.points,anchor), p=mode.startsWith('ped')||mode==='walker';
 return {x:pos.x,z:pos.z,y:(pos.y||0)+(mode==='overhead'?8:0),h:pos.h,len:p ? .6 : 4.65,wid:p ? .6 : 1.85,kind:p?'ped':'sedan',
   ped:p,speed:0};
}
function run({id='west',slot=77,model='b12',returning=false,mode='clear',dt=.1}){
 const {sg,t,depot,b,y,outside,gate,bay}=use(id,slot,model,returning);
 // Choose a continuous straight aisle; the transverse offset in the
 // adjacent case must be genuinely adjacent, not inside the next elbow.
 let anchor=null,angle=null,score=Infinity;
 for(let s=Math.max(y.apron+24,28);s<=y.length-(returning?25:35);s++){
  const [a,b,p,q,r]=[-9,-4,0,4,9].map(d=>yardPathPose(y.points,s+d));
  const h=Math.atan2(r.x-a.x,r.z-a.z),cx=Math.cos(h),cz=-Math.sin(h);
  const drift=Math.max(...[b,p,q].map(v=>Math.abs((v.x-a.x)*cx+(v.z-a.z)*cz)));
  const curvature=18-Math.hypot(r.x-a.x,r.z-a.z);
  const error=drift+curvature+Math.abs(s-y.length*.52)*.0001;
  if(error<score) {anchor=s;angle=h;score=error;}
 }
 assert(anchor>16 && score<.6,JSON.stringify({anchor,score,len:y.length}));
 const actor=kindAt(mode,y,anchor);
 actor.h=angle;
 if(mode==='adjacent'){actor.x+=Math.cos(angle)*4.5;actor.z-=Math.sin(angle)*4.5;}
 let stop=null,release=null,firstContact=null,contacts=0,distance=0,maxStep=0,movingLimit=0,stationMoved=0,maxBrake=0,active=null;
 const started=Math.max(y.apron+2,anchor-b.len*.5-13);
 const removed=mode==='pedestrian'||mode==='walker'||mode==='car';
 for(let frame=0;frame<270/dt;frame++){
  const seconds=frame*dt,p=yardPathPose(y.points,anchor);
  // Add a person/parked car only after the controller has granted this bus a permit.
  if(active===null && y.owns && y.s>=started)active=seconds;
  if(removed&&active!==null&&seconds-active>=18&&release===null)release=seconds;
  const on=mode!=='clear'&&active!==null&&release===null;
  if(on&&mode==='walker'){
   const elapsed=seconds-active;
   const off=Math.max(-4,Math.min(4,elapsed*.95-4));
   actor.x=p.x+off*Math.cos(angle);actor.z=p.z-off*Math.sin(angle);actor.h=angle+Math.PI/2;actor.speed=off>3.999?0:.95;
  }
  const asPlayer=on&&mode==='pedestrian';
  t.extraObstacles=on&&!asPlayer?[actor]:[];
  const prev={x:b.x,z:b.z,v:b.v};
  sg.update(dt); t.update(dt,{...common,player:asPlayer?actor:outside});
  const ds=Math.hypot(b.x-prev.x,b.z-prev.z);maxStep=Math.max(ds,maxStep);distance+=ds;
  if(on&&y.s>anchor-b.len*.5-9&&y.s<anchor+10)maxBrake=Math.max(maxBrake,(prev.v-b.v)/dt);
  if(on&&b.v<.06&&Math.abs(y.s-anchor)<13&&stop===null)stop={at:seconds,s:y.s,gap:anchor-y.s};
  if(on&&mode!=='overhead'&&accessBodiesOverlap(b,b.len,b.wid,actor,-.03)){
   firstContact??={at:seconds,s:y.s, v:b.v};contacts++;
  }
  if(on&&stop&&release===null)stationMoved=Math.max(stationMoved,Math.abs(y.s-stop.s));
  if(on&&y.s>anchor-12&&y.s<anchor+8) movingLimit=Math.max(movingLimit,b.v);
  if(!b._yard){assert(t.buses.includes(b));assert(returning?b._yardParkedBay===bay:b.opsPhase==='deadhead-out');
   const r={id,slot,model,returning,mode,dt,finish:fmt(seconds+dt),anchor:fmt(anchor),
    active,release,stopped:stop&&{at:fmt(stop.at),s:fmt(stop.s),gap:fmt(stop.gap)}, contacts,firstContact,
    intervalStationary:fmt(stationMoved),maxStep:fmt(maxStep),distance:fmt(distance),movingLimit:fmt(movingLimit),maxBrake:fmt(maxBrake)};
   console.log(JSON.stringify(r));return r;
  }
 }
 throw Error(JSON.stringify({id,slot,model,returning,mode,active,stop,release,contacts,firstContact,phase:b.opsPhase,owned:y.owns,s:y.s,v:b.v}));
}
for(const dt of [.1,.05])for(const returning of [false,true]){
 const cases=returning?['clear','car','pedestrian','adjacent','overhead']:['clear','car','pedestrian','walker','adjacent','overhead'];
 const rows=cases.map(mode=>run({dt,returning,mode,slot:returning?66:77,model:returning?'b18':'b12'}));
 if(old)continue;
 const c=rows[0];
 for(const r of rows){
  assert.equal(r.contacts,0,JSON.stringify(r));
  if(r.mode==='pedestrian'||r.mode==='car'){
   assert(r.stopped?.gap>0&&r.intervalStationary<.08&&r.release&&r.finish>c.finish+5,JSON.stringify(r));
  }else if(r.mode==='adjacent'||r.mode==='overhead')assert.equal(r.finish,c.finish,JSON.stringify(r));
 }
}
