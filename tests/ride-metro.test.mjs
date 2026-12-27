// node tests/ride-metro.test.mjs — 复用 ExploreGame 的真实入口、车站碰撞、列车和过闸逻辑，不造车。
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({load(url,ctx,next){return url.endsWith('.css') ?
  {format:'module',source:'export default 0',shortCircuit:true}:next(url,ctx)}});
const { ExploreGame } = await import('../src/explore.js');
const { buildCity, mulberry32 } = await import('../src/city.js');
const { MetroOps } = await import('../src/metro/ops.js');
const { MetroRide } = await import('../src/explore/metro_ride.js');
const { MetroPassengerState } = await import('../src/explore/state_metro.js');
const { metroRideStops } = await import('../src/ride_metro.js');
Math.random = mulberry32(1605);
const city = buildCity(), M = city.metro;
const ops = new MetroOps(city,{timeOfDay:8,atoSeed:1605});
const count0 = ops.trains.length;
function setup(cfg, tod=8) {
  const G = new ExploreGame({
    city, metroOps:ops, tod, player:{x:0,y:0,z:0,v:0,phase:0}, xcam:{dist:5,blend(){}},
    hud:{releaseHold(){}}, avatar:{userData:{}}, traffic:{setPlayerCrosswalk(){}},
    input:{touchPedal:{},held:()=>false}, state:{name:'onFoot',exit(){}}
  },true);
  G.states = {metroPassenger:new MetroPassengerState(G)};
  G.metroHook = new MetroRide(G);
  G._setupRide({mode:'metro',...cfg});
  assert.equal(G.mode,'metroPassenger');
  assert.equal(G.metroTimeScale,1);
  const m = G.metroHook, p = G.player, platform = m._platformCtx();
  assert.equal(m.space,'station');
  assert.equal(m.ticket?.sid,cfg.stationId);
  assert.equal(m.events.filter(e=>e.type==='tapIn').length,1);
  assert.equal(m.balance,100);
  assert.equal(m._gates.size,0);
  assert.equal(platform.lineId,cfg.lineId);
  assert.equal(ops.stationPlatformInfo(m.sid,cfg.lineId).find(q=>q.track===platform.track)?.dir,cfg.dir);
  assert.equal(m.sw.stand(p.x,p.z,p.y,m.cur)?.cell?.area,'platform');
  const ahead = m.sw.portals.find(q=>q.lineId===cfg.lineId && q.track===platform.track &&
    Math.hypot(q.psd.x-p.x,q.psd.z-p.z)<.9 && Math.abs(q.F.L(p.x,p.z).u)<.2);
  assert(ahead && !ahead.enabled);
  return G;
}

let n=0, direct=0;
for (const l of M.lines) for (const dir of [1,-1]) for (const fastOnly of l.id===10 ? [true,false] : [false]) {
  const cfg={lineId:l.id,dir,fastOnly};
  const stops = metroRideStops(M,cfg);
  const path = (fastOnly ? ops.lines.get(l.id).fastRef : ops.lines.get(l.id).ref)[dir].path;
  assert.deepEqual(stops.map(s=>s.id),path.stops.map(s=>s.stationId));
  assert.throws(()=>setup({...cfg,stationId:stops.at(-1).id}),/上车/);
  for (const st of stops.slice(0,-1)) {
    const G=setup({...cfg,stationId:st.id});
    const m=G.metroHook;
    m._crossGate('paid',{exitLabels:[]});
    assert(!m.ticket && m.trips.length===1 && m.balance===100-m.lastFare.yuan);
    m._crossGate('paid',{exitLabels:[]});
    assert.equal(m.trips.length,1);
    n++; if(fastOnly) direct++;
  }
}
const name=s=>M.stations.find(st=>st.name===s).id;
assert.throws(()=>setup({lineId:10,dir:1,stationId:name('晨光南'),fastOnly:true}),/上车/);
assert.throws(()=>setup({lineId:10,dir:1,stationId:name('晨光南')},2),/停运/);
assert.equal(ops.trains.length,count0); assert.equal(ops.time,0);
console.log('all platforms + fare:',{n,direct,trains:count0});

const idle={mag:0,x:0,z:0}, dt=1/30;
for (const [dir,from,fastOnly] of [[1,'晨光南',false],[-1,'西江',true]]) {
  const G=setup({lineId:10,dir,stationId:name(from),fastOnly});
  const m=G.metroHook,p=G.player, track=m._platformCtx().track;
  const tick=(s=.2)=>ops.update(s,{timeOfDay:G.tod,focus:p});
  const t0=ops.time;
  m.setSkip(true);m._skipTick(.1);assert([1,30].includes(G.metroTimeScale));m.setSkip(false);
  let train;
  while(ops.time<t0+1300){
    tick();m._portals();
    train=m.sw.portals.find(q=>q.enabled&&q.track===track&&q.lineId===10&&q.train?.dir===dir&&!!q.train?.express===fastOnly)?.train;
    if(train)break;
  }
  assert(train,'missing service: '+from);
  const walk={mag:1,x:Math.sin(p.h),z:Math.cos(p.h)};
  for(let i=0;i<45&&m.space==='station';i++){tick(dt);m._stationStep(dt,walk);}
  assert(m.train===train && train.rider && m.space==='train','cannot walk on '+from);
  const t1=ops.time, k=train.stopIdx, to=train.path.stops[k+1].stationId;
  while(ops.time<t1+680){
    tick(.1);
    m._trainStep(.1,idle);
    if(train.stopIdx===k+1&&train.stationId===to&&train.state==='dwell'&&train.doors.anyOpen)break;
  }
  assert.equal(m.train,train);
  assert.equal(train.stationId,to);
  assert.equal(train.state,'dwell');
  assert(m.ticket?.sid===name(from));
  console.log('live MetroOps', {dir,from,to:M.stations[to].name,track,fastOnly,id:train.id,wait:Math.round(t1-t0),ride:Math.round(ops.time-t1)});
  train.rider=false;
}
