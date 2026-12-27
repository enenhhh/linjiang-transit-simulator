// node tests/bus-ring.test.mjs
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { SignalSystem } from '../src/signals.js';
import { Game } from '../src/game.js';
import { BusPlanner } from '../src/transit_plan.js';
import { busDirections, loopDirection } from '../src/bus_directions.js';
import { busTripDisplay } from '../src/transit_copy.js';
import { predictStopArrivals, upcomingBusSlot } from '../src/arrival_board.js';
import { stopPanelHTML } from '../src/explore/panels.js';
import { BusPassengerState } from '../src/explore/state_bus.js';
import { busHeadway } from '../src/bus_service.js';
import { getApproachLanes, allowedLaneIndices } from '../src/lane_rules.js';

const c = buildCity(), t = new Traffic(null, c, new SignalSystem(c), {passengerRate:0,maxBuses:0});
const planner = new BusPlanner(c);
const loops = c.lines.filter(l=>l.loop);
assert.deepEqual(loops.filter(l=>l.stopsBack.length).map(l=>l.name),
  ['10路','39路','社区13','社区15','社区3','社区5','社区7','社区9','社区21']);
assert.deepEqual(loops.filter(l=>!l.stopsBack.length).map(l=>l.name), ['游1','游2']);
assert.equal(c.stops.length, 2771+50);
assert.equal(t._busPlan.length,410);
assert.equal(loopDirection(c.lines[0]),'');
assert.equal(loopDirection({loop:true}),'环线');
assert.equal(loopDirection(loops.find(l=>l.name==='社区3')), '外环方向');
assert.equal(loopDirection(loops.find(l=>l.name==='10路')), '内环方向');
assert.equal(busHeadway(loops.find(l=>l.name==='社区7'), 8, 4, true),84);
for (const p of c.stops.slice(2771)) {
  assert(p.lines.length && p.lines.every(id=>c.lines[id].loop && c.lines[id].stopsBack.includes(p.id)));
}
let calls=0, count=0;
for (const line of loops) {
  const dirs = busDirections(line);
  assert.deepEqual(t._busPlan.filter(p=>p.line===line).map(p=>p.rev),dirs);
  assert.deepEqual(planner.dirsOf(line).map(d=>d.rev),dirs);
  if (dirs.length===2) {
    assert.deepEqual(line.stopsBack, [line.stops[0], ...line.stops.slice(1).reverse()].map(id=>c.stops[id].pair));
    assert.notEqual(loopDirection(line), loopDirection(line,true));
  } else {
    assert.equal(loopDirection(line),loopDirection(line,true));
    assert.equal(t.addRideBus(line.id,'normal',null,true).rev,false);
  }
  for (const rev of dirs) {
    const ids=rev?line.stopsBack:line.stops, legs=rev?line.legsBack:line.legs;
    const g=c.routeGeometry(line,rev), label=loopDirection(line,rev);
    assert.deepEqual(g.stopAt.map(s=>s.stopId), ids);
    const signed=g.points.reduce((a,p,i,arr)=>{
      const q=arr[(i+1)%arr.length]; return a+p.x*q.z-q.x*p.z;
    },0);
    assert.equal(label, signed>0?'内环方向':'外环方向');
    assert.equal(new Set(ids).size,ids.length);
    for (const [i,leg] of legs.entries()) {
      const e=c.edges[leg.edge], next=legs[(i+1)%legs.length], f=c.edges[next.edge];
      const n=leg.dirSign>0?e.b:e.a;
      assert.equal(n,next.dirSign>0?f.a:f.b);
      assert(c.canTraverse(e,leg.dirSign) && c.canTurn(n,e,f));
      const approach=getApproachLanes(c,e,leg.dirSign);
      const out=approach.exits.find(q=>q.edgeId===f.id && q.dirSign===next.dirSign);
      assert(out && out.turn!=='uturn' && allowedLaneIndices(approach,out.turn,{busOK:true,busLanePeak:true}).length, line.name+' @ '+n);
    }
    const game=Object.assign(Object.create(Game.prototype),{city:c,line,driverPower:{lv:true},bus:{},mesh:{userData:{setDisplay:info=>assert.equal(busTripDisplay(info).destination,label)}}});
    game.setRoute(rev); game.updateDisplay(); assert.equal(game.dirName(),label);
    game.stopIdx=ids.length-1; game.trips=0; game.advanceStop(false);
    assert(game.rev===rev && game.nextStopId()===ids[0] && game.isTerminalIdx(0));
    const dir=planner.dirsOf(line).find(d=>d.rev===rev);
    const wrap=planner.rideInfo(dir,ids.at(-1),ids[0]);
    const seg=planner.seg(dir,ids.at(-1),ids[0],wrap);
    assert(seg.rev===rev && seg.directionName===label && seg.stops===1 && seg.dist>0);
    t.buses.length=0;
    const bus=t.addRideBus(line.id,'normal',null,rev);
    assert.equal(bus.rev,rev);
    const rider=Object.assign(Object.create(BusPassengerState.prototype),{G:{city:c},bus});
    assert(rider.topPanel().includes(label));
    bus.stopIdx=ids.length;
    assert.equal(upcomingBusSlot(bus).stopId,ids[0]);
    assert(upcomingBusSlot(bus).s>bus.geo.length);
    for(const id of ids) {
      const p=c.stops[id], pair=c.stops[p.pair];
      if (dirs.length===2) assert(pair.pair===id && pair.name===p.name && p.edge===pair.edge && pair.dirSign===-p.dirSign && !p.oneWay);
      assert(p.lines.includes(line.id));
      t.buses.length=0; const b=t.callBus(line.id,id,95,11);
      assert(b && b.rev===rev && b.geo.loop && b.calledStopId===id);
      assert.equal(t._busDisplay(b).destination,label);
      assert.equal(t._busDest(b),label);
      const eta=predictStopArrivals(c,[b]).get(id)?.[0];
      assert(eta?.destination===label && Number.isFinite(eta.eta),line.name+' '+id);
      assert(stopPanelHTML({city:c,touch:true,stopEta:()=>[{line,lineId:line.id,min:1}]},p,5).includes(label));
      calls++;
    }
    count++;
  }
}
console.log('Ring paths, driving, ride, planner, LED, stop panels and callBus:',count,'directions /',calls,'served platforms');
