// 102 路整程复跑，独立进程运行一趟，沿用实际城建、客流、运营和司机逻辑。
// node tests/road-102-replay.mjs [--reverse] [--src=../old/src] [--seed=7331]
// 无渲染；移动端密度，08:00 出发，日内时钟四倍速，默认灯相步长。
// 主动从首站上车，未强制中间站停车；统计至终点首次进入开门状态，不含终点清客。
import { strict as assert } from 'node:assert';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const option = key => process.argv.find(arg => arg.startsWith('--' + key + '='))?.slice(key.length + 3);
const src = option('src') ? pathToFileURL(resolve(option('src')) + '/') : new URL('../src/', import.meta.url);
const mod = name => import(new URL(name + '.js', src));
const [{ buildCity }, { SignalSystem }, { Traffic }, { PassengerSystem }, { defaults }] =
  await Promise.all(['city', 'signals', 'traffic', 'passengers', 'settings'].map(mod));
const reverse = process.argv.includes('--reverse'), seed = Number(option('seed') || 7331);
assert(Number.isSafeInteger(seed));
const dt = .1, city = buildCity(20261029), sg = new SignalSystem(city);
const line = city.lines.find(a => a.name === '102路');
let timeOfDay = 8;
const settings = { ...defaults, weather: 'clear', driverSeed: seed, timeOfDay };
const t = new Traffic(null, city, sg, settings), pax = new PassengerSystem(null, city, settings);
t.mobileFactor = .8;
const b = t.addRideBus(line.id, 'auto', null, reverse);
const stops = b.geo.stopAt, st = city.stops[stops[0].stopId];
Object.assign(b, { s: Math.max(0, stops[0].s - 260), pi: 0, stopIdx: 0, _skipChecked: null, _skip: false });
t._placeBus(b);
pax.setPlayerWait(st.id, [b.lineId]);
let boarded = false, arrived = false, frame = 0, idle = 0, longest = 0, queue = 0, service = 0;
const calls = [];
// Pure receipts before the existing passenger decision: distinguish lawful
// no-demand pass from missed stop; do not alter demand, boarding or routing.
const demand=new Map(),firstChecks=new Map(),beforeSkip=new Map(),passThrough=[],serviceObservations=[];
if(process.env.TRACK==='1'){
  const should=pax.shouldStopAt.bind(pax);
  pax.shouldStopAt=(k,a,line)=>{const yes=should(k,a,line);if(a===b){const r={index:b.stopIdx,id:k,yes,waiting:pax.waitingAt(k,line),wantStop:pax.onboardStats(a,k).wantStop};if(!firstChecks.has(k))firstChecks.set(k,r);demand.set(k,r);}return yes;};
  const miss=pax.missedAlighters.bind(pax);
  pax.missedAlighters=(a,k,next)=>{if(a===b && b.state==='drive' && b.geo.stopAt[b.stopIdx]?.stopId===k)
    beforeSkip.set(b.stopIdx,{request:demand.get(k),skipping:b._skip,waitingAtPass:pax.waitingAt(k,a.lineId),wantAtPass:pax.onboardStats(a,k).wantStop,passS:a.s});
    return miss(a,k,next);};
}

console.log({ line: line.name, reverse, seed, length: b.geo.length, driver: b.driverStyle, vehicle: b.typeKey });
for (frame = 1; frame <= 2400 / dt; frame++) {
  timeOfDay += dt * 4 / 3600;
  sg.update(dt);
  const player = pax.player.bus === b
    ? { x: b.x, z: b.z, h: b.h, y: b.y || 0, speed: b.v, len: .4, wid: .4, noHash: true }
    : { x: st.x, z: st.z, h: st.h, y: 0, speed: 0, len: .6, wid: .6, ped: true };
  t.update(dt, { timeOfDay, player, passengers: pax, weather: 'clear', grip: 1 });
  pax.update(dt, { timeOfDay, player, weather: 'clear', buses: t.buses });
  if (!boarded && pax.canPlayerBoard(b)) {
    pax.playerBoard(b);
    boarded = pax.player.bus === b;
  }
  if (b.state === 'drive' && b.v < .3) { queue++; idle++; } else idle = 0;
  // Optional read-only observation. Do not probe, reroute, clear or move anyone.
  // Existing actor state only; useful for reproducing a stopped, occupied queue.
  if(process.env.TRACK==='1' && frame%100===0 && (idle>60 || frame%600===0)){
    const snap=x=>({id:x.id,kind:x.kind||x.typeKey||x.type,mode:x.mode||x.state,edge:x.e?.id||x._nl?.edge,
      node:x.jn??x.roadNode??x.decision?.node,next:x.decision?.edge?.id,lane:x.lanePos??x.laneOffset,
      s:+(x.s||0).toFixed(1),v:+(x.v||0).toFixed(2),x:+x.x.toFixed(2),z:+x.z.toFixed(2),h:+(x.h||0).toFixed(3),
      len:x.len,wid:x.wid,py:x._pyObj?.ref?.id,service:x.inService});
    const near=[...t.cars,...t.buses,...t.bikes].filter(x=>x!==b&&Math.hypot(b.x-x.x,b.z-x.z)<40)
     .sort((x,y)=>Math.hypot(b.x-x.x,b.z-x.z)-Math.hypot(b.x-y.x,b.z-y.z)).slice(0,12).map(snap);
    console.error(JSON.stringify({gameSeconds:frame/10,stopIdx:b.stopIdx,road:b.roadNode,
      next:b._nl&&{node:b._nl.node,edge:b._nl.edge,d:b._nl.d,color:sg.rawState(b._nl.node,b._nl.edge)?.color},
      waiting:idle/10,signalWait:b._waitingSignal,mergeWait:b._lcWait,laneTarget:b.laneTarget,bus:snap(b),near,
      pedestrians:t.peds.filter(p=>Math.hypot(p.x-b.x,p.z-b.z)<20).slice(0,8).map(p=>({id:p.id,mode:p.mode,x:p.x,z:p.z,node:p.node}))}));
  }
  if (b.state !== 'drive') service++;
  longest = Math.max(longest, idle);
  if (b.state === 'dwell' && calls.at(-1)?.index !== b.stopIdx) {
    const call = { index: b.stopIdx, stop: city.stops[stops[b.stopIdx].stopId].name, second: frame / 10 };
    calls.push(call);
    if(process.env.TRACK==='1')serviceObservations.push({index:b.stopIdx,first:firstChecks.get(stops[b.stopIdx].stopId),latest:demand.get(stops[b.stopIdx].stopId),waitingAtOpening:pax.waitingAt(stops[b.stopIdx].stopId,b.lineId),onboardAtOpening:b.passengers.length});
    console.log(call);
    if (b.stopIdx === stops.length - 1) { arrived = true; break; }
  }
}
assert(boarded, '未在首站登车');
assert(arrived, '模拟 2400 秒未到达终点');
if(process.env.TRACK==='1'){
 for(let i=0;i<stops.length;i++)if(!calls.some(x=>x.index===i))passThrough.push({index:i,...beforeSkip.get(i)});
 console.log('SERVICE_RECEIPTS '+JSON.stringify({total:stops.length,opened:calls.map(x=>x.index),serviceObservations,passThrough}));
}
console.log({ seconds: frame / 10, stops: calls.length, queueSeconds: queue / 10,
  longestIdleSeconds: longest / 10, serviceSeconds: service / 10, redRuns: t.stats.redRuns });
