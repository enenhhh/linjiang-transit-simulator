// Verify the actual and reserved paths agree for an unlit same-road truck U-turn.
import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {carTurnCurve,reservePath} from '../src/junction_paths.js';
const c=buildCity(20261029),nd=c.nodes[408],e=c.edges[nd.edges[0]],dir=e.b===nd.id?1:-1;
const truck={kind:'truck',type:'car',len:7.2,wid:2.3,lane:0,lanePos:0,e,dir,decision:{node:nd.id,edge:e,dir:-dir,tt:'uturn'}};
const ref=c.turnCurve(nd.id,e,dir,0,e,-dir,0);
const fix=carTurnCurve(c,nd.id,e,dir,0,e,-dir,0,truck);
assert.equal(fix.length,ref.length+2);assert.deepEqual(fix[0],ref[0]);assert.deepEqual(fix.at(-1),ref.at(-1));
assert.ok(Math.hypot(fix[1].x-fix[0].x,fix[1].z-fix[0].z)>1.5);
assert.deepEqual(reservePath(c,nd.id,truck,0,false).pts,fix);
assert.deepEqual(carTurnCurve(c,nd.id,e,dir,0,e,-dir,0,{...truck,len:4.7}),ref);
const signal=c.nodes[247],se=c.edges[signal.edges[0]],sd=se.b===signal.id?1:-1;
assert.deepEqual(carTurnCurve(c,signal.id,se,sd,0,se,-sd,0,truck),c.turnCurve(signal.id,se,sd,0,se,-sd,0));
console.log('PASS: real 408 truck U shoulder; endpoints, reservation, ordinary car and signal guards.');
