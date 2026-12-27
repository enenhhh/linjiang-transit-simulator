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
const calls = [], xs=[]; let prevH,prevV;
const bends=b.geo.lines.filter(l=>l.tt==='right'||l.tt==='left'||l.tt==='uturn');
console.log('turns',b.geo.lines.filter(l=>['right','left','uturn'].includes(l.tt)).map(l=>[l.node,l.tt,Math.round(l.s)]));
console.log({ line: line.name, reverse, seed, length: b.geo.length, driver: b.driverStyle, vehicle: b.typeKey });
for (frame = 1; frame <= 2400 / dt; frame++) {
  timeOfDay += dt * 4 / 3600;
  sg.update(dt);
  const player = pax.player.bus === b
    ? { x: b.x, z: b.z, h: b.h, y: b.y || 0, speed: b.v, len: .4, wid: .4, noHash: true }
    : { x: st.x, z: st.z, h: st.h, y: 0, speed: 0, len: .6, wid: .6, ped: true };
  t.update(dt, { timeOfDay, player, passengers: pax, weather: 'clear', grip: 1 });
  pax.update(dt, { timeOfDay, player, weather: 'clear', buses: t.buses });
  const near=bends.find(l=>b.s>=l.s&&b.s<=l.sExit);
  const yaw=typeof prevH==='number'?Math.atan2(Math.sin(b.h-prevH),Math.cos(b.h-prevH))/dt:0, lat=yaw*b.v;
  xs.push({t:frame*dt,v:b.v,a:b.acc,measuredA:(b.v-(prevV??b.v))/dt,lat,yaw,h:b.h,s:b.s,node:near?.node,dir:near?.tt,d:near?b.s-near.s:null,lan:b.laneOffset,j:!!b._jc,i:b.stopIdx,state:b.state,cap:b.turnV,road:b.roadEdge});
  prevH=b.h;prevV=b.v;
  if (!boarded && pax.canPlayerBoard(b)) {
    pax.playerBoard(b);
    boarded = pax.player.bus === b;
  }
  if (b.state === 'drive' && b.v < .3) { queue++; idle++; } else idle = 0;
  if (b.state !== 'drive') service++;
  longest = Math.max(longest, idle);
  if (b.state === 'dwell' && calls.at(-1)?.index !== b.stopIdx) {
    const call = { index: b.stopIdx, stop: city.stops[stops[b.stopIdx].stopId].name, second: frame / 10 };
    calls.push(call);
    console.log(call);
    if (b.stopIdx === stops.length - 1) { arrived = true; break; }
  }
}
const curves=bends.map(L=>{
  const bins=xs.filter(x=>x.node===L.node), wins=[];
  for(let i=4;i<bins.length;i++)if(bins[i].t-bins[i-4].t<.401)wins.push(Math.abs(bins.slice(i-4,i+1).reduce((a,b)=>a+b.lat,0)/5));
  return {node:L.node,turn:L.tt,entryKmh:bins[0]?.v*3.6,maxHalf:wins.length?Math.max(...wins):null}
});
const summary={seed,reverse,arrived,boarded,calls,seconds:frame/10,stops:calls.length,queueSeconds:queue/10,longestIdleSeconds:longest/10,serviceSeconds:service/10,redRuns:t.stats.redRuns,curves};
if(option('json'))await (await import('node:fs/promises')).writeFile(option('json'),JSON.stringify(summary,null,2));
if(option('trace'))await (await import('node:fs/promises')).writeFile(option('trace'),JSON.stringify(xs));
console.log('curves',JSON.stringify(curves));
assert(t.stats.redRuns===0,'不应闯红灯');
assert(boarded, '未在首站登车');
assert(arrived, '模拟 2400 秒未到达终点');
console.log({ seconds: frame / 10, stops: calls.length, queueSeconds: queue / 10,
  longestIdleSeconds: longest / 10, serviceSeconds: service / 10, redRuns: t.stats.redRuns });
