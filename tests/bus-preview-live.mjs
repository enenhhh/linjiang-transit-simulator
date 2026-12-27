// Same physical traffic controller, real road and spatial hash. Compare commands
// before the nearest car starts braking. The more distant driver is varied alone.
import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {Traffic} from '../src/traffic.js';
const map=buildCity(20261029),c=Object.assign(Object.create(map),{busDepots:[],depots:[]});
const line=c.lines.find(l=>l.name==='15路');
function sample(mode,dt){
 const T=new Traffic(null,c,null,{driverSeed:7331,maxBuses:0,passengerRate:0});
 const b=T.addRideBus(line.id,'brisk','b12',false,{pace:8,lane:2,horn:5,habit:'veteran'});
 const L=b.geo.lines.find(l=>l.node===1118),s=L.s-330-b.len/2-.3;
 Object.assign(b,{v:9,s,pi:0,acc:0,stopIdx:b.geo.stopAt.findIndex(a=>a.s>s),laneCooldown:1e6,skipChance:0,_humanInspect:true});
 T._placeBus(b);T._dt=dt;T.time=dt;T._rebuildHash(null);
 function add(id,d,off,acc,v){
  const e=c.edges[b.roadEdge],h=b.h,x=b.x+Math.sin(h)*d-Math.cos(h)*off,z=b.z+Math.cos(h)*d+Math.sin(h)*off;
  const ref={type:'car',mode:'lane',kind:'sedan',id,e,h,v,x,z,y:b.y,len:4.6,wid:1.8,acc};
  T.hash.add({...ref,ref,speed:v});
 }
 add('near',30,0,0,9);
 if(mode!=='none')add('far',47,mode==='other'?4:0,mode==='free'?0:-3,mode==='free'?9:7);
 T._updateBus(b,dt,{timeOfDay:12,weather:'clear',grip:1});
 assert.equal(b._humanDrive.leadId,'near');
 return {mode,dt,reason:b._humanDrive.capReason,command:b._humanDrive.targetA,actual:b.acc};
}
for(const dt of [.1,.05,1/60]){
 const cases=['none','free','other','braking'].map(k=>sample(k,dt));
 console.log(JSON.stringify(cases));
 const [a,b,c,d]=cases;
 assert.equal(a.command,b.command);assert.equal(a.command,c.command);
 assert(d.command<0 && d.command<a.command && d.reason==='queue-preview');
}
