import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildCity } from '../src/city.js';
import { lineRoadStats } from '../src/city_bus.js';
import { getApproachLanes, allowedLaneIndices } from '../src/lane_rules.js';
import { busFleetForLine, busCompatibilityForLine } from '../src/vehicles.js';
import { busDeadheadGeometry } from '../src/bus_deadhead.js';
import { TERMINAL_LINKS } from '../src/bus_terminal_hubs.js';
import { withoutTerminalLinks } from '../tools/terminal_baseline.mjs';
import { Traffic } from '../src/traffic.js';
import { SignalSystem } from '../src/signals.js';
import { busTimetable } from '../src/bus_service.js';
import { stopDirection, stopZones, zoneBerth } from '../src/stop_zones.js';
import { applyBusDrivingProfile } from '../src/bus_driving.js';

const c = buildCity(20261029,{skipShortBusExtensions:true}), { lines, stops, edges } = c;
const digest = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const old = lines.map(withoutTerminalLinks);
const tuple = l => [l.id,l.name,l.legs,l.legsBack,l.stops,l.stopsBack,l.headway];
assert.equal(digest(old.map(tuple)), 'b5187df4667c8d0081ba45adbb61a1f4fc71ff3c7c78cca96eac13c7791b494e',
  '1603 原有 206 线双向道路、停站顺序和班距应完整保留');
assert.equal(digest(stops.map(t=>[t.id,t.name,t.edge,t.dirSign,t.x,t.z,t.s,t.pair])),
  '5aa5818bbaa83daffbfbf532a3fd6907dd1f46c07a3207137bcf699a45e0f997', '不可挪动旧站或更换站名');
