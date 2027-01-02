// node tests/priority-display.test.mjs — real route, HUD and instance updates; no WebGL or full-city build.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { Group, Scene } from 'three';
import { installRoadGeometry, routeGeometry } from '../src/city.js';
import { World } from '../src/world.js';
import { Game } from '../src/game.js';
import { BusPassengerState } from '../src/explore/state_bus.js';
import { DrivingState } from '../src/explore/state_drive.js';
import { OnFootState } from '../src/explore/state_foot.js';
import { entryReds, fastSignalScale } from '../src/explore/signal_display.js';
import { capture } from '../src/driving_snapshot.js';
import { DriveScope } from '../src/driving_scope.js';
import { createTrain, limits, pos, stops } from '../src/tram/ops.js';
import { TramState } from '../src/tram/state.js';
import { TramView } from '../src/tram/view.js';

const hook = registerHooks({ load(url, ctx, next) {
  return url.endsWith('.css') ? { format:'module', source:'', shortCircuit:true } : next(url, ctx);
} });
const [{ UI }, { ExploreHUD }] = await Promise.all([import('../src/ui.js'), import('../src/explore/hud.js')])
  .finally(() => hook.deregister());
const noop = () => {};
const nodes = [[0,0],[0,-100],[100,0],[-100,0],[0,100]].map(([x,z],id) => ({ x,z,id,edges:[],signal:id===0,y:0 }));
const edges = [0,1,2,3].map(id => {
  const a = id === 0 ? 1 : 0, b = id === 0 ? 0 : id+1;
  nodes[a].edges.push(id); nodes[b].edges.push(id);
  const dir = { x:(nodes[b].x-nodes[a].x)/100, z:(nodes[b].z-nodes[a].z)/100 };
  return { id,a,b,dir,cls:'arterial',length:100,lanes:2,laneWidth:3.5,median:1,speedLimit:50 };
});
const city = { nodes, edges, edgesNear:() => edges };
installRoadGeometry(city);
const approach = { edge:0, dirSign:1, s:city.usableLength(edges[0])-8 };
const inside = { ...approach, inJunction:0 };
const exit = edge => ({ edge, dirSign:edge===0 ? -1 : 1 });
const known = (color, remain) => ({ color, remain });
const unknown = { color:'red', remain:60, countdownKnown:false };
const signals = {
  tramLocks:new Map(), timeScale:2, nodes:new Map([[0,{}]]), isSignalized:n => n===0,
  hasPriorityControl:n => n===0,
  rawState(n,e,turn) {
    if (n !== 0) return null;
    if (e !== 0) return known('green', 43);
    return turn === 'left' ? known('green', 15) : turn === 'right' ? known('red', 38) : unknown;
  },
  getState(n,e,turn) {
    const s = this.rawState(n,e,turn);
    return s?.countdownKnown === false ? { ...s, remain:null } : s;
  },
};

// Player routes have points, not traffic's .lines. Do not select a previous visit.
const route = edge => routeGeometry(city, { legs:[approach,exit(edge)], stops:[] });
const game = new Game({ city, signals, geo:route(1), routeIdx:1 }, true);
const ahead = () => game.signalAhead(approach, edges[0]);
const clockScale = () => fastSignalScale(game.signalAhead(approach, edges[0], true));
assert.equal(ahead().color, 'green');
assert.equal(clockScale(), 1);
const straight = route(3);
game.routeIdx = straight.points.length + 1;
game.geo = { points:[...straight.points,...route(2).points] };
assert.equal(ahead().remain, 38);
assert.equal(fastSignalScale(ahead()), 1, 'known recovery red must not accelerate');
assert.equal(clockScale(), 1, 'fast-clock path also respects lock-free recovery');
game.routeIdx = 0;
assert.equal(ahead().remain, null);
assert.equal(ahead().countdownKnown, false);
assert.equal(game.signalAhead(inside, edges[0]), null);
const r = { sig:{style:{}}, sigt:{style:{}} };
const hud = signal => UI.prototype.updateHUD.call({ r, settings:{} }, { signal });
hud(unknown); assert.equal(r.sigt.textContent, '等待');
hud(ahead()); assert.equal(r.sigt.style.color, 'var(--red)'); assert.equal(r.sigt.textContent, '等待');
hud(known('green', 9)); assert.equal(r.sigt.textContent, '9');
hud(null); assert.equal(r.sig.style.display, 'none');

