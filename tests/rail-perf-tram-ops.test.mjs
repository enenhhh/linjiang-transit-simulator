// Tiny deterministic checks; no city build, renderer, live worker or wall clock.
import assert from 'node:assert/strict';
import {T1,limits,profile,pose,stops} from '../src/tram/ops.js';
import {TramNetwork} from '../src/tram/network.js';
import {FlowTramPassengers} from '../src/flow_tram_passengers.js';

function fullProfile(s,dir){
 let limit=50,cap=50/3.6,next=null;
 for(const g of limits){
  const d=(g.s-s)*dir;
  if(d < -g.r||d>240)continue;
  if(d<=g.r)limit=Math.min(limit,g.kmh);
  const safe=Math.sqrt((g.kmh/3.6)**2+2*1.18*Math.max(0,d-g.r-5));
  if(safe<cap){cap=safe;next=g;}
 }
 return {limit,cap,next};
}
const points=[-1,T1.len,T1.len+500];
for(let s=0;s<=T1.len;s+=128)points.push(s);
for(const g of limits)points.push(g.s,g.s-g.r,g.s+g.r,g.s-240,g.s+240);
for(const dir of [1,-1])for(const s of points)for(const d of [-1e-8,0,1e-8]){
 const a=profile(s+d,dir),b=fullProfile(s+d,dir);
 assert.equal(a.limit,b.limit);assert.equal(a.cap,b.cap);assert.equal(a.next,b.next);
}

// Same scheduled train switches between 0.19s and local updates; changing
// visibility must retain physical reservation and exact local body submission.
for(const dir of [1,-1]){
 const net=new TramNetwork({city:{nodes:[]},signals:{},extraObstacles:[],obstacles:[]});
 net.view.update=()=>{};net.seeded=true;net.seconds=28801;net.min=480;net.minDay=0;
 const t=net.dispatch(480,dir),gate=limits[dir===1?0:limits.length-1];
 Object.assign(t,{s:gate.s-dir*50,i:dir===1?1:16,phase:'run',door:0,stopped:-1,v:1});
 net.passengers={flow:{tramScale:1},updateQueues(){}};
 const far={x:1e6,z:1e6},tick=p=>{net.traffic.extraObstacles.length=0;net.tick(1/60,p,8);net.syncSchedule(net.absoluteSeconds+1/60,1);};
 for(let i=0;i<11;i++)tick(far);
 assert.equal(t.clock,0);tick(far);
 assert(net.locks.get(gate.node)?.claims.has(t));assert.equal(net.nearbyCars.length,0);
 const at=pose(t);
 for(const offset of [465,464.999999,465.000001]){
  const p={x:at.x+offset,z:at.z},q=pose(t);
  const local=Math.hypot(p.x-q.x,p.z-q.z)<465;
  tick(p);assert.equal(net.nearbyCars.includes(t),local);
  assert.equal(net.traffic.extraObstacles.length,local?3:0);
 }
}
const queues=stops.map(()=>[5,5]),reads=[];
const ledger=Object.assign(Object.create(FlowTramPassengers.prototype),{
 network:{time:0,queues},access:new Set([7,18]),nextQueue:0,
 flow:{waiting(stop,service){reads.push([stop,service]);return reads.length;}}
});
ledger.updateQueues();ledger.network.time=.49;ledger.updateQueues();
assert.deepEqual(reads,[['tram:8','tram:T1:1'],['tram:8','tram:T1:-1'],['tram:19','tram:T1:1'],['tram:19','tram:T1:-1']]);
assert.deepEqual(queues[7],[1,2]);assert.deepEqual(queues[18],[3,4]);assert.deepEqual(queues[0],[0,0]);
ledger.network.time=.5;ledger.updateQueues();assert.equal(reads.length,8);
