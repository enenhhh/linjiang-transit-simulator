// Exact directed static road transitions for hire routing only. The city's
// road graph is finalized before gameplay and existing hire OD caches already
// assume immutable topology. Preserve original neighbour order, first/last
// turns, heap tie rules, Float64 additions and the original directionless
// bend term. Live delays still apply to returned paths in RoadBook.path.
import {Heap} from '../city_heap.js';
import {canDrive} from '../road_vehicle.js';
const shared=new WeakMap();
const baseSpeed=e=>Math.min((e.speedLimit||30)/3.6,({branch:7.5,secondary:10,arterial:12,highway:21,expressway:17,ramp:9})[e.cls]||9);
function transitions(city){
 const {nodes,edges}=city;
 const rows=new Array(edges.length*2);
 const driveTime=new Float64Array(edges.length);
 for(const e of edges)driveTime[e.id]=e.length/baseSpeed(e);
 return {nodes,edges,turn:city.canTurn,traverse:city.canTraverse,rows,driveTime};
}
export function hireRoadSearch(city,A,B,from,to){
 let memo=shared.get(city);
 if(!memo||memo.nodes!==city.nodes||memo.edges!==city.edges||memo.edges.length*2!==memo.rows.length||memo.turn!==city.canTurn||memo.traverse!==city.canTraverse){
  memo=transitions(city);shared.set(city,memo);
 }
 // Every entry is keyed by the actual directed inbound edge. Building one
 // row only once avoids repeated topology & cost computation across queries.
 const row=(edge,node)=>{
  const key=edge.id*2+Number(edge.b===node);
  let r=memo.rows[key];if(r)return r;
  r=[];
  for(const id of city.nodes[node].edges){
   const e=city.edges[id],forward=e.a===node;
   if(e===edge||!canDrive(city,e,forward?1:-1)||!city.canTurn(node,edge,e))continue;
   r.push(id*2+Number(forward),forward?e.b:e.a,memo.driveTime[id],
      Math.abs(e.dir.x*edge.dir.x+e.dir.z*edge.dir.z)<.65?2:0);
  }
  memo.rows[key]=r;return r;
 };
 if(from===to)return [];
 const {nodes,edges}=memo;const goal=nodes[to],n=edges.length*2;
 // One scratch workspace shared by sequential synchronous requests, no
 // mutable heap or search state escapes a call.
 let work=memo.work;
 if(!work||work.stamp===0xffffffff){work=memo.work={stamp:0,open:new Heap(),legs:[],prev:[],seen:new Uint32Array(n),done:new Uint32Array(n),costs:new Float64Array(n),hSeen:new Uint32Array(nodes.length),h:new Float64Array(nodes.length)}}
 const {open,legs,prev,seen,done,costs,hSeen,h}=work,stamp=++work.stamp;
 open.k.length=open.v.length=0;
 open.push(Math.hypot(nodes[from].x-goal.x,nodes[from].z-goal.z)/21,0);
 let size=1;
 // Target legality only depends on the immediately preceding directed
 // transition; preserve rejection of the target edge itself.
 while(open.size){
  const sid=open.pop(),key=sid===0?-1:legs[sid];
  let node=from,incoming=A,current=0;
  if(key!==-1){
   if(done[key]===stamp)continue;done[key]=stamp;
   incoming=edges[key>>1];node=(key&1)?incoming.b:incoming.a;
   if(node===to){const path=[];for(let id=sid;id!==0;id=prev[id]){const leg=legs[id];path.push({edge:leg>>1,dirSign:leg&1?1:-1});}return path.reverse();}
   current=costs[key];
  }
  const list=row(incoming,node),signal=nodes[node].signal?6:0;
  for(let j=0;j<list.length;j+=4){
   const k=list[j],m=list[j+1],edge=edges[k>>1];
   if(m===to&&(edge===B||!city.canTurn(to,edge,B)))continue;
   const ng=current+list[j+2]+signal+list[j+3];
   if(!(ng<(seen[k]===stamp?costs[k]:Infinity)))continue;
   seen[k]=stamp;costs[k]=ng;
   if(hSeen[m]!==stamp){hSeen[m]=stamp;h[m]=Math.hypot(nodes[m].x-goal.x,nodes[m].z-goal.z)/21;}
   legs[size]=k;prev[size]=sid;open.push(ng+h[m],size++);
  }
 }
 return null;
}
