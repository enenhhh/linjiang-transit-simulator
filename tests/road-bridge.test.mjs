// 和平桥回归：复现卡住的变道、已压线的占道、停靠车辆绕行和真实信号。
// node tests/road-bridge.test.mjs
import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {tuneCarDriver} from '../src/road_driver.js';
import {Traffic} from '../src/traffic.js';
import {SignalSystem} from '../src/signals.js';
import {signalPlacements} from '../src/city_props.js';
const city = buildCity(), end=515, e=city.edges[280], U=city.usableLength(e);
const make = (signals=null) => new Traffic(null,city,signals,{driverSeed:456789,passengerRate:0,maxCars:0,maxBuses:0,maxPeds:0,maxBikes:0,busPriority:false});
function car(t,edge,next,lane,distance,style=5) {
  const e=city.edges[edge], ne=city.edges[next], dir = e.b===end ? 1 : -1;
  const a = {id:t._nid++,type:'car',kind:'van',e,dir,lane,lanePos:lane,mode:'lane',v:0,vf:1,acc:0,
    len:5.3,wid:2,latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:0,
    s:city.usableLength(e)-2.65-.3-distance,route:[{edge:next,dirSign:ne.a===end?1:-1}],
    P:{v0:1,T:1.7,s0:2,a:1.6,b:2,jUp:1.9,jDn:2.8,p:.3,th:.3,cool:10,honk:3.5,yellow:'smart'}};
  t._drivers.take(a,'auto',{pace:style,lane:style,horn:4}); tuneCarDriver(a);
  t._place(a); t._decide(a); t.cars.push(a);
  return a;
}
const round=n=>+n.toFixed(2);
function run(mode,dt=.05,gap=9,style=5){
 const t=make(), pass=mode.startsWith('pass');
 const a = car(t,280,10280,pass?2:1,pass?Math.min(U-14,180):6.36,style);
 if (!pass) {
   const time=mode==='mid'?1.24:.2, k=time/3;
   const lanePos=1-(k*k*k*(k*(6*k-15)+10));
   Object.assign(a,{lanePos,lc:{target:0,from:1,phase:'move',dur:3,t:time,latV:0,mandatory:false},waitT:24});
   a.lcCd=1e3;
   t._place(a);
 }
 const isBus=mode==='passBus';
 const obs = {kind:isBus?'bus':'taxi',len:isBus?12:4.6,wid:isBus?2.55:1.8,speed:0};
 const pos = pass?a.s+(a.len+obs.len)/2+gap:U-obs.len/2-.35;
 Object.assign(obs,city.laneCenter(e,-1,pass?2:0,pos)); t.extraObstacles.push(obs);
 if (mode==='passBlocked') t.extraObstacles.push({...obs,...city.laneCenter(e,-1,1,a.s)});
 let moved=null,passed=null,cleared=null,drift=0,overlap=0,held=0,min=Infinity,open=false;
 for(let i=0;i<Math.round(25/dt);i++){
   if(mode==='mid'&&i*dt>=8) {t.extraObstacles.length=0;open=true;}
   const v=a.v, lp=a.lanePos, x=a.x,z=a.z;
   t.update(dt,{player:{x,z,h:0,noHash:true,ped:true},weather:'clear',timeOfDay:12});
   if(a.lc?.phase==='move') moved??=round(t.time);
   if(a.mode==='turn'&&a.jn===end) {cleared=round(t.time);break;}
   if(v<.25&&a.v<.25)drift=Math.max(drift,Math.abs(lp-a.lanePos));
   if(t.roadControl.isGranted(end,a.id)&&!open)held+=dt;
   if(!open&&a.e===e&&a.mode==='lane'){
     const lateral = Math.abs(a.lanePos-(pass?2:0))*e.laneWidth;
     const sin=Math.abs(Math.sin(a.h-obs.h)), cos=Math.abs(Math.cos(a.h-obs.h));
     const sideGap=lateral-(a.wid*cos+a.len*sin+obs.wid)/2;
     const g=Math.abs(pos-a.s)-(a.len*cos+a.wid*sin+obs.len)/2;
     if (g<0&&sideGap<0)overlap++;
     min = Math.min(min,Math.max(sideGap,g));
     if(pass&&a.s>pos+(a.len+obs.len)/2) {passed=round(t.time);break;}
   }
 }
 return {mode,dt,gap,style,moved,passed,cleared,drift,min:round(min),held:round(held),overlap,lane:round(a.lanePos),d:round(U-a.s-a.len/2-.3),lc:a.lc?.phase};
}