const passenger = new BusPassengerState({ signals, settings:{signalFast:true} });
passenger.bus = { s:3, len:8, geo:{ lines:[{ node:0, edge:0, s:15, tt:'right' }] } };
assert.equal(passenger.signalTimeScale(), 1);
passenger.G.signals = { getState:(n,e,t) => t === 'right' ? unknown : known('red', 40) };
assert.equal(passenger.signalTimeScale(), 1, 'ignore the finite AI braking horizon');
for (const [seconds,scale] of [[31,3],[30,2],[11,2],[10,1]]) {
  const ordinary = { isSignalized:() => true, getState:() => known('red', seconds) };
  passenger.G.signals = game.signals = ordinary;
  assert.equal(passenger.signalTimeScale(), scale);
  assert.deepEqual(ahead(), { color:'red', remain:seconds, dist:8 });
  assert.equal(fastSignalScale(ahead()), scale);
  assert.equal(clockScale(), scale);
}
game.signals = { isSignalized:() => true, rawState:() => unknown };
assert.equal(clockScale(), 1);
assert.equal(ahead().remain, null);
const legacy = { tramLocks:new Map([[0,{}]]), rawState:signals.rawState };
assert.deepEqual(entryReds(legacy,0,0), { straight:true, left:false, right:true, uturn:true });

// Both drivers see the same crossing-time split, even if recovery ends before exit.
function cross(edge, controlled, reverse=false) {
  let fines = 0, warnings = 0, lane = inside;
  const sg = controlled ? { ...signals } : { getState:() => known('red', 20), rawState:() => known('red', 20) };
  const phys = { x:0,y:0,z:0,h:0,speed:5 };
  const driver = new Game({ city, signals:sg, phys, type:{}, simT:1, _indOn:{left:0,right:0}, lastLane:approach,
    input:{cancelIndicator:noop}, scoring:{checkSpeed:noop, redLight:() => fines++} }, true);
  const car = new DrivingState({ city:{...city,nearestLane:() => lane}, signals:sg, car:{phys,T:{length:4}} });
  car._lane = approach; car._redT = 0; car._redWarning = () => warnings++;
  const step = () => { driver.violations(.13,lane,edges[lane.edge],{}); car._redCheck(.13); };
  step();
  assert.equal(warnings, controlled ? 0 : 1);
  sg.hasPriorityControl = () => false;
  sg.rawState = sg.getState = () => known(edge===1 ? 'red' : 'green', 5);
  lane = exit(edge); if (reverse) phys.speed = -1;
  step(); step();
  return [fines,warnings];
}
assert.deepEqual(cross(1,true), [0,0]);
for (const edge of [0,2,3]) assert.deepEqual(cross(edge,true), [1,1]);
assert.deepEqual(cross(0,true,true), [0,0]);
assert.deepEqual(cross(2,false), [0,1], 'ordinary bus right-on-red exception and car warning retained');
assert.deepEqual(cross(3,false), [1,1]);

const foot = { G:{ signals:{...signals, isSignalized:() => false} }, near:{cw:{cw:{node:0,edge:0}}} };
const $ = { sig:{hidden:true,classList:{toggle:noop}}, sigB:{}, sigS:{} };
function walk(state) {
  foot.G.signals.pedState = () => state;
  const result = OnFootState.prototype.pedSignal.call(foot);
  ExploreHUD.prototype.setSignal.call({$}, result);
  return result;
}
assert.equal(walk({walk:true,remain:30,displayRemain:7}).remain, 3.5);
assert.equal($.sigS.textContent,'4s');
assert.equal(walk({walk:false,remain:0,displayRemain:null,countdownKnown:false}).remain, null);
assert.equal($.sigB.textContent, '请等待'); assert.equal($.sigS.textContent, '');
foot.G.signals.hasPriorityControl = () => false;
assert.equal(walk({walk:false}), null); assert($.sig.hidden);

const canvas = () => {
  const ctx = new Proxy({ labels:[], fillText(t){this.labels.push(t);} }, {get:(obj,k) => obj[k] ?? noop});
  return { width:480,height:300,getContext:() => ctx };
};
const record = { x:0,z:-20,heading:0,speed:0,length:8,width:2,road:0,line:{node:0},nextTurn:'left',flags:{},lights:{},lateral:{} };
capture({city,signals}, {}, record);
assert.equal(record.phases['0/0'],'green');
const scene = canvas(), scope = new DriveScope(scene,canvas());
scope.spatial = false;
scope.paint({city, get signals(){assert.fail('replay consulted live signals');}},record,{});
assert(scene.getContext().labels.includes('绿'));

