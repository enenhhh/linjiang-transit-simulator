// Actual free-road traversals on generated Linjiang road geometry, not table lookups.
// node tests/turn-speed-live.mjs . [clear,rain] ; all 3 tracked points are observed.
import assert from 'node:assert/strict';import{pathToFileURL}from'node:url';import{resolve}from'node:path';
const src=pathToFileURL(resolve(process.argv[2]||'.','src')+'/'),load=n=>import(new URL(n+'.js',src));
const [{buildCity},{Traffic},{getApproachLanes,allowedLaneIndices},{tuneCarDriver}]=await Promise.all(['city','traffic','lane_rules','road_driver'].map(load));
const city=buildCity(20261029), c=Object.assign(Object.create(city),{busDepots:[],depots:[]}), road=e=>e&&!e.ramp&&!e.gradeSep&&!e.roundaboutRole&&!e.oneway, dt=.05;
const options={driverSeed:7331,maxCars:0,maxBuses:0,maxPeds:0,maxBikes:0,passengerRate:0,trafficDensity:.7,busPriority:false};
const angle=(e,dir,o,od)=>Math.acos(Math.max(-1,Math.min(1,(e.dir.x*o.dir.x+e.dir.z*o.dir.z)*dir*od)))*180/Math.PI,R=x=>Number.isFinite(x)?+x.toFixed(2):null;
const cats=[['宽缓右前方','right',36,55],['浅右','right',46,30],['一般右','right',90,23],['紧右','right',108,10],['浅左','left',47,33],['一般左','left',90,27],['紧左','left',112,13],['掉头','uturn',180,5]];

function choose(pool,tt,deg,rad){const key=q=>Math.abs(q.deg-deg)+.65*Math.abs(q.radius-rad);return pool.filter(q=>q.tt===tt).sort((a,b)=>key(a)-key(b)||a.node-b.node)[0]}
const carPool=[];
for(const n of c.nodes){if(n.edges?.length!==4||n.grade||n.roundaboutId)continue;
 for(const id of n.edges){const e=c.edges[id],dir=e.b===n.id?1:-1;if(!road(e)||c.usableLength(e)<100)continue;
  const ap=getApproachLanes(c,e,dir);for(const x of ap.exits){const o=c.edges[x.edgeId],od=x.dirSign,tt=x.turn;if(tt==='straight'||!road(o)||c.usableLength(o)<48)continue;
   const ls=allowedLaneIndices(ap,tt,{busLanePeak:false});if(!ls.length)continue;const lane=tt==='right'?ls.at(-1):ls[0],ol=tt==='right'?o.lanes-1:0;
   const ps=c.turnCurve(n.id,e,dir,lane,o,od,ol),deg=angle(e,dir,o,od);
   const len=ps.slice(1).reduce((v,p,i)=>v+Math.hypot(p.x-ps[i].x,p.z-ps[i].z),0);
   carPool.push({node:n.id,e,o,dir,od,lane,tt,deg,radius:len/(Math.PI*deg/180||1)})}}}
