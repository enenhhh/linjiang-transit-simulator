// Production uses one request per actor per physical step. A tagged mouth must
// not change the open-road arbitration on its neighbours or leak to a new wave.
import assert from 'node:assert/strict';
import { IntersectionController } from '../src/intersection_control.js';
const c = new IntersectionController((a,b)=>a.mask & b.mask,true);
c.scopedNodes = new Set([3]);
const req=(n,id,mask)=>c.request({node:n,id,conflictKeys:id,path:{mask}});
c.beginStep();
assert(req(4,'i',1).granted,'ordinary mouth must retain immediate service');
assert(!req(3,'a',1).granted,'tagged first step must wait for collection');
assert(!req(3,'b',2).granted);
c.endStep();
assert(c.isGranted(3,'a') && c.isGranted(3,'b'));
c.release(3,'a');c.release(3,'b');
assert(!c.scopedNodes.has(3),'clearing final body must retire the batch');
c.beginStep();
assert(req(3,'normal',5).granted);
c.endStep();c.release(3,'normal');c.release(4,'i');
assert.equal(c.hasRequests(3),false);assert.equal(c.hasRequests(4),false);
console.log('PASS: local cohort only, immediate convenience outside, clean release and independent next wave');
