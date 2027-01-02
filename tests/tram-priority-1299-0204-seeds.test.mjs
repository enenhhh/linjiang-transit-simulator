// Actual formal city geometry, real 60Hz TramNetwork / advance, full actual
// request/claim/expiry/cleanup, identical scripted T1 train arrivals. No
// road demand is injected here; this isolates intersection permission and
// physically braking trains; not a whole-city passenger or throughput test.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildCitySteps} from '../src/city.js';
import {SignalSystem} from '../src/signals.js';
import {installCorridor,createTrain,stops,limits} from '../src/tram/ops.js';
import {TramNetwork} from '../src/tram/network.js';
import {restriction} from '../src/tram/priority.js';
import {directionDisplay,countdownDisplay} from '../src/signal_lamp_layout.js';
const base=process.argv[2];
if(!base)throw Error('usage: node tests/tram-priority-1299-20270102.test.mjs /path/to/exact/0202');
const oldSignals=(await import(pathToFileURL(path.join(base,'src/signals.js')))).SignalSystem;
const OldNetwork=(await import(pathToFileURL(path.join(base,'src/tram/network.js')))).TramNetwork;
const oldR=(await import(pathToFileURL(path.join(base,'src/tram/priority.js')))).restriction;
const html=fs.readFileSync(new URL('../dist_single/index.html',import.meta.url),'utf8'),at=html.indexOf('{"seed":20261029,"routes":');
const plan=JSON.parse(html.slice(at,html.indexOf("')",at))),it=buildCitySteps(20261029,false,{plan});let q;while(!(q=it.next()).done);
const city=q.value;installCorridor(city);
const gate=limits.find(g=>g.node===1299),node=city.nodes[1299],edge=11242,pt={x:node.x,z:node.z,y:0,noHash:true};
const dt=1/60,phases=[0,20,39,45,55,61,73,81],all=[];
function trace(C,N,R,phase,arrivals,scale=1) {
 const sg=new C(city,7331),traffic={signals:sg,city,extraObstacles:[],obstacles:[],cwOcc:new Map(),junctionOcc:new Map(),settings:{timeScale:4}};
 const net=new N(traffic);net.view.update=()=>{};net.seeded=true;net.seconds=8*3600;
 const info=sg.nodes.get(1299),trains=[];
 sg.time=(phase-info.offset+info.cycle)%info.cycle;sg.setTimeScale(scale);
 function insert(dir,approach=200){
  const s=gate.s-dir*approach,i=dir===1?stops.findIndex(v=>v.s>s+.001):stops.findLastIndex(v=>v.s<s-.001);
  const t=createTrain(i,dir,true,trains.length+1);
  Object.assign(t,{s,v:dir===1?11:7,a:0,i,door:0,phase:'run',stopped:-1,cross:false});
  net.live.push(t);trains.push(t);
 }
 const changes=[],otherChanges=[],passes=[],redSegments=[],waiting=[],actualInsert=[];
 // Requests still arrive at the original times. Never teleport an 11m/s train
 // within the 38m protected following envelope of a stationary train.
 // Delay the spawn, not the physics or the safety guard; count every request.
 function canInsert(a){
   const d=a.dir,x=gate.s-d*(a.approach??200),v=d===1?11:7;
   const need=38+v*v/(2*1.5)+1;
   return !trains.some(t=>!t.finished&&t.dir===d&&Math.abs(t.s-x)<need);
 }
 let prev='',pOther='',lock=0,stuck1=0,unknown=0,legitGreen=0,red=0,redMax=0,redToYellow=0,green=0,greenMax=0;
 let lockedUnsafe=0,compatibleGreen=0,blockedOther=0,tramWait=0,roadRecover=0,phaseHeld=0,worst=0,prior=null,noRoad=0,maxHold=0,notPassed=0;
 const startOffset=info.offset;
 const tMax=arrivals.length>1?180:110;
 for(let k=0;k<tMax*60;k++){
  for(const a of arrivals)if(k===a.at*60)waiting.push(a);
  for(let i=0;i<waiting.length;i++)if(canInsert(waiting[i])){
    const a=waiting.splice(i--,1)[0];actualInsert.push({request:a.at,spawn:k/60});insert(a.dir,a.approach);
  }
  traffic.extraObstacles.length=0;sg.update(dt);net.tick(dt,pt,8);
  const raw=sg.rawState(1299,edge,'straight'),base=sg._groupState(info,'B'),lockObj=net.locks.get(1299),act=R(lockObj,edge,'straight'),hud=sg.getState(1299,edge,'straight');
  const tag=[raw.color,!!raw.tram,base.color,hud.uncertain?'unknown':hud.remain===1?'1':'known',act?.dir??0,!!sg._railRoad?.get(1299)?.paused].join('/');
  if(tag!==prev){changes.push({t:+(k/60).toFixed(2),color:raw.color,tram:!!raw.tram,remain:hud.remain,unknown:!!hud.uncertain,waiting:!!hud.tramWaiting,base:base.color,baseRemain:+base.remain.toFixed(2),claimAge:act?+act.age.toFixed(2):null,claimDir:act?.dir,progress:act?+act.progress.toFixed(1):null,claims:lockObj?.claims.size||0,hold:sg._railRoad?.get(1299)?.held??0});prev=tag;}
  if(act){lock++;if(raw.color==='green')lockedUnsafe++;if(raw.color==='red'){if(hud.uncertain&&hud.tramWaiting){unknown++;assert.equal(hud.remain,null);if(raw.countdownKnown===false)assert(raw.remain>0);else assert.equal(raw.remain,Infinity);}if(hud.remain===1&&!hud.uncertain)stuck1++;assert.equal(countdownDisplay(sg,{node:1299,edge,countdownTurn:'straight',countdownEnabled:true,directional:true},raw).remain,null);}}
  if(raw.color==='red'){red++;redMax=Math.max(redMax,red);}else{
   if(red){redSegments.push({start:(k-red)/60,end:k/60,duration:red/60,exit:raw.color});red=0;}
   if(raw.color==='yellow'&&prior==='red')redToYellow++;
  }
  if(raw.color==='green'){green++;legitGreen++;greenMax=Math.max(greenMax,green);}else green=0;
  if(sg._railRoad?.get(1299)?.recoverUntil>sg._railClock)roadRecover++;
  if(sg._railRoad?.get(1299)?.paused){phaseHeld++;maxHold=Math.max(maxHold,sg._railRoad.get(1299).held);}
  for(const oe of node.edges)for(const turn of ['straight','left','right','uturn']){
   const rr=R(lockObj,oe,turn),st=sg.rawState(1299,oe,turn);
   if(rr&&st.color==='green')lockedUnsafe++;
   if(!rr&&oe!==edge&&st.color==='green'&&lockObj){
    compatibleGreen++;
    const expected=sg.tramControl?.get(1299)?.vehicle(oe,turn)??sg._groupState(info,info.groups.get(oe));
    assert.equal(expected.color,'green');
   }
  }
  const otherTag=node.edges.map(e=>['straight','left','right','uturn'].map(t=>sg.rawState(1299,e,t).color[0]).join('')).join('/');
  if(otherTag!==pOther){otherChanges.push({t:k/60,states:otherTag});pOther=otherTag;}
  for(const t of trains){
   if(t.permit==='道路恢复放行')tramWait++;
   const p=(t.s-gate.s)*t.dir;
   if(p>23.5&&!passes.some(a=>a.id===t.id))passes.push({id:t.id,dir:t.dir,t:k/60,guards:t.guards||0});
   if(t.guards>worst)worst=t.guards;
  }
  prior=raw.color;
 }
 if(red)redSegments.push({start:tMax-red/60,end:tMax,duration:red/60,exit:null});
 return {phase,scale,arrivals,actualInsert,pending:waiting.length,hold:lock/60,stuckOne:stuck1/60,unknownRed:unknown/60,redMax:redMax/60,redSegments,redToYellow,green:legitGreen/60,greenMax:greenMax/60,lockedUnsafe,nonInterferingGreenMovementSeconds:compatibleGreen/60,tramRecoveryWait:tramWait/60,roadRecoverySeconds:roadRecover/60,phaseHeld:phaseHeld/60,maxHold,guards:worst,passed:passes,changes,otherChanges,startOffset,finalOffset:info.offset,originalTiming:[info.gA,info.gB,info.Y,info.R,info.cycle]};
}
const cases=phases.map(phase=>({phase,arrivals:[{at:0,dir:1,approach:200}]}));
cases.push(...[55,61,73].map(phase=>({phase,arrivals:[{at:0,dir:1,approach:200},{at:18,dir:1,approach:200},{at:34,dir:1,approach:200}]})));
cases.push({phase:61,arrivals:[{at:0,dir:1,approach:200},{at:25,dir:-1,approach:98}]},{phase:55,arrivals:[{at:0,dir:1,approach:200},{at:18,dir:1,approach:200}],scale:3});
for(const c of cases){
 const old=trace(oldSignals,OldNetwork,oldR,c.phase,c.arrivals,c.scale??1),fresh=trace(SignalSystem,TramNetwork,restriction,c.phase,c.arrivals,c.scale??1);
 assert.equal(fresh.stuckOne,0);assert.equal(fresh.redToYellow,0);assert.equal(fresh.lockedUnsafe,0);assert.equal(fresh.guards,0);
 assert.deepEqual(fresh.originalTiming,old.originalTiming);
 assert.equal(fresh.pending,0);
 assert.equal(fresh.passed.length,c.arrivals.length,'every requested train cleared');
 assert.equal(fresh.passed.length,old.passed.length,'all old crossings must still clear');
 all.push({old,fresh});
 console.log(JSON.stringify({case:c,old:{...old,changes:undefined,otherChanges:undefined,redSegments:undefined},fresh:{...fresh,changes:undefined,otherChanges:undefined,redSegments:undefined}}));
}
console.log('DETAIL '+JSON.stringify(all));
