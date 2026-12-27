// node tests/road-rolling-clearance.test.mjs [--src=../bussim/src]
// 北环路 × 学海南路，113 路无灯斜交口；以 1507 源码为对照时只记录未修改逻辑的结果。
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const before = process.argv.find(x => x.startsWith('--src='))?.slice(6);
const base = before ? pathToFileURL(resolve(before) + '/') : new URL('../src/', import.meta.url);
const mod = name => import(new URL(name + '.js', base));
const [{ buildCity }, { Traffic }, { SignalSystem }] =
  await Promise.all(['city','traffic','signals'].map(mod));
const city = buildCity(20261029), sg = new SignalSystem(city);
const t = new Traffic(null, city, sg, { driverSeed: 365102, maxBuses: 0, maxCars: 0, maxPeds: 0, maxBikes: 0, passengerRate: 0 });
let serial = 0;
function car(node, from, to, lane, truck = false, distance = .05) {
  const e = city.edges[from], edge = city.edges[to];
  const dir = e.b === node ? 1 : -1, out = edge.a === node ? 1 : -1;
  const len = truck ? 7.2 : 5.35, wid = truck ? 2.30 : 2;
  const a = { e, dir, lane, lanePos: lane, len, wid, id: ++serial, v: 0, vf: 1, type: 'car',
    s: city.usableLength(e) - len * .5 - .3 - distance, mode: 'lane', kind: truck ? 'truck' : 'van',
    latExtra: 0, waitT: 0, blockT: 0, honkCd: 0, panic: 0, flash: 0, cutT: 0, lcCd: 1000,
    P: { v0: 1, T: 1.7, s0: 2, a: 1.6, b: 2, p: .3, th: .3, cool: 10, honk: 3.5, yellow: 'smart' },
    route: [{ edge: to, dirSign: out }], decision: { node, edge, dir: out, tt: city.turnType(node, e, dir, lane, edge, out) } };
  t._place(a);
  return a;
}

