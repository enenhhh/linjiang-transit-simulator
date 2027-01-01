// 4 路和平桥右转：入口绿与出口人行绿并存。真实曲线、车辆、过街积分与碰撞几何。
// node tests/road-bus-exit-crosswalk.test.mjs [--src=.../src]
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const src = process.argv.find(x=>x.startsWith('--src='))?.slice(6);
const root = src ? pathToFileURL(resolve(src)+'/') : new URL('../src/',import.meta.url);
const [{buildCity},{Traffic},{SignalSystem}]=await Promise.all(['city','traffic','signals'].map(name=>import(new URL(name+'.js',root))));
const city=buildCity(20261029), line=city.lines.find(l=>l.name==='4路');
const r=x=>Math.round(x*1e3)/1e3;
function scenario({dt=.1,style='normal',red=false,forbidRedRight=false,speed=11.0882,hurry=true,delay=0}={}) {
  const signals = new SignalSystem(city);
  signals.update(200);
  const T = new Traffic(null, city, signals, {driverSeed:365102,maxBuses:0,maxPeds:0,maxBikes:0,maxCars:0,busPriority:false});
  const b = T.addRideBus(line.id, style, 'b12', false);
  const L = b.geo.lines.find(q=>q.node===515 && q.edgeOut===10595);
  assert(L && L.tt==='right' && L.edge===10280 && b.len===12);
  const e=city.edges[L.edgeOut],s=L.s-(red?19:8.2578);
  Object.assign(b,{s,v:speed,acc:-.8469,pi:0,stopIdx:b.geo.stopAt.findIndex(q=>q.s>s),skipChance:0});
  T._placeBus(b);
  T.time = 200;
  assert.equal(signals.rawState(L.node,L.edge).color,'green');
  assert(signals.pedState(L.node,e.id)?.walk);
  if(red) {
    const raw=signals.rawState.bind(signals);
    signals.rawState=(n,edge)=>n===L.node&&edge===L.edge?{color:'red',remain:50,allowRedRight:!forbidRedRight}:raw(n,edge);
  }
  const cw = {node:L.node,edge:e.id};
  const u=e.a===L.node?city.nodeRadius(L.node)-3:e.length-city.nodeRadius(L.node)+3;
  const w=T.passengerAtCrosswalk({id:'p535'}, {cw,sd:1,u},1.5499);
  Object.assign(w,T._pedPos(w));
  T.peds.push(w);
  let min=Infinity, overlap=0, halted=0, firstBrake=null, clearAt=null, firstWalk=null, firstFrontCross=null, peakB=0, minV=Infinity, walkDone=null, absPeak=0;
  const key=L.node+':'+e.id;
  for(let i=1;i<=26/dt;i++) {
    const oldS=b.s, oldV=b.v;
    T.time+=dt; T._dt=dt; signals.update(dt); T._rebuildHash(null);
    const at=r(T.time-200);
    T._updateBus(b,dt,{weather:'clear',timeOfDay:8});
    if(hurry && at>=.2 && at<=5.4) T._cwBlocked(key);
    if(at>=delay && !walkDone) {
      T._updatePed(w,dt);
      if(w.mode==='walk')walkDone=at;
      if(w.mode==='cross')firstWalk??=at;
    }
    if(!walkDone) {
      const dx=w.x-b.x,dz=w.z-b.z,si=Math.sin(b.h),co=Math.cos(b.h);
      const l=Math.abs(dx*si+dz*co)-b.len/2,v=Math.abs(-dx*co+dz*si)-b.wid/2;
      const gap=Math.hypot(Math.max(0,l),Math.max(0,v))+Math.min(0,Math.max(l,v));
      min=Math.min(min,gap); if(gap<0)overlap++;
    }
    if (b.s < L.sExit) {
      peakB=Math.min(peakB,(b.v-oldV)/dt);
      if(!red && b.acc < -3)firstBrake??=at;
      minV=Math.min(minV,b.v);
      if(b.v<.1)halted+=dt;
      absPeak=Math.max(absPeak,b.s-oldS);
    }
    if(b.s+b.len/2+.3>L.s+1e-4)firstFrontCross??=at;
    if(b.s>L.sExit+b.len/2)clearAt??=at;
  }
  const score={dt,style,hurry,delay,speed,red,forbidRedRight,firstFrontCross,min:r(min),overlap,firstBrake,halted:r(halted),peakB:r(peakB),minV:r(minV),firstWalk,walkDone,clearAt,front:r(b.s+b.len/2+.3-L.s),absPeak:r(absPeak)};
  console.log(JSON.stringify(score));
  return score;
}
const trials=[];
for(const dt of [.05,.1]) {
  for(const style of ['slow','normal','extreme'])for(const hurry of [true,false])trials.push(scenario({dt,style,hurry}));
  for(const speed of [0,5.5,8])trials.push(scenario({dt,speed}));
  trials.push(scenario({dt,red:true,speed:5.5,forbidRedRight:true}));
  trials.push(scenario({dt,red:true,speed:5.5}));
}
if(!src)for(const q of trials) {
  assert(q.min>.25 && !q.overlap && q.walkDone!=null,JSON.stringify(q));
  // Explicit prohibition must hold throughout. Ordinary red can permit a right turn only once the pedestrian is clear.
  if(q.red&&q.forbidRedRight)assert(q.front<=0&&q.clearAt==null,JSON.stringify(q));
  else if(q.red)assert(q.firstFrontCross>=q.walkDone&&q.clearAt>q.walkDone&&q.clearAt<26,JSON.stringify(q));
  else assert(q.clearAt>0&&q.clearAt<24,JSON.stringify(q));
  assert(q.peakB>=-4.21,JSON.stringify(q));
}
if(!src) {
  // 已离开车道、不同高度、入口红灯更近、已过横道、远处或错误横道不误刹。
  const t=new Traffic(null,city,new SignalSystem(city),{driverSeed:365102,maxBuses:0,maxPeds:0,maxBikes:0,maxCars:0});
  const b=t.addRideBus(line.id,'normal','b12',false);
  const g=b.geo,i=g.lines.findIndex(q=>q.node===515&&q.edgeOut===10595),L=g.lines[i];
  const target=L.node+':'+L.edgeOut;
  const e=city.edges[L.edgeOut],st=t._cwState(target);
  const pose=(offset,y=0)=>{
    Object.assign(b,{s:L.sExit-offset,pi:0,v:7,acc:0});t._placeBus(b);b.y=y;
  };
  const check=(limit=Infinity)=>t._busExitWalk(b,g,i,limit);
  pose(20);
  const x=t._busXZ(b,L.sExit,true), lat=t._latOn(e,x.x,x.z);
  const w={off:lat,offV:-2.5};
  st.peds.push(w);
  t.cwOcc.set(L.node+':'+L.edge,1);
  assert.equal(check(),Infinity);
  t.cwOcc.set(target,1);
  assert(check()>0 && check()<=11);
  assert.equal(check(0),Infinity);
  w.off=lat-12;
  assert.equal(check(),Infinity);
  w.off=lat;
  pose(20,8); assert.equal(check(),Infinity);
  pose(100); assert.equal(check(),Infinity);
  pose(2); assert.equal(check(),Infinity);
  pose(20); t.cwOcc.set(target,0); assert.equal(check(),Infinity);
  console.log(JSON.stringify({trials:trials.length,guardCases:8}));
}
