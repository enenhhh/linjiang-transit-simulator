import assert from 'node:assert/strict';
import { pathToFileURL,fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const root=process.argv[2]||fileURLToPath(new URL('..',import.meta.url));
const load=n=>import(pathToFileURL(resolve(root,'src',n+'.js')).href);
const [{Traffic},{buildCity},{canDrive}]=await Promise.all(['traffic','city','road_vehicle'].map(load));
const c=buildCity(20261029),T=Object.create(Traffic.prototype);T.city=c;
const node=7148, e=c.edges[4118], forward=c.edges[4117], candidate=process.argv.includes('--baseline')===false;
const dir=e.b===node?1:-1, entry={edge:e.id,dirSign:-dir}, cart={len:7,type:'car',kind:'minibus',e,dir,lane:0};
const oldRoute=[entry];
const explicit={...cart,route:oldRoute.slice()};
assert.equal(T._nextLeg(explicit),entry,'explicit route must remain fixed');
const a={...cart,route:oldRoute.slice()};
T._ambientRoutes=new WeakSet([a.route]);
const first=T._nextLeg(a);
const result={node,name:e.name,usable:c.usableLength(e),nextUsable:c.usableLength(forward),before:oldRoute,result:a.route,turnNode:null,totalExtraMetres:null};
if(!candidate){
 assert.equal(first.edge,4118); console.log(JSON.stringify(result));process.exit(0);
}
assert.equal(first.edge,4117,JSON.stringify(result));
assert.equal(a.route.at(-1),entry,'original directed destination leg remains original');
let at=node,prior=e,formerDir=dir,turns=0,totalExtra=0;
for(const l of a.route){
 const x=c.edges[l.edge], from=T.startNode(x,l.dirSign);
 assert.equal(from,at,'no route gap/teleport');
 assert(canDrive(c,x,l.dirSign)&&c.canTurn(at,prior,x),'legal on original graph');
 if(x===prior&&l.dirSign===-formerDir){result.turnNode=at;turns++;assert(c.nodes[at].edges.length>=3||c.nodes[at].edges.length===1);assert(c.usableLength(x)>=26);}
 at=T.endNode(x,l.dirSign);prior=x;formerDir=l.dirSign;
 if(l!==entry)totalExtra+=x.length;
}
assert.equal(at,T.endNode(e,-dir));assert.equal(turns,1);
result.totalExtraMetres=+totalExtra.toFixed(2);
for(const other of [
 {...cart,len:4.7},{...cart,bike:true},{...cart,type:'bus'},
 {...cart,e:{...e,roundaboutRole:'approach'}},
 {...cart,e:{...e,ramp:true}},
]) assert.equal(T._deferSeamUTurn(other,node,oldRoute),null);
assert.equal(T._deferSeamUTurn(cart,node,[{edge:4117,dirSign:forward.a===node?1:-1}]),null);
const newT=Object.create(T);newT.city=Object.assign(Object.create(c),{usableLength:x=>x.id===e.id?100:c.usableLength(x)});
assert.equal(newT._deferSeamUTurn(cart,node,oldRoute),null,'space available');
const realTurn=result.turnNode;
const turned=c.edges[a.route[Math.floor((a.route.length-1)/2)-1].edge];
const turnDir=turned.b===realTurn?1:-1;
assert.equal(T._deferSeamUTurn({...cart,e:turned,dir:turnDir},realTurn,[{edge:turned.id,dirSign:-turnDir}]),null,'proper U-turn node stays valid');
newT.city=Object.assign(Object.create(c),{canTurn:(id,x,y)=>id===realTurn&&x===y ? false :c.canTurn(id,x,y)});
assert.equal(newT._deferSeamUTurn(cart,node,oldRoute),null,'no illegal alternative');
console.log(JSON.stringify(result));
