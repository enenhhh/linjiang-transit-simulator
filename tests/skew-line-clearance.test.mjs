// Physical stop-line commitment and rear clearance, independent of signal timing.
import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js'; import {Traffic} from '../src/traffic.js';
import {SignalSystem} from '../src/signals.js'; import {getApproachLanes,allowedLaneIndices} from '../src/lane_rules.js';
const c=buildCity(20261029),sig=new SignalSystem(c,7331),node=278;
assert.equal(sig.nodes.get(node).rePaired,true);
const t=Object.assign(Object.create(Traffic.prototype),{city:c,signals:sig,time:100,_approachCache:new Map(),busLanePeak:false});
function car(id,src,dst){
 const e=c.edges[src],out=c.edges[dst],dir=e.b===node?1:-1,od=out.a===node?1:-1;
 const ap=getApproachLanes(c,e,dir),tt=ap.exits.find(x=>x.edgeId===dst).turn;
 const lane=allowedLaneIndices(ap,tt,{busLanePeak:false})[0];
 return {id,e,dir,lane,lanePos:lane,len:4.65,wid:1.88,type:'car',v:0,mode:'lane',s:c.usableLength(e)-2.7,decision:{node,edge:out,dir:od,tt}};
}
const a=car(1,147,12916),b=car(2,12271,147);
assert.equal(t._skewPermit(a,8,true,.1),true);assert.equal(t._skewHolders.get(node)?.size||0,0,'approach is not ownership');
assert.equal(t._skewPermit(a,.2,false,.1),false,'real red/ped/blocked exit cannot take priority');
assert.equal(t._skewPermit(a,.2,true,.1),true);assert.equal(t._skewHolders.get(node).size,1);
assert.equal(t._skewPermit(b,.3,true,.1),false,'opposing sweep cannot force entry');
a.mode='turn';a.jn=node;t.time+=120;
assert.equal(t._skewPermit(b,.3,true,.1),false,'a stopped physical conflict never expires by time');
a.mode='lane';a.e=a.decision.edge;a.dir=a.decision.dir;a.s=1;
assert.equal(t._skewPermit(b,.3,true,.1),false,'real rear still in conflict');
a.s=8;assert.equal(t._skewPermit(b,.3,true,.1),true);
t._skewForget(b);assert.equal(t._skewHolders.get(node)?.size||0,0,'no invisible claim after removal');
console.log('PASS: skew lane/colour/exit eligibility, held obstruction, rear clearance and despawn cleanup.');
