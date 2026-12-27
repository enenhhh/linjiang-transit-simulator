// Production adapter state transition parity; mock only CityFlow receipts.
// No traffic or GPU process. Also isolates hot same-trip claim overhead.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const base=process.env.BUSSIM_BASE?pathToFileURL(resolve(process.env.BUSSIM_BASE)+'/'):new URL('../../baseline/',import.meta.url);
const {FlowBusPassengers:Old}=await import(new URL('src/flow_bus_passengers.js',base));
import {FlowBusPassengers as New} from '../src/flow_bus_passengers.js';
const seq=[0,1,2],revSeq=[2,1,0],city={lines:[{stops:seq,stopsBack:revSeq},{stops:[3,4],stopsBack:[4,3]}]};
function setup(C){
  const events=[],p=Object.create(C.prototype);
  Object.assign(p,{city,time:5,now:100,session:17,buses:new Map(),player:{bus:null},V:{BUS_TYPES:{test:{seats:12}}}});
  let flow={
    claimVehicle(o){events.push(['claim',o]);return {onboard:3,seated:3,standing:0,destinations:[{stop:'bus:'+(o.line?4:2),count:3}]};},
    releaseVehicle(o){events.push(['release',o]);return null;}
  };
  p._ensure=()=>flow;
  const bus={id:'fleet91',lineId:0,typeKey:'test',capacity:30,passengers:[],rev:false,ai:true,stopIdx:0,opsTrip:null};
  return {p,bus,events};
}
const changes=[
  {},
  {opsTrip:{departure:500,key:'normal'}},
  {opsTrip:{departure:530,plannedDeparture:500,key:'normal'}},
  {opsTrip:{departure:530,plannedDeparture:510,key:'normal'}},
  {opsTrip:{departure:530,plannedDeparture:510,key:'manual-return:123'}},
  {rev:true},
  {opsTrip:null},
  {lineId:1},
  {rev:false},
  {id:'fleet92'},
  {opsTrip:{plannedDeparture:0,key:'normal'}},
  {opsTrip:{plannedDeparture:NaN,key:'normal'}},
  {opsTrip:{departure:0,key:undefined}},
  {opsTrip:{departure:0,key:'manual-return:1'}},
  {opsTrip:{departure:0,key:'manual-return:2'}},
  {opsTrip:null},
  {opsTrip:{departure:600,key:'normal'}},
  {id:'fleet91'}
];
const a=setup(Old),b=setup(New);
const state=s=>{
  const read=v=>{
    const {_keyBusId,_keyLine,_keyRev,_keyDep,_keyTrip,...content}=v;return content;
  };
  return {bus:s.bus,states:[...s.p.buses].map(([id,v])=>[id,read(v)]),events:s.events};
};
let claims=0;
for(const patch of changes){
  Object.assign(a.bus,structuredClone(patch));Object.assign(b.bus,structuredClone(patch));
  for(let i=0;i<20;i++){
    a.p._claim(a.bus);b.p._claim(b.bus);claims++;
    assert.deepEqual(state(a),state(b));
  }
}
const times=[[],[]];
for(let r=0;r<10;r++)for(const i of r%2?[1,0]:[0,1]){
  const s=i?b:a,scene=s.p,bus=s.bus,start=performance.now();
  for(let j=0;j<150000;j++)scene._claim(bus);
  times[i].push(performance.now()-start);
}
const median=a=>a.sort((x,y)=>x-y)[a.length>>1];
assert.deepEqual(state(a),state(b));
console.log(JSON.stringify({changes:changes.length,claims,events:a.events.length,repetitions:10,callsPerSample:150000,oldMedianMs:median(times[0]),newMedianMs:median(times[1]),parity:true,scope:'same-trip claim microbenchmark, not full simulation or FPS'}));
