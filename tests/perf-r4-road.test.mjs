// No city or browser. In --base-0103 mode run the original implementation too.
import assert from 'node:assert/strict';
import {SpatialHash,Traffic} from '../src/traffic.js';
import {changeSignal} from '../src/driver_policy.js';
import {installRoadGeometry,routeGeometry} from '../src/city.js';
const baseline=process.argv.includes('--base-0103') ? await import('./artifacts/p4-base-0103/src/traffic.js') : null;
const fixture=(T=Traffic)=>Object.assign(Object.create(T.prototype),{
  city:{nodes:[{id:0,x:0,z:0,edges:[1,2,3]}],edges:[],nodeRadius:()=>12,usableLength:()=>100},
  hash:new SpatialHash(25),_tmp:[],_tmp2:[],_turnSamples:[],_q:{},_none:{},time:0,
});
const t=fixture(),node=t.city.nodes[0];
const item=(x,z,kind,ref={})=>({ref,kind,x,z,h:0,len:5,wid:2,speed:4});
const first=item(0,-8,'car'),ped=item(1,0,'ped'),last=item(7,2,'bike');
for(const o of [last,ped,first]) t.hash.add(o);
const read=()=>t._junctionVehicles(node,75);
const list=read();assert.deepEqual(list,[first,last]);
const owned=t.hash.query(0,0,87,[],true);assert.notEqual(owned,list);owned.length=0;
for(let i=0;i<6;i++) assert.equal(read(),list);
t.hash.add(item(-1,0,'ped'));assert.equal(read(),list);
const player=item(-2,4,'player');t.hash.add(player);
assert.deepEqual(read(),[player,first,last]);assert.deepEqual(list,[first,last]);
assert.equal(t.hash.query(0,0,87).length,5);
const retained=t.hash.query(0,0,87,[],true);
for(let i=0;i<180;i++){
  const x=(i%24-12)*25,z=((i/24|0)-4)*25;
  const got=t.hash.query(x,z,37,t._tmp,true,true);
  assert.deepEqual(got,t.hash.query(x,z,37,[],true));
}
assert(t.hash._listPool.length<=128);t.hash.clear(0,0);
assert(t.hash._listPool.every(a=>a.length===0));assert.deepEqual(read(),[]);
assert.deepEqual(retained,[player,first,last]);
// Sparse and dense cells in a single query. Full touched cells, not circle results.
const left=item(-801,-23,'bus'),inside=item(-788,-19,'car');
t.hash.add(inside);t.hash.add(left);t.hash.add(item(-810,-10,'ped'));
assert.deepEqual(t.hash.query(-800,0,25,t._tmp,true,true),[left,inside]);
t.hash.clear(-800,0);t.hash.add(inside);assert.deepEqual(t.hash.query(-800,0,25,t._tmp,true,true),[inside]);

// One ordered list, but the other driver's lane state changes in this tick.
const branch={id:1,b:0,cls:'branch',dir:{x:0,z:1},speedLimit:40};
const arterial={id:2,b:0,cls:'arterial',dir:{x:1,z:0},speedLimit:50};
const car={id:1,dir:1,e:branch,lane:0,x:0,z:-12,h:0,len:4,wid:2,v:6,driver:{pace:.6},P:{b:2},decision:{tt:'right',node:0,edge:arterial,dir:1}};
const peer={id:2,dir:1,e:arterial,mode:'lane',s:90,len:5};
t.hash.clear();t.hash.add({...item(-10,0,'car',peer),h:Math.PI/2});
assert(t._giveWay(car,0,10));peer.s=0;assert(!t._giveWay(car,0,10));
peer.s=90;assert(t._giveWay(car,0,10));

// Make a real decision and exercise phase rollover without adding or deleting slots.
t.city.edges[2]=arterial;t._nextLeg=()=>({edge:2,dirSign:1});t.city.turnType=()=>'right';
t._decide(car);const d=car.decision,layout=Object.keys(d);
d.runRed=true;changeSignal(car,{color:'yellow',remain:5},1,13);
assert.equal(d.runRed,undefined);assert.equal(typeof d.yellowGo,'boolean');
changeSignal(car,{color:'red',remain:12},1,4);assert.equal(d.yellowGo,undefined);
d.runRed=true;changeSignal(car,{color:'red',remain:8},1,4);assert.equal(d.runRed,true);
changeSignal(car,{color:'red',remain:15},1,4);assert.equal(d.runRed,undefined);
assert.deepEqual(Object.keys(d),layout);

