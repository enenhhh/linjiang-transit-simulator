import fs from 'node:fs';
import assert from 'node:assert/strict';
import {buildCitySteps} from '../src/city.js';
import {SignalSystem} from '../src/signals.js';
import {Traffic as Patched} from '../src/traffic.js';
import {TramNetwork} from '../src/tram/network.js';
import {limits,installCorridor,stops,createTrain} from '../src/tram/ops.js';
import {getApproachLanes} from '../src/lane_rules.js';
import {restriction} from '../src/tram/priority.js';
import {directionDisplay} from '../src/signal_lamp_layout.js';
const html=fs.readFileSync((process.env.PLAN||new URL('../dist_single/index.html',import.meta.url)),'utf8'),at=html.indexOf('{"seed":20261029,"routes":'),plan=JSON.parse(html.slice(at,html.indexOf("')",at))),it=buildCitySteps(20261029,false,{plan});let q;while(!(q=it.next()).done);
const city=q.value;installCorridor(city);
const c=Object.assign(Object.create(city),{busDepots:[],depots:[]});
for(const node of [1299,1242]){
 const gate=limits.find(g=>g.node===node);
 const sg=new SignalSystem(c,7331), info=sg.nodes.get(node), T=new Patched(null,c,sg,{maxCars:0,maxBuses:0,maxPeds:0,maxBikes:0,passengerRate:0,driverSeed:7331});
 if(!gate||!info){console.log('No gate or info',node);continue;}
 const N=new TramNetwork(T);N.view.update=()=>{};N.seeded=true;N.seconds=8*3600;sg.time=(8-info.offset+info.cycle)%info.cycle;sg.setTimeScale(1);
 const s=gate.s-200,i=stops.findIndex(v=>v.s>s+.001),t=createTrain(i,1,true,1);
 Object.assign(t,{s,v:11,a:0,i,door:0,phase:'run',stopped:-1,cross:false});N.live.push(t);
 const seen=new Set();
 const pt={...c.nodes[node],ped:true,noHash:true};
 for(let k=0;k<110*60;k++){
  T.extraObstacles.length=0;sg.update(1/60);N.tick(1/60,pt,8);
  const lock=sg.tramLocks?.get(node),phase=sg.tramControl?.get(node);
  if(!phase)continue;
  for(const eid of c.nodes[node].edges){
    const e=c.edges[eid],dir=e.b===node?1:-1,ap=getApproachLanes(c,e,dir),turn=ap.exits.find(x=>x.turn==='right'),lane=ap.lanes.filter(x=>x.turns.includes('right')).at(-1)?.laneIdx;
    if(!turn||lane===undefined)continue;
    const raw=sg.rawState(node,eid,'right'),held=!!restriction(lock,eid,'right');
    if(raw.color!=='red'||raw.arrow)continue;
    const permissive=raw.allowRedRight!==false&&!raw.tram;
    const tag=[!!lock,held,permissive].join('/');
    if(seen.has(tag))continue;
    const a={type:'car',id:9003,mode:'lane',kind:'sedan',latExtra:0,len:4.8,wid:1.9,v:.2,e,dir,lane,lanePos:lane,s:c.usableLength(e)-3-2.4-.3,P:{b:2,yellow:'smart'},decision:{node,edge:turn.edge,dir:turn.dirSign,tt:'right'}};
    T._place(a); T.cars=[a];T._rebuildHash(null);
    const clear=T._rightRedClear(a,node);
    const after=Patched.prototype._junctionStop.call(T,a,3,{});
    const display=directionDisplay(sg,{node,edge:eid,turn:'right',bank:'rail-signal'});
    // Real hash, actual crosswalk occupancy, unchanged braking.
    const key=node+':'+turn.edge.id;T.cwOcc.set(key,1);
    const occupied=Patched.prototype._junctionStop.call(T,a,3,{});
    T.cwOcc.delete(key); T.cars=[];T._rebuildHash(null);
    if(!clear)continue;
    seen.add(tag);
    console.log(JSON.stringify({node,eid,out:turn.edge.id,k,t:t.s-gate.s,phase:phase.group,phaseOwned:!!phase,physLock:!!lock,held,permissive,raw,display,after:String(after),occupied:String(occupied)}));
    if(permissive&&!lock){assert.equal(after,Infinity);assert.equal(occupied,3);assert.equal(display.permissive,true);}
    else {assert.equal(after,3);assert.equal(occupied,3);}
  }
 }
 assert(seen.has('false/false/true'),'queue legal red-right case missing '+node);
 assert([...seen].some(x=>x.startsWith('true/')),'active lock case missing '+node);
}