const saved = globalThis.document;
try {
  globalThis.document = {createElement:canvas};
  const world = Object.assign(Object.create(World.prototype),{ city,root:new Group(),time:0 });
  const ordinary={
    nodes:new Map([[0,{}]]),tramLocks:new Map(),arrowBank:()=>null,
    rawState:(n,e)=>e?known('green',43):known('red',11),
  };
  world._signals();world.configureSignals(ordinary);world._sigSelector=()=>[0,1];
  const update=sg=>{world._signalsNow=sg;world._updateSignals({});};
  const uploadVersions=()=>[world.sigLamps.instanceColor.version,world.sigDigits.instanceColor.version,world.cellAttr.version];
  update(ordinary);assert.equal(world.sigDigits.count,2);assert.equal(world.sigLamps.count,12);
  const first=uploadVersions();update(ordinary);assert.deepEqual(uploadVersions(),first);
  const timers=()=>world.sigs.slice(0,2).map(s=>s.timerRemain);
  assert.deepEqual(timers(),[11,43]);
  // Current official renderer blanks the existing cabinet instead of dropping
  // the digit instance: one and only one countdown position per approach.
  const controlled={...ordinary,rawState:(n,e)=>e?{color:'green',remain:38,displaySeconds:19}:unknown};
  update(controlled);assert.deepEqual(timers(),[null,19]);assert.equal(world.sigDigits.count,2);
  const stable=uploadVersions();update(controlled);assert.deepEqual(uploadVersions(),stable);
  update(ordinary);assert.deepEqual(timers(),[11,43]);
  const gate = limits.find(g => g.node===1299), p = pos(gate.s);
  const net = { city,live:[],queues:stops.map(() => [0,0]),seconds:0,locks:new Map([[1299,{age:90}]]),
    gateAspect:(node,dir) => node===1299 ? (dir===1 ? 2 : 1) : 0 };
  const view = new TramView(new Scene(),net);
  view.update(p,[],1/60);
  const boards = [...view.heads.values()].find(h => h.g.node===1299).boards;
  assert.deepEqual(boards.map(b => [b.dir,b.sig]),[[1,2],[-1,1]]);
  const versions = boards.map(b => b.tex.version);
  net.gateAspect = (node,dir) => node===1299 && dir===1 ? 2 : 0;
  view.update(p,[],1/60);
  assert.deepEqual(boards.map(b => b.sig),[2,0]);
  assert.deepEqual(boards.map(b => b.tex.version),[versions[0],versions[1]+1]);
  delete net.gateAspect; view.update(p,[],1/60);
  assert.deepEqual(boards.map(b => b.sig),[0,0], 'old lock age cannot give permission');
  view.dispose();
} finally { if (saved === undefined) delete globalThis.document; else globalThis.document = saved; }

const t = Object.assign(createTrain(16,-1),{phase:'run',stopped:-1,permit:'线路放行',priority:{node:1299,ready:true}});
const fields = {}, q = key => fields[key] ??= {};
const tram = Object.assign(new TramState({settings:{}}),{net:{seconds:0},t,q,controlPhase:'run',advice:noop});
const detail = () => { tram.refresh(); return q('.t1-txt small').textContent; };
tram.net.gateAspect = (n,d) => n===1299 && d===-1 ? 2 : 0;
assert.match(detail(),/优先通行/);
t.priority.ready = false; t.priority.reason = '下游占用';
assert.match(detail(),/下游占用/); assert.notEqual(q('.t1-txt strong').textContent,'线路放行');
t.priority = {node:1299,ready:true}; t.permit = '轨道占用';
assert.doesNotMatch(detail(),/优先通行/); assert.equal(q('.t1-txt strong').textContent,'轨道占用');
t.permit = '线路放行'; tram.net.gateAspect = () => 0;
assert.doesNotMatch(detail(),/优先通行/);
console.log('PASS priority display: routes, clocks, entry verdicts, pedestrian HUD, recorded phase, digit packing and directional T1 permits');
