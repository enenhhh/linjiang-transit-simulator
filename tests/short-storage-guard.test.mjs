// Real 18.59m connector between 7108 and 1092. No movement, probes or
// collision methods replaced. Check only the storage decision independently.
import assert from 'node:assert/strict';import{resolve}from'node:path';import{pathToFileURL}from'node:url';
const root=process.argv[2]||'.',path=pathToFileURL(resolve(root,'src')+'/');
const [{buildCity},{Traffic},{SignalSystem}]=await Promise.all(['city','traffic','signals'].map(n=>import(new URL(n+'.js',path))));
const C=buildCity(20261029),c=Object.assign(Object.create(C),{depots:[],busDepots:[]}),T=new Traffic(null,c,new SignalSystem(c),{driverSeed:2419,maxCars:0,maxPeds:0,maxBuses:0,maxBikes:0});
const e=c.edges[11274],origin=7108,dir=e.a===origin?1:-1,nd=c.nodes[origin],U=c.usableLength(e),no=T.startNode(e,dir);
assert.equal(no,7108);assert.equal(T.endNode(e,dir),1092);assert.ok(U>18&&U<19);const inbound=c.edges[14809];
const owner={id:2,type:'car',kind:'sedan',mode:'turn',jn:origin,e:inbound,dir:inbound.b===origin?1:-1,outLane:0,v:2,len:4.65,wid:1.88,y:0,P:{s0:2},decision:{node:origin,edge:e,dir}};
const dest=(id,s,v=0,lane=0)=>({...c.laneCenter(e,dir,lane,s),id,e,dir,lane,lanePos:lane,s,v,type:'car',kind:'sedan',mode:'lane',wid:1.88,len:4.65,P:{s0:2}});
const a={...dest(1,0),e:inbound},resident=dest(3,15);
T.cars=[resident];T._rebuildHash(null);T.junctionOcc.set(origin,new Set());
assert.equal(T._exitBlocked(a,e,dir,0),false,'empty turn + 12.7 m resident clearance fits one car');
T.junctionOcc.get(origin).add(owner);
assert.equal(T._exitBlocked(a,e,dir,0),true,'same space cannot hold two cars already bound to the queue');
owner.outLane=1;assert.equal(T._exitBlocked(a,e,dir,0),false,'free adjacent receiving lane is not booked by the other turn');
owner.outLane=0;resident.v=3;T._rebuildHash(null);assert.equal(T._exitBlocked(a,e,dir,0),false,'moving departure is not a stopped tail');
T.cars=[];T._rebuildHash(null);assert.equal(T._exitBlocked(a,e,dir,0),false,'short empty segment is not an intrinsic blocker');
// A queue must already physically occupy BOTH the receiving lane and upstream
// curvature. No imagined future car, stationary vehicle on a different lane,
// unlimited priority, or permission to bypass the actual reservation.
if(typeof T._spillCredit==='function'){
  const follower=dest(4,8);resident.v=0;owner.v=.5;owner.outLane=0;T.cars=[resident,follower];T._rebuildHash(null);
  T.junctionOcc.get(origin).clear();
  assert.equal(T._spillCredit(resident),0,'no occupant of upstream curve: no age credit');
  T.junctionOcc.get(origin).add(owner);T.time+=1;
  const credit=T._spillCredit(resident);assert.ok(credit>0 && credit<=26,'real two-part queue, bounded preference');
  assert.equal(T._spillCredit({...resident,lane:1,lanePos:1}),0,'adjacent lane does not inherit queue pressure');
  T.cars=[resident];T._rebuildHash(null);T.time+=1;assert.equal(T._spillCredit(resident),0,'a single resident below half-link storage does not trigger');
  T.cars=[resident,follower];owner.v=4;T._rebuildHash(null);T.time+=1;assert.equal(T._spillCredit(resident),0,'moving free upstream bend is not spillback');
  T.junctionOcc.get(origin).clear();T.time+=1;assert.equal(T._spillCredit(resident),0,'credit disappears when the physical obstruction clears');
  console.log(JSON.stringify({origin,dest:T.endNode(e,dir),upstreamArms:nd.edges.length,U,pass:11,credit}));
}else console.log(JSON.stringify({origin,dest:T.endNode(e,dir),upstreamArms:nd.edges.length,U,pass:5}));
