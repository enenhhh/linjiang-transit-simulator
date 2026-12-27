import assert from 'node:assert/strict';
import {DriveScope} from '../src/driving_scope.js';
import {DrivingWatch} from '../src/driving_observer.js';
function canvas(width,height){
  const calls=[];
  const ctx=new Proxy({},{get(target,key){if(!(key in target))target[key]=(...args)=>calls.push([key,...args]);return target[key];}});
  return {width,height,calls,getContext:()=>ctx};
}
const map=canvas(660,356),plot=canvas(325,306),view=new DriveScope(map,plot);
const nodes=[{x:0,z:-90},{x:0,z:150}],edge={id:0,a:0,b:1,length:240,lanes:2,laneWidth:3,dir:{x:0,z:1}};
let lookups=0,locals=0;
const traffic={city:{nodes,edgesNear:()=>{lookups++;return [edge];},edgeHeight:()=>0},hash:{query:(x,z,r,out)=>{
  locals++;assert.equal(r,64);
  out.push({x:3,z:19,y:0,h:0,len:4,wid:2,kind:'suv',ref:{id:2,x:3,z:19,h:0}});
  return out;
}}};
const actor={id:1,y:0};
const sample={vehicle:1,x:0,z:0,heading:0,width:2,length:12,road:0,path:[[0,4],[0,20],[4,34]],pathType:'scheduled-road-center',speed:4,desired:9,acceleration:-.2,command:-.3,jerk:0};
view.paint(traffic,null,null);
assert.equal(lookups,0);assert.equal(locals,0);
view.paint(traffic,sample,actor);view.paint(traffic,sample,actor);
assert.equal(lookups,1);assert.equal(locals,2);
assert.equal(view.near.length,0);
assert(map.calls.some(([op,s])=>op==='fillText'&&s.includes('非控制轨迹')));
assert(map.calls.some(([op,d])=>op==='setLineDash'&&d[0]===12));
view.paint(traffic,{...sample,x:30,pathType:'active-turn'},actor);
assert.equal(lookups,2);
assert(map.calls.some(([op,s])=>op==='fillText'&&s==='当前转弯轨迹'));
const W=new DrivingWatch(actor,1440,8);
for(let i=0;i<1500;i++)W.push({...sample,time:i/8,speed:i/100,jerk:i%4?-1:null});
assert.equal(W.history().length,1440);assert.equal(W.recent(96).length,96);
assert.equal(W.recent(96)[0].time,(1500-96)/8);assert.equal(W.recent(96)[95],W.latest);
view.plot(W,W.latest);
assert(plot.calls.some(([op])=>op==='lineTo'));
assert(plot.calls.some(([op,d])=>op==='setLineDash'&&d[0]===5));
console.log('Dashboard: bounded local roads/actors, cached road queries, honest path labels, recent bounded receipt history.');
