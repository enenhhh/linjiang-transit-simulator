// 真实控制器的低速排队、分档、堵塞消退和“游2”站后短距离并线回归。
// node tests/road-driver-edge.mjs [--src=../baseline/src] [--check] [--json=/path/to/log.json]
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
const arg = k => process.argv.find(v => v.startsWith('--'+ k +'='))?.slice(k.length+3);
const src = arg('src') ? pathToFileURL(resolve(arg('src'))+'/') : new URL('../src/', import.meta.url);
const imp = k => import(new URL(k + '.js', src));
const [{buildCity}, {Traffic}, {SignalSystem}] = await Promise.all(['city', 'traffic', 'signals'].map(imp));
const city = buildCity(20261029), check = process.argv.includes('--check');
const make = (seed,signals=null) => new Traffic(null, city, signals, {
  driverSeed:seed, passengerRate:0, maxBuses:0, maxCars:0, maxBikes:0, maxPeds:0, busPriority:false,
});
const data = {short:[],crawl:[],presets:[]}, round = n => +n.toFixed(5);
const tourist = city.lines.find(l => l.name.startsWith('游2'));
for (const type of ['d11','r10']) for (const pace of [1,5,10]) for (const phase of [0,.32,.69]) {
  const sg = new SignalSystem(city,7331), T = make(7331,sg);
  const g = T._routeGeo(tourist.id,false), k = g.stopAt.findIndex(s => s.stopId===1470);
  const st = g.stopAt[k], L = g.lines.find(l => l.node===110 && l.s > st.s);
  assert(k>=0 && L && L.tt==='left');
  const b = T._addBus(tourist,false,st.s-3,0,type,'auto',{pace,lane:pace,horn:4});
  Object.assign(b,{stopIdx:k,curStop:st.stopId,state:'closing',doorT:0});
  const dt = .05;
  sg.time = phase * (sg.nodes.get(L.node)?.cycle || 100);
  let entered=null, onEntry=null, exited=null, entryColor, drift=0;
  for (let f=1;f<=200/dt;f++) {
    const prev = b.laneOffset, v = b.v;
    T._dt=dt; T.time+=dt; sg.update(dt);
    T._updateBus(b,dt,{timeOfDay:12,weather:'clear'});
    if (!v) drift = Math.max(drift,Math.abs(prev-b.laneOffset));
    if (entered===null && b.s+b.len/2 >= L.s) {
      entered = round(T.time); onEntry=round(b.laneOffset); entryColor=sg.rawState(L.node,L.edge)?.color;
    }
    if (b.s - b.len/2 > L.sExit) {exited=round(T.time); break;}
  }
  data.short.push({type,pace,phase,entered,onEntry,goal:L.offIn,entryColor,exited,drift:round(drift),remaining:round(L.s-b.s-b.len/2),offset:round(b.laneOffset)});
}
console.log('游2：二环路振兴后路口站→路口110',JSON.stringify(data.short));
const line = city.lines.find(l => l.name==='15路');
for (const kind of ['bus','car']) for (const v of [1.3,2.1,2.5,3.5]) for (const pace of [1,5,10]) {
  const T = make(7100+pace);
  const L = T._routeGeo(line.id,false).lines.find(l => l.node===1118), e = city.edges[L.edge];
  let a;
  if (kind==='bus') a=T._addBus(line,false,L.s-320,0,'e12','auto',{pace,lane:1,horn:3});
  else {
    T._pickEdgeNear=()=>({e,dir:L.dirIn,s:city.usableLength(e)-320});
    assert(T._spawnCar(0,0,0,1)); a=T.cars[0];
  }
  const dt = .05;
  Object.assign(a,{v,acc:0,lcCd:1e4,laneCooldown:1e4});
  const fx=Math.sin(a.h),fz=Math.cos(a.h),x=a.x,z=a.z,start=a.s;
  const ref={kind:'sedan',len:4.7,wid:1.82,h:a.h,y:a.y};
  T.extraObstacles.push(ref);
  let gap=8, pos=8+(a.len+ref.len)/2, minGap=8, maxError=0, flips=0, sign=0, stopV=NaN, stopGap=NaN, restartV=NaN;
  for(let i=0;i<85/dt;i++) {
    const t=i*dt;
    ref.speed=t<46?v:t<49?Math.max(0,v*(49-t)/3):t<60?0:Math.min(v,(t-60)*1.3);
    ref.x=x+fx*pos;ref.z=z+fz*pos;
    // 观察员跟车，避免把远车降频积分与近车混在一起。
    T.update(dt,{weather:'clear',timeOfDay:12,player:{x:a.x,z:a.z,ped:true,noHash:true,h:0}});
    pos+=ref.speed*dt;
    gap=pos-(a.s-start)-(a.len+ref.len)/2;
    minGap=Math.min(minGap,gap);
    if(t>=30 && t<45) {
      maxError=Math.max(maxError,Math.abs(a.v-v));
      if(Math.abs(a.acc)>.1) { if(sign && sign!==Math.sign(a.acc)) flips++; sign=Math.sign(a.acc); }
    }
    if (i===59/dt) {stopV=round(a.v);stopGap=round(gap);}
    if (i===76/dt) restartV=round(a.v);
    assert(Number.isFinite(a.v+a.acc+gap));
  }
  data.crawl.push({kind,v,pace:a.driverStyle?.pace??a.efficiency??a.pers,maxError:round(maxError),minGap:round(minGap),flips,stopV,stopGap,restartV});
}
console.log('步行速度跟车→前车停止→重新起步', JSON.stringify(data.crawl));
// 固定同一初始牌、车型和路线，检查五档的空路起步强弱、蠕行稳定性互不冲突。
for (const mode of ['slow','gentle','normal','brisk','extreme','auto']) {
  const T=make(4939), b=T.addRideBus(line.id,mode);
  const L=b.geo.lines.find(l=>l.node===1118), start=L.s-320;
  const style=b.driverStyle;
  const reset=()=>{
    Object.assign(b,{s:start,v:0,acc:0,pi:0,stopIdx:b.geo.stopAt.findIndex(q=>q.s>start),laneCooldown:1e4,skipChance:0});
    T._placeBus(b);
  };
  const tick=()=>T.update(.05,{weather:'clear',timeOfDay:12,player:{x:b.x,z:b.z,ped:true,noHash:true,h:0}});
  reset();
  for (let i=0;i<100;i++) tick();
  const v5=round(b.v);
  reset(); b.v=2.1;
  const fx=Math.sin(b.h),fz=Math.cos(b.h),x=b.x,z=b.z;
  const car={kind:'sedan',len:4.7,wid:1.82,h:b.h,y:b.y,speed:2.1};
  T.extraObstacles.push(car);
  let min=Infinity,max=-Infinity,previous=0,flips=0;
  for(let i=0;i<900;i++) {
    const distance=8+(b.len+car.len)/2+i*.05*car.speed;
    car.x=x+fx*distance;car.z=z+fz*distance;
    tick();
    assert.equal(b.driverStyle,style);
    if(i>=600) {
      min=Math.min(min,b.v); max=Math.max(max,b.v);
      if(Math.abs(b.acc)>.1){if(previous&&previous!==Math.sign(b.acc))flips++;previous=Math.sign(b.acc);}
    }
  }
  data.presets.push({mode,style,v5,vMin:round(min),vMax:round(max),flips});
}
console.log('五档+自动：同司机在空路起步及队列跟车',JSON.stringify(data.presets));
if (arg('json')) writeFileSync(arg('json'),JSON.stringify(data));
if (check) {
  for(const [i,row] of data.presets.entries()) {
    assert(Math.abs(row.vMax-2.1)<.03 && Math.abs(row.vMin-2.1)<.03 && row.flips===0,JSON.stringify(row));
    if (i>0 && i<5) {
      const last=data.presets[i-1];
      assert(last.v5<row.v5 && last.style.lane===row.style.lane && last.style.horn===row.style.horn);
    }
  }
  for(const row of data.short) {
    assert(row.exited && row.entryColor!=='red' && Math.abs(row.onEntry-row.goal)<.55 && row.drift===0,JSON.stringify(row));
  }
  for(const row of data.crawl) {
    assert(row.maxError <.03 && row.flips===0 && row.minGap>1 && row.stopV===0 && Math.abs(row.restartV-row.v)<.08,JSON.stringify(row));
  }
}