// Count map lookups, not elapsed time. A speed or a grip must never be memoized.
let gets=0,exit=0;
t._turnGeometry=new class extends Map{get(key){gets++;return super.get(key);}};
t._outLane=()=>exit;
t.city.turnCurve=(_node,_from,_dir,lane,_to,_outDir,ol)=>[
  {x:lane,z:-10},{x:lane,z:2+ol},{x:12,z:ol}];
const speed=(ctx={})=>t._ordinaryTurnSpeed(car,d,ctx);
const dry=speed();assert(dry>0);
for(let i=0;i<60;i++)assert.equal(speed(),dry);
assert(speed({weather:'rain'})<dry);assert.equal(speed({grip:0}),0);
arterial.speedLimit=2;assert.equal(speed(),2/3.6);arterial.speedLimit=50;assert.equal(gets,1);
exit=1;speed();car.lane=1;speed();d.dir=-1;speed();d.edge=branch;speed();car.len=7;speed();
assert.equal(gets,6);d.tt='straight';assert.equal(speed(),null);

// Pre-entry geometry may grow lazily, but arrival times and the actual turn
// start vary. Include a duplicate vertex and test a different obstacle each tick.
const pts=[{x:0,z:-12},{x:0,z:-2},{x:0,z:-2},{x:0,z:12}],cum=[0,10,10,24];
const pre={pts,cum,samples:[],heading:0};
const plain=fixture(baseline?.Traffic);
const a={...car,len:4,decision:{tt:'left',node:0}},b={...a};
let hits=0,misses=0;
for(let i=0;i<96;i++){
  const o={...item(-6,i%4===3?30:(i*7%24)-12,'car',{id:i+2}),h:Math.PI/2};
  for(const f of [t,plain]){f.time=i/60;f.hash.clear();f.hash.add(o);}
  const ts=i%3===2?i%16:-20+i%19;
  const expected=plain._turnYield(b,24,{pts,cum,ts});
  const got=t._turnYield(a,24,pre,ts);
  assert.deepEqual([got,a._yTo,a._yToT],[expected,b._yTo,b._yToT]);
  if(got===null)misses++;else hits++;
}
assert(hits&&misses);assert.equal(pre.samples.length,20);
// Use real road geometry without generating the city. Mirrored road/actor
// instances make stale scratch fields and mutation of a prior result visible.
function road(install,T){
  const f=fixture(T);
  const nodes=[{x:0,z:0,y:0,edges:[0,1]},{x:60,z:80,y:7,edges:[0]},
    {x:-90,z:0,y:0,edges:[1],surfaceRadius:0}].map((n,id)=>({...n,id}));
  const edges=[{b:1,dir:{x:.6,z:.8},length:100,grade:2},{b:2,dir:{x:-1,z:0},length:90,oneway:1}]
    .map((e,id)=>({id,a:0,lanes:2,laneWidth:3.5,median:.5,...e}));
  f.city={nodes,edges};install(f.city);return f;
}
const oldGeometry=baseline?(await import('./artifacts/p4-base-0103/src/city.js')).installRoadGeometry:installRoadGeometry;
const before=road(oldGeometry,baseline?.Traffic),after=road(installRoadGeometry,Traffic);
const saved=after.city.laneCenter(0,-1,.25,12.75),copy={...saved},scratch={};
let positions=0;
for(const finalized of [false,true]){
  if(finalized)for(const f of [before,after])f.city.finalizeRoadGeometry();
  for(const n of [0,1,2,{id:5,edges:[0]},{id:0,edges:[],surfaceRadius:4.125}])
    assert.equal(after.city.nodeRadius(n),before.city.nodeRadius(n));
  for(const dir of [1,-1])for(const lanePos of [0,.375,1])for(const s of [-4,0,.125,42.19,111]){
    for(const id of [0,1,-1]){
      const edge=f=>id<0?{...f.city.edges[0],dir:{x:0,z:1},length:99,y0:-.25}:f.city.edges[id];
      const want=before.city.laneCenter(edge(before),dir,lanePos,s);
      assert.equal(after.city.laneCenter(edge(after),dir,lanePos,s,scratch),scratch);
      assert.deepEqual(scratch,want);
      const other=after.city.laneCenter(edge(after),dir,lanePos,s);
      assert.deepEqual(other,want);assert.notEqual(other,scratch);assert.notEqual(other,saved);
      const place=f=>{const v={mode:'lane',dir,lanePos,s,e:edge(f),latExtra:.16,hOff:-.03};f._place(v);return v;};
      assert.deepEqual(place(after),place(before));positions++;
    }
  }
}
assert.deepEqual(saved,copy);
// Both ordinary and cubic turns include non-zero grades. The public output
// and the dispatcher's private copy must agree with the original route.
const oldRoute=baseline?(await import('./artifacts/p4-base-0103/src/city.js')).routeGeometry:routeGeometry;
for(const f of [before,after]){
  f.city.stops=[{edge:0,dirSign:-1,s:5.5},{edge:1,dirSign:1,s:6.25},
    {edge:0,dirSign:1,s:8},{edge:1,dirSign:-1,s:10}];
}
const pair=[{edge:0,dirSign:-1},{edge:1,dirSign:1}];
const back=[{edge:1,dirSign:-1},{edge:0,dirSign:1}];
for(const loop of [false,true])for(const reverse of [false,true]){
  const line={legs:loop?[...pair,...back]:pair,stops:[0,1],stopsBack:[3,2],loop};
  const ref=oldRoute(before.city,line,reverse),now=routeGeometry(after.city,line,reverse);
  assert.deepEqual(now,ref);assert.equal(now.stopAt.length,2);
  assert.equal(new Set(now.points).size,now.points.length);
  assert.deepEqual(after._makeRouteGeo(now,loop),before._makeRouteGeo(ref,loop));
  assert.notEqual(routeGeometry(after.city,line,reverse).points[0],now.points[0]);
}
// Kept samples use the previous kept point as the anchor, but even an
// ignored <5 cm hop adds its precise length to the chainage.
const short={edges:[{id:0,lanes:1}],usableLength:()=>24,
  laneCenter(e,d,l,s){return {x:[0,.02,.03,.05][s/8],z:0,h:0};}};
