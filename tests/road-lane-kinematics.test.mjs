// 真实道路与 Traffic.update；去掉随机发车/生成，只给定主车、前车、会合物。
// node tests/road-lane-kinematics.test.mjs [--sweep] [--src=../before/src] [--json=/tmp/lanes.json]
import * as THREE from 'three';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const arg = k => process.argv.find(v => v.startsWith('--'+k+'='))?.slice(k.length+3);
const src = arg('src') ? pathToFileURL(resolve(arg('src'))+'/') : new URL('../src/', import.meta.url);
const load = name => import(new URL(name+'.js', src));
const [{buildCity},{Traffic},{tuneCarDriver},{obbOverlap},{BUS_TYPES,createBusMesh,createCarMesh,disposeObject3D}] =
  await Promise.all(['city','traffic','road_driver','physics','vehicles'].map(load));
const city = buildCity(20261029), line = city.lines.find(l => l.name === '15路');
const network = Object.assign(Object.create(city), {busDepots:[],depots:[]});
const make = () => new Traffic(null,network,null,{driverSeed:7331,passengerRate:0,maxCars:0,maxPeds:0,maxBikes:0,maxBuses:0,busPriority:false});
const wrap = x => Math.atan2(Math.sin(x), Math.cos(x)), deg = n => n*180/Math.PI, rnd = n => +n.toFixed(5);
const traces = {}, rows = {};
// Node 无图形设备：只替代画布 API，几何和射线仍走游戏里的 Three.js。
const noDraw = () => {};
const pixels = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
const gradient = () => ({ addColorStop: noDraw });
const ctx = new Proxy({
  createImageData: pixels, getImageData: (x, y, w, h) => pixels(w, h),
  createLinearGradient: gradient, createRadialGradient: gradient,
  measureText: text => ({ width: String(text).length * 8 }),
}, { get: (obj, key) => obj[key] ?? noDraw });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };


function checkRender(t,a,bus) {
  const m = a.mesh = bus ? createBusMesh(a.typeKey) : createCarMesh(a.kind), roll = a.roll;
  t.scene = new THREE.Scene();
  try {
    t._render(a, false, {}); t._render(a, false, {});
    assert.equal(a.roll, roll, '重复渲染不能多走轮胎里程');
    assert.equal(m.rotation.y, a.h);
    assert.equal(m.rotation.x, -(a.pitch || 0));
    if (bus) {
      const ud = m.userData, axle = ud.length / 2 - ud.type.frontOverhang;
      const front = ud.exterior.children.filter(p => p.isGroup && Math.abs(p.position.z - axle) < .001 &&
        Math.abs(p.position.y - ud.type.wheelRadius) < .001);
      assert.equal(front.length, 2);
      for (const w of front) {
        assert.equal(w.rotation.y, -a._steer);
        assert.equal(w.children[0].rotation.x, roll / ud.type.wheelRadius);
      }
      assert.equal(ud.steeringWheel.userData.spin.rotation.z, a._steer * 14);
    } else {
      const wheels = m.children.filter(w => w.geometry?.type === 'CylinderGeometry');
      assert.equal(wheels.length, 4);
      for (const w of wheels) {
        assert.equal(w.rotation.y, w.position.z > 0 ? -a._steer : 0);
        assert.equal(w.rotation.order, 'YXZ');
        assert.equal(w.rotation.x, roll / w.position.y);
      }
    }
  } finally {
    disposeObject3D(m);
    a.mesh = t.scene = null;
  }
}
let renders=0;

