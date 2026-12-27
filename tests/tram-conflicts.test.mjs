// Deterministic moving intruders on both running tracks at every junction.
import assert from 'node:assert/strict';
import {createTrain,pose,limits} from '../src/tram/ops.js';
import {TramNetwork} from '../src/tram/network.js';
const traffic={signals:{},city:{nodes:[]},extraObstacles:[],obstacles:[]};
const net=new TramNetwork(traffic);net.view.update=()=>{};
let crossing=0,occupied=0,away=0;
function scan(t,obstacle){
 traffic.obstacles=[obstacle];const q={block:Infinity};net.scan(t,q);return q;
}
for(const gate of limits)for(const dir of [1,-1]){
 const t=createTrain(dir>0?0:18,dir);
 Object.assign(t,{s:gate.s-25*dir,v:4,phase:'run',stopped:-1,i:dir>0?18:0,door:0});
 const expected=pose(t,25);
 const q=scan(t,{...expected,len:4.2,wid:1.85,kind:'sedan',speed:0});
 assert(q.block>1&&q.block<11);assert.equal(q.reason,'轨道占用');occupied++;
 for(const side of [1,-1]){
  const p={x:expected.x+Math.cos(expected.h)*side*3.45,z:expected.z-Math.sin(expected.h)*side*3.45,
    h:expected.h-Math.PI*.5*side,len:.5,wid:.5,speed:1.55,kind:'ped'};
  const a=scan(t,p);assert(Number.isFinite(a.block),'pedestrian not seen '+gate.node);
  assert.equal(a.reason,'行人优先');assert(a.face>a.block);crossing++;
  p.h+=Math.PI;const b=scan(t,p);assert(!Number.isFinite(b.block));away++;
 }
}
console.log({gates:limits.length,crossing,occupied,away});
const train=net.add(0,1,true,true);net.seconds=28803;
train.s=186;train.phase='run';train.door=0;train.stopped=-1;train.i=1;train.v=4;
const fixed={...pose(train,25),kind:'ped',len:.5,wid:.5,speed:0};
function walk(dt,occupied){
 traffic.obstacles=occupied?[fixed]:[];traffic.extraObstacles.length=0;
 net.tick(dt,pose(train),8);
}
for(let i=0;i<130;i++)walk(.05,true);
assert.equal(train.v,0);assert.equal(train.guards||0,0);const locked=train.s;
for(let k=0;k<6;k++){
 for(let i=0;i<15;i++)walk(.05,false);
 for(let i=0;i<6;i++)walk(.05,true)
}
assert.equal(train.s,locked);
for(let i=0;i<50;i++)walk(.05,false);
assert(train.v>0);assert(!train.guards);
console.log('six intermittent gaps held, clear track departed',train.s-locked);
// At a shared exit, keep a continuous stop target before and after a car clears.
for(const dir of [-1,1]){
 const gate=limits.find(g=>g.node===(dir>0?1242:1241));
 const t=createTrain(dir>0?2:3,dir);
 Object.assign(t,{s:gate.s-44*dir,v:3,phase:'run',stopped:-1,i:dir>0?3:2,door:0,risk:'sedan',obs:{block:9}});
 net.locks.clear();const before={block:Infinity},after={block:Infinity};
 net.reserve(t,before);assert(!net.locks.has(gate.node));assert.equal(before.block,5);
 t.obs.block=Infinity;net.reserve(t,after);assert(net.locks.has(gate.node));assert.equal(after.block,before.block)
}
console.log('both shared-lane exits retain a continuous braking target');
