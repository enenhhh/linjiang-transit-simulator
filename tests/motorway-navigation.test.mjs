// PLAN may point to the 0104 HTML. Pass --unit to skip the real city entirely.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { planRoad, RoadGuide, stepText } from '../src/road_nav.js';
import { trafficCity } from './traffic-fixture.mjs';

const near = (a, b, eps = 1e-6) => assert(Math.abs(a - b) < eps, `${a} != ${b}`);
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const signed = r => r.legs.map(l => l.edge * l.dirSign);
const round = n => +n.toFixed(3);
function checkProfile(r, start, finish) {
  const P = r.points, g = new RoadGuide(r);
  near(gap(P[0], start), 0); near(gap(P.at(-1), finish), 0);
  near(P[0].y, start.y); near(P.at(-1).y, finish.y);
  near(P[0].time, 0); near(P.at(-1).time, r.time);
  let s = 0, eta = r.time;
  for (const [i, p] of P.entries()) {
    if (i) {
      s += gap(P[i - 1], p);
      assert(p.s > P[i - 1].s && p.time > P[i - 1].time);
    }
    near(p.s, s);
    const u = g.update(p.x, p.z);
    assert(u.eta <= eta + 1e-6 && u.eta >= 0);
    near(u.eta, r.time - p.time); eta = u.eta;
  }
  near(eta, 0); near(r.length, s); assert(g.last.arrived);
  const atEnd = new RoadGuide(r).update(finish.x, finish.z);
  near(atEnd.eta, 0); assert(atEnd.arrived);
}

// No intermediate turn samples. Include both halves of the gap and exactly one signal wait.
{
  const start = {x:0,z:0,y:0}, finish = {x:0,z:106,y:0};
  const city = {
    nodes: [{}, {signal:true, edges:[0,1,2]}, {}],
    edges: [0,1].map(id => ({id, a:id, b:id+1, dir:{x:0,z:1}, lanes:1, oneway:1,
      cls:'expressway', speedLimit:id ? 36 : 80, ramp:!!id, name:'road'+id})),
    nearestLane: (x,z) => ({edge:z ? 1 : 0, dirSign:1, s:z ? 50 : 0}),
    usableLength: () => 50, laneCenter: (e,d,l,s) => ({x:0,z:56*e.id+s,y:0}),
    findPath: () => [], turnCurve: () => { throw Error('no turn samples'); }
  };
  const r = planRoad(city, start, finish);
  near(r.time, 50/19 + 9 + 56/10); checkProfile(r, start, finish);
  const g = new RoadGuide(r);
  near(g.update(0,25).eta, 25/19 + 9 + 56/10);
  near(g.update(0,81).eta, 2.5);
  const legacy = {...r, points:r.points.map(({time,...p}) => p)};
  near(new RoadGuide(legacy).update(0,25).eta, 81/106*r.time);
  for (const [mode,v] of [['walk',4.2],['bike',5.5]]) {
    const q = planRoad(city, start, finish, {mode});
    near(q.time, 100/v); near(q.length, 106);
    assert(q.points.every(p => p.time == null));
  }
  // Reprojecting either endpoint onto a blocked direction must not override a
  // physically matching, legal directed leg. Forging its station or side fails.
  for (const e of city.edges) Object.assign(e,{closed:true,gradeSep:true});
  city.edges.push({id:2,closed:true,gradeSep:true,noExitMask:1});
  city.canTraverse = (e,d) => e.id===2 ? d===-1 : d===1;
  city.nearestLane = (x,z) => ({edge:2,dirSign:1,s:z});
  const directed = [{edge:0,dirSign:1,s0:0},{edge:1,dirSign:1,s1:50}];
  assert.equal(planRoad(city,start,finish,{directed}).legs,directed);
  assert.equal(planRoad(city,start,finish),null);
  assert.equal(planRoad(city,{...start,x:2},finish,{directed}),null);
  assert.equal(planRoad(city,start,{...finish,y:10},{directed}),null);
  assert.equal(planRoad(city,start,finish,{directed:[{edge:2,dirSign:-1}]}),null);
}

