// node tests/driving-ramp-replay.mjs. Fixed seed and 50 ms steps. Isolated controller,
// not trip/FPS data. A held-red fixture tests the signal interface; it does not
// install a traffic light on a motorway. Forced types are chassis probes, not assignments.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildCity} from '../src/city.js';
import {Traffic} from '../src/traffic.js';
import {canDrive} from '../src/road_vehicle.js';

const city=buildCity(20261029), net=Object.assign(Object.create(city),{busDepots:[],depots:[]});
const settings={driverSeed:7331,passengerRate:0,maxBuses:0,maxCars:0,maxBikes:0,maxPeds:0,busPriority:false};
const dt=.05, rd=x=>+x.toFixed(4), near=(a,b)=>assert(Math.abs(a-b)<1e-7,`${a} != ${b}`);
function make(name,forcedType=null) {
  const t=new Traffic(null,net,null,settings);t._nid=1;
  const line=net.lines.find(l=>l.name===name), style={pace:5,lane:5,horn:5};
  const b=forcedType?t._addBus(line,false,2,0,forcedType,'normal',style):t.addRideBus(line.id,'normal',null,false,style);
  b.ride=true;
  return {t,b,g:b.geo};
}
function reset(x,s,v=0) {
  const {b,g,t}=x;
  Object.assign(b,{s,pi:0,v,acc:0,stopIdx:g.stopAt.length,laneCooldown:10000});
  t._placeBus(b);
}
function tick({t,b}) {
  const prev=b.s;
  t.update(dt,{timeOfDay:8,weather:'clear',grip:1,player:{noHash:true,ped:true,x:b.x+150,z:b.z+150,h:0}});
  assert.equal(t.buses.length,1);assert.equal(t.cars.length+t.bikes.length+t.peds.length,0);
  assert(b.v>=0&&b.s>=prev,'no rollback, including under braking and standstill');
}
function path(g) {return createHash('sha256').update(JSON.stringify(g.pts.map(p=>[p.s,p.x,p.y,p.z,p.edge,p.node]))).digest('hex')}
function travel(x,s,end,{disable=false,startV=0,maxT=120}={}) {
  if(disable)x.g.rampSeamSegments.clear(); // strict ablation: raw-pitch force, same controller
  reset(x,s,startV);
  const {b,g}=x, digest=path(g), raw0=b.pitch, drive0=b._rampDrivePitch, y0=b.y;
  const pi=b.pi,a=g.pts[pi],z=g.pts[pi+1],w=(s-a.s)/(z.s-a.s);
  near(b.y,a.y+w*(z.y-a.y));near(raw0,Math.atan2(z.y-a.y,z.s-a.s));
  near(b.x,a.x+w*(z.x-a.x));near(b.z,a.z+w*(z.z-a.z));
  const seq=[],edges=new Set();let adjusted=0,top=0;
  for(let i=0;i<Math.round(maxT/dt)&&b.s<end;i++) {
    if(b._rampDrivePitch!=null)adjusted++;
    tick(x);seq.push([b.s,b.v,b.acc,b.pitch,b.y]);top=Math.max(top,b.v);
    if(city.edges[b.roadEdge]?.ramp){assert(canDrive(city,city.edges[b.roadEdge],b.roadDir),'one-way ramp used in permitted direction');edges.add(b.roadEdge)}
  }
  assert.equal(path(g),digest,'sampled map geometry unmodified');
  return {raw0:rd(raw0),drive0:drive0==null?null:rd(drive0),type:b.typeKey,len:b.len,
    done:b.s>=end,m:rd(b.s-s),sec:rd(seq.length*dt),top:rd(top*3.6),endKmh:rd(b.v*3.6),
    deltaY:rd(b.y-y0),edges:edges.size,adjusted,trace:createHash('sha256').update(JSON.stringify(seq)).digest('hex')};
}
const {g}=make('B4'), entry=g.lines.find(l=>l.edge===2366&&l.edgeOut===17313);
const lo=entry.sExit, hi=g.pts.findLast(p=>p.edge===17326).s;
near(lo-entry.s,1.3767063780846944);
const raw=travel(make('B4'),lo,hi,{disable:true,maxT:300});assert.equal(raw.m,0);assert.equal(raw.sec,300);
const rest=travel(make('B4'),lo,hi);assert(rest.done&&rest.edges===14&&rest.drive0>0&&rest.drive0<rest.raw0);
const approach=travel(make('B4'),lo-160,hi);assert(approach.done&&approach.edges===14&&approach.adjusted>0);
const movingRaw=travel(make('B4'),lo-160,hi,{disable:true,maxT:300});
assert(!movingRaw.done&&movingRaw.sec===300&&movingRaw.endKmh===0);
// Deliberately interior (no equality/hint dependency), at the point where natural ingress stalled.
const mid=lo-.21;
const chassis=['b8','c12','b18'].map(k=>travel(make('B4',k),mid,hi));
assert.deepEqual(chassis.map(r=>r.len),[8,12,18]);
for(const run of chassis)assert(run.done&&run.edges===14&&run.drive0>0&&run.raw0>.35,JSON.stringify(run));
const dg=make('B5').g, d0=dg.pts.find(p=>p.edge===17300).s, d1=dg.lines.find(l=>l.edge===17312&&l.edgeOut===14253).sExit;
const downhill=travel(make('B5'),d0,d1), downhillRaw=travel(make('B5'),d0,d1,{disable:true});
assert(downhill.done&&downhill.edges===13&&downhill.deltaY < -9 && !downhill.adjusted);
assert.equal(downhill.trace,downhillRaw.trace,'ordinary downhill dynamics identical frame by frame');
const arterial=travel(make('快1'),12450,13050), arterialRaw=travel(make('快1'),12450,13050,{disable:true});
assert(arterial.done&&arterial.edges===0&&arterial.top>55&&arterial.top>rest.top+15&&!arterial.adjusted);
assert.equal(arterial.trace,arterialRaw.trace,'unaffected flat arterial dynamics');
function brake(x,gate,lo){
  reset(x,lo,5);
  const {b,t}=x;let color='red', redFrames=0,stationary=0,braking=0,redTop=-Infinity;
  t.signals={timeScale:1,rawState:(n,e)=>n===gate.node&&e===gate.edge?{color,remain:300}:null};
  for(let i=0;i<100/dt&&stationary<8/dt;i++){
    tick(x);redFrames++;
    redTop=Math.max(redTop,b.s+b.len*.5+.3-gate.s);
    assert(redTop<=1e-7,'red: nose never crosses');
    braking=Math.min(braking,b.acc);
    stationary=b.v===0?stationary+1:0;
  }
  assert(stationary>=8/dt && braking<-.45,'brakes to zero and holds for eight seconds');
  const at=b.s,pitch=b.pitch;assert(Math.abs(pitch)>.012,'stationary test is actually on a slope');
  color='green';let i=0;while(i<70/dt&&b.s<gate.sExit+8){tick(x);i++}
  assert(b.s>=gate.sExit+8&&b.v>1,'resumes on green');
  return {line:b.line.name,gate:gate.node,redSeconds:rd(redFrames*dt),redHold:rd(stationary*dt),
    minAcc:rd(braking),stoppedPitch:rd(pitch),redNoseGap:rd(-redTop),greenSeconds:rd(i*dt),greenTravel:rd(b.s-at)};
}
const upGate=g.lines.find(l=>l.node===15486);
const downGate=dg.lines.find(l=>l.s>d0+100&&l.s<d0+200&&dg.pts.find(p=>p.s===l.s)?.pitch<-.02);
assert(downGate,'select actual descending stop line');
const signals=[brake(make('B4'),upGate,upGate.s-45),brake(make('B5'),downGate,downGate.s-45)];
assert(signals[0].stoppedPitch>0&&signals[1].stoppedPitch<0);
const scope=[];
for(const [label,inEdge,outEdge,span,dy,want] of [
  ['short steep ramp entrance',2366,17313,2,.6,true],['short steep ramp exit',17313,2366,2,-.6,true],
  ['two ordinary edges',2366,250,2,.6,false],['two ramp edges',17313,17314,2,.6,false],
  ['long boundary',2366,17313,10,3,false],['ordinary ramp incline',2366,17313,2,.08,false]
]) {
  const x=make('B4'), ps=[[-15,0,0],[0,0,0],[span/2,dy/2,1],[span,dy,2],[span+15,dy,2]];
  const points=ps.map(([s,y,i])=>({s:s+15,x:0,z:s,y,edge:i===2?outEdge:inEdge,node:i===1?4554:undefined,dirSign:1}));
  x.g=x.b.geo=x.t._makeRouteGeo({points,length:30+span,stopAt:[]},false);
  reset(x,15+span*.75);assert.equal(x.b._rampDrivePitch!=null,want,label);
  near(x.b.pitch,Math.atan2(dy,span));scope.push(label);
}
console.log(JSON.stringify({dt,entryLength:rd(lo-entry.s),entryRise:rd(g.pts.find(p=>p.s===lo).y-g.pts.find(p=>p.s===entry.s).y),
  raw,movingRaw,rest,approach,chassis,downhill,arterial,signals,scope},null,2));
