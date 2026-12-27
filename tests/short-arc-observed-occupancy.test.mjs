// Real 7108→1092 route positions and physical classes from independent
// reverse-7331 contact. Assert entry refusal only for intersecting lane sweeps.
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const root=process.argv[2]||fileURLToPath(new URL('..',import.meta.url));
const load=n=>import(pathToFileURL(resolve(root,'src',n+'.js')));
const [{Traffic},{buildCity},{SignalSystem},{carTurnCurve}]=await Promise.all(['traffic','city','signals','junction_paths'].map(load));
const base=buildCity(20261029),city=Object.assign(Object.create(base),{busDepots:[],depots:[]});
const T=new Traffic(null,city,new SignalSystem(city),{driverSeed:7331,maxCars:0,maxPeds:0,maxBikes:0,maxBuses:0});
const bus=T._addBus(city.lines.find(k=>k.name==='102路'),true,100,0,'b12');
const g=bus.geo,L=g.lines.find(d=>d.node===7108&&d.edgeOut===11274),e=city.edges[L.edge],o=city.edges[L.edgeOut];
assert.equal(bus.len,12);assert.equal(city.usableLength(o)>18&&city.usableLength(o)<19,true);
assert.equal(e.id,14809);assert.equal(o.id,11274);
const d={node:L.node,edge:o,dir:L.dirOut,tt:L.tt},a={id:3677,kind:'suv',type:'car',e,dir:L.dirIn,lane:0,lanePos:0,
  outLane:0,mode:'turn',jn:L.node,len:4.75,wid:1.9,v:1.8,ts:0,pi:0,decision:d,y:0};
a.pts=carTurnCurve(city,L.node,e,L.dirIn,a.lane,o,L.dirOut,a.outLane,a);a.cum=[0];
for(let i=1;i<a.pts.length;i++)a.cum.push(a.cum.at(-1)+Math.hypot(a.pts[i].x-a.pts[i-1].x,a.pts[i].z-a.pts[i-1].z));
const reference={x:998.2386829754347,z:5291.1927634750755},p={};let err=Infinity;
for(let s=0;s<=a.cum.at(-1);s+=.02){T._turnPos(a,s,p);const d=Math.hypot(p.x-reference.x,p.z-reference.z);if(d<err){err=d;a.ts=s;}}
assert(err<.06,'actual observed SUV was on this exact turn');
T._turnPos(a,a.ts,a);T.junctionOcc.set(L.node,new Set([a]));
bus.s=L.s-bus.len*.5-.3-2;T._placeBus(bus);
const goes=T._shortArcHoldBus(bus,L,o,2,1);
assert(goes,'committed adjacent SUV protects the true short swept conflict');
assert(!T._shortArcHoldBus(bus,L,o,2,0),'same lane remains the ordinary following problem');
assert(!T._shortArcHoldBus(bus,L,o,-.2,1),'cannot newly refuse after physically crossing');
a.y=14;assert(!T._shortArcHoldBus(bus,L,o,2,1),'separate level');a.y=0;
T.junctionOcc.get(L.node).clear();assert(!T._shortArcHoldBus(bus,L,o,2,1),'true empty exit restores eligibility');
const a2={...a,mode:'lane',ts:0,s:city.usableLength(e)-a.len*.5-1,jn:null};T._place(a2);
bus.s=L.s+2;T._placeBus(bus);T.cars=[a2];T._rebuildHash(null);
assert(T._shortArcHoldCar(a2,1),'reverse arrival order protects the committed bus');
assert(!T._shortArcHoldCar(a2,-.2),'new gate never stops a car already ahead of its line');
console.log(JSON.stringify({node:L.node,exit:o.id,bus:bus.typeKey,suv:a.kind,matchedPositionErrorM:err,passed:7}));
