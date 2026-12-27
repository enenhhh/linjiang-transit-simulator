import assert from 'node:assert/strict';
import {lanePreview,drivingRisk} from '../src/driving_debug_path.js';
import {DriveScope} from '../src/driving_scope.js';

const edge={id:0,a:0,b:1,length:100,dir:{x:0,z:1},lanes:2,laneWidth:3.5,oneway:true};
const nodes=[{x:0,z:0},{x:0,z:100}];
const city={nodes,edges:[edge],laneCenter:(e,dir,lane,s)=>({x:-lane*3.5,z:s,h:0}),usableLength:()=>90,edgesNear:()=>[edge],edgeHeight:()=>0};
const actor=Object.freeze({id:101,x:0,y:0,z:40,h:0,v:8,dir:1,e:edge,s:40,lanePos:0,mode:'lane'});
const baseline=lanePreview({city},actor);assert.equal(baseline.kind,'lane');
assert(baseline.points.every(([x])=>x===0));
const lc=Object.freeze({phase:'move',from:0,target:1,dur:2.5,t:0});
const changing=lanePreview({city},{...actor,lc});
assert.equal(changing.kind,'merge');assert(changing.points[1][0]<0);assert.equal(changing.points[15][0],-3.5);
const signalling=lanePreview({city},{...actor,lc:{...lc,phase:'signal'}});
assert.deepEqual(signalling,baseline);
const abort=lanePreview({city},{...actor,x:-1.75,lanePos:.5,lc:{...lc,from:.5,target:0,returning:true}});
assert.equal(abort.points[0][0],-1.75);assert(abort.points[15][0]===0);
const stopped=lanePreview({city},{...actor,v:0,lc});
assert(stopped.points.every(([x])=>x===0));
const bus=Object.freeze({kind:'bus',geo:{},state:'drive',roadEdge:0,x:0,z:40,v:8,s:40,pi:0,laneOffset:0,laneStep:-3.5,_latV:0});
const bt={city,_busXZ:(ghost,s)=>({x:-ghost.laneOffset,z:s})};
assert.equal(lanePreview(bt,bus).kind,'merge');assert(lanePreview(bt,bus).points[5][0]>.2);
assert.equal(bus.laneOffset,0);
const curved=lanePreview({city},{...actor,mode:'turn',ts:0,pi:0,pts:[{x:0,z:40},{x:0,z:45},{x:5,z:45}],cum:[0,5,10]});
assert.equal(curved.kind,'turn');assert.deepEqual(curved.points[curved.points.length-1],[5,45]);
const ride={vehicle:101,x:0,z:40,heading:0,road:0,line:{node:1},speed:8,length:4.5,width:1.8,reason:'cruise',preview:baseline};
const bike={kind:'bike',y:0,x:-6,z:48,len:1.9,wid:.7,h:Math.PI*.5,
  ref:{id:'bike1',x:-6,z:48,v:6,h:Math.PI*.5}};
assert.equal(drivingRisk(ride,actor,[bike])?.type,'crossing');
assert.equal(drivingRisk(ride,actor,[bike])?.id,'bike1');
assert.equal(drivingRisk(ride,actor,[{...bike,y:6}]),null);
assert.equal(drivingRisk(ride,actor,[{...bike,ref:{...bike.ref,z:86}}]),null);
assert.equal(drivingRisk({...ride,reason:'red',speed:0},actor,[bike]),null);
assert.equal(drivingRisk(ride,actor,[]) ,null);
assert.equal(drivingRisk({...ride,reason:'solid-body'},actor,[])?.type,'controller');
let ink=[],marks=[], phase='red', nearby=[bike];
function canvas(width,height){const ctx=new Proxy({},{get(t,k){if(!(k in t))t[k]=(...a)=>{
  if(k==='stroke')ink.push(t.strokeStyle);if(k==='fillText')marks.push(a[0]);
};return t[k];}});return {width,height,getContext:()=>ctx};}
const scope=new DriveScope(canvas(660,356),canvas(325,306));
const t={city,signals:{nodes:new Map([[1,true]]),rawState:(node,id)=>{assert.equal(node,1);assert.equal(id,0);return {color:phase};}},
hash:{query:(x,z,r,out)=>{out.push(...nearby);return out;}}};
assert.equal(scope.paint(t,ride,actor)?.id,'bike1');assert(ink.includes('#ff826d'));assert(marks.includes('红'));
ink=[];marks=[];phase='green';nearby=[];
assert.equal(scope.paint(t,ride,actor),null);assert(ink.includes('#61f5d4'));assert(marks.includes('绿'));
ink=[];marks=[];phase='yellow';
scope.paint(t,{...ride,preview:changing},actor);
assert(ink.includes('#ffbd79'));assert(marks.includes('黄'));assert(marks.includes('执行并线预览'));
console.log('Actual lane model selection, merge/return, stationary guards, crossing e-bike same-height/red and clear/cyan, all three real signal colors.');
