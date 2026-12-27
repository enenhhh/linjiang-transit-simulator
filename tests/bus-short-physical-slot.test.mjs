// Live Traffic data on the built 7108 -> 1092 link, no fake lane or road.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=process.argv[2]||fileURLToPath(new URL('..',import.meta.url));
const load=n=>import(pathToFileURL(resolve(root,'src',n+'.js')));
const [{Traffic},{buildCity},{SignalSystem}]=await Promise.all(['traffic','city','signals'].map(load));
const base=buildCity(20261029),c=Object.assign(Object.create(base),{depots:[],busDepots:[]});
const T=new Traffic(null,c,new SignalSystem(c),{driverSeed:7331,maxCars:0,maxPeds:0,maxBuses:0,maxBikes:0,passengerRate:0});
const line=c.lines.find(a=>a.name==='102路');
const b=T.addRideBus(line.id,'auto',null,true);
const e=c.edges[11274],g=b.geo,L=g.lines.find(a=>a.node===7108&&a.edgeOut===e.id);
assert(L);assert(c.usableLength(e)>18 && c.usableLength(e)<19);
b.s=L.s-b.len*.5-.3-6;T._placeBus(b);
assert.equal(T._busShortStorage(b,g,L,e,6),false,'short but vacant connector must not hold a bus');
const parked=(lane,s,options={})=>({...c.laneCenter(e,L.dirOut,lane,s),id:3,e,dir:L.dirOut,lane,lanePos:lane,s,v:0,
 type:'car',kind:'sedan',mode:'lane',wid:1.88,len:4.65,P:{s0:2},...options});
const run=(actor,dist=6)=>{
 T.cars=actor?[actor]:[];T._rebuildHash(null);
 return T._busShortStorage(b,g,L,e,dist);
};
const receipts=[];
for(const lane of [0,1])for(const s of [2,7,12,16]){
 const a=parked(lane,s),blocked=run(a);
 if(blocked){
  assert(!run({...a,v:3}),'moving clear actor is not stationary storage');
  assert(!run({...a,y:12}),'another grade cannot fill this connector');
  assert(!run({...a,dir:-L.dirOut}),'the opposite direction does not reserve this lane');
  assert(!run(a,-.05),'never introduce a new refusal after crossing the line');
 }
 receipts.push({lane,s,blocked});
}
assert(receipts.some(a=>a.blocked),'physical near receiver traffic must approach the actual sweep');
assert(receipts.some(a=>!a.blocked),'separated adjacent traffic must not all trigger');
const decisive=receipts.find(a=>a.blocked),ob=parked(decisive.lane,decisive.s);
assert(run(ob));assert(!run(null),'physical clearance restores departure immediately');
const old=b.roadNode;b.roadNode=L.node;assert(!run(ob),'do not condemn an already committed bus to wait for a slot');b.roadNode=old;
console.log(JSON.stringify({node:L.node,length:c.usableLength(e),bus:b.typeKey,nearestMatch:decisive,receipts}));
