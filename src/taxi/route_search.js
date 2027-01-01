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

const speedByClass={branch:7.5,secondary:10,arterial:12,highway:21,expressway:17,ramp:9};
const baseSpeed=e=>Math.min((e.speedLimit||30)/3.6,speedByClass[e.cls]||9);
function current(city,memo){
 return memo && memo.nodes===city.nodes && memo.edges===city.edges &&
   memo.rows.length===city.edges.length*2 && memo.turn===city.canTurn && memo.traverse===city.canTraverse;
}
function* transitionSteps(city){
 const {nodes,edges,canTurn:turn,canTraverse:traverse}=city;
 const rows=new Uint32Array(edges.length*2),head=new Uint32Array(rows.length);
 const driveTime=new Float64Array(edges.length);
 // Reverse traversal needs every legal street listed at its destination.
 let symmetricAdjacency=true;
 for(let i=0;i<edges.length;i++){
  const e=edges[i];
  head[e.id*2]=e.a;head[e.id*2+1]=e.b;
  driveTime[e.id]=e.length/baseSpeed(e);
  if((canDrive(city,e,1)&&(!nodes[e.b]?.edges.includes(e.id)||e.a===e.b))||
     (canDrive(city,e,-1)&&(!nodes[e.a]?.edges.includes(e.id)||e.a===e.b)))symmetricAdjacency=false;
  if((i&511)===511)yield;
 }
 return {nodes,edges,turn,traverse,rows,head,driveTime,
   arcs:new Uint32Array(1+3*rows.length),used:1,goals:new Map(),
   predecessors:symmetricAdjacency?{cache:new Map(),marked:new Uint8Array(rows.length),queue:new Uint32Array(64)}:null};
}
// Build each inbound row on first use. Zero is the unbuilt sentinel; the
// first word of a row is its exclusive end. Store only (directed key, bend)
// in neighbour order. The destination and Float64 travel time are per edge.
function buildRow(city,memo,key,edge,node){
 const ids=city.nodes[node].edges,start=memo.used,required=start+1+(ids.length??ids.size);
 let arcs=memo.arcs;
 if(required>arcs.length){
  const larger=new Uint32Array(Math.max(required,arcs.length*2));
  larger.set(arcs);arcs=memo.arcs=larger;
 }
 let i=start+1;
 for(const id of ids){
  const e=city.edges[id],forward=e.a===node;
  if(e===edge||!canDrive(city,e,forward?1:-1)||!city.canTurn(node,edge,e))continue;
  const bend=Math.abs(e.dir.x*edge.dir.x+e.dir.z*edge.dir.z)<.65;
  arcs[i++]=id*4+Number(forward)*2+Number(bend);
 }
 memo.rows[key]=start;arcs[start]=memo.used=i;
 return start;
}
// A destination behind a directed dead end cannot be entered by a distant
// driver. Only use a reverse traversal if the frontier is fully exhausted
// inside its small budget. Larger components use the original A* unchanged.
// This is a reachability superset: it may allow paths that would encounter
// the final node early, but it cannot reject any legal A* route.
function smallPredecessors(city,memo,B,to){
 if(!memo.predecessors)return null;
 const {cache,marked,queue}=memo.predecessors;
 const key=B.id*2+Number(B.a===to);
 const cached=cache.get(key);if(cached!==undefined)return cached;
 // Most goals exceed 64 states. Allocate a persistent Set only when the
 // frontier is exhausted; never retain or reuse an incomplete certificate.
 let count=0,complete=true;
 try{
  frontier:for(let i=-1;i<count;i++){
   const state=i<0?key:queue[i],e=i<0?B:city.edges[state>>1];
   // A cached null means >64 predecessors, not an unreachable goal.
   // They all precede this goal via the same directed state. Fall back
   // to the exact A* without traversing that component again.
   if(i>=0&&cache.get(state)===null){complete=false;break;}
   const node=i<0?to:(state&1)?e.a:e.b;
   for(const id of city.nodes[node].edges){
    const p=city.edges[id],dir=p.b===node?1:-1;
    if(p===e||!canDrive(city,p,dir)||!city.canTurn(node,p,e))continue;
    const incoming=p.id*2+Number(dir===1);
    if(marked[incoming])continue;
    if(count===queue.length){complete=false;break frontier;}
    marked[incoming]=1;queue[count++]=incoming;
   }
  }
 }finally{
  for(let i=0;i<count;i++)marked[queue[i]]=0;
 }
 const result=complete?new Set(queue.subarray(0,count)):null;
 if(cache.size>=512)cache.delete(cache.keys().next().value);
 cache.set(key,result);
 return result;
}
// The live A* can run between any two slices. Share the same lazy rows as
// soon as the base tables are complete, never replace a live search's memo.
// Only a fully populated graph is visible to the worker.
export function* prepareHireGraph(city){
 if(!city.finalizeRoadGeometry||!city.canTurn||!city.edges?.length)return;
 let memo=shared.get(city);
 if(!current(city,memo)){
  const base=yield* transitionSteps(city);
  if(!current(city,base))return;
  memo=shared.get(city);
  if(!current(city,memo))shared.set(city,memo=base);
 }
 if(memo.graph)return memo.graph;
 const {nodes,edges,rows,head,driveTime}=memo;
 const x=new Float64Array(nodes.length),z=new Float64Array(nodes.length),signal=new Uint8Array(nodes.length);
 for(let i=0;i<nodes.length;i++){
  const node=nodes[i];x[i]=node.x;z[i]=node.z;signal[i]=node.signal?6:0;
  if((i&1023)===1023)yield;
 }
 for(let key=0;key<rows.length;key++){
  const edge=edges[key>>1];
  if(!rows[key] && canDrive(city,edge,key&1?1:-1))buildRow(city,memo,key,edge,head[key]);
  if((key&255)===255)yield;
 }
 if(!current(city,memo)||shared.get(city)!==memo)return;
 // Another session can finish first. Keep its published graph identity.
 return memo.graph??={x,z,signal,rows,head,driveTime,arcs:memo.arcs};
}
export function hireGraph(city){
 const memo=shared.get(city);return current(city,memo)?memo.graph:undefined;
}
// A worker may test the final turn with the same transition rows only
// if the directed destination is listed at its entrance. Leave unusual
// graphs, same-node queries and proven dead ends on the original path.
export function canPrefetchHire(city,source,target){
 const memo=shared.get(city);
 if(!current(city,memo)||!memo.graph||!memo.rows[source]||!memo.rows[target])return false;
 const from=memo.head[source],to=memo.head[target^1],B=memo.edges[target>>1];
 if(from===to||B.a===B.b||!memo.nodes[to].edges.includes(B.id))return false;
 const reachable=smallPredecessors(city,memo,B,to);
 return !reachable||reachable.has(source);
}
function hasTurn(rows,arcs,key,target){
 const start=rows[key];
 for(let i=start+1;i<arcs[start];i++)if((arcs[i]>>>1)===target)return true;
 return false;
}
export function validHirePath(graph,path){
 const {rows,arcs}=graph;
 if(path.length>rows.length+2)return false;
 for(let i=1;i<path.length;i++){
  if(!rows[path[i-1]] || !hasTurn(rows,arcs,path[i-1],path[i]))return false;
 }
 return true;
}
export function createHireRouter(graph){
 const memo={...graph,goals:new Map()};
 return (source,target)=>{
  const from=memo.head[source],to=memo.head[target^1];
  if(!memo.rows[source]||!memo.rows[target]||from===to)return null;
  return search(memo,source,target,from,to);
 };
}
export function hireRoadSearch(city,A,B,from,to){
 let memo=shared.get(city);
 if(!current(city,memo)){
  const steps=transitionSteps(city);let r;do{r=steps.next();}while(!r.done);
  memo=r.value;shared.set(city,memo);
 }
 if(from===to)return [];
 const initial=A.id*2+Number(A.b===from),reachable=smallPredecessors(city,memo,B,to);
 if(reachable&&!reachable.has(initial))return null;
 return search(memo,initial,B.id*2+Number(B.a===to),from,to,city,A,B);
}
function search(memo,initial,target,from,to,city,A,B){
 const {nodes,edges,head,rows,driveTime,x,z}=memo,n=head.length;
 const gx=city?nodes[to].x:x[to],gz=city?nodes[to].z:z[to];
 // One scratch workspace shared by sequential synchronous requests, no
 // mutable heap or search state escapes a call.
 let work=memo.work;
 if(!work||work.stamp===0xffffffff){work=memo.work={stamp:0,open:new NumericHeap(),parents:new Uint32Array(2*(n+1)),seen:new Uint32Array(n),done:new Uint32Array(n),costs:new Float64Array(n)}}
 const {open,seen,done,costs}=work,stamp=++work.stamp;
 let parents=work.parents;
 // Same exact Euclidean heuristic, but quotes for several drivers share the
 // same pickup. Bounded, lazy reuse across those sequential searches.
 const nodeCount=city?nodes.length:x.length;
 const goals=memo.goals;
 let heur=goals.get(to);
 if(!heur){
  if(goals.size>=8){const k=goals.keys().next().value;heur=goals.get(k);goals.delete(k);heur.seen.fill(0);}
  else heur={seen:new Uint8Array(nodeCount),h:new Float64Array(nodeCount)};
 }else goals.delete(to);
 goals.set(to,heur);
 const {seen:hSeen,h}=heur;
 open.clear();
 if(!hSeen[from]){hSeen[from]=1;h[from]=Math.hypot((city?nodes[from].x:x[from])-gx,(city?nodes[from].z:z[from])-gz)/21;}
 open.push(h[from],0);
 // Heap values are offsets into pairs (directed key, parent offset), NOT
 // keys. A cheaper relaxation must never overwrite an older path's parent.
 let size=2;
 // Target legality only depends on the immediately preceding directed
 // transition; preserve rejection of the target edge itself.
 while(open.size){
  const sid=open.pop(),key=sid===0?initial:parents[sid];
  let node=from,current=0;
  if(sid!==0){
   if(done[key]===stamp)continue;done[key]=stamp;
   node=head[key];
   if(node===to){
    if(!city){
     // Both endpoints travel with the result. No kerb offsets, drivers or fares.
     let len=2;for(let i=sid;i;i=parents[i+1])len++;
     const keys=new Uint32Array(len);keys[0]=initial;keys[len-1]=target;
     for(let i=sid,j=len-2;i;i=parents[i+1])keys[j--]=parents[i];
     return keys;
    }
    const path=[];
    for(let id=sid;id!==0;id=parents[id+1]){const leg=parents[id];path.push({edge:leg>>1,dirSign:leg&1?1:-1});}
    return path.reverse();
   }
   current=costs[key];
  }
  const start=rows[key]||buildRow(city,memo,key,sid===0?A:edges[key>>1],node);
  const arcs=memo.arcs,end=arcs[start],signal=city?(nodes[node].signal?6:0):memo.signal[node];
  for(let j=start+1;j<end;j++){
   const arc=arcs[j],k=arc>>>1,m=head[k],eid=k>>>1;
   if(m===to){
    if(city){const edge=edges[eid];if(edge===B||!city.canTurn(to,edge,B))continue;}
    else if(!hasTurn(rows,arcs,k,target))continue;
   }
   const ng=current+driveTime[eid]+signal+((arc&1)<<1);
   if(!(ng<(seen[k]===stamp?costs[k]:Infinity)))continue;
   seen[k]=stamp;costs[k]=ng;
   if(!hSeen[m]){hSeen[m]=1;h[m]=Math.hypot((city?nodes[m].x:x[m])-gx,(city?nodes[m].z:z[m])-gz)/21;}
   if(size===parents.length){const larger=new Uint32Array(size*2);larger.set(parents);parents=work.parents=larger;}
   parents[size]=k;parents[size+1]=sid;open.push(ng+h[m],size);size+=2;
  }
 }
 return null;
}