if (!process.argv.includes('--unit')) {
  const hook = registerHooks({load:(url,ctx,next) => url.endsWith('.css')
    ? {format:'module',shortCircuit:true,source:'export {}'} : next(url,ctx)});
  const { TransitPhone } = await import('../src/transit_phone.js');
  const { DrivingState } = await import('../src/explore/state_drive.js');
  const { ExploreGame } = await import('../src/explore.js');
  hook.deregister();
  const city = trafficCity({depots:true}), E = city.edges, U = e => city.usableLength(e);
  const at = (id, d=1, lane=0, s=U(id)/2) => city.laneCenter(id,d,lane,s);
  const ids = (a,b) => Array.from({length:b-a+1},(_,i)=>a+i);
  for (const [start,end,limit,v] of [[17197,17205,40,11],[18644,18667,60,60/3.6]]) {
    const a = at(start), b = at(end), r = planRoad(city,a,b);
    assert.deepEqual(signed(r),ids(start,end));
    assert(r.legs.every(l=>E[l.edge].ramp && E[l.edge].cls==='expressway' && E[l.edge].speedLimit===limit));
    checkProfile(r,a,b); near(r.time,r.length/v);
    assert(r.time >= r.length*3.6/limit - 1e-6);
    const straight = r.legs.reduce((t,l)=>t+(l.s1??U(l.edge))-(l.s0??0),0);
    if (start===17197) { near(r.length,185.81548,.001); near(r.length-straight,47.97702,.001); }
    console.log('drive',start,end, {metres:round(r.length),joins:round(r.length-straight),seconds:round(r.time)});
  }

  // The sampled tangent used to turn the 1 cm starts into a left and a U-turn respectively.
  for (const [id,d,branch,dest,node] of [[16444,1,17217,17224,14620],[16500,-1,17327,17339,14675]]) {
    for (const s of [U(id)/2,U(id)-.01]) {
      const a = at(id,d,1,s), b = at(dest), r = planRoad(city,a,b);
      assert.deepEqual(signed(r),[id*d,...ids(branch,dest)]);
      const st = r.steps.find(t=>t.node===node);
      assert.equal(st.type,'slightRight'); assert.match(stepText(st),/靠右/);
      checkProfile(r,a,b);
    }
  }
  // Independent reference: signed exit arrow, including left-hand system forks.
  const moves = new Map(city.interchanges.flatMap(h=>h.movements.map(m=>[m.id,m])));
  const checked = {left:0,right:0};
  for (const sign of city.roadSigns) {
    if (sign.kind!=='exit' || !Object.hasOwn(checked,sign.arrow)) continue;
    const m = moves.get(sign.movementId), e = E[m.fromEdge], chain = m.ramps;
    if (e.stub || !city.canTraverse(e,sign.approachDirection) || chain.some(id=>E[id].stub||!city.canTraverse(id,1))) continue;
    if (!city.canTurn(sign.targetNode,e,chain[0])) continue;
    // Keep the sign test independent of the far-end merge: its centre can also
    // lie on the opposite carriageway. Plan to a uniquely matched ramp point.
    const target = chain.findLast(id => {
      const p = at(id);
      return gap(p,city.nodes[sign.targetNode]) > 81 && city.nearestLane(p.x,p.z,p.y).edge === id;
    });
    assert.notEqual(target,undefined,sign.movementId);
    const expected = [e.id*sign.approachDirection,...chain.slice(0,chain.indexOf(target)+1)];
    const lane = Math.floor((e.lanes-1)/2);
    const type = sign.arrow==='left'?'slightLeft':'slightRight';
    for (const s of [U(e)/2,U(e)-.01]) {
      const r = planRoad(city,at(e.id,sign.approachDirection,lane,s),at(target));
      assert(r,`no route: ${sign.movementId}`);
      assert.deepEqual(signed(r),expected,sign.movementId);
      assert.equal(r.steps.find(t=>t.node===sign.targetNode)?.type,type,sign.movementId);
    }
    // A verified directed endpoint on the ramp must not be rejected because
    // the unhinted projection chose an overlapping, blocked carriageway.
    const from = at(e.id,sign.approachDirection,e.lanes-1,U(e)-.01), to = at(chain.at(-1));
    const directed = [{edge:e.id,dirSign:sign.approachDirection,s0:U(e)-.01},...chain.map(edge=>({edge,dirSign:1}))];
    directed.at(-1).s1 = U(chain.at(-1))/2;
    const r = planRoad(city,from,to,{directed});
    assert.equal(r?.legs,directed,sign.movementId);
    assert.equal(r.steps.find(t=>t.node===sign.targetNode)?.type,type,sign.movementId);
    near(gap(r.points[0],from),0); near(gap(r.points.at(-1),to),0);
    const q = city.nearestLane(to.x,to.z,to.y);
    if (!city.canTraverse(q.edge,q.dirSign)) {
      assert.equal(planRoad(city,from,to),null,'unverified blocked destination');
      assert.equal(planRoad(city,from,to,{directed:[...directed.slice(0,-1),{...directed.at(-1),s1:0}]}),null);
      assert.equal(planRoad(city,from,to,{directed:[...directed.slice(0,-1),{...directed.at(-1),dirSign:-1}]}),null);
      console.log('verified endpoint',sign.movementId,chain.at(-1),'instead of blocked',q.edge,q.dirSign);
    }
    checked[sign.arrow]++;
  }
  assert(checked.left>0 && checked.right>0); console.log('exit signs',checked);

  // Navigation-only connector, not the centreline used by vehicle physics.
  const a = at(16445,-1,1), b = at(17205);
  const raw = () => city.turnCurve(14620,16445,-1,1,17196,1,0), before = raw();
  const mixed = planRoad(city,a,b);
  assert.deepEqual(signed(mixed),[-16445,...ids(17196,17205)]);
  assert.deepEqual(raw(),before); checkProfile(mixed,a,b);
  const P = mixed.points, i = P.findIndex(p=>p.node===14620), j = P.findLastIndex(p=>p.edge===17196 && p.node==null);
  const angles = P.slice(i-2,j+1).slice(1).map((q,k)=>{
    const p = P[i-2+k], dx=q.x-p.x, dz=q.z-p.z;
    assert(dx*Math.sin(a.h)+dz*Math.cos(a.h)>0,'reversed display segment');
    return Math.atan2(dx,dz);
  });
  angles.push(at(17196).h);
  const worst = Math.max(...angles.slice(1).map((h,k)=>Math.acos(Math.min(1,Math.cos(h-angles[k])))*180/Math.PI));
  assert(worst<15,`entry heading jump ${worst}`);
  const split = P[i-1], g = new RoadGuide(mixed);
  near(g.update(split.x,split.z).eta,(mixed.length-split.s)/11);
  near(mixed.time,split.s/19+(mixed.length-split.s)/11);
  console.log('14620',{maxHeadingDelta:round(worst),seconds:round(mixed.time)});

  const origin = at(17196,1,0,35-(city.laneInset?.(E[17196],14620) ?? city.nodeRadius(14620))), hint = {edge:17196,dirSign:1}, correct = {...origin,edgeHint:hint};
  const r = planRoad(city,correct,b);
  assert.deepEqual(signed(r),ids(17196,17205)); near(r.length,214.47094+E[17196].length/2-35,.001);
  const unhinted = planRoad(city,origin,b);
  for (const bad of [999999,17339,{edge:17196,dirSign:-1}]) {
    assert.deepEqual(planRoad(city,{...origin,edgeHint:bad},b).legs,unhinted.legs);
  }
  const L = Object.freeze(r.legs.map(l=>Object.freeze({...l})));
  const taxi = planRoad(city,origin,b,{directed:L});
  assert.equal(taxi.legs,L); assert.equal(taxi.firstRoad,E[17196].name); checkProfile(taxi,origin,b);
  assert.equal(planRoad(city,origin,b,{directed:[{edge:17196,dirSign:-1}]}),null);
  for (const mode of ['walk','bike']) assert.deepEqual(planRoad(city,correct,b,{mode}),planRoad(city,origin,b,{mode}));

  // Use the actual location providers and phone/Explore methods, without constructing a DOM.
  const game = Object.assign(Object.create(ExploreGame.prototype),{city,car:{phys:correct},hud:{toast(){}},ann:{say(){}},time:10});
  game.state = new DrivingState(game);
  const state = game.state;
  const phone = Object.assign(Object.create(TransitPhone.prototype),{city,_loc:{h:0},_navMode:'drive',
    _scheduleMapDraw(){},close(){},opts:{getLocation:()=>game.location(),onStartNav:(...args)=>game.startRoadNav(...args)}});
  phone._readData(); near(phone._startPoint().y,origin.y); assert.deepEqual(phone._readLocationOnce().edgeHint,hint);
  phone._planRoads(b); assert.deepEqual(signed(phone._road.drive),signed(r));
  phone._startRoadNav(); assert.equal(game.roadNav.route,phone._road.drive);
  game._routePlan = game.roadNav.route; game.roadNav.guide.update = () => ({lost:true});
  game._updateRoadNav(.2); assert.notEqual(game.roadNav.route,phone._road.drive);
  assert.deepEqual(signed(game.roadNav.route),signed(r));
  const deck = at(16495,1,1), dest = at(17367), pin = {x:dest.x,z:dest.z};
  state.car.phys = deck; phone._readData();
  assert.equal(phone._startPoint().edgeHint,undefined); near(phone._readLocationOnce().y,deck.y);
  phone._planRoads(pin); const route = phone._road.drive;
  assert.equal(route.legs[0].edge,16495); assert.equal(route.legs.at(-1).edge,17367);
  assert.equal(route.legs.length,13); assert(route.length<400);
  assert.deepEqual(route.legs,planRoad(city,{...deck,edgeHint:13244},pin).legs);
  phone.setLocation(correct); assert.deepEqual(phone._loc.edgeHint,hint);
  phone.setLocation({x:deck.x,z:deck.z}); assert.equal(phone._loc.edgeHint,undefined); assert.equal(phone._loc.y,undefined);
  console.log('phone',{deckMetres:round(route.length),sharedDeckMetres:round(r.length)});

  for (const name of ['outer-east','outer-west']) {
    const hub = city.interchanges.find(h=>h.id===name);
    const incoming = hub.movements.find(m=>E[m.fromEdge].motorway==='G60' && city.canTraverse(m.fromEdge,1)).fromEdge;
    const blocked = hub.movements.find(m=>E[m.toEdge].motorway==='G60' && E[m.toEdge].a===E[incoming].b).toEdge;
    const bad = {...at(blocked,1,1,80),edgeHint:{edge:blocked,dirSign:-1}}, end = at(incoming,-1,1,75);
    assert.equal(planRoad(city,at(incoming,1,1,50),bad),null);
    assert.equal(planRoad(city,bad,end),null);
    const fake = [{edge:blocked,dirSign:-1,s0:35},{edge:incoming,dirSign:-1,s1:75}];
    assert.equal(planRoad(city,bad,end,{directed:fake}),null,'cannot flip a blocked origin');
    assert.equal(planRoad(city,end,bad,{directed:fake}),null,'cannot replace a blocked destination');
    assert.equal(planRoad(city,at(blocked,1,1,30),bad),null);
    assert.deepEqual(signed(planRoad(city,at(blocked,-1,1,35),end)),[-blocked,-incoming]);
  }
}
