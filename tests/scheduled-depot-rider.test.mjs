/** node tests/scheduled-depot-rider.test.mjs
 * 城市漫游里真实排班车的随车回场测试，不是“模拟乘坐”专车。
 * 从倒数第二站进站前 45m 开始，等到车门完全打开，走真实上车流程。
 * 关闭其他交通参与者、渲染和音频设备；保留信号、乘客、车辆、下车碰撞及场站车位。
 */
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
// --line2 [上一版源码目录]：相同计划发车时刻的可复现对照。
// 只统计终点离开后开始回场，到进入所分配车位静止清客为止。
const line2=process.argv[2]==='--line2';
const src=line2&&process.argv[3]?pathToFileURL(resolve(process.argv[3],'src')+'/'):new URL('../src/',import.meta.url);
const loadModule=name=>import(new URL(name+'.js',src));
const {buildCity}=await loadModule('city'), {Traffic}=await loadModule('traffic');
const {PassengerSystem}=await loadModule('passengers'), {BusPassengerState}=await loadModule('explore/state_bus');
const {WorldQuery}=await loadModule('explore/world_query'), {toLocal,wrapA}=await loadModule('explore/util');
const {SignalSystem}=await loadModule('signals'), {upcomingBusSlot,predictStopArrivals}=await loadModule('arrival_board');
if(line2) {
  let seed=160402;
  Math.random=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
}
const city = buildCity(), wq = new WorldQuery(city);
const settings = {passengerRate:0, maxBuses:0, maxCars:0, maxBikes:0, maxPeds:0,
  maxDwell:2, timeScale:4, timeMode:'fixed', driverSeed:4813};
const signals = new SignalSystem(city);
const t = new Traffic(null,city,signals,settings), o=t._ops;
const P = new PassengerSystem(null,city,settings);
const silent = new Proxy({}, {get:()=>()=>{}});
const dt=0.1, distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