function run(name,{bus=false,v=3,gap=20,sp=1,dt=.05,seconds=bus?22:12,style=bus?10:5,block='',obs=-65,
  from=1,busType='b12',carKind='sedan',target='sedan',slope=false,center=false}={}) {
  const t = make(), ctx = {timeOfDay:12,weather:'clear',grip:1};
  let a,edge,off,rear,front;
  if (bus) {
    a=t._addBus(line,false,2,0,busType,'extreme',{pace:10,lane:style,horn:5}); a.ride=true;
    const L=a.geo.lines.find(l=>l.node===1118);
    edge=city.edges[L.edge]; assert.equal(edge.name,'东湖路');
    const s0=L.s-330-a.len*.5-.3;
    Object.assign(a,{v,s:s0,pi:0,stopIdx:a.geo.stopAt.findIndex(q=>q.s>s0),laneCooldown:0,_skip:false,skipChance:0});
    t._placeBus(a); assert.equal(a.roadEdge,edge.id);
    off=()=>a.laneOffset;
    const T=BUS_TYPES[a.typeKey]; front=T.length*.5-T.frontOverhang; rear=T.wheelbase-front;
  } else {
    edge=city.edges[slope?15950:center?13099:13295];
    assert.equal(edge.name,slope?'中环高架':center?'滨江北路':'南湖路');
    const truck=carKind==='truck';
    a={id:t._nid++,type:'car',kind:carKind,e:edge,dir:slope?1:-1,s:slope?14:70,lane:from,lanePos:from,v,acc:0,
      len:truck?7.2:4.7,wid:truck?2.3:1.82,mode:'lane',route:[],vf:1,latExtra:0,waitT:0,blockT:0,
      honkCd:0,panic:0,flash:0,cutT:0,lcCd:0,roll:0,P:{v0:1,T:1.7,s0:2,a:1.6,b:2,jUp:1.9,jDn:2.8}};
    t._drivers.take(a,'auto',{pace:5,lane:style,horn:4});tuneCarDriver(a);t.cars.push(a);t._place(a);
    off=()=>(a.lanePos-from)*edge.laneWidth;
    rear=truck?a.len*.5-1.4:a.len*.3;front=truck?a.len*.5-1.2:a.len*.31;
  }
  const start=a.s,yStart=a.y||0,h=a.h,x=a.x,z=a.z,fx=Math.sin(h),fz=Math.cos(h),side=bus||from?-1:1;
  const position=(distance,lat,speed=0,kind='sedan')=>({kind,len:kind==='bus'?12:4.7,wid:kind==='bus'?2.55:1.82,
    h,y:a.y||0,speed,x:x+fx*distance-fz*lat,z:z+fz*distance+fx*lat});
  const player=ctx.player={...position(obs,0),noHash:true,ped:true};
  const o=position(0,0,sp,target);
  const along=gap+(a.len+o.len)*.5;
  const marks=[];
  const row={from,target,road:edge.name,type:bus?busType:carKind,v,gap,sp,style,block,dt,lat:0,yaw:0,tangent:0,latV:0,
    rearSlip:0,rearSlipRate:0,frontSlip:0,steerLeft:0,steerRight:0,overlap:0,stoppedSlide:0,stoppedYaw:0,rollError:0,first:null,firstMove:null};
  let travelled=0,rendered=false;
  for (let i=0;i<Math.round(seconds/dt);i++) {
    const time=i*dt,dist=a.s-start,from0=off(),x0=a.x,z0=a.z,y0=a.y||0,h0=a.h;
    Object.assign(o,position(along+sp*time,0,sp,target)); t.extraObstacles.length=0;
    t.extraObstacles.push(o);
    const sidePos=side*edge.laneWidth;
    if(block==='player')Object.assign(player,position(dist-7,sidePos,a.v+1),{noHash:false,ped:false});
    if(block==='front'||block==='rear'||block==='parallel'){
      const delta=block==='front'?(a.len+4.7)/2+2:block==='rear'?-(a.len+4.7)/2-2:0;
      t.extraObstacles.push(position(dist+delta,sidePos,a.v));
    }
    if(center) {
      if(block==='rightRear'||block==='bothRear')t.extraObstacles.push(position(dist-7.5,edge.laneWidth,a.v*.42));
      if(block==='leftRear'||block==='bothRear')t.extraObstacles.push(position(dist-7.5,-edge.laneWidth,a.v*.42));
    }
    t.update(dt,ctx);
    const dx=a.x-x0,dz=a.z-z0,dy=(a.y||0)-y0, dh=wrap(a.h-h0),mid=h0+dh*.5;
    const ds=Math.hypot(dx,dz),dl=off()-from0,steer=a._steer||0;
    const sideRear=-(dx-2*rear*Math.sin(dh*.5)*Math.cos(mid))*Math.cos(mid)+(dz+2*rear*Math.sin(dh*.5)*Math.sin(mid))*Math.sin(mid);
    const sideFront=-(dx+2*front*Math.sin(dh*.5)*Math.cos(mid))*Math.cos(mid-steer)+(dz-2*front*Math.sin(dh*.5)*Math.sin(mid))*Math.sin(mid-steer);
    if(!arg('src') && ['south','right','slope','busMove'].includes(name) && Math.abs(steer)>.02 && !rendered) {
      checkRender(t,a,bus); renders++; rendered=true;
    }
    travelled+=Math.hypot(ds,dy);
    row.rearSlip+=Math.abs(sideRear); row.frontSlip+=Math.abs(sideFront);
    row.rearSlipRate=Math.max(row.rearSlipRate,Math.abs(sideRear/dt));
    row.lat=Math.max(row.lat,Math.abs(off())); row.latV=Math.max(row.latV,Math.abs(dl/dt));
    row.yaw=Math.max(row.yaw,deg(Math.abs(wrap(a.h-h))));
    row.steerLeft=Math.min(row.steerLeft,deg(steer));row.steerRight=Math.max(row.steerRight,deg(steer));
    if(ds>.001)row.tangent=Math.max(row.tangent,deg(Math.abs(wrap(Math.atan2(dx,dz)-h))));
    if(a.v<1e-7)row.stoppedSlide=Math.max(row.stoppedSlide, Math.abs(dl));
    if(ds<1e-8)row.stoppedYaw=Math.max(row.stoppedYaw,deg(Math.abs(dh)));
    if((a.lc||a._pass)&&row.first==null)row.first=time;
    if(Math.abs(off())>.03&&row.firstMove==null)row.firstMove=time;
    for(const q of t.extraObstacles)row.overlap=Math.max(row.overlap,obbOverlap(a,q)?.depth||0);
    if(block==='player')row.overlap=Math.max(row.overlap,obbOverlap(a,player)?.depth||0);
    assert(Number.isFinite(a.x+a.z+a.h+a.v+steer+off()));
    if(arg('json'))marks.push([time,a.s-start,a.v,off(),dl/dt,deg(wrap(h-a.h)),deg(steer),sideRear/dt,sideFront/dt].map(rnd));
  }
  row.dy=(a.y||0)-yStart;row.rollError=Math.abs(a.roll-travelled);row.finalOff=off();row.progress=a.s-start;row.finalV=a.v;
  for(const k in row) if(typeof row[k]==='number')row[k]=rnd(row[k]);
  if(name){rows[name]=row;traces[name]=marks;}
  return row;
}
const controls=[
  ['south',{v:3,sp:1,gap:20}],['busMove',{bus:true,v:3,gap:20,sp:1}],['far',{v:6,gap:31,sp:3}],
  ['right',{v:6,gap:31,sp:3,from:0}],
  ['slope',{slope:true,v:6,gap:31,sp:3,from:2,seconds:6}],
  ['boxed',{center:true,block:'bothRear',seconds:10}],
  ['tightTruck',{carKind:'truck',v:5.74,sp:0,gap:13.45,target:'bus',seconds:18}],
  ['crawl',{v:1.1,sp:1.1,gap:8}],
  ['busPull',{bus:true,v:1.1,gap:10,sp:0}],
  ['busRoll',{bus:true,v:11.5,gap:52,sp:4}],
];
for(const bus of [false,true])for(const block of ['parallel','rear','front','player'])
  controls.push([(bus?'bus':'car')+'_'+block,{bus,v:3,sp:1,gap:20,seconds:4,block}]);
