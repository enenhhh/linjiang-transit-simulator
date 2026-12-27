import { busDirections } from '../src/bus_directions.js';
// node tests/bus-turn-guide.test.mjs
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Game } from '../src/game.js';
import { BusTurnGuide, busTurnSteps } from '../src/bus_turn_guide.js';

const fake = (h, name='岔路', degree=4) => {
  const city = { nodes: [{ id:0, edges:Array(degree) }], edges:[
    { id:0, dir:{ x:0, z:1 }, name:'直路' }, { id:1, dir:{ x:Math.sin(h), z:Math.cos(h) }, name },
  ] };
  const geo = { points:[
    {edge:0,dirSign:1,s:0}, {edge:0,dirSign:1,s:300}, {edge:0,dirSign:1,s:303,node:0},
    {edge:0,dirSign:1,s:320,node:0}, {edge:1,dirSign:1,s:330}, {edge:1,dirSign:1,s:600},
  ], length:600 };
  return new BusTurnGuide(city, geo);
};
for (const [dh,type] of [[1.5,'left'],[-1.5,'right'],[3.14,'uturn'],[.4,'slightLeft'],[-.4,'slightRight']]) {
  const [t] = fake(dh).steps;
  assert.equal(t.type,type); assert.equal(t.s,300); assert.equal(t.exit,330);
}
assert.deepEqual(fake(0).steps, []);
assert.deepEqual(fake(.05).steps, []);
assert.deepEqual(fake(.4,'直路').steps, []);
assert.deepEqual(fake(-.4,'歧路',2).steps, []);
const recorder = () => ({
  busy: false, attempts:0, calls:[], cancel:0,
  announceDriverTurn(text,options) {
    assert(options.isValid(), 'synchronous speech validity');
    this.attempts++;
    if (this.busy) return false;
    this.calls.push({text,options}); return true;
  },
  cancelDriverTurn() { this.cancel++; },
});
{
  const guide = fake(-1.5), ann=recorder();
  const feed = (s, now, extra) => guide.update({s, speed:10, now, front:6, ...extra}, ann);
  assert.equal(feed(150,0,{stopS:190}).afterStop,true);
  assert.equal(ann.calls.length,0);
  assert.equal(feed(150,1,{speed:0}).dist,144);
  assert.equal(ann.calls.length,0);
  ann.busy=true; feed(150,2); feed(151,2.25); assert.equal(ann.attempts,1);
  ann.busy=false; feed(160,3); feed(190,6);
  assert.equal(ann.calls.length,1); assert.equal(ann.calls[0].text,'前方130米，右转，岔路');
  assert(feed(250,10).near); assert.equal(ann.calls.at(-1).text,'前方右转');
  assert(!ann.calls[0].options.isValid(), 'superseded cue must not resume');
  feed(249,12); feed(250,19); feed(190,30); assert.equal(ann.calls.length,2);
  assert(feed(295,32).here); assert.equal(ann.calls.at(-1).options.isValid(),false);
  assert.equal(feed(305,34).node,0); assert.equal(feed(330,37),null);
  assert.equal(feed(251,50,{hidden:true}),null); assert.equal(feed(251,51,{limit:275}),null);
  assert.equal(ann.calls.length,2); assert(ann.cancel>0);
}
{
  const guide=fake(1.2), ann=recorder();
  guide.update({s:250,speed:7,voice:false},ann);
  assert.equal(ann.attempts,0);
  guide.update({s:250,speed:7},ann); assert.equal(ann.calls.length,1);
  guide.cancel();
  assert(!ann.calls[0].options.isValid(), 'delayed speech invalidated on teardown');
}
const city=buildCity();
const labels = {}, sides = {};
let variants=0, turns=0;
for (const l of city.lines) for (const rev of busDirections(l)) {
  const geo=city.routeGeometry(l,rev), steps=busTurnSteps(city,geo,l.loop);
  variants++;
  let prev=-1;
  for (const step of steps) {
    turns++; labels[step.text]=(labels[step.text]||0)+1;
    assert(step.s>=prev && step.exit>step.s && step.exit<=geo.length);
    prev=step.exit;
    const a=city.edges[step.edgeIn], b=city.edges[step.edgeOut];
    if (step.type==='roundabout') {
      assert.match(step.text,/^环岛第[1-4]出口$/);
      assert(!step.road.endsWith('环岛'));
    }
    if (a.ramp || b.ramp) assert.notEqual(step.type,'uturn');
    if (a.roundaboutRole === 'ring' && b.roundaboutRole === 'ring') assert.fail('No instruction between ring segments');
    if (!a.ramp && !b.ramp && !a.roundaboutRole && !b.roundaboutRole && ['left','right'].includes(step.type)) {
      const kind=city.turnType(step.node, a, a.b===step.node ? 1 : -1, 0, b, b.a===step.node ? 1 : -1);
      assert.equal(kind,step.type);
      sides[kind]=(sides[kind]||0)+1;
    }
  }
}
assert(variants>200 && turns>500 && sides.left>100 && sides.right>100);
assert(labels['驶入匝道'] || labels['左转上匝道']);
assert(labels['驶出环岛']>0);
console.log('Directions:',variants,'maneuvers:',turns,'direction checks:',sides,'labels:',labels);

const line=city.lines.find(l=>l.name==='社区7'), geo=city.routeGeometry(line,false), ann=recorder();
const g=Object.assign(Object.create(Game.prototype),{city,line,geo,ann,phys:{speed:7,length:8},bus:{},input:{gear:'D'},
  doorOpen:[false,false],doorT:[0,0],settings:{},simT:10,trips:0,stopIdx:1});
const locate=s=>{
  const pos=g.pointAt(s); g.routeIdx=g.idxAt(s); Object.assign(g.phys,pos);
  g.trackRoute(pos.x,pos.z); g.lane=city.nearestLane(pos.x,pos.z,pos.y);
};
locate(340);
let t=g.turnAhead(); assert.equal(t.type,'left'); assert.equal(t.road,'浣花东路'); assert(t.near);
assert.equal(ann.calls.at(-1).text,'前方左转');
assert.equal(g.turnAhead({gear:'R'}),null);
assert(!ann.calls.at(-1).options.isValid());
locate(435); g.simT+=15;
t=g.turnAhead(); assert.equal(t.type,'right'); assert.equal(t.road,'新华路');
g.docked={}; assert.equal(g.turnAhead(),null); g.docked=null;
g.doorT[0]=.2; assert.equal(g.turnAhead(),null); g.doorT[0]=0;
g.trackRoute(g.phys.x+45,g.phys.z+55); assert.equal(g.turnAhead(),null);
locate(340); g.phys.h+=Math.PI; assert.equal(g.turnAhead(),null);
locate(340); g.duty={stops:[{s:350}]}; assert.equal(g.turnAhead(),null);
g.duty=null; g.stopIdx=0; g.trips=1; locate(geo.length-56);
assert.equal(g.turnAhead().road,'云栖东大道');
locate(45); assert.equal(g.turnAhead(),null);
g.setRoute(false); assert.equal(g._turnGuide,null);
console.log('Community 7 left/right, docking, reversal, deviation, duty cutoff and loop seam OK');