const micro=routeGeometry(short,{legs:[{edge:0,dirSign:1}],stops:[]});
assert.deepEqual(micro.points.map(v=>[v.x,v.s]),[[0,0],[.05,.1]]);
// Run the same traffic through the direct reader and the public query.
// Use the same snapshots so equal-gap ties must return the very same object.
const direct=fixture(),flat=fixture(baseline?.Traffic);
// Use the same index for both timings; the original probe always calls query.
flat.hash=baseline?direct.hash:{query:direct.hash.query.bind(direct.hash)};
const probes=[],results=[];let seed=7331;
const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
const own={x:0,y:0,z:0,h:0,e:{id:3},pitch:.08};
const tie=item(0,9,'car'),tied=item(0,9,'bike');
direct.hash.add(tie);direct.hash.add(tied);
assert.equal(direct.probe(own,0,0,0,45,2,5).obj,tie);
direct.hash.clear();
for(let i=0;i<360;i++){
  const ref=i===1?own:{id:i,e:{id:i%7},ped:i%5===0};
  const o=item((rand()-.5)*440,(rand()-.5)*440,['bus','ped','player','car','bike'][i%5],ref);
  Object.assign(o,{y:i%9===0?9:0,h:(rand()-.5)*6.28,speed:rand()*14,len:i%5===0?12:i%5===1?.5:4.5});
  direct.hash.add(o);
}
for(const x of [-810,-798,799,804])direct.hash.add(item(x,0,'bus'));
let hitsFound=0;
for(let i=0;i<3500;i++){
  const x=i%17?(rand()-.5)*360:i%2?-792:788,z=i%17?(rand()-.5)*360:-8;
  const args=[i%8?own:null,x,z,i%17?(rand()-.5)*6.28:0,[12,22,35,45,56,75,88,94][i%8],2.55,5,i%3?0:3.5,i%4===0];
  const a=flat.probe(...args),b=direct.probe(...args);
  assert.equal(b.obj,a.obj);assert.equal(b.gap,a.gap);assert.equal(b.v,a.v);
  if(b.obj)hitsFound++;
  if(i%17 && args[4]<=88)probes.push(args);
}
assert(hitsFound>100);
if(process.argv.includes('--time-probes')){
  const measure=t=>{let sum=0;const start=performance.now();
    for(let k=0;k<6;k++)for(const args of probes){const q=t.probe(...args);if(q.obj)sum+=q.gap+q.v;}
    return {ms:performance.now()-start,sum};};
  for(let i=0;i<16;i++){
    const [A,B]=i%2?[measure(flat),measure(direct)]:[measure(direct),measure(flat)].reverse();
    assert.equal(A.sum,B.sum);if(i>=4)results.push([A.ms,B.ms]);
  }
  console.log(JSON.stringify({calls:probes.length*6,flatDirectMs:results}));
}
console.log({junctionLists:'ordered, bounded, refreshed',positions,turnMapLookups:gets,turns:{hits,misses},probes:3500,hitsFound,reference:baseline?'0103':'uncached'});