for(const [name,c] of controls)run(name,c);
for(const [k,r] of Object.entries(rows)) console.log(k,[r.lat,r.finalOff,r.progress,r.yaw,r.tangent,r.steerLeft,r.steerRight,r.rearSlip,r.frontSlip,r.overlap,r.first,r.firstMove].join(' '));
if (arg('json')) writeFileSync(arg('json'),JSON.stringify({rows,traces}));
if(!arg('src')) {
  for (const [key,r] of Object.entries(rows)) {
    assert.equal(r.overlap,0,key+' overlap');assert.equal(r.stoppedSlide,0,key+' slide');assert.equal(r.stoppedYaw,0,key+' standstill');assert(r.rollError<.0001,key+' roll');
    if(key.includes('_')||key==='boxed'||key==='crawl') assert.equal(r.lat,0,key+' should stay in lane');
    else {
      assert(r.lat>1 && r.yaw>3 && r.steerLeft<-.5 && r.steerRight>.5,key+' steering');
      assert(r.rearSlip<.03 && r.frontSlip<.4,key+' axle slip');
    }
  }
  assert(rows.south.yaw>20 && rows.south.yaw<27,'限角导致的横滑');
  assert(rows.south.finalOff < -3 && rows.right.finalOff > 3,'左、右并线方向');
  assert(rows.busMove.lat>3.4 && Math.abs(rows.busMove.finalOff)<.04,'公交超车并回位');
  assert.equal(renders,4,'近景模型转向');
  assert(Math.abs(rows.slope.dy)>.15,'未发生坡度变化');
}
if(process.argv.includes('--sweep')){
  const out=[];
  for(const dt of [.1,.05,1/60])for(const style of [1,5,10]){
    for(const target of ['sedan','bus']) {
      for(const busType of ['b8','b12','e12','d11'])for(const [v,gap,sp] of [[0,8,0],[0,10,0],[1.1,10,0],[1.2,12,0],[2,15,0],[3,20,1],[6,31,3],[11.5,52,4]])
        out.push(run('',{bus:true,style,target,dt,v,sp,gap,busType,seconds:22}));
      for(const carKind of ['sedan','truck']) for(const from of [0,1])for(const [v,gap,sp] of [[0,6,0],[0,8,0],[1.1,10,0],[1.1,8,1.1],[3,20,1],[6,31,3],[11.5,52,4]])
        out.push(run('',{style,target,dt,v,sp,gap,from,carKind,seconds:12}));
    }
  }
  const subset=(key,arr)=>console.log(key,arr.length,arr.slice(0,3));
  const failed=out.filter(r=>r.overlap>1e-5);
  // 极低速、紧贴静止前车、已没有完整绕行距离的状态另列；这不是鼓励挤过前车。
  const stalled=out.filter(r=>r.finalV<.2&&r.lat>.05&&Math.abs(r.finalOff)>.05&&Math.abs(r.finalOff)<3.1);
  const standing=out.filter(r=>r.stoppedSlide>1e-6||r.stoppedYaw>1e-6);
  subset('overlap',failed); subset('stalled',stalled); subset('standing',standing);
  console.log('total',out.length,'moving',out.filter(r=>r.lat>.1).length,'maxYaw',Math.max(...out.map(r=>r.yaw)),'maxRear',Math.max(...out.map(r=>r.rearSlip)),'maxFront',Math.max(...out.map(r=>r.frontSlip)));
  if(!arg('src')){assert.equal(failed.length,0);assert.equal(standing.length,0);assert(out.every(r=>r.frontSlip<.6&&r.rearSlip<.45));}
}
if(process.argv.includes('--parked-pass')){
  const results=[];
  for(const dt of [.1,.05,1/60])for(const gap of [7,8,9,10,11,12,14])for(const busType of ['b8','b12','e12']){
    const r=run('',{bus:true,dt,v:1.1,gap,sp:0,busType,seconds:32});results.push(r);
    console.log(JSON.stringify({dt,gap,busType,travel:r.progress,final:r.finalOff,lat:r.lat,overlap:r.overlap,frontSlip:r.frontSlip,rearSlip:r.rearSlip}));
    if(!arg('src')){
      assert(r.overlap===0&&r.stoppedSlide===0&&r.frontSlip<.10&&r.rearSlip<.01);
      if(gap<10)assert.equal(r.lat,0,'not enough space: wait wholly in the origin lane');
      else assert(r.lat>3.4&&Math.abs(r.finalOff)<.03&&r.progress>100,'complete the safe pass and return');
    }
  }
  assert.equal(results.length,63);
}
