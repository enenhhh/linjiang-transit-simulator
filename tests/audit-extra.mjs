import fs from 'node:fs';
// 4 路和平桥右转：入口绿与出口人行绿并存。真实曲线、车辆、过街积分与碰撞几何。
// node tests/road-bus-exit-crosswalk.test.mjs [--src=.../src]
import { tuneCarDriver } from '../src/road_driver.js';
import { mergeLimit } from '../src/merge_courtesy.js';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const src = process.argv.find(x=>x.startsWith('--src='))?.slice(6);
const root = src ? pathToFileURL(resolve(src)+'/') : new URL('../src/',import.meta.url);
const [{buildCity},{Traffic},{SignalSystem}]=await Promise.all(['city','traffic','signals'].map(name=>import(new URL(name+'.js',root))));
const base=buildCity(20261029), city=Object.assign(Object.create(base),{busDepots:[],depots:[]}), line=city.lines.find(l=>l.name==='4路');
const r=x=>Math.round(x*1e3)/1e3;
function scenario({dt=.1,style='normal',red=false,speed=11.0882,hurry=true,delay=0,weather="clear",front=12.7,start=8.2578}={}) {
  const signals = new SignalSystem(city);
  signals.update(200);
  const T = new Traffic(null, city, signals, {driverSeed:365102,maxBuses:0,maxPeds:0,maxBikes:0,maxCars:0,busPriority:false});
  const b = T.addRideBus(line.id, style, 'b12', false);
  const L = b.geo.lines.find(q=>q.node===515 && q.edgeOut===10595);
  assert(L && L.tt==='right' && L.edge===10280 && b.len===12);
  const e=city.edges[L.edgeOut],s=L.s-(red?front+6.3:start);
  Object.assign(b,{s,v:speed,acc:-.8469,pi:0,stopIdx:b.geo.stopAt.findIndex(q=>q.s>s),skipChance:0});
  T._placeBus(b);
  T.time = 200;T._weather=weather;
  assert.equal(signals.rawState(L.node,L.edge).color,'green');
  assert(signals.pedState(L.node,e.id)?.walk);
  if(red) {
    const raw=signals.rawState.bind(signals);
    signals.rawState=(n,edge)=>n===L.node&&edge===L.edge?{color:'red',remain:50}:raw(n,edge);
  }
  const cw = {node:L.node,edge:e.id};
  const u=e.a===L.node?city.nodeRadius(L.node)-3:e.length-city.nodeRadius(L.node)+3;
  const w=T.passengerAtCrosswalk({id:'p535'}, {cw,sd:1,u},1.5499);
  Object.assign(w,T._pedPos(w));
  T.peds.push(w);
  const walk=T._updatePed.bind(T);
  T._updatePed=(p,dt,ctx)=>{const now=r(T.time-200);if(hurry&&now>=.2&&now<=5.4)T._cwBlocked(key);if(p!==w || (!walkDone&&T.time-200>=delay-1e-6))walk(p,dt,ctx)};
  let firstContact=null,entryV=null,seen=false;

  T._vehicleSystems(b,0);let worst=-Infinity, min=Infinity, overlap=0, halted=0, firstBrake=null, clearAt=null, firstWalk=null, peakB=0, minV=Infinity, walkDone=null, absPeak=0;
  const key=L.node+':'+e.id;
  for(let i=1;i<=Math.round(26/dt);i++) {
    const oldS=b.s, oldV=b.v;
    signals.update(dt);
    T.update(dt,{weather,timeOfDay:8,grip:weather==='rain'?.75:1,player:{x:b.x,z:b.z,h:b.h,speed:b.v,len:.5,wid:.5,noHash:true}});
    const at=r(T.time-200);
    if(b.s+6.3>=L.s)entryV??=b.v;
    if(w.mode==='walk')walkDone??=at;
    if(w.mode==='cross')firstWalk??=at;
    if(!T.buses.includes(b)||!T.peds.includes(w))throw Error('removed');
    if(T.buses.length!==1||T.cars.length||T.peds.length!==1)throw Error('spawn');
    if(!walkDone) {
      const dx=w.x-b.x,dz=w.z-b.z,si=Math.sin(b.h),co=Math.cos(b.h);
      const l=Math.abs(dx*si+dz*co)-b.len/2,v=Math.abs(-dx*co+dz*si)-b.wid/2;
      const gap=Math.hypot(Math.max(0,l),Math.max(0,v))+Math.min(0,Math.max(l,v));
      min=Math.min(min,gap); if(gap<0){overlap++;firstContact??={at,v:b.v,mode:w.mode};}
    }
    worst=Math.max(worst,b.s+b.len/2+.3-L.s);if (b.s < L.sExit) {
      peakB=Math.min(peakB,(b.v-oldV)/dt);
      if(!red && b.acc < -3)firstBrake??=at;
      minV=Math.min(minV,b.v);
      if(b.v<.1)halted+=dt;
      absPeak=Math.max(absPeak,b.s-oldS);
    }
    if(b.s>L.sExit+b.len/2)clearAt??=at;
  }
  const score={start,firstContact,entryV,worst,redRuns:T.stats.redRuns,weather,initialFront:red?front:start-6.3,dt,style,hurry,delay,speed,red,min:r(min),overlap,firstBrake,halted:r(halted),peakB:r(peakB),minV:r(minV),firstWalk,walkDone,clearAt,front:r(b.s+b.len/2+.3-L.s),absPeak:r(absPeak)};
  console.log(JSON.stringify(score));
  return score;
}