function simulate(name, {manual=false, link=false, maxDwell=2, load=0}={}) {
  const p=line2?o.byKey.get(name):o.plans.find(x=>x.line.name===name && !x.rev);
  let tr=o.trip(p,0,line2?(name===2?69:70):[...(p.next?.keys()??[])][0]??0);
  if(line2) {
    assert.equal(tr.plan.line.name,'2路');
    assert.equal(tr.departure,name===2?43050:43200);
    assert(!tr.next);
  } else if(!link && tr.next) tr=tr.next;
  let left=0, gate=0, parkedAt=0;
  const v=tr.vehicle, geo=t._opsGeometry(tr.plan), at=geo.stopAt, pen=at.at(-2);
  const b=t._addBus(tr.plan.line,tr.plan.rev,0,0,v.typeKey,'auto',tr.driverStyle,v);
  Object.assign(b,{driverId:tr.driverId,driverName:tr.driverName,shiftLabel:tr.shiftLabel});
  assert(tr.driverId);assert.deepEqual(b.driverStyle,tr.driverStyle);
  o.clock.value=tr.serviceEnd-18*o.scale; o.clock.lastTod=null;
  t._opsLive.set(v.fleetId,b); t._opsSnap(b,tr,geo,pen.s-45,'service');
  const bay=tr.depot.bays[o.bayFor(tr)];
  assert(bay,'The duty must have a physical parking bay');
  settings.maxDwell=maxDwell;settings.maxBuses=0;
  // 暂停其他班次实体刷新，但 o.bySite 仍保留车库停车视图，检查动态车与静态车交接。
  const plans=o.plans; o.plans=[];
  P.setPlayerWait(pen.stopId,[b.lineId]);
  const G={city,wq,traffic:t,passengers:P,settings,player:{...city.stops[pen.stopId],phase:0},
    xcam:{lookYaw:0,lookPitch:0,blend(){}},scene:null,
    avatar:{parent:null,userData:{height:1.73,animate(){}},position:{set(){}},rotation:{set(){}}},
    audio:silent,ann:silent,hud:{toast(){},banner(){},helpOpen:false},time:0,tod:12,
    input:{move:()=>({x:0,y:0,mag:0})},setState(next){
      assert.equal(next,'onFoot'); assert.equal(ride.phase,'alight');
      assert.equal(b.v,0); assert.equal(b.doorT,1);
      assert.equal(b.opsPhase,manual?'service':'yard-dropoff');
      assert(P.player.bus===b,'rider detached from the scheduled bus'); assert(P.player.alighting?.bus===b,'exit lost its door reservation');
      if(!manual)assert(distance(b,bay)<.1,'yard rider should arrive at actual assigned bay');
      ride.exit(); onFoot=true;
    }};
  const ride=new BusPassengerState(G);
  let started=false,onFoot=false,stayed=0,checks=[],lastDoor=false,terminals=0,deadhead=0;
  let peakGap=0,peakYaw=0,peakStep=0,peakStepPhase='',manualAtLimit=false,peakFrameYaw=0,yawAt='',peakParkYaw=0;
  for(let i=0;i<30000;i++) {
    G.time+=dt;
    const before={x:b.x,z:b.z,h:b.h,phase:b.opsPhase,v:b.v};
    if(started && !onFoot) {
      ride.update(dt,false);
      if(ride.phase==='ride') {
        assert(P.player.bus===b,'rider detached from the scheduled bus'); assert(P.player.pax===b.passengers.find(x=>x.player));
        assert(t._opsLive.get(v.fleetId)===b,'scheduled bus lost its live fleet identity');
        assert.equal(b.opsTrip.driverId,tr.driverId);assert.equal(b.driverId,tr.driverId);
        assert.equal(b.fleetId,v.fleetId); assert.equal(b.wrapId,v.wrapId);
        if(b.inService===false) {
          assert.equal(upcomingBusSlot(b),null); assert.equal(predictStopArrivals(city,[b]).size,0);
        }
      }
      if(ride.phase==='alight'&&!onFoot) {
        if(!manual)assert(b.dwell>=6,'allow time to alight before mandatory yard exit');
        assert.equal(b.doorT,1); assert.equal(b.v,0);
        assert.equal(b.opsPhase,manual?'service':'yard-dropoff');
      }
    }
    if(b.opsPhase==='yard-in'||b.opsPhase==='yard-dropoff')settings.maxBuses=6;
    const player=started&&!onFoot?ride.playerObstacle():{...G.player,ped:true,speed:0,len:.6,wid:.6};
    if(!started)player.noHash=true;
    signals.setTimeScale(1); signals.update(dt);
    t.update(dt,{timeOfDay:12,player,passengers:P});
    P.update(dt,{timeOfDay:12,player,buses:t.buses});
    if(started&&!onFoot) { ride.updateAudio(dt); ride.hudStatus(); ride.topPanel(); ride.prompts(); }
    if(!started && b.state==='dwell' && b.doorT>=1 && b.curStop===pen.stopId) {
      assert(P.reservePlayerBoard(b),'boarding at penultimate platform');
      Object.assign(G.player,b.doorWorldPos(0));ride.enter(null,{bus:b});started=true;
      for(let n=0;n<load;n++)b.passengers.push({id:'guest'+n,dest:at.at(-1).stopId,bus:b.id,
        seed:n,lines:new Set([b.lineId]),state:'onboard'});
    }
    const delta=distance(b,before), yaw=Math.abs(wrapA(b.h-before.h));
    if(yaw>peakFrameYaw){peakFrameYaw=yaw;yawAt=[G.time.toFixed(1),b.opsPhase,b.v.toFixed(2),b.s?.toFixed(2)].join(' ');}
    if(['yard-in','yard-dropoff'].includes(b.opsPhase)) {
      const snap=t.getDepotSnapshot(tr.depot.id);
      if(!b.dead)assert(!snap.buses.find(x=>x.fleetId===v.fleetId),'Duplicate same bus live+parked');
      if(b.opsPhase==='yard-dropoff')peakParkYaw=Math.max(peakParkYaw,Math.abs(wrapA(b.h-bay.h)));
    }
    if(delta>peakStep){peakStep=delta; peakStepPhase=b.opsPhase;}
    if(before.phase!==b.opsPhase){
      if (b.opsPhase==='deadhead-in') left=G.time;
      if (b.opsPhase==='yard-in') gate=G.time;
      if (b.opsPhase==='yard-dropoff') parkedAt=G.time;
      checks.push(b.opsPhase);peakGap=Math.max(peakGap,delta);peakYaw=Math.max(peakYaw,yaw);
      assert(delta<1.5,'teleport on '+before.phase+' -> '+b.opsPhase+': '+delta);
      assert(yaw<.5,'turn snap on '+before.phase+' -> '+b.opsPhase+': '+yaw);
      if(b.opsPhase==='turnaround'||b.opsPhase==='deadhead-in')assert.equal(b.passengers.length,1,'all other passengers alighted');
    }
    if(b.opsPhase==='deadhead-in')deadhead+=delta;
    const terminalOpen=b.state==='dwell'&&b.inService&&b.doorT===1&&b.stopIdx===b.geo.stopAt.length-1;
    if(terminalOpen) {
      assert.equal(b.v,0);
      if(!lastDoor) {terminals++;stayed=0;assert(P.player.bus===b,'rider detached from the scheduled bus');}
      stayed+=dt;
      if(manual&&!manualAtLimit && stayed>21.7) {
        ride.interior.x=-.78;ride.interior.z=ride._rearDoor();
        assert(ride.action('interact'));assert.equal(ride.phase,'alight');manualAtLimit=true;
      }
    }
    if(lastDoor&&!terminalOpen)assert(stayed>=21.8,'terminal closed too soon: '+stayed);
    lastDoor=terminalOpen;
    if(onFoot && (manual||b.dead))break;
  }
  o.plans=plans;
  assert(onFoot,'ride did not finish: '+JSON.stringify({name,phase:b.opsPhase,state:b.state,s:b.s,idx:b.stopIdx,door:b.doorT,dwell:b.dwell,remaining:b.geo.length-b.s,checks}));
  assert.equal(P.player.bus,null);assert.equal(P.player.hold,null);assert.equal(P.player.alighting,null);
  assert.equal(terminals,link?2:1);
  assert(peakStep<3,'single-frame position discontinuity in '+peakStepPhase+': '+peakStep);
  assert(peakFrameYaw<.6,'single-frame rotation discontinuity at '+yawAt+': '+peakFrameYaw);
  if(manual) {assert(manualAtLimit); t._removeBus(b);}
  else {
    assert.deepEqual(checks, [...(link?['turnaround','service']:[]),'deadhead-in','yard-in','yard-dropoff']);
    assert(deadhead>10);assert(b.dead&&!t._opsLive.has(v.fleetId));
    const q=toLocal(bay.x,bay.z,bay.h,G.player.x,G.player.z);
    assert(q.r>=b.wid/2+.32 && q.r<=4.4-1.275-.32,'player must stand clear of both parked buses, right offset '+q.r);
    assert(!wq.moveCircle(G.player.x,G.player.z,G.player.x,G.player.z,.32,0).blocked);
    assert(!t._yardLocks.has(tr.depot.id));
    const parked=t.getDepotSnapshot(tr.depot.id).buses.filter(x=>x.fleetId===v.fleetId);
    assert.equal(parked.length,1,'Same bus should remain visible after dropoff');
    assert.equal(parked[0].bayIndex,bay.index);
    assert(distance(parked[0],b)<.12);
    assert.equal(parked[0].typeKey,b.typeKey);assert.equal(parked[0].wrapId,b.wrapId);
    assert(peakParkYaw<.075,'parking yaw mismatch');
  }
  if(line2) {
    assert(left>0 && gate>left && parkedAt>gate,'缺少实际入场过程');
    console.log({key:tr.key,end:tr.plan.end.name,depart:tr.departure,depot:tr.depot.name,
      roadS:(gate-left).toFixed(1),yardS:(parkedAt-gate).toFixed(1),sumS:(parkedAt-left).toFixed(1)});
  }
  console.log({name,fleet:v.fleetId,driver:tr.driverId,bay:manual?null:bay.index,manual,link,maxDwell,load,terminals,seconds:G.time.toFixed(1),lastDwell:stayed.toFixed(1),
    peakFrameYaw:peakFrameYaw.toFixed(3),peakGap:peakGap.toFixed(3),peakYaw:peakYaw.toFixed(3),peakStep:peakStep.toFixed(3),peakStepPhase,checks});
}


if (line2) {
  simulate(2,{load:8});
  simulate(3,{load:8});
} else {
  // 手动下车卡在 22 秒窗口最后 0.3 秒；全局 maxDwell 只有 2 秒，仍不应夹门。
  simulate('1路',{manual:true,maxDwell:2});
  // 环线收班，36 名 NPC 下车，玩家留车进场。
  simulate('10路',{maxDwell:120,load:36});
  // 直折往返：同一辆车、同一司机走完两程并交接至固定停车位。
  simulate('98路',{link:true,maxDwell:2,load:8});
}
