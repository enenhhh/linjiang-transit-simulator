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
  T._updatePed=(p,dt,ctx)=>{if(p!==w || (!walkDone&&T.time-200>=delay-1e-6))walk(p,dt,ctx)};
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


for(const start of [8.2578,56.3])for(const weather of ['clear','rain'])for(const style of ['slow','normal','extreme'])for(const speed of [8,11.0882,13])for(const delay of [0,1,2,3,4,5,6,7])scenario({dt:1/60,start,weather,style,speed,delay,hurry:false});

{
const  line = city.lines.find(l => l.name === '社区21');
const style = { pace:5, lane:5, horn:4 };
function trial(dt, speed=0, delay=5,window=12) {
  const T = new Traffic(null,city,null,{driverSeed:365102, maxBuses:0, maxCars:0, maxBikes:0, maxPeds:0});
  const find = rev => T._routeGeo(line.id,rev).lines.find(l => l.node===1292 && l.edge===540 && l.tt==='left');
  const rev = !find(false), L = find(rev), e = city.edges[L.edge];
  assert.equal(e.name,'新华路');
  assert.equal(e.lanes,3);
  const b = T._addBus(line,rev,L.s - 32.4,0,'b12','auto',style);
  Object.assign(b,{v:0,acc:0,stopIdx:b.geo.stopAt.findIndex(s=>s.s>b.s),laneCooldown:1e4});
  T._placeBus(b);
  const U=city.usableLength(e), pos=U+b.s-L.s, h=b.h, dir=L.dirIn;
  const car=(s,lane,v=0) => {
    const a = {id:T._nid++, type:'car', kind:'sedan', e, dir, s, lane, lanePos:lane, v, acc:0,
      len:4.7, wid:1.82, mode:'lane', route:[], vf:1, latExtra:0, waitT:0, blockT:0, honkCd:0,
      panic:0, flash:0, cutT:0, lcCd:1e4, P:{v0:1, T:1.7, s0:2, a:1.6, b:2, jUp:1.9, jDn:2.8}};
    T._drivers.take(a,'auto',style); tuneCarDriver(a); T.cars.push(a); T._place(a);
    return a;
  };
  const side=car(pos,1), trail=car(pos-16.35,1,speed), unrelated=car(pos-18,0);
  let first=null, entry=null, min=Infinity, maxSide=0, released=false, minRear=Infinity;
  const ctx={timeOfDay:8,weather:'clear'};
  // 先停稳排队，再让并排车驶离；后车正常跟驰，不能占用公交的目标空位。
  for (let i=0;i<(delay+window)/dt;i++) {
    T.time+=dt; T._dt=dt;
    if (T.time>delay) { side.v=4; side.s+=side.v*dt; T._place(side); }
    T._rebuildHash(null);
    if (Number.isFinite(mergeLimit(trail,T.time))) {
      first??=T.time;
      min=Math.min(min,mergeLimit(trail,T.time));
    } else if(first!==null) released=true;
    if (speed || T.time<=delay) {
      assert.equal(mergeLimit(side,T.time),Infinity);
      assert.equal(mergeLimit(unrelated,T.time),Infinity);
    }
    if (T.time>delay&&!speed) {
      T._updateLaneAgent(trail,dt,ctx);
      T._place(trail);
    }
    const was=b.laneStep, oldV=b.v, oldX=b.laneOffset;
    T._updateBus(b,dt,ctx);
    if (oldV===0 && b.v===0) assert.equal(b.laneOffset,oldX);
    if (T.time<=delay) assert.equal(b.laneOffset,0);
    if (was===0 && b.laneStep<0 && !entry) entry={t:T.time, side:side.s-(U+b.s-L.s)-(b.len+side.len)/2, rear:(U+b.s-L.s)-trail.s-(b.len+trail.len)/2};
    if (b.laneOffset<-.5) minRear=Math.min(minRear,(U+b.s-L.s)-trail.s-(b.len+trail.len)/2);
    maxSide=Math.max(maxSide,-b.laneOffset);
    if (speed && T.time>delay) break;
    if (b.s>L.s) break;
  }
  return {window,finalS:b.s-L.s,offset:b.laneOffset,lane:b.laneStep,dt,speed,delay,first,entry,min,maxSide,released,minRear};
}
for(const dt of [1/60,.05,.1])for(const window of [12,24,40])console.log(JSON.stringify(trial(dt,0,5,window)));
}
