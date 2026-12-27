import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const srcarg=process.argv.find(x=>x.startsWith('--src='))?.slice(6),src=srcarg?pathToFileURL(resolve(srcarg)+'/'):new URL('../src/',import.meta.url);
const [{buildCity},{Traffic},{SignalSystem},{tuneCarDriver}]=await Promise.all(['city','traffic','signals','road_driver'].map(n=>import(new URL(n+'.js',src))));

const city = buildCity(20261029), sg = new SignalSystem(city, 7331);
const line = city.lines.find(l => l.name === '15路');
const traffic = driverSeed => new Traffic(null, city, sg, {
  driverSeed, passengerRate:0, maxBuses:0, maxCars:0, maxBikes:0, maxPeds:0, busPriority:false,
});
const L = traffic(1)._routeGeo(line.id, false).lines.find(l => l.node === 1118);
const e = city.edges[L.edge], U = city.usableLength(e), info = sg.nodes.get(L.node);
const round = v => +v.toFixed(4);
const light = () => sg.rawState(L.node, L.edge);
const result = { location:e.name, node:L.node, edge:L.edge,
  units:{t:'s from first green', v:'m/s', d:'m to stop bar from vehicle front', advance:'m on red'}, runs:[] };

function vehicle(T, kind, d, pace, horn) {
  const style = {pace, lane:1, horn};
  if (kind === 'bus') {
    const b = T._addBus(line, false, L.s - 20, 0, 'e12', 'auto', style);
    b.s = L.s - d - b.len / 2 - .3;
    b.stopIdx = b.geo.stopAt.findIndex(s => s.s > b.s);
    b.laneCooldown = 1e4; b.pi = 0;
    T._placeBus(b);
    return b;
  }
  T._pickEdgeNear = () => ({e, dir:L.dirIn, s:U - d - 4.7/2 - .3});
  assert(T._spawnCar(0, 0, 0, 1));
  const a = T.cars.at(-1);
  // 固定测试轿车的车型和动力基线，排除随机抽到卡车、摩托车等带来的差距。
  Object.assign(a, {v:0, acc:0, len:4.7, wid:1.82, kind:'sedan', lane:1, lanePos:1, lcCd:1e4,
    s:U - d - 4.7/2 - .3, route:[{edge:L.edgeOut, dirSign:L.dirOut}],
    P:{v0:1, T:1.7, s0:2, a:1.6, b:2, jUp:1.9, jDn:2.8, yellow:'smart'},
  });
  T._drivers.take(a, 'auto', style);
  tuneCarDriver(a); T._place(a); T._decide(a);
  assert.equal(a.decision.tt, 'straight');
  return a;
}
// Four live vehicles on the same signalized approach. Observe each front bumper,
 // not a timer that simply offsets an animation. Geometry is asserted once.
for(const seed of [1000,1018,1030]){
 const T=traffic(seed);
 sg.time=2*info.cycle-info.offset+(info.groups.get(L.edge)==='A'?0:info.gA+info.Y+info.R)-3;
 let d=1.2;const arr=[];
 for(const [i,kind] of ['bus','car','bus','car'].entries()){
  T.hash.clear(); const a=vehicle(T,kind,d, [5,7,4,8][i],1); arr.push({a,d,x:a.x,z:a.z,move:null}); d+=a.len+(i%2?2.85:1.85);
 }
 const fx=Math.sin(arr[0].a.h),fz=Math.cos(arr[0].a.h),observer={x:arr[0].x,z:arr[0].z,h:arr[0].a.h,ped:true,noHash:true};
 const off=arr.map(q=>Math.abs((q.x-arr[0].x)*fz-(q.z-arr[0].z)*fx));assert(Math.max(...off)<.5,JSON.stringify(off));
 const gaps=[Infinity,Infinity,Infinity];let green=null, redOver=0;const curve=[];
 for(let i=0;i<480;i++){sg.update(.05);T.update(.05,{weather:'clear',timeOfDay:12,player:observer});const phase=light().color;
  if(phase==='green')green??=T.time;
  const row={t:round(T.time),phase,v:[],d:[]};
  for(const [k,q] of arr.entries()){
   const dx=(q.a.x-q.x)*fx+(q.a.z-q.z)*fz;
   if(q.a.v>.25 && phase==='green')q.move??=T.time;
   if(phase==='red'&&q.d-dx<-.05)redOver++;row.v.push(round(q.a.v));row.d.push(round(q.d-dx));
   if(k>0){const prev=arr[k-1].a;const gap=(prev.x-q.a.x)*fx+(prev.z-q.a.z)*fz-(prev.len+q.a.len)*.5;gaps[k-1]=Math.min(gaps[k-1],gap);}
  }
  curve.push(row);if(arr.every(q=>q.move!=null)&&green!=null&&T.time>green+10)break;
 }
 const move=arr.map(q=>q.move!=null?round(q.move-green):null);const summary={seed,move,gaps:gaps.map(round),redOver};
 console.log(JSON.stringify(summary));result.runs.push({...summary,curve});assert.equal(redOver,0);assert(gaps.every(g=>g>.4));assert(move.every((v,k)=>v!==null&&(k===0||v>move[k-1])));
}
const out=process.argv.find(x=>x.startsWith('--out='))?.slice(6);if(out)writeFileSync(out,JSON.stringify(result));
