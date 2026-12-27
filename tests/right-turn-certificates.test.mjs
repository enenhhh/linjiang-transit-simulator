import assert from 'node:assert/strict';import{pathToFileURL}from'node:url';import{resolve}from'node:path';
const base=process.argv[2] ? pathToFileURL(resolve(process.argv[2],'src')+'/') : new URL('../src/',import.meta.url),load=n=>import(new URL(n+'.js',base));
const [{buildCity},{Traffic},{SignalSystem},{getApproachLanes}]=await Promise.all(['city','traffic','signals','lane_rules'].map(load));
const c=buildCity(20261029),gc=Object.assign(Object.create(c),{busDepots:[],depots:[]}),sg=new SignalSystem(c,7331),node=247;
const T=new Traffic(null,gc,sg,{driverSeed:7331,maxCars:1,maxPeds:0,maxBuses:0,maxBikes:0,passengerRate:0});
const inf=sg.nodes.get(node), phase=val=>sg.time=((val-inf.offset)%inf.cycle+inf.cycle)%inf.cycle;
function actor(id,tt='right'){
 const e=c.edges[id],dir=e.b===node?1:-1,ap=getApproachLanes(c,e,dir),turn=ap.exits.find(x=>x.turn===tt),lane=ap.lanes.filter(x=>x.turns.includes(tt)).at(-1).laneIdx;
 const a={type:'car',id,mode:'lane',kind:'sedan',latExtra:0,len:4.8,wid:1.9,v:3,e,dir,lane,lanePos:lane,s:c.usableLength(e)-8,decision:{node,edge:turn.edge,dir:turn.dirSign,tt}};T._place(a);assert(Number.isFinite(a.x)&&Number.isFinite(a.z));return a;}
const a=actor(12151),b=actor(13080),own=node+':'+a.e.id,out=node+':'+a.decision.edge.id;
T.cars=[a,b];T._rebuildHash(null);phase(inf.gA+inf.Y+inf.R+3);
assert.equal(sg.rawState(node,a.e.id).color,'red');assert.equal(sg.rawState(node,b.e.id).color,'green');
assert(T._signalSplit(a,b,node));assert(T._rightRedClear(a,node));let passed=2;
const reject=()=>{assert(!T._rightRedClear(a,node));passed++};
T.cwOcc.set(own,1);reject();T.cwOcc.delete(own);T.cwOcc.set(out,1);reject();T.cwOcc.delete(out);
T.peds.push({mode:'waitCross',node,y:0});reject();T.peds.length=0;
inf.pedOnlyB=true;reject();inf.pedOnlyB=false;
const pos=inf.gA+inf.Y+inf.R+inf.gB;
phase(pos+inf.Y*.5);assert.equal(sg.rawState(node,b.e.id).color,'yellow');reject();
phase(pos+inf.Y+inf.R*.5);assert.equal(sg.rawState(node,b.e.id).color,'red');reject();
phase(inf.gA+inf.Y+inf.R+3);
for(const patch of [{lc:{phase:'move'}},{lanePos:b.lane-.1},{len:10},{wid:3},{bike:true},{type:'bus'},{latExtra:.2},{hOff:.2}]){
const prior={};for(const k of Object.keys(patch)){prior[k]=b[k];b[k]=patch[k];}reject();Object.assign(b,prior);}
for(const tt of ['left','straight','uturn']){const other=actor(b.e.id,tt);T.cars=[a,other];T._rebuildHash(null);reject();}
console.log(JSON.stringify({guards:passed,node,own:a.e.id,opposingRight:b.e.id,walkAndClearanceUnmodified:true}));
