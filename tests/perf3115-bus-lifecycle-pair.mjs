// Standalone exact regression against the previous official web source.
import assert from'node:assert/strict';import{resolve}from'node:path';import{pathToFileURL,fileURLToPath}from'node:url';
const roots=[process.argv[2]||process.env.BASELINE,process.argv[3]||fileURLToPath(new URL('../',import.meta.url))];
if(!roots[0])throw Error('Usage: node tests/perf3115-bus-lifecycle-pair.mjs /path/to/3114 /path/to/candidate');
async function setup(root){
 const mod=n=>import(pathToFileURL(resolve(root,'src',n+'.js')));
 const [{Traffic},V,{DriverDeck}]=await Promise.all(['traffic','vehicles','road_driver'].map(mod));
 const line={id:19,name:'社区测试',type:'community'},pts=[{x:0,y:0,z:0,edge:0,dirSign:1,h:0},{x:0,y:0,z:500,edge:0,dirSign:1,h:0}],g={pts,cum:[0,500],length:500,loop:false,stopAt:[{s:0,stopId:1},{s:100,stopId:2},{s:200,stopId:3}]};
 const T=Object.assign(Object.create(Traffic.prototype),{V,_nid:100,settings:{passengerRate:1},_drivers:new DriverDeck(7331),_routeGeo:()=>g,city:{edges:[{id:0,dir:{x:0,z:1}}]},buses:[],_called:[],_opsLive:new Map(),_tripSeen:new Map(),_yardLocks:new Map(),_dt:1/60});
 return {T,V,line};
}
const [base,next]=await Promise.all(roots.map(setup));
assert.deepEqual(Object.keys(next.V.BUS_TYPES),Object.keys(base.V.BUS_TYPES));
function stable(v){if(v===null||['number','boolean','string'].includes(typeof v))return v;if(Array.isArray(v))return v.map(stable);if(v instanceof Set)return [...v].map(stable);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined&&typeof v[k]!=='function').map(k=>[k,stable(v[k])]));return undefined}
function state(b){return stable(Object.fromEntries(Object.entries(b).filter(([k,v])=>!['geo','line','doorWorldPos','_assignedFleetVehicle','mesh'].includes(k)&&typeof v!=='function'&&v!==undefined)));}
function run(M,type,scheduled){let rng=7331;Math.random=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/2**32);const {T,line}=M,v=scheduled?{fleetId:9001,typeKey:type,color:'red'}:null;
 const a=T._addBus(line,false,20,0,type,'auto',null,v,3);const first=state(a),doors=Array.from({length:a.doorCount},(_,i)=>a.doorWorldPos(i));
 const pack=a._pack;if(pack){pack.kwh-=.5;pack.soc=pack.kwh/pack.capacity;}
 a.called=true;a.calledStopId=2;T._called.push(a);a.opsTrip={depot:{id:3}};T._yardLocks.set(3,a);if(v)T._opsLive.set(v.fleetId,a);
 T._removeBus(a);assert(a.dead&&!T.buses.includes(a)&&!T._called.includes(a));assert(!T._yardLocks.has(3));if(v)assert(!T._opsLive.has(v.fleetId));
 const b=T._addBus(line,true,20,-1,type,'auto',null,v,3);
 assert.notEqual(a,b);if(v&&pack)assert.equal(b._pack,pack);T._removeBus(b);
 return {first,doors:stable(doors),after:state(b),pack:stable(b._pack),rng,nid:T._nid};
}
let n=0;for(const type of Object.keys(base.V.BUS_TYPES))for(const scheduled of [false,true]){
 assert.deepStrictEqual(run(next,type,scheduled),run(base,type,scheduled),type+' scheduled='+scheduled);n++;
}
console.log('PASS',n,'actual model × scheduled/local initialization, doors, optional energy, call/yard/live identity release and same-fleet rematerialization');
