// A straight immediately follows a left turn, with a far-side stop two lanes
// over. Real approach, independent signal and gap decisions, no substitutes.
import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {Traffic} from '../src/traffic.js';
import {SignalSystem} from '../src/signals.js';
const c=buildCity(20261029),line=c.lines.find(l=>l.name==='B1');
const net=Object.assign(Object.create(c),{busDepots:[],depots:[]});
const report=[];
function clearance(a,b){
  const x=b.x-a.x,z=b.z-a.z,s=Math.abs(Math.sin(b.h-a.h)),k=Math.abs(Math.cos(b.h-a.h));
  return Math.max(Math.abs(x*Math.sin(a.h)+z*Math.cos(a.h))-(a.len+k*b.len+s*b.wid)/2,
                  Math.abs(-x*Math.cos(a.h)+z*Math.sin(a.h))-(a.wid+k*b.wid+s*b.len)/2);
}
for(const dt of [.05,.1,.2])for(const block of ['open','front','side']){
  const sg=new SignalSystem(c,7331);
  const t=new Traffic(null,net,sg,{driverSeed:7331,maxBuses:0,maxPeds:0,maxCars:0,maxBikes:0,passengerRate:0});
  const b=t._addBus(line,true,0,0,'b18','normal',{pace:5,lane:5,horn:5});
  const g=b.geo,i=g.lines.findIndex(l=>l.node===1017),via=g.lines[i],stop=g.stopAt.findIndex(s=>s.stopId===203);
  const e=c.edges[via.edgeOut],lw=e.laneWidth,off=-(e.lanes-1)*lw;
  assert.equal(g.lines[i-1].tt,'left');assert.equal(via.tt,'straight');
  assert.equal(lw,3.5);assert.equal(e.lanes,3);assert.equal(b.len,18);
  assert(g.stopAt[stop].s-via.sExit>34 && g.stopAt[stop].s-via.sExit<35);
  Object.assign(b,{s:via.sExit+2,pi:0,stopIdx:stop,skipChance:0,ride:true,v:1.2,laneOffset:off,laneTarget:off,laneStep:off});
  t._placeBus(b);
  if(block!=='open'){
    const p=c.laneCenter(e,via.dirOut,block==='front'?0:1,block==='front'?18:11);
    t.extraObstacles.push({...p,len:4.75,wid:1.92,speed:0});
  }
  let min=Infinity,wait=0,firstMove=null,arrive=null,cleared=null,maxLateralAtRest=0,earlyShift=0;
  for(let k=0;k<120/dt;k++){
    const now=k*dt;
    if(k===Math.round(30/dt))t.extraObstacles.length=0;
    const before=b.laneOffset,v0=b.v,s0=b.s;
    t._dt=dt;t.time+=dt;sg.update(dt);t._rebuildHash(null);
    t._updateBus(b,dt,{timeOfDay:8,weather:'clear',grip:1});
    if(v0===0)maxLateralAtRest=Math.max(maxLateralAtRest,Math.abs(b.laneOffset-before));
    if(s0-b.len*.5<via.sExit)earlyShift=Math.max(earlyShift,Math.abs(b.laneOffset-off));
    if(b.s-b.len*.5>=via.sExit)cleared??=now+dt;
    if(Math.abs(b.laneOffset-off)>.01)firstMove??=now+dt;
    for(const a of t.extraObstacles){
      min=Math.min(min,Math.max(clearance(b,a),clearance(a,b)));
      if(b.v<.1)wait+=dt;
    }
    if(b.state==='dwell'&&b.doorT>=.9999){arrive=now+dt;break}
  }
  const r={dt,block,cleared,firstMove,wait,min,arrive,maxLateralAtRest,earlyShift,berth:b._berth,v:b.v,stop:b.curStop,s:b.s};
  console.log(JSON.stringify(r));report.push(r);
}
for(const r of report){
  const q=JSON.stringify(r);
  assert(r.arrive&&r.stop===203&&r.berth.valid&&r.v===0,q);
  assert(r.cleared&&r.firstMove>=r.cleared&&r.earlyShift<1e-7&&r.maxLateralAtRest<1e-7,q);
  if(r.block!=='open')assert(r.firstMove>=30&&r.min>.5&&r.wait>5,q);
}