{
const out=fs.openSync('../results/settled.jsonl','w');
const f=(a)=>[Math.sin(a.h),Math.cos(a.h)],r=(a)=>[-Math.cos(a.h),Math.sin(a.h)],dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
function sat(a,b){
 const d=[a.x-b.x,a.z-b.z],half=(o,k)=>(Math.abs(dot(f(o),k))*o.len+Math.abs(dot(r(o),k))*o.wid)/2;
 return Math.max(...[f(a),r(a),f(b),r(b)].map(k=>Math.abs(dot(d,k))-half(a,k)-half(b,k)));
}
function test(weather,pace,hz,v,gap,mode,load){
 const dt=1/hz,T=new Traffic(null,city,null,{driverSeed:365102,maxBuses:0,passengerRate:0});T._weather=weather;
 const b=T.addRideBus(line.id,'auto','b12',false,{pace,lane:1,horn:1}),g=b.geo,s=g.lines.find(q=>q.edge===13108).s-245;
 Object.assign(b,{pi:0,s,v,acc:0,stopIdx:g.stopAt.findIndex(q=>q.s>s),skipChance:0,laneOffset:0,laneStep:0,laneCooldown:40,_humanInspect:true,passengers:Array.from({length:load?b.capacity:0},(_,i)=>({id:i,dest:g.stopAt.at(-1).stopId}))});T._placeBus(b);
 if(b.roadEdge!==13108||b.len!==12)throw Error(b.roadEdge+' '+b.len);
 const ref={type:'car',mode:'lane',id:1397,e:city.edges[b.roadEdge],kind:'taxi',len:4.6,wid:1.8,h:b.h,y:b.y},x=b.x,z=b.z,h=b.h;
 const pos=t=>{const coasting=t<6;const cruise=Math.min(6,t)*v;t=Math.max(0,t-6);const u=mode==='static'?0:Math.max(0,v-7*t),d=gap+8.3+cruise+(mode==='static'?0:(v*v-u*u)/14);Object.assign(ref,{v:u,x:x+d*Math.sin(h),z:z+d*Math.cos(h),acc:!coasting&&u>0?-7:0})};
 T._vehicleSystems(b,0);pos(0);const init=sat(b,ref);let min=init,peak=0,halt=false,cross=false,lead=false,lateral=0,hitV=null,over=0;
 let triggerGap=null,triggerV=null,triggerA=null,post=100;for(let i=0;i<26*hz;i++){if(i===6*hz){triggerGap=sat(b,ref);triggerV=b.v;triggerA=b.acc}
  T.time+=dt;T._dt=dt;T._rebuildHash(null);T.hash.add({...ref,ref,speed:ref.v});
  const old=b.v;T._updateBus(b,dt,{weather,timeOfDay:8,grip:weather==='rain'?.75:1});
  T._vehicleSystems(b,dt);pos((i+1)*dt); lead||=b._humanDrive?.leadId==1397;
  const m=sat(b,ref);min=Math.min(min,m);if(i>=6*hz)post=Math.min(post,m);peak=Math.min(peak,(b.v-old)/dt);over=Math.max(over,(old-b.v)/dt-4.2*b._adhesion);
  lateral=Math.max(lateral,Math.abs((b.x-x)*Math.cos(h)-(b.z-z)*Math.sin(h)));
  if(m< -1e-6){cross=true;hitV=b.v;break} if(b.v<.01&&ref.v===0){halt=true;break}
 }
 if(!Number.isFinite(min)||Math.abs(init-gap)>.001)throw Error(JSON.stringify({init,gap,min}));
 fs.writeSync(out,JSON.stringify({triggerGap,triggerV,triggerA,post,weather,pace,hz,v,gap,mode,load,min,cross,hitV,halt,peak,lateral,lead,over,t:T.time,dist:b.s-s,adh:b._adhesion,driver:b.driverStyle})+'\n');
}

for(const hz of [60,20,10])for(const weather of ['clear','rain'])for(const load of [0,1])for(const pace of [2,6,10])for(const v of [2.25,5,7,9,11,13,15])for(const time of [1,1.5,2])test(weather,pace,hz,v,3+time*v,'brake',load);

}
for(const dt of [1/60,.05,.1])for(const weather of ['clear','rain'])for(const style of ['slow','normal','extreme'])for(const speed of [8,11.0882,13])for(const delay of [0,.5,1,2,3,4])for(const hurry of [true,false])scenario({dt,weather,style,speed,delay,hurry});
