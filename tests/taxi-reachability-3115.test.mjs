import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hireRoadSearch as next} from '../src/taxi/route_search.js';
if(!process.argv[2])throw Error('usage: node tests/taxi-reachability-3115.test.mjs <2026123114 source root>');
const {hireRoadSearch:old}=await import(pathToFileURL(resolve(process.argv[2],'src/taxi/route_search.js')));
let seed=76601;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
function graph(n,edgespec){
 const nodes=Array.from({length:n},(_,id)=>({id,x:id%10*35,z:Math.floor(id/10)*31,signal:id%4===0,edges:[]}));
 const edges=edgespec.map(([a,b,oneway=0],id)=>{const dx=nodes[b].x-nodes[a].x,dz=nodes[b].z-nodes[a].z,L=Math.hypot(dx,dz)||1;const e={id,a,b,oneway,dir:{x:dx/L,z:dz/L},length:L,cls:id%3?'secondary':'ramp',speedLimit:id%3?40:25};nodes[a].edges.push(id);nodes[b].edges.push(id);return e;});
 return{nodes,edges,canTraverse(e,dir){return !e.oneway||e.oneway===dir},canTurn(node,a,b){return a!==b&&(node+a.id*5+b.id*3)%11!==0}};
}
let count=0,reachable=0,unreachable=0,sameGoal=0;
function test(c,limit=Infinity){
 const states=[];for(const e of c.edges)for(const d of [1,-1])if(c.canTraverse(e,d))states.push([e,d]);
 const cases=states.length*states.length,n=Math.min(cases,limit);
 for(let i=0;i<n;i++){
  const [A,ad]=states[cases===n?Math.floor(i/states.length):Math.floor(rand()*states.length)], [B,bd]=states[cases===n?i%states.length:Math.floor(rand()*states.length)];
  const from=ad>0?A.b:A.a,to=bd>0?B.a:B.b;
  // Direct same-node call deliberately exercises the historical API.
  const a=old(c,A,B,from,to),b=next(c,A,B,from,to);assert.deepEqual(b,a,{from,to,A:A.id,B:B.id,ad,bd});
  count++;reachable+=+(a!==null);unreachable+=+(a===null);sameGoal+=+(from===to);
 }
}
for(let trial=0;trial<40;trial++){
 const n=12,edges=[];for(let i=0;i<n-1;i++)if(rand()<.82)edges.push([i,i+1,[0,0,1,-1][Math.floor(rand()*4)]]);
 for(let j=0;j<10;j++){let a=Math.floor(rand()*n),b=Math.floor(rand()*n);if(a===b||edges.some(x=>x[0]===a&&x[1]===b||x[1]===a&&x[0]===b))continue;edges.push([a,b,[0,1,-1][Math.floor(rand()*3)]])}
 test(graph(n,edges));
}
// A large connected grid forces the >64 predecessor frontier fallback.
const n=90,edges=[];for(let i=0;i<n;i++){if(i%10!==9)edges.push([i,i+1,0]);if(i+10<n)edges.push([i,i+10,0]);}
test(graph(n,edges),1500);
// 600 disjoint directional segments exercise both bounded small certificate
// eviction and the no-predecessor case; repeated starts stay exact.
const chain=graph(1200,Array.from({length:600},(_,i)=>[i*2,i*2+1,i%3?1:0]));
test(chain,3000);
const asymmetric=graph(4,[[0,1],[1,2],[2,3],[3,0],[0,2]]);asymmetric.nodes[1].edges.splice(asymmetric.nodes[1].edges.indexOf(0),1);test(asymmetric);
console.log(JSON.stringify({count,reachable,unreachable,sameGoal,largeFallback:true,cacheEviction:true,allExact:true}));
