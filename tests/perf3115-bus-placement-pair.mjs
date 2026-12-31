// Standalone exact regression against the previous official web source.
import assert from'node:assert/strict';import{resolve}from'node:path';import{pathToFileURL,fileURLToPath}from'node:url';
const roots=[process.argv[2]||process.env.BASELINE,process.argv[3]||fileURLToPath(new URL('../',import.meta.url))];
if(!roots[0])throw Error('Usage: node tests/perf3115-bus-placement-pair.mjs /path/to/3114 /path/to/candidate');
const [{Traffic:Old},{Traffic:New}]=await Promise.all(roots.map(p=>import(pathToFileURL(resolve(p,'src/traffic.js')))));
const place=(K,city)=>Object.assign(Object.create(K.prototype),{city,_dt:1/60});
const cumOf=p=>p.reduce((c,q,i)=>(c.push(i?c[i-1]+Math.hypot(q.x-p[i-1].x,q.z-p[i-1].z):0),c),[]);
const pts=[{x:0,y:0,z:0,edge:0,dirSign:1,h:0,grade:0},{x:0,y:2,z:10,edge:0,dirSign:1,h:0,grade:0},{x:0,y:2,z:10,edge:0,dirSign:1,h:0,grade:0},
  {x:8,y:4,z:18,node:1,edge:0,dirSign:1,h:1.4,grade:1},{x:18,y:4,z:20,edge:1,dirSign:1,h:1.4,grade:1},{x:30,y:3,z:20,edge:1,dirSign:1,h:1.4,grade:0},{x:0,y:0,z:0,edge:0,dirSign:1,h:0,grade:0}];
const city={edges:[{id:0,dir:{x:0,z:1}},{id:1,dir:{x:1,z:0}}]};
let n=0;const keys=['x','y','z','h','pitch','grade','height','roadEdge','roadNode','roadDir','pi','_yawOff','_rampDrivePitch','_roadSeam'];
for(const loop of [false,true])for(const inner of [false,true])for(const art of [false,true])for(const exact of [false,true]){
 const g={pts,cum:cumOf(pts),loop,rampSeamSegments:new Set([0,2,3])};if(loop)g.cum._period=g.cum.at(-1);g.length=g.cum.at(-1);
 const L={s:g.cum[2],sExit:g.cum[4],closing:false,edge:0,edgeOut:1,dirIn:1,dirOut:1};
 const il=[{x:-3.2,z:10,y:2},{x:0,z:16,y:3},{x:9,z:18,y:4},{x:18,z:16.8,y:4}],ic=cumOf(il);
 const jc=inner?{L,pts:il,cum:ic,len:ic.at(-1),frozen:true,offStart:-3.2,offEnd:-3.2}:null;
 for(const pi of [0,2,4,5])for(const offset of [-3.2,0,.25])for(const v of [0,4,14])for(const s of [-.01,0,1,10,10+1e-10,...g.cum,g.length-1e-6,g.length,g.length+4]){
  const b={geo:g,s,pi,h:0,y:0,x:0,z:0,grade:0,pitch:0,len:art?18:exact?6:12,artic:art?{}:null, _bodyHeight:exact?2.8:undefined,_rearArm:2.4,_frontArm:exact?1.2:undefined,_jc:jc,laneOffset:offset,laneStep:offset,_latV:.2,_yawOff:.05,v,_roadSeam:{s:1,x:.06,y:.03,z:.01,h:.005,pitch:.006,dist:10}};
  const a={...b},c={...b};place(Old,city)._placeBus(a);place(New,city)._placeBus(c);
  for(const k of keys)assert.deepStrictEqual(c[k],a[k],k+' at '+[loop,inner,art,exact,pi,offset,v,s]);n++;
 }
}
const [{yardObstacleAt:oldYard},{yardObstacleAt:newYard}]=await Promise.all(roots.map(p=>import(pathToFileURL(resolve(p,'src/bus_depot_access.js')))));
for(const kind of ['bus','ped','player','car'])for(const h of [undefined,0,1.7,3.5])for(const y of [0,.2,3.5,12])for(const py of [-1,0,.2,3.5,8])for(const pitch of [-.2,0,.2]){
 const bus={x:0,z:0,y,h:0,len:10.5,wid:2.55,height:h,kind:'bus',pitch},pose={...bus,y:py},o={x:.1,z:.2,y,h:.3,len:4.7,wid:2,speed:.4,kind,height:1.5};
 assert.equal(newYard(bus,pose,[o],.2),oldYard(bus,pose,[o],.2));n++;
}
console.log('PASS',n,'exact placement, inner/loop, ramp, articulation, yard clearance cases');