const heads=[515,626], sg=new SignalSystem(city);
assert.deepEqual(city.nodes.filter(n=>n.bridgeHeadSignal).map(n=>n.id),heads);
assert.equal(signalPlacements(city).filter(x=>heads.includes(x.node)).length,8);
const oldCity={...city,nodes:city.nodes.map(n=>n.bridgeHeadSignal ? {...n,signal:false}:n)};
const control = new SignalSystem(oldCity);
assert.equal(sg.nodes.size,control.nodes.size+2);
for(const [id,old] of control.nodes) assert.deepEqual(sg.nodes.get(id),old,'原有路口配时不得漂移 '+id);
const wasDisabled=SignalSystem.disableCoord;
try {
  SignalSystem.disableCoord=false;
  const before=new SignalSystem(oldCity), after=new SignalSystem(city);
  for (const [id,old] of before.nodes) assert.deepEqual(after.nodes.get(id),old,'绿波走廊漂移 '+id);
  assert.deepEqual(after.stats,before.stats);
  for (const id of heads) assert.deepEqual(after.nodes.get(id),sg.nodes.get(id));
} finally { SignalSystem.disableCoord=wasDisabled; }
const cycle=sg.nodes.get(515).cycle;
for(const node of heads) {
 const sig=sg.nodes.get(node);
 assert.equal(sig.cycle,cycle);
 for (const id of city.nodes[node].edges)
   assert.equal(sig.groups.get(id),city.edges[id].name==='和平路'?'B':'A');
 assert.equal(sig.offset,sg.nodes.get(515).offset);
 const cw=city.crosswalks.filter(x=>x.node===node);
 assert.equal(cw.length,4);
 const seen = new Set();
 for (let i=0;i<cycle*10;i++){
   sg.time=i/10;
   const phases=new Set();
   for(const x of cw){
     const light=sg.rawState(node,x.edge), ps=sg.pedState(node,x.edge);
     if (light.color==='green') phases.add(sig.groups.get(x.edge));
     if (ps.walk) {
       assert.equal(light.color,'red');
       assert(light.remain>=x.len);
       seen.add(x.edge);
     }
   }
   assert(phases.size<=1,'相冲突方向不得同时放行');
 }
 assert.equal(seen.size,4,'四条横道都要有真实可用的放行窗口');
}
console.log('和平桥 8 个方向、8 条横道；原有信号配时逐个不变。');
for (const dt of [.05,.1]) {
 // 先用未设灯路口的规则复现 1403：车头距线 6.36m，横移约 1cm，目标车道被占用。
 const early=run('incipient',dt), mid=run('mid',dt), blocked=run('passBlocked',dt);
 console.log('变道取消 / 已压线等待 / 邻道占用',early,mid,blocked);
 assert(early.cleared>0 && early.cleared<7 && early.lane===1);
 assert(mid.cleared>8 && mid.cleared<16 && mid.held===0);
 assert(blocked.moved===null && blocked.lane===2);
 for (const r of [early,mid,blocked]) assert(!r.overlap && !r.drift);
 for (const mode of ['passCar','passBus']) for (const style of [1,5,10]) {
   const pass=run(mode,dt,10.5,style), close=run(mode,dt,2,style);
   console.log(mode,style,dt,'安全通过时间/最小车身包络净距',pass.passed,pass.min);
   assert(pass.passed>0 && pass.passed<20 && pass.lane===1 && !pass.overlap && pass.min>.1 && !pass.drift);
   assert(close.lane===2 && !close.overlap && !close.drift);
 }
 // 截图位置排两辆右转车，玩家在车队后；先占用出口斑马线，再释放。红灯右转只有在横道和冲突车流清空后才可放行。
 for (const straight of [false,true]) for (const seed of [1,5,10]) {
   const s=new SignalSystem(city), t=make(s), n=s.nodes.get(515);
   s.time=n.gA+n.Y+n.R-n.offset;
   const target=straight?280:10595, lane=straight?1:2;
   const a=car(t,10280,target,lane,.8,seed), b=car(t,10280,target,lane,8.8,seed);
   const e=city.edges[10280],U=city.usableLength(e);
   const player={...city.laneCenter(e,1,2,U-24),len:12,wid:2.55,speed:0,indicator:'right'};
   let first=null,last=null,green=null;
   for(let i=0;i<Math.ceil(88/dt);i++) {
     const busy=i*dt<9;
     t.cwOcc.set('515:10595',busy?1:0);
     s.update(dt); t.update(dt,{player,timeOfDay:12+7/60,weather:'clear'});
     const color=s.rawState(515,10280).color;
     if (color==='green') green??=round(t.time);
     if(a.mode==='lane' && a.e===e && b.mode==='lane' && b.e===e) assert(a.s-b.s>=5.3,'不能追尾');
     const check=v=>{
       assert.equal(v.jn,515);
       if (straight) assert.equal(color,'green','直行必须等绿灯');
       else {
         assert(!busy && !t.cwOcc.get('515:10595'),'红灯右转必须让行横道');
         assert(color==='green'||(color==='red'&&v._rightRed),'右转红灯须通过让行检查');
       }
       return round(t.time);
     };
     if(a.mode==='turn' && first===null) first=check(a);
     if(b.mode==='turn' && last===null) last=check(b);
     if (b.e.id===target && b.s>4) break;
   }
   console.log(straight?'直行等待放行':'右转让行9秒后',seed,dt,'首/次车进入',first,last);
   assert(first>=(straight?green:9) && last>first && last<(straight?75:35) && b.e.id===target);
   if(straight) assert(green>n.gB);
 }
}