const node = 2270, left = truck => car(node,10748,916,0,truck), through = (i,truck) => car(node,916,11773,i,truck);
assert(!sg.isSignalized(node));
function margin(a,b) {
  const dx = b.x-a.x, dz = b.z-a.z, c = Math.abs(Math.cos(a.h-b.h)), s = Math.abs(Math.sin(a.h-b.h));
  return Math.max(Math.abs(dx*Math.cos(a.h)-dz*Math.sin(a.h)) - (a.wid + b.wid*c + b.len*s)/2,
    Math.abs(dx*Math.sin(a.h)+dz*Math.cos(a.h)) - (a.len+b.len*c+b.wid*s)/2);
}
const r = n => +n.toFixed(3);
// 独立于预约判别，按生产插值密采四个角：入弯前、轨迹各段、车尾清空。
// 记录横向投影；任意一次早放，之后所有左转姿态都须与全部直行姿态分隔。
function projections(a, axis) {
  const d = a.decision, out = t._outLane(a, d);
  const pts = city.turnCurve(d.node, a.e, a.dir, a.lane, d.edge, d.dir, out);
  const pose = { pts, cum: [0], pi: 0 }, samples = [];
  const fx = Math.sin(axis), fz = Math.cos(axis);
  const add = (s,p) => {
    const x = Math.sin(p.h), z = Math.cos(p.h);
    const corners = [];
    for (const k of [-1,1]) for (const j of [-1,1]) {
      const u = p.x + (k*a.len*x-j*a.wid*z)/2;
      const v = p.z + (k*a.len*z+j*a.wid*x)/2;
      corners.push(fx*v-fz*u);
    }
    samples.push({s,lo:Math.min(...corners),hi:Math.max(...corners),mid:fx*p.z-fz*p.x});
  };
  add(-.1, a);
  for (let i=1; i<pts.length; ++i)
    pose.cum.push(pose.cum[i-1] + Math.hypot(pts[i].x-pts[i-1].x,pts[i].z-pts[i-1].z));
  for (let i=1; i<pts.length; ++i) for (let k=0; k<=80; ++k) {
    const s = pose.cum[i-1] + (pose.cum[i]-pose.cum[i-1])*k/80;
    add(s,t._turnPos(pose,s,{}));
  }
  for (const s of [0,a.len/2+2]) add(pose.cum.at(-1)+s,city.laneCenter(d.edge,d.dir,out,s));
  return samples;
}
let released = 0, protectedCorners = 0, checked = 0, minFuture = Infinity;
for(const dt of [.05,.1]) for(const truck of [false,true]) for(const straightTruck of [false,true]) {
 const L = left(truck), A=[0,1,2,3].map(i=>through(i,straightTruck)), start=t.time;
 const curve = projections(L,A[0].h);
 const lanes = A.map(a=>Math.min(...projections(a,a.h).map(x=>x.lo)));
 // Speed-independent service check, independent of reservationConflict/clearAfter.
 // Use the independently sampled straight envelope and the rotating vehicle's entire bounding circle.
 // Interpolate the LAST clearance, including any return of the curve into the corridor.
 const outer = lanes[2] - Math.hypot(L.len,L.wid)/2 - .5;
 let lastCross = null;
 for(let j=1;j<curve.length;j++){
   const p=curve[j-1],q=curve[j];
   if(p.mid>=outer && q.mid<outer)
     lastCross=p.s+(q.s-p.s)*(p.mid-outer)/(p.mid-q.mid);
 }
 assert(Number.isFinite(lastCross),'fixture has no transverse sweep clearance');
 const rearClearM=lastCross+2; // existing rear protection, metres along the actual arc
 let opportunity=null;
 L.waitT=60;
 t.cars.push(L,...A);
 assert(t._rcRequest(L,node,.05).granted);
 for(const a of A)assert(!t._rcRequest(a,node,.05).granted);
 let exit = null, finished = null, min=Infinity;
 const granted=[],sAt=[],lineAt=[];
 // Each immutable vehicle/出口 pair must finish this exact junction. A faster first vehicle
 // may leave its target street before the last arrives; never count a later random revisit.
 const journeys=[L,...A].map((v,i)=>({v,from:v.e.id,to:i===0?916:11773,
   dir:v.decision.dir,wasCrossing:false,at:null}));
 for(let frame=0;frame<45/dt;frame++) {
  for(const j of journeys) j.wasCrossing=j.v.mode==='turn' && j.v.jn===node;
  sg.update(dt);
  t.update(dt,{player:{...city.nodes[node],ped:true,noHash:true},timeOfDay:17});
  const now=r(t.time-start);
  // Measured after the complete physics tick. Allow one subsequent arbitration tick.
  if(opportunity==null && L.mode==='turn' && L.ts>=rearClearM)opportunity=now;
  if(!t.roadControl.isGranted(node,L.id))exit??=now;
  for(const [i,a] of A.entries()) {
   if(t.roadControl.isGranted(node,a.id)&&granted[i]==null) {
    granted[i]=now; sAt[i]=L.mode==='turn'?r(L.ts):null;
    if (L.mode === 'turn') {
      released++;
      assert(t.roadControl.isGranted(node,L.id), '左转预约本身不能提前撤销');
      for (const q of curve) if (q.s >= L.ts) {
        minFuture = Math.min(minFuture,lanes[i]-q.hi);
        checked++;
      }
    }
   }
   if(a.mode==='turn'&&a.jn===node) {
    assert(t.roadControl.isGranted(node,a.id));
    lineAt[i]??=now;
   }
   min=Math.min(min,Math.max(margin(L,a),margin(a,L)));
  }
  for(const j of journeys) if(j.at==null && j.v.e.id!==j.from){
    assert(j.wasCrossing && j.v.mode==='lane' && j.v.e.id===j.to && j.v.dir===j.dir,
      '车须从指定进口经实测路口进入正确出口方向；不得用后续绕行或路侧瞬移补记');
    j.at=now;
  }
  if(journeys.every(j=>Number.isFinite(j.at))){finished=now;break;}
 }
 console.log(JSON.stringify({dt,truck,straightTruck,exit,granted,sAt,lineAt,finished,firstTargetAt:journeys.map(j=>j.at),min:r(min)}));
 assert(finished&&exit&&granted.length===4&&min>.5);
 if(!before) {
   assert(granted[3]<granted[2]&&granted[2]<granted[1]&&granted[1]<granted[0], '应按外道到内道逐步清空');
   assert(Number.isFinite(opportunity) && Number.isFinite(sAt[2]) && granted[2] < exit,
     '113 路的第三道必须在左转仍持有路权时，依据真实弧长获得预约');
   assert(granted[2] <= opportunity+dt+.00001,
     '第三道尾部安全余量已足，不得再多等一个完整路权周期');
   assert(lineAt[2] < exit,'不只发出预约，第三道前车须在左转放权前实际进入路口');
   console.log(JSON.stringify({rearClearM:r(rearClearM),opportunity,grant:granted[2],
     arcAtGrant:sAt[2],entered:lineAt[2],leftReleased:exit,oldLeadSeconds:r(exit-granted[2])}));
   if(truck&&straightTruck)assert.equal(granted[0],exit,'两辆长货车的最内道保留整段保护');
 }
 while(t.cars.length)t._despawn(t.cars,0);
}
if (!before) {
  assert(released>=30 && minFuture>=.5);
  const { reservePath, reservationConflict, bookedTurnMatches } = await mod('junction_paths');
  const L = left(false), S = through(2,false);
  const reserve = (a,c=city,changing=false) => reservePath(c,node,a,t._outLane(a,a.decision),changing);
  const T = reserve(L), R = reserve(S);
  const blocked = (travel,q=T,p=R) => reservationConflict({plan:p,travel:0},{plan:q,travel});
  assert.equal(blocked(33),true);
  assert.equal(blocked(34),false);
  assert.equal(blocked(0),true,'不同车次不继承上一辆的清空结果');
  assert.equal(reservationConflict({plan:T,travel:0},{plan:R,travel:60}),true, '直行占用时不让左转抢行');
  assert(blocked(NaN) && blocked(Infinity) && blocked(-1));
  assert(blocked(60,T,reserve(through(0,true))) === false);
  const lo = Math.min(...projections(S,S.h).map(x=>x.lo));
  for (const q of projections(L,S.h)) if(q.mid<lo && q.hi>=lo) {
    assert(blocked(q.s),'车心已离开而侧面/车尾仍压线');
    protectedCorners++;
  }
  assert(protectedCorners>10);

  // 最后一段回折到原冲突车道：不可凭当前点或第一次离开就放行。
  const fake = { ...T, pts:[...T.pts,T.pts[4],T.pts.at(-1)], pairs:new WeakMap(), clearances:null };
  assert(blocked(60,fake));
  const committed = {...L,mode:'turn',jn:node,pts:T.pts,outLane:0};
  assert(bookedTurnMatches(T,committed,0));
  assert(!bookedTurnMatches(T,{...committed,pts:fake.pts},0));
  assert(!bookedTurnMatches(T,{...committed,latExtraOut:.01},0));
  assert(!bookedTurnMatches(T,committed,.02));
  assert(!bookedTurnMatches(T,{...committed,outLane:1},0));
  assert(!bookedTurnMatches(T,{...committed,len:7.2},0));

  const modified = flags => ({ ...L, e:{...L.e,...flags} });
  const cases = [
    reserve({...L,len:12}), reserve({...L,wid:3}), reserve({...L,hOff:.1}),
    reserve({...L,latExtra:.3}), reserve({...L,lanePos:.5}), reserve(L,city,true),
    ...[{gradeSep:true},{grade:1},{roundaboutRole:'ring'},{ramp:true},{busLane:true},{cls:'expressway'}]
      .map(q=>reserve(modified(q))),
    reserve(L,{ ...city,usableLength:()=>1 }),
    reserve(L,{ ...city,nodes:{ [node]:{...city.nodes[node],roundaboutId:1} } }),
    ...[null,[],[{x:0,z:0}],T.pts.map(p=>({...p,y:6})),T.pts.map(p=>({...p,x:NaN}))]
      .map(pts=>reserve(L,{...city,turnCurve:()=>pts})),
  ];
  for (const q of cases) { assert(q.node==null); assert(blocked(60,q)); }
  // 真正合并到 916 外侧的同出口也不能抢直行道；左转仍保有独占权。
  assert(blocked(60,T,reserve(car(node,11773,916,0,false))));
  assert(blocked(60,T,T));
  assert(blocked(60,T,reserve({...S,latExtra:.1})));
  // 由控制器验证：暂停/等待年龄本身不能腾出通行空间。
  assert(t._rcRequest(L,node,.05).granted);
  assert(!t._rcRequest(S,node,.05).granted);
  const same = left(false);
  assert(!t._rcRequest(same,node,.05).granted);
  t.roadControl.advance(3600);
  assert(!t._rcRequest(S,node,.05).granted);
  assert(!t._rcRequest(same,node,.05).granted);
  for(const a of [same,S,L])t._rcRelease(a);
  assert.deepEqual(t.roadControl.snapshot(node),{node,granted:[],waiting:[]});
  console.log(JSON.stringify({released,checked,minFuture:r(minFuture),protectedCorners,blockedFallbacks:cases.length}));
}
