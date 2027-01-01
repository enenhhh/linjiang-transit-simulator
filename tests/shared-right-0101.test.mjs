// Ordinary borrowing and atlas assertions against the full baked map; no toy roads.
import assert from 'node:assert/strict';import fs from 'node:fs';
import {buildCitySteps} from '../src/city.js';
import {getApproachLanes,canLaneTurn,maxUsableLane,preferredLane,sharedRightApproach,ROAD_ARROW_CELLS} from '../src/lane_rules.js';
import {Traffic} from '../src/traffic.js';
import {SignalSystem} from '../src/signals.js';
import {planRoad,stepText} from '../src/road_nav.js';
import {arrowAtlas} from '../src/city_tex.js';
import {tuneCarDriver} from '../src/road_driver.js';
const html=fs.readFileSync(new URL('../dist_single/index.html',import.meta.url),'utf8'),i=html.indexOf('{"seed":20261029,"routes":'),g=buildCitySteps(20261029,false,{plan:JSON.parse(html.slice(i,html.indexOf("')",i)))});let result;do{result=g.next()}while(!result.done);const c=result.value,T=new Traffic(null,c,new SignalSystem(c,7331),{maxBuses:0,maxCars:0,passengerRate:0});T.busLanePeak=true;
for(const [id,dir] of [[13334,1],[10366,1]]){
 const e=c.edges[id],A=getApproachLanes(c,e,dir),sh=A.sharedRight,U=c.usableLength(e),r=A.exits.find(x=>x.turn==='right'),st=A.exits.find(x=>x.turn==='straight');
 assert(sh && sh.start-sh.guide===50);
 assert.equal(sh.lane,e.lanes-1);assert.equal(maxUsableLane(e,dir,{busLanePeak:true}),sh.lane-1);
 assert(canLaneTurn(A,sh.lane,'right',{busLanePeak:true}));
 assert(canLaneTurn(A,sh.lane-1,'right',{busLanePeak:true}),'legal controlled fallback');
 assert(!canLaneTurn(A,sh.lane,'straight',{busLanePeak:true}));
 assert(canLaneTurn(A,sh.lane,'straight',{busLanePeak:true,busOK:true}));
 const a={e,dir,lane:sh.lane-1,lanePos:sh.lane-1,s:U-125,v:8,len:4.65,decision:{edge:r.edge,dir:r.dirSign,tt:'right',borrowOuter:true}};
 assert.equal(T.maxLane(e,a),sh.lane-1,'no borrowing on the whole road');
 a.s=U-85;assert.equal(T.maxLane(e,a),sh.lane,'planning window');
 a.decision.borrowOuter=false;assert.equal(T.maxLane(e,a),sh.lane-1,'if outer lane blocked, use legal fallback');
 a.lane=sh.lane;a.lanePos=sh.lane;a.decision={edge:st.edge,dir:st.dirSign,tt:'straight'};
 assert(!T._laneOK(a,'straight'));a._busLaneDrain=e;assert(T._laneOK(a,'straight'),'car on lane before peak may leave without forcing across a stripe');
 const p=c.laneCenter(e,dir,sh.lane-0.5,U-40),ln=c.nearestLane(p.x,p.z,p.y,e.id);
 assert(!ln.crossedSolid&&ln.edge===e.id);
 const z=c.laneCenter(e,dir,sh.lane-0.5,U-15);assert(c.nearestLane(z.x,z.z,z.y,e.id).crossedSolid);
 const route=planRoad(c,c.laneCenter(e,dir,sh.lane-1,10),c.laneCenter(r.edge,r.dirSign,0,Math.min(c.usableLength(r.edge)*.7,25)),{mode:'drive',directed:[{edge:e.id,dirSign:dir,s0:10,s1:U},{edge:r.edge.id,dirSign:r.dirSign,s0:0,s1:Math.min(c.usableLength(r.edge)*.7,25)}]});
 assert(route.steps.some(q=>q.node===A.nodeId && q.borrowRight&&stepText(q).includes('借道')));
}
assert(!sharedRightApproach(c,c.edges[43],1),'short segment is not a borrow zone');
assert(!sharedRightApproach(c,c.edges[13366],-1),'BRT must retain isolation');
T.busLanePeak=false;
const incoming=c.edges[2390],ap=getApproachLanes(c,incoming,incoming.b===1346?1:-1),ex=ap.exits.find(x=>x.edgeId===13393);
assert(ex&&ex.dirSign===-1,'known asymmetric BRT turn');
assert.equal(T._outLane({e:incoming,dir:ap.dirSign,lane:incoming.lanes-1,bike:false},{node:1346,edge:ex.edge,dir:ex.dirSign,tt:ex.turn}),maxUsableLane(ex.edge,ex.dirSign,{busLanePeak:false}));
// Actual peak transition is applied once, using the current road identity;
// a vehicle legally present before the peak is allowed to clear that road.
{
 const e=c.edges[13334],dir=1,z=getApproachLanes(c,e,dir),st=z.exits.find(o=>o.turn==='straight'),U=c.usableLength(e);
 const a={id:90001,e,dir,lane:e.lanes-1,lanePos:e.lanes-1,len:4.65,wid:1.82,v:3,acc:0,vf:1,type:'car',kind:'sedan',s:U-16,mode:'lane',latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:0,roll:0,route:[{edge:st.edgeId,dirSign:st.dirSign}],P:{v0:1,T:1.6,s0:2,a:1.6,b:2,p:.3,th:.3,cool:10,honk:3.5,yellow:'smart',jUp:2,jDn:2.5}};
 T._drivers.take(a,'auto',{pace:5,lane:5,horn:5});tuneCarDriver(a);T._decide(a);T._place(a);T.cars.push(a);
 T.busLanePeak=false;
 T.update(1/60,{weather:'clear',timeOfDay:8,player:{x:a.x,z:a.z,y:0,h:0,speed:0,ped:true,noHash:true,len:.4,wid:.4}});
 assert.equal(a._busLaneDrain,e,'peak transition allows existing car to drain one edge');
 assert(T._laneOK(a,'straight'));assert.equal(T.maxLane(e,a),e.lanes-2,'no fresh general entry into peak bus lane');
}
// Call the real Canvas draw commands: each tile local geometry must remain
// wholly within the UV's own cell, including arrow tips and compound branches.
let cell=-1,offset=0,stack=[],verts=[];
const point=(x,y)=>{assert(x>=2&&x<=126&&y>=0&&y<=256,'arrow spills tile');verts.push([cell,x+offset,y]);};
globalThis.document={createElement:()=>({getContext:()=>({clearRect(){},save(){stack.push(offset)},translate(x){offset=x;cell=x/128},restore(){offset=stack.pop()},fillRect(x,y,w,h){point(x,y);point(x+w,y+h)},beginPath(){},moveTo:point,lineTo:point,closePath(){},fill(){}})})};
const t=arrowAtlas();assert.equal(t.image.width,ROAD_ARROW_CELLS*128);assert.equal(new Set(verts.map(x=>x[0])).size,8);
console.log('ordinary sharing/matching route hint/phase drain/directional BRT/short link/all 8 arrow cells OK');
