// Tiny deterministic fixture; no procedural city generation. node src/explore/road_vehicle_check.mjs
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Traffic } from '../traffic.js';
import { BusPhysics, obbOverlap } from '../physics.js';
import { CameraRig, CAM_MODES } from '../camera.js';
import { ExploreCamera } from './camera.js';
import { WorldQuery } from './world_query.js';
import { Game } from '../game.js';
import { edgeSample, followRoad, roadBarriers, vehiclePoint } from '../road_vehicle.js';
const nodes = [{id:0,x:0,z:0,y:0,edges:[0]}, {id:1,x:0,z:100,y:10,edges:[0,1]}, {id:2,x:0,z:200,y:10,edges:[1,2]}, {id:3,x:0,z:300,y:0,edges:[2]}];
const edges = [[0,1,1],[1,2,1],[3,2,-1]].map(([a,b,oneway],id) => ({id,a,b,oneway,length:100,dir:{x:0,z:a<b?1:-1},lanes:1,laneWidth:3.5,median:0,bikeW:0,cls:'expressway',closed:true,ramp:id!==1,gradeSep:true,speedLimit:60}));
const city = {nodes,edges,lines:[],stops:[],buildingLots:[{x:20,z:150,w:10,d:10,h:3}],nodeRadius:()=>3,usableLength:()=>94,edgeHalfWidth:()=>1.75,edgesNear:()=>edges,canTraverse:(e,d)=>e.oneway===d,canTurn:(n,a,b)=>a.id!==b.id,findPath:()=>null,turnType:()=> 'straight'};
city.laneCenter = (e,d,l,s) => {const p=edgeSample(city,e,d>0?(s+3)/100:1-(s+3)/100);return {...p,pitch:p.pitch*d};};
city.turnCurve = (node,e,d,l,out,od,ol) => [city.laneCenter(e,d,l,94),city.laneCenter(out,od,ol,0)];
const tr = new Traffic(null,city,null,{maxBuses:0});
const a = {id:1,e:edges[0],dir:1,lane:0,lanePos:0,s:0,mode:'lane',route:[],latExtra:0,v:2,len:4.7,wid:1.8,P:{v0:1,T:1.7,s0:2,a:1.6,b:2,p:.3,th:.3,cool:10,honk:4},vf:1,lc:null,lcCd:1e6,waitT:0,honkCd:0,panic:0,flash:0,cutT:0};
tr._place(a);
let peak=0, off=false;
for(let k=0;k<2400;k++) {
  if(a.mode==='lane') tr._updateLaneAgent(a,.05,{}); else tr._updateTurnAgent(a,.05,{});
  tr._place(a); assert(Number.isFinite(a.y)); peak=Math.max(peak,a.y);
  if(a.e.id===2) {off=true;assert.equal(a.dir,-1);assert(a.pitch<=0);if(a.mode==='lane'&&a.s>85) break;}
}
assert(peak>9.99&&off&&a.y<1.3,JSON.stringify({peak,off,s:a.s,y:a.y}));
// A cached forbidden turn must be invalidated, not blindly followed.
const savedTurn = city.canTurn, savedPath = city.findPath;
city.canTurn=(node,inEdge,outEdge)=>inEdge.id!==outEdge.id && outEdge.id===1;
city.findPath=()=>[{edge:0,dirSign:-1}];
for(let i=0;i<30;i++) assert.deepEqual(tr._nextLeg({...a,e:edges[0],dir:1,route:[{edge:0,dirSign:-1}]}),{edge:1,dirSign:1});
city.canTurn=savedTurn;city.findPath=savedPath;
tr.hash.clear();tr.hash.add({x:0,y:0,z:10,h:0,len:5,wid:2,speed:0,kind:'car'});
assert.equal(tr.probe({y:10},0,0,0,50,2,5).gap,Infinity);
assert(Number.isFinite(tr.probe({y:0},0,0,0,50,2,5).gap));
assert.equal(obbOverlap({x:0,y:10,z:0,h:0,len:12,wid:2.5,height:3.2},{x:0,y:0,z:0,h:0,len:5,wid:2,height:1.6}),null);
const up=new BusPhysics(), flat=new BusPhysics();
for(let i=0;i<30;i++){up.step(.05,{throttle:1},{pitch:.1});flat.step(.05,{throttle:1},{pitch:0});} assert(up.speed<flat.speed);
city.nearestLane=(x,z,y,hint)=>{const e=edges[typeof hint==='object'?hint.edge:hint??0],p=edgeSample(city,e,Math.max(0,Math.min(1,z/100)));return {edge:e.id,dirSign:1,onRoad:true,y:p.y,pitch:p.pitch,grade:1};};
const b=new BusPhysics();b.edgeHint=0;for(let i=0;i<=96;i++){b.z=i;followRoad(city,b);assert(Math.abs(b.y-i/10)<1e-8);}b.y=0;b.edgeHint=1;followRoad(city,b);assert.equal(b.y,0);
// A bridge driver leaving the deck is held at the last valid pose, not sucked down.
b.reset(0,150,0,10);b.edgeHint=1;followRoad(city,b);
const laneFn=city.nearestLane;city.nearestLane=()=>({edge:0,dirSign:1,onRoad:true,y:0,pitch:0});b.x=30;assert.equal(!!b.railHit,false);followRoad(city,b);assert.equal(b.y,10);assert.equal(b.x,0);assert.equal(b.railHit,true);city.nearestLane=laneFn;   // 桥面上没有护栏标记；冲出桥面被挡回时打上 railHit（S26）
const q=new WorldQuery(city);
assert.equal(q.surface(0,150,0).kind,'ground');assert.equal(q.surface(0,150,10,1).y,10);
assert.equal(q.surface(20,150,10).kind,'void');assert(q.moveCircle(0,150,20,150,.4,10,1).blocked);
assert.equal(q.pushOutLots(20,150,.4,10).hit,false);assert.equal(q.pushOutLots(20,150,.4,0).hit,true);
assert(roadBarriers(city,0,150,20,10).length);assert.equal(roadBarriers(city,0,150,20,0).length,0);
city.water={dist:()=>-1};assert.equal(q.inWater(0,150,.6,10,1),false);assert.equal(q.inWater(0,150,.6,0),true);
const mesh=new THREE.Group();mesh.userData={driverEye:new THREE.Vector3(0,2,3),length:12,height:3.2};
for(const mode of CAM_MODES){const ys=[];for(const y of [0,10]){mesh.position.y=y;const cam=new THREE.PerspectiveCamera(),rig=new CameraRig(cam);rig.mode=mode;rig.update(.1,{x:0,y,z:0,h:0,pitch:0,speed:0},mesh);ys.push(cam.position.y);}assert(Math.abs(ys[1]-ys[0]-10)<1e-8,mode);}
for(const method of ['mounted','chase']){const ys=[];for(const y of [0,10]){const cam=new THREE.PerspectiveCamera(),xc=new ExploreCamera(cam,{rayLots:()=>1,groundY:(x,z,y)=>y});xc[method](.1,{x:0,y,z:0,h:0,pitch:0},new THREE.Vector3(0,2,0));ys.push(cam.position.y);}assert(Math.abs(ys[1]-ys[0]-10)<1e-8,method);}
const mirror=new THREE.PerspectiveCamera(), fake={mesh:{userData:{mirror:{}}},rig:{inside:true},quality:'high',mirrorT:0,mirrorCam:mirror,mirrorRT:{},scene:{},phys:{x:0,y:10,z:0,h:0,pitch:0,length:12},renderer:{getRenderTarget:()=>null,setRenderTarget(){},render(){}}};
Game.prototype.updateMirror.call(fake,.1);assert.equal(mirror.position.y,13);
assert(vehiclePoint({x:0,y:10,z:0,h:0,pitch:.1},0,2,10).y>12);
tr.dispose();console.log(`PASS road vehicle fixture: full AI on→mainline→off(-1), peak ${peak.toFixed(2)}m final ${a.y.toFixed(2)}m; slope gravity; layered probe/OBB/surface/water/building/rails + guard-rail hit flag; six Game cameras, two Explore cameras and mirror.`);
