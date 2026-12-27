// OFFLINE_FILE=dist_single/index.html RESULTS_DIR=dist/live node tests/concourse-fare.mjs
// Enter from normal Explore mode. Park beside a real lane and cycle its fare gates.
import {open} from './batch1/browse.mjs';
import assert from 'node:assert/strict';
process.env.OFFLINE_FILE ||= 'dist_single/index.html';
process.env.RESULTS_DIR ||= 'dist/live';
const {record,evaluate,close,log}=await open('concourse-fare',{width:844,height:390,touch:true,settings:{timeMode:'fixed',timeOfDay:10,quality:'medium',resolution:1,viewScale:.75,shadowQuality:'off',reflections:'static'}});
try{
 const result=await evaluate(async()=>{
   const B=__bussim;B.ui.closeMenu();await B.startExplore(null,{stopId:14});
   const g=B.explore,m=g.metroHook,v=g.metroView,p=g.player;
   if(!g.enterMetroStation(19,0))throw Error('enter');
   const gates=m.sw.gates.filter(k=>k.kind==='line'&&k.lineId===2);
   const at=(gate,d)=>{
     const [x,z]=gate.F.P(gate.u+gate.paidDir*d,gate.v);
     Object.assign(p,{x,z,y:gate.y,v:0,h:Math.atan2(gate.F.fx*gate.paidDir,gate.F.fz*gate.paidDir)});
     m.cur=m.sw.stand(p.x,p.z,p.y,null)?.cell;
     if(!m.cur)throw Error('gate stand');
     g.xcam.yaw=p.h;
   };
   at(gates[0],-1.23);v.prime(new B.THREE.Vector3(p.x,p.y+1.66,p.z));
   for(let i=0;i<5;i++)g.update(.045);
   if(!v.concourse||v.walker!==m.sw||g._metroDbg)throw Error('normal Explore station update');
   const b=v.concourse,gate=b.plan.gates[0].gate,rec=b.station;
   at(gate,-1.1);g.update(.045);
   g.renderer.render(g.scene,g.camera);
   const people=b.visibleCount,initial=m.balance;
   let visual=0;
   for(let i=0;i<200;i++){
     b.advance(.05,p.x-b.plan.x,p.z-b.plan.z,0,rec);v._updateGates(rec,.05,false);m._gateTick(.05);
     if(rec.gates[gate.idx].flowOpen)visual++;
     if(!gate.flap.on||m.balance!==initial||m.ticket)throw Error('NPC affected fare');
   }
   if(!m.tapGate())throw Error('tap');m._gateTick(5.1);
   if(!gate.flap.on||m.ticket||m.balance!==initial)throw Error('no-cross timeout');
   if(!m.tapGate())throw Error('tap in');
   at(gate,.84);m._gateTick(.05);
   if(!gate.flap.on||m.ticket?.sid!==19)throw Error('ticket');
   if(!m.tapGate())throw Error('tap out');
   at(gate,-.84);m._gateTick(.05);
   if(!gate.flap.on||m.ticket||m.trips.length!==1||Math.abs(m.balance-(initial-m.trips[0].yuan))>.001)throw Error('double charge');
   return {mode:g.mode,station:m.S.name,people,visual,initial,after:m.balance,trips:m.trips};
 });
 record('gate',result);
 assert(result.people>0&&result.visual>0);
 assert.deepEqual(log.external,[]);assert.deepEqual(log.pageErrors,[]);
} finally {await close()}
