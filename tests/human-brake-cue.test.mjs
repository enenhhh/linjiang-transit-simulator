import assert from 'node:assert/strict';
import {followCommand,takeUp,endCommand} from '../src/human_longitudinal.js';
import {DriverDeck} from '../src/road_driver.js';
const deck=new DriverDeck(7331),make=()=>{const a={id:'test-5',v:10,h:0,acc:0,kind:'sedan',type:'car',mode:'lane',e:{id:21},P:{v0:1,a:1.6,b:2,s0:2,T:1.7,jUp:2,jDn:2.8},_humanInspect:true};deck.take(a,'normal',{pace:5,lane:2,horn:7});return a;};
const a=make(),ref={id:'front',acc:0},lead={obj:{h:0,ref},v:10,gap:21};
// Match Traffic._rebuildHash: the sensor reads the frame snapshot, not mutable ref.acc.
const step=(n,t)=>{
 lead.obj.acc=lead.obj.ref.acc;
 return followCommand(a,n,lead,15,.05,t);
};
assert.equal(step(.25,0),.25);
ref.acc=-3.2;
const seen=step(.25,.05);
assert(seen<.25);assert.equal(a._humanDrive.followReason,'leader-braking');
assert.equal(a._humanDrive.ttc,null); // equal observed speeds: no TTC alarm
assert(a._humanDrive.preview<lead.v);
const critical=step(-7,.1);assert(critical<=-7); // perceptual layer cannot relax real braking
lead.obj={h:0,ref:{id:'new',acc:0}};
assert.equal(step(.25,.15),.25);assert.equal(a._humanDrive.leadA,0);
lead.obj.h=Math.PI;lead.obj.ref.acc=-5;assert.equal(step(.25,.2),.25);
lead.obj.h=0;lead.obj.ref={id:'not-continuing',e:{id:32},type:'car',mode:'lane',acc:-4};
assert.equal(step(.25,.22),.25); // separate surveyed edge: IDM stays active, predictive cue doesn't
lead.obj.ref.e.id=21;lead.obj.ref.mode='turn';assert.equal(step(.25,.24),.25);
const r={v:0,acc:-5.4,driver:a.driver};assert(takeUp(r,.05,1,2,2.8)>0);
r.v=2;assert(takeUp(r,.05,1,2,2.8)<-5);
// The local signal guard may suppress only the extra forecast. It must
// retain existing lead-spacing, hard emergency braking and later reacquire.
const gated=make(),gref={id:'same-lane',acc:-3.2},gLead={obj:{h:0,ref:gref,acc:gref.acc},v:10,gap:21};
assert.equal(followCommand(gated,.25,gLead,15,.05,0,true),.25);
assert.equal(gated._humanDrive.followReason,'spacing');
assert.equal(followCommand(gated,-7,gLead,15,.05,.05,true),-7);
assert(followCommand(gated,.25,gLead,15,.05,.1,false)<.25);
assert.equal(gated._humanDrive.followReason,'leader-braking');
const unknown=make(),q={obj:{h:0,ref:{id:'speed-only'}},v:10,gap:19};
followCommand(unknown,.25,q,15,.05,0);
q.v=9.85;assert(followCommand(unknown,.25,q,15,.05,.05)<.25);
assert(unknown._humanDrive.leadA<-.6);
endCommand(unknown,-.15,unknown.v,.05);assert.equal(unknown._humanDrive.actualA,0);
unknown._humanInspect=false;followCommand(unknown,.3,{v:0,gap:Infinity,obj:null},15,.05,.1);
assert.equal(unknown._humanDrive.t,.05); // disabled Inspector does not allocate or retain frame histories
console.log('PASS same-speed visible brake cue, speed-only fallback, switched and oncoming leader reset, safety priority, zero-speed brake release and opt-in snapshot.');
