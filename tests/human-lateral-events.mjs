// Replays on genuine Donghu Road (15路) and Binjiang North Road. The neighbour
// traces are prescribed inputs, identical between builds. Actors and body
// measurements use the real traffic integrator.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const arg=k=>process.argv.find(s=>s.startsWith('--'+k+'='))?.split('=')[1];
const src=arg('src')?pathToFileURL(resolve(arg('src'))+'/'):new URL('../src/',import.meta.url);
const [{buildCity},{Traffic},{tuneCarDriver},{obbOverlap}]=await Promise.all(['city','traffic','road_driver','physics'].map(m=>import(new URL(m+'.js',src))));
const base=buildCity(20261029),city=Object.assign(Object.create(base),{busDepots:[],depots:[]}),line=city.lines.find(l=>l.name==='15路');
const make=()=>new Traffic(null,city,null,{driverSeed:7331,maxCars:0,maxPeds:0,maxBuses:0,maxBikes:0,passengerRate:0,busPriority:false});
const R=x=>Math.round(x*10000)/10000,rows=[],traces={};
function point(a,d,lat){const c=Math.cos(a.h),s=Math.sin(a.h);return {x:a.x+d*s-lat*c,z:a.z+d*c+lat*s,h:a.h,y:a.y||0};}
for(const dt of [.1,1/30,1/60])for(const mode of ['steady','pullsAway','emergencyRear']){
 const t=make(), bus=mode!=='emergencyRear'; let a,e;
 if(bus){
 a=t._addBus(line,false,2,0,'b12','extreme',{pace:10,lane:10,horn:5});a.ride=true;
 const L=a.geo.lines.find(l=>l.node===1118);e=city.edges[L.edge];const start=L.s-330-a.len*.5-.3;
 Object.assign(a,{v:7,s:start,stopIdx:a.geo.stopAt.findIndex(q=>q.s>start),pi:0,skipChance:0,laneCooldown:0});t._placeBus(a);
 }else{
 e=city.edges[13099];a={id:101,type:'car',kind:'sedan',e,dir:-1,s:70,lane:0,lanePos:0,v:7,acc:0,len:4.7,wid:1.82,mode:'lane',route:[],vf:1,latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:1e4,roll:0,P:{v0:1,T:1.7,s0:2,a:1.6,b:2,jUp:1.9,jDn:2.8}};
 t._drivers.take(a,'auto',{pace:5,lane:5,horn:4});tuneCarDriver(a);t.cars.push(a);t._place(a);
 a.lc={from:0,target:1,phase:'signal',started:0,t:0,mandatory:true};
 }
 const at={...a},ctx={player:{...point(at,-35,0),noHash:true,ped:true},weather:'clear',timeOfDay:12};
 const lead={id:301,kind:'sedan',len:4.7,wid:1.82,speed:2,acc:0,...point(at,24+(a.len+4.7)*.5,0)};
 const threat={id:901,kind:'sedan',len:4.7,wid:1.82,speed:0};
 let actualLead=24+(a.len+4.7)*.5,was='',entered=null,returned=null,intent=null,sawAbort=false,collide=0,peak=0;
 const startS=a.s,frames=[],events=[];
 for(let i=0;i<Math.round((bus?20:6)/dt);i++){
  const time=i*dt;t.extraObstacles.length=0;
  if(bus){
   if(mode==='pullsAway'&&time>=1.5){lead.acc=4;lead.speed=Math.min(19,lead.speed+lead.acc*dt);}
   Object.assign(lead,point(at,actualLead,0));t.extraObstacles.push(lead);actualLead+=lead.speed*dt;
  }else if(entered!==null&&time>=entered+.20&&time<entered+2.7){
   // A vehicle from a side access is now level with ego in its target lane.
   // Use a scripted adjacent body and hold its along-road motion equal to ego;
   // no overlap exists when this obstruction first enters the mirror.
   Object.assign(threat,point(at,a.s-startS,e.laneWidth),{speed:a.v});t.extraObstacles.push(threat);
  }
  t.update(dt,ctx);
  const phase=bus?(a._pass?.phase||'none'):(a.lc?.returning?'abort':a.lc?.phase||'none'), off=bus?a.laneOffset:a.lanePos*e.laneWidth;
  if(phase!==was){events.push([R(time),phase]);was=phase}
  if(phase==='signal')intent??=time;
  if(phase===(bus?'out':'move'))entered??=time;
  if(entered!==null&&phase==='none')returned??=time;
  sawAbort ||= phase==='abort';peak=Math.max(peak,Math.abs(off));
  for(const o of t.extraObstacles)collide=Math.max(collide,obbOverlap(a,o)?.depth||0);
  frames.push([R(time),phase,R(a.v),R(off),R(a.h),R(lead.speed),R(actualLead-(a.s-startS)-(a.len+lead.len)*.5),a._laneMirror?.reason??'',a._laneMirror?.predRear??null]);
 }
 const row={dt,mode,events,entered,returned,sawAbort,maxOverlap:R(collide),peak:R(peak),final:R(bus?a.laneOffset:a.lanePos*e.laneWidth)};
 rows.push(row);traces[mode+'/'+dt]=frames;
}
console.log(JSON.stringify(rows));if(arg('out'))writeFileSync(arg('out'),JSON.stringify({rows,traces}));
if(!arg('src')){
 for(const r of rows){assert.equal(r.maxOverlap,0,JSON.stringify(r));assert(r.entered!==null,JSON.stringify(r));
   if(r.mode==='emergencyRear')assert(r.sawAbort&&r.final===0,JSON.stringify(r));
   else assert(r.returned!==null&&Math.abs(r.final)<.05,JSON.stringify(r));
 }
}