const context=(weather,q)=>({timeOfDay:12,weather,grip:weather==='rain'?.75:1,player:{x:c.nodes[q.node].x+45,z:c.nodes[q.node].z+45,y:0,noHash:true,ped:true,len:.4,wid:.4,speed:0}});
function roadInfo(q){return{node:q.node,turn:q.tt,angleDeg:R(q.deg),apparentRadius:R(q.radius),streets:q.e.name+'→'+q.o.name,posted:[q.e.speedLimit,q.o.speedLimit]}}
function carRun(q,weather,cat,pace){
 const t=new Traffic(null,c,null,options),ctx=context(weather,q),u=c.usableLength(q.e),a={id:99,e:q.e,dir:q.dir,lane:q.lane,lanePos:q.lane,len:4.65,wid:1.88,v:8,vf:1,type:'car',kind:'sedan',s:u-90,mode:'lane',latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:5,roll:0,route:[{edge:q.o.id,dirSign:q.od}],P:{v0:1,T:1.5,s0:2,a:1.6,b:2,p:.3,th:.3,cool:10,honk:3.5,yellow:'smart',jUp:2,jDn:2.5}};
 t._drivers.take(a,'auto',{pace,lane:5,horn:5});tuneCarDriver(a);t._decide(a);t._place(a);t.cars.push(a);assert.equal(a.decision.tt,q.tt);
 let v20=null,ent=null,mid=null,end=null,out=null,elapsed=0,seen=false,vt=null;
 for(let i=1;i<=110/dt;i++){t.update(dt,ctx);elapsed=i*dt;
 if(!seen&&a.mode==='lane'&&a.s>=u-20)v20??=a.v;
 if(a.mode==='turn'&&a.jn===q.node){seen=true;ent??=a.v;vt??=t._ordinaryTurnSpeed?.(a,a.decision,ctx);if(a.ts>=a.cum.at(-1)*.5)mid??=a.v;}
 if(seen&&a.mode==='lane'){assert.equal(a.e.id,q.o.id);end??=a.v;if(a.s>=18){out=a.v;break}}}
 assert.notEqual(out,null,'car failed '+q.node+' '+weather);return{kind:'car',...roadInfo(q),cat,pace,weather,approach20:R(v20*3.6),entry:R(ent*3.6),mid:R(mid*3.6),exit:R(end*3.6),after18:R(out*3.6),reference:vt!=null?R(vt*3.6):null,seconds:R(elapsed)}}
let busPool=[];const keys=new Set();for(const lineName of ['102路','1路','119路','127路','城郊3路','城郊5路','10路','5路','8路','113路','61路']){
 const line=c.lines.find(x=>x.name===lineName);if(!line)continue;
 for(const rev of [false,true]){try{const T=new Traffic(null,c,null,options),b=T.addRideBus(line.id,'normal',null,rev,{pace:5,lane:5,horn:5});
 for(const L of b.geo.lines){const n=c.nodes[L.node],e=c.edges[L.edge],o=c.edges[L.edgeOut];if(!n||n.edges.length<3||!road(e)||!road(o)||L.tt==='straight'||L.s<102||b.geo.length-L.sExit<45)continue;
 const key=[L.node,e.id,o.id].join('/');if(keys.has(key))continue;keys.add(key);const deg=angle(e,L.dirIn,o,L.dirOut);
 busPool.push({node:n.id,e,o,tt:L.tt,deg,radius:(L.sExit-L.s)/(deg*Math.PI/180||1),line,rev,start:L.s,finish:L.sExit})}}catch(err){if(!String(err).includes('reverse')) throw err}}}
function busRun(q,weather,cat,pace){
 const t=new Traffic(null,c,null,options),b=t.addRideBus(q.line.id,'normal',null,q.rev,{pace,lane:5,horn:5}),ctx=context(weather,q);
 Object.assign(b,{s:q.start-95,v:8,pi:0,acc:0,stopIdx:b.geo.stopAt.length});t._placeBus(b);
 const cuts=[q.start-20,q.start,(q.start+q.finish)/2,q.finish,q.finish+18],out=[];
 for(let f=1;f<130/dt&&out.length<5;f++){ctx.player.x=b.x+145;ctx.player.z=b.z+145;t.update(dt,ctx);while(out.length<5&&b.s>=cuts[out.length])out.push(R(b.v*3.6))}
 assert.equal(out.length,5,'bus failed '+q.node);
 return {kind:'bus',model:b.typeKey,line:q.line.name,...roadInfo(q),cat,pace,weather,approach20:out[0],entry:out[1],mid:out[2],exit:out[3],after18:out[4]}}
for(const weather of (process.argv[3]||'clear,rain').split(','))for(const[cat,tt,deg,rad]of cats){
 for(const [pool,run]of [[carPool,carRun],[busPool,busRun]]){
 const q=choose(pool,tt,deg,rad);if(!q)continue;
 for(const p of [5,...(weather==='clear'&&cat==='一般右'?[1,10]:[])])console.log(JSON.stringify(run(q,weather,cat,p)));
 }}