const summary = network => {
  const names = new Map(), sites = new Map();
  let directions = 0;
  for (const line of network) for (const seq of [line.stops, line.stopsBack]) {
    if (!seq?.length) continue;
    const st=stops[line.loop ? seq[0] : seq.at(-1)], k=st.pair<0 ? st.id : Math.min(st.id,st.pair);
    directions++;
    names.set(st.name, (names.get(st.name)||0)+1);
    if (!sites.has(k)) sites.set(k, new Set());
    sites.get(k).add(line.id);
  }
  const shared=[...sites.values()].filter(s=>s.size>1);
  return {directions, names:names.size, single:[...names.values()].filter(n=>n===1).length,
    pairedSites:sites.size, hubs:shared.length, sharedLines:new Set(shared.flatMap(s=>[...s])).size,
    sharedEnds:shared.reduce((sum,s)=>sum+s.size,0)};
};
const before=summary(old), after=summary(lines);
assert.equal(before.directions,410);
assert.equal(after.directions,before.directions);
assert(after.names<before.names && after.pairedSites<before.pairedSites);
assert(after.hubs===c.busTerminalHubs.size && after.sharedEnds>before.sharedEnds);
const affected=new Set(TERMINAL_LINKS.map(row=>row[0]));
for (const [key,hub] of c.busTerminalHubs) {
  assert(hub.lines.length>=2 && new Set(hub.lines).size===hub.lines.length);
  for (const id of hub.sites) {
    const st=stops[id];
    assert.equal(st.terminalHub,key);
    assert.equal(st.name,hub.name);
    assert(hub.sites.includes(st.pair) || st.pair < 0);
    assert(stopZones(c,st).zones.every(z=>z.lines.length<=5));
  }
  for (const id of hub.lines) {
    const l=lines[id];
    assert([l.stops,l.stopsBack].some(seq=>seq?.length && hub.sites.includes(l.loop?seq[0]:seq.at(-1))));
  }
}
for (const [name,rev,anchor,links,ids] of TERMINAL_LINKS) {
  const l=lines.find(line=>line.name===name), seq=rev?l.stopsBack:l.stops;
  const end=stops[seq.at(-1)];
  assert.equal(end.id,ids.at(-1),name+' 接驳未生效');
  assert(c.busTerminalHubs.get(end.terminalHub)?.lines.includes(l.id),name+' 未与其他线路共站');
  assert.equal(stopDirection(stops[anchor],l,stops).drop,false,name+' 原末站仍在清客');
  assert.equal(stopDirection(end,l,stops).drop,true);
  assert.equal(stopDirection(stops[end.pair],l,stops).drop,false);
  assert(busDeadheadGeometry(c,end,stops[end.pair])?.length>0,name+' 缺少折返路');
}
// 只让原本同秒占用重叠泊位的班次错开。不改班次数、不改半小时分档，不管同名异址。
const incoming=new Set(TERMINAL_LINKS.map(q=>stops[q[4].at(-1)].pair));
let conflicts=0, shifted=0, afterConflicts=0, parallelOK=0;
for(const id of incoming) {
  const rows=[];
  for(const l of lines) for(const rev of [false,true]){
    const seq=rev?l.stopsBack:l.stops;
    if(seq?.[0]!==id) continue;
    const before=busTimetable({...l,terminalSlot:undefined},rev), now=busTimetable(l,rev);
    assert.equal(now.length,before.length);
    assert(now.every((v,i)=>!i || v>now[i-1]));
    rows.push({l,before,now,off:zoneBerth(c,stops[id],l.id)});
  }
  for(const [index,a] of rows.entries()){
    // 标准公交车 12 米，中心间隔不足 13 米不得安排同秒占位。
    const shared=b=>a!==b && Math.abs(a.off-b.off)<13;
    for(const b of rows.slice(index+1)){
      const prior=a.before.filter(t=>b.before.includes(t)).length;
      const next=a.now.filter(t=>b.now.includes(t)).length;
      if(!shared(b)) {parallelOK+=next;continue;}
      conflicts+=prior; afterConflicts+=next;
    }
    for(const [i,t] of a.now.entries()) if(t!==a.before[i]){
      const from=a.before[i];
      assert(Math.abs(t-from)===60 && Math.floor(t/1800)===Math.floor(from/1800));
      assert(rows.some(b=>shared(b)&&b.before.includes(from)),'不可改非冲突班次');
      assert(rows.filter(shared).every(b=>b.now.every(u=>Math.abs(u-t)>=60)));
      shifted++;
    }
  }
}
assert.deepEqual([conflicts,shifted,afterConflicts],[42,42,0]);
assert(parallelOK>0,'分区可并行的发车不受影响');
console.log({conflicts,shifted,afterConflicts,parallelOK});
let max=0,min=Infinity,maxPercent=0,total=0,extraCalls=0;
const span = g => g.stopAt.at(-1).s-g.stopAt[0].s;
for (const line of lines) {
  if (!affected.has(line.name)) continue;
  assert(!line.loop && !line.trolley);
  const prior = old[line.id], stats=lineRoadStats(c,prior);
  assert.deepEqual(busFleetForLine(line),busFleetForLine({...prior,roadStats:stats}));
  for (const k of busFleetForLine(line)) assert(busCompatibilityForLine(line,k).ok,line.name+' '+k);
  assert.equal(line.roadStats.uturns,stats.uturns);
  assert.deepEqual(line.stopsBack,line.stops.slice().reverse().map(id=>stops[id].pair),line.name);
  for (const rev of [false,true]) {
    const ids=rev ? line.stopsBack : line.stops;
    const legs=rev ? line.legsBack : line.legs;
    const base=rev ? prior.stopsBack : prior.stops;
    const start=ids.indexOf(base[0]);
    assert.deepEqual(ids.slice(start,start+base.length),base);
    const g=c.routeGeometry(line,rev), oldG=c.routeGeometry(prior,rev);
    assert.deepEqual(g.stopAt.map(pt=>pt.stopId),ids);
    const delta=span(g)-span(oldG);
    assert(delta>0 && delta/span(oldG)<=.10,line.name+' 延伸比例 '+delta/span(oldG));
    maxPercent=Math.max(maxPercent,delta/span(oldG)*100);
    max=Math.max(max,delta);min=Math.min(min,delta);total+=delta;
    extraCalls+=ids.length-base.length;
    assert.equal(new Set(ids).size,ids.length);
    assert.equal(new Set(legs.map(leg=>leg.edge)).size,legs.length);
    for (let i=0;i<ids.length;i++) {
      const s=stops[ids[i]];
      assert.equal(s.lines.filter(id=>id===line.id).length,1);
      if (i && (i<=start || i>=start+base.length))
        assert(g.stopAt[i].s-g.stopAt[i-1].s>=220,line.name+' 新站过密');
    }
    for (const [i,g] of legs.entries()) {
      const e=edges[g.edge];
      assert(c.canTraverse(e,g.dirSign)&&!e.busForbidden&&!e.removed&&!e.stub,line.name);
      if (!i) continue;
      const prev=legs[i-1],a=edges[prev.edge], n=prev.dirSign>0?a.b:a.a;
      assert.equal(n,g.dirSign>0?e.a:e.b);
      assert(c.canTurn(n,a,e));
      const approach=getApproachLanes(c,a,prev.dirSign);
      const turn=approach.exits.find(exit=>exit.edgeId===e.id&&exit.dirSign===g.dirSign)?.turn;
      assert(turn && turn!=='uturn' && allowedLaneIndices(approach,turn,{busOK:true,busLanePeak:true}).length,
        line.name+' 路口 '+n);
    }
  }
}
console.log({before,after,affected:affected.size,links:TERMINAL_LINKS.length,extraCalls,min,max,maxPercent,total});
// 运营调度从真实班表发车，按已分配车位检验每种进出场接驳。现场进出闸跟车另见场站回放。
// 跨线检查只复用同一场、同方向的道路，不以单条线的首选场代替一辆车实际使用的场。
const t=new Traffic(null,c,new SignalSystem(c),{driverSeed:1604,passengerRate:0,maxCars:0,maxPeds:0,maxBikes:0});
const ops=t._ops;
assert(ops && ops.plans.length===after.directions);
let scheduled=0, pullouts=0, returns=0, links=0, observations=0;
for(const p of ops.plans){
  if(!affected.has(p.line.name)) continue;
  const ids=p.rev?p.line.stopsBack:p.line.stops;
  assert.equal(p.start.id,ids[0]); assert.equal(p.end.id,ids.at(-1));
  assert(p.table.length>0);
  const out=new Set(), back=new Set();
  for(let i=0; i<p.table.length;i++){
    const tr=ops.trip(p,0,i), d=tr.depot, tag=p.line.name+' '+p.rev+' '+tr.departure+' '+d.name;
    assert.equal(tr.departure,p.table[i]);
    assert(tr.vehicle.fleetId && tr.driverId && ops.bayFor(tr)>=0,tag);
    assert.equal(tr.vehicle.depot.id,d.id);
    if(!tr.hasPrior) out.add(d);
    if(!tr.next) back.add(d);
    else{
      assert.equal(tr.next.vehicle.fleetId,tr.vehicle.fleetId);
      assert.equal(tr.next.driverId,tr.driverId);
      assert.equal(tr.next.plan.start.id,stops[p.end.id].pair);
      links++;
    }
    scheduled++;
  }
  for (const d of out) {
    assert(busDeadheadGeometry(c,d.gate,p.start)?.length>=0,p.line.name+' 无出场通路：'+d.name);
    pullouts++;
  }
  for (const d of back) {
    assert(busDeadheadGeometry(c,p.end,d.gate)?.length>=0,p.line.name+' 无回场通路：'+d.name);
    returns++;
  }
  // 独立测试叫车：原终点要能上车，新终点只能下车；计划应排队而不是瞬移给车。
  const h=p.line.type==='night'?0:8;
  const prior=old[p.line.id], oldEnd=(p.rev?prior.stopsBack:prior.stops).at(-1);
  assert.equal(t.callBus(p.line.id,p.end.id,420,h),null);
  const from=oldEnd===p.end.id?p.start.id:oldEnd;
  const ticket=t.callBus(p.line.id,from,420,h);
  assert(ticket?.queued && ticket.rev===p.rev && ticket.fleetId,p.line.name+' '+p.rev+' '+from+' 叫车失败');
  const [extra]=t._opsExtras.values();
  assert.equal(extra.calledStopId,from);
  assert.equal(extra.vehicle.fleetId,ticket.fleetId);
  assert.equal(extra.plan.end.id,p.end.id);
  t._opsExtras.clear(); observations++;
}
assert.equal(observations,2*affected.size);
console.log({scheduled,links,pullouts,returns,observations});
if(process.argv.includes('--drive')){
  // 隔离重放：使用游戏真实的公路信号、站台、AI 驾驶和车门逻辑，不放社会车辆或其他线路。
  const trips=[],dt=t._dt=.08;
  for(const {line,rev} of t._busPlan) {
    if(!affected.has(line.name)) continue;
    const b=t._addBus(line,rev,1);
    applyBusDrivingProfile(b,{high:1});
    trips.push({b,ids:rev?line.stopsBack:line.stops,seen:[],
      ctx:{timeOfDay:line.type==='night'?0:8,weather:'clear',grip:1}});
    t.buses.length=0;
  }
  assert.equal(trips.length,affected.size*2);
  for(let tick=0;tick<60000 && !trips.every(q=>q.done);tick++){
    t.time+=dt;t.signals.update(dt);
    for(const q of trips){
      if(q.done)continue;
      const b=q.b; t.buses[0]=b;
      t._updateBus(b,dt,q.ctx);
      if(b.state==='dwell' && b.curStop!==q.seen.at(-1))q.seen.push(b.curStop);
      q.done=b.state==='layover';
    }
  }
  for (const {b,ids,seen,done} of trips) {
    assert(done,b.line.name+' 未到终点 '+b.rev+' '+b.state+' '+b.s);
    assert.deepEqual(seen,ids,b.line.name+' 漏站');
  }
  console.log('AI drive:',trips.length,'directions,',trips.reduce((sum,q)=>sum+q.seen.length,0),'calls.');
}

