// Exact directed static road transitions for hire routing only. The city's
// road graph is finalized before gameplay and existing hire OD caches already
// assume immutable topology. Preserve original neighbour order, first/last
// turns, heap tie rules, Float64 additions and the original directionless
// bend term. Live delays still apply to returned paths in RoadBook.path.
import {canDrive} from '../road_vehicle.js';
const shared=new WeakMap();
// Same comparisons and equal-priority left-child order as city_heap.
// Avoid grow/pop of generic JS arrays for every heap operation.
class NumericHeap {
 constructor(){this.length=0;this.keys=new Float64Array(512);this.values=new Uint32Array(512)}
 get size(){return this.length}
 clear(){this.length=0}
 push(key,val){
  let i=this.length++;
  if(i===this.keys.length){const k=new Float64Array(i*2),v=new Uint32Array(i*2);k.set(this.keys);v.set(this.values);this.keys=k;this.values=v;}
  const K=this.keys,V=this.values;
  while(i>0){const p=(i-1)>>1;if(K[p]<=key)break;K[i]=K[p];V[i]=V[p];i=p}
  K[i]=key;V[i]=val;
 }
 pop(){
  const K=this.keys,V=this.values,top=V[0],n=--this.length;
  if(n){const lk=K[n],lv=V[n];let i=0;
   for(;;){let c=2*i+1;if(c>=n)break;if(c+1<n&&K[c+1]<K[c])c++;if(K[c]>=lk)break;K[i]=K[c];V[i]=V[c];i=c}
   K[i]=lk;V[i]=lv;
  }return top;
 }
}

const baseSpeed=e=>Math.min((e.speedLimit||30)/3.6,({branch:7.5,secondary:10,arterial:12,highway:21,expressway:17,ramp:9})[e.cls]||9);
function transitions(city){
 const {nodes,edges}=city;
 const rows=new Array(edges.length*2);
 const driveTime=new Float64Array(edges.length);
 // The reverse traversal is valid only when every traversable
 // directed street appears at its destination node. An unusual
 // custom graph lacking that invariant keeps the original A* search.
 let symmetricAdjacency=true;
 for(const e of edges){
  driveTime[e.id]=e.length/baseSpeed(e);
  if((canDrive(city,e,1)&&(!nodes[e.b]?.edges.includes(e.id)||e.a===e.b))||
     (canDrive(city,e,-1)&&(!nodes[e.a]?.edges.includes(e.id)||e.a===e.b)))symmetricAdjacency=false;
 }
 return {nodes,edges,turn:city.canTurn,traverse:city.canTraverse,rows,driveTime,goals:new Map(),predecessors:symmetricAdjacency?new Map():null};
}
// A destination behind a directed dead end cannot be entered by a distant
// driver. Only use a reverse traversal if the frontier is fully exhausted
// inside its small budget. Larger components use the original A* unchanged.
// This is a reachability superset: it may allow paths that would encounter
// the final node early, but it cannot reject any legal A* route.
function smallPredecessors(city,memo,B,to){
 const cache=memo.predecessors;if(!cache)return null;
 const key=B.id*2+Number(B.a===to);
 if(cache.has(key))return cache.get(key);
 const seen=new Set(),q=[];
 const addIncoming=(e,node)=>{
  for(const id of city.nodes[node].edges){
   const p=city.edges[id],dir=p.b===node?1:-1;
   if(p===e||!canDrive(city,p,dir)||!city.canTurn(node,p,e))continue;
   const state=p.id*2+Number(dir===1);
   if(!seen.has(state)){seen.add(state);q.push(state);}
  }
 };
 addIncoming(B,to);
 let complete=true;
 for(let i=0;i<q.length;i++){
  if(q.length>64){complete=false;break;}
  const state=q[i],e=city.edges[state>>1],node=(state&1)?e.a:e.b;
  addIncoming(e,node);
 }
 const result=complete?seen:null;
 if(cache.size>=512)cache.delete(cache.keys().next().value);
 cache.set(key,result);
 return result;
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
 const reachable=smallPredecessors(city,memo,B,to);
 if(reachable&&!reachable.has(A.id*2+Number(A.b===from)))return null;
 const {nodes,edges}=memo;const goal=nodes[to],n=edges.length*2;
 // One scratch workspace shared by sequential synchronous requests, no
 // mutable heap or search state escapes a call.
 let work=memo.work;
 if(!work||work.stamp===0xffffffff){work=memo.work={stamp:0,open:new NumericHeap(),legs:[],prev:[],seen:new Uint32Array(n),done:new Uint32Array(n),costs:new Float64Array(n)}}
 const {open,legs,prev,seen,done,costs}=work,stamp=++work.stamp;
 // Same exact Euclidean heuristic, but quotes for several drivers share the
 // same pickup. Bounded, lazy reuse across those sequential searches.
 const goals=memo.goals;
 let heur=goals.get(to);
 if(!heur){
  if(goals.size>=8){const k=goals.keys().next().value;heur=goals.get(k);goals.delete(k);heur.seen.fill(0);}
  else heur={seen:new Uint8Array(nodes.length),h:new Float64Array(nodes.length)};
 }else goals.delete(to);
 goals.set(to,heur);
 const {seen:hSeen,h}=heur;
 open.clear();
 if(!hSeen[from]){hSeen[from]=1;h[from]=Math.hypot(nodes[from].x-goal.x,nodes[from].z-goal.z)/21;}
 open.push(h[from],0);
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
   if(!hSeen[m]){hSeen[m]=1;h[m]=Math.hypot(nodes[m].x-goal.x,nodes[m].z-goal.z)/21;}
   legs[size]=k;prev[size]=sid;open.push(ng+h[m],size++);
  }
 }
 return null;
}
