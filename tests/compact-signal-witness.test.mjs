import assert from'node:assert/strict';import{pathToFileURL}from'node:url';import{resolve}from'node:path';
const base=pathToFileURL(resolve(process.argv[2]||'.','src')+'/'),load=n=>import(new URL(n+'.js',base));
const[{buildCity},{Traffic},{SignalSystem},{getApproachLanes}]=await Promise.all(['city','traffic','signals','lane_rules'].map(load));
const c=buildCity(20261029),sg=new SignalSystem(c,9827),node=1501,e=c.edges[c.nodes[node].edges[0]],dir=e.b===node?1:-1,ap=getApproachLanes(c,e,dir),out=ap.exits.find(x=>x.turn==='straight');
const ct=Object.assign(Object.create(c),{busDepots:[],depots:[]}),T=new Traffic(null,ct,sg,{driverSeed:9827,maxCars:1,maxPeds:0,maxBikes:0,maxBuses:0,passengerRate:0});
const inf=sg.nodes.get(node),U=c.usableLength(e);
function light(col){for(let t=0;t<inf.cycle;t+=.13){sg.time=t;if(sg.rawState(node,e.id).color===col)return;}throw Error(col)}
const a={id:1,type:'car',mode:'lane',e,dir,lane:0,lanePos:0,len:4.65,wid:1.88,kind:'sedan',v:1.1,decision:{node,tt:'straight',edge:out.edge,dir:out.dirSign},P:{b:2,yellow:'smart'},_skewNode:node}, make=(nose=.2)=>({e,dir,lane:0,out:out.edge,od:out.dirSign,noseBefore:nose});
const reg=new Map();T._skewHolders=new Map([[node,reg]]);
let checks=0;function front(x){a.s=U-a.len/2-x;T._place(a)}
function check(name,val,exp){assert.equal(val,exp,name);checks++}
function stop(){return T._junctionStop(a,U-a.s-a.len/2-.3,{weather:'clear',grip:1});}
for(const [col,decision,expect]of [['green',false,true],['yellow',true,true],['yellow',false,false],['red',true,false]]){
 const b=make();reg.set(a.id,b);light(col);a.decision.yellowGo=decision;front(-.1);T._trackSignalNose(a,b,node);check(col+' permission',!!b.legallyInside,expect);
 light('red');check(col+' later red',stop()===Infinity,expect);
}
const good=make();reg.set(a.id,good);light('green');front(.05);T._trackSignalNose(a,good,node);check('no license while physical bumper behind but virtual margin crossed',!!good.legallyInside,false);
front(-.2);T._trackSignalNose(a,good,node);check('witness',!!good.legallyInside,true);
light('red');let cw=T._cwHit;T._cwHit=()=>true;check('still yields to real entrance crosswalk',stop()<Infinity,true);check('actual pedestrian brake flag',a._yieldPed,true);T._cwHit=cw;
a._yieldPed=false;front(.05);check('must remain actually past line',stop()<Infinity,true);
front(-.2);a.lc={};check('unknown lane change cannot clear',stop()<Infinity,true);a.lc=null;
const prior=a.decision.edge;a.decision.edge=e;check('new movement cannot inherit clearance',stop()<Infinity,true);a.decision.edge=prior;
a._skewNode=null;check('cannot clear unreserved',stop()<Infinity,true);
const late=make(-.5);front(-.8);light('green');T._trackSignalNose(a,late,node);check('spawned already beyond line is not a witnessed crossing',!!late.legallyInside,false);
const excluded=make(null);T._trackSignalNose(a,excluded,node);check('skew original not given new privileges',!!excluded.legallyInside,false);
console.log(JSON.stringify({checks,root:process.argv[2],physicalCrossingWitness:true,pedestrianGuard:true,noRedAdmission:true}));
