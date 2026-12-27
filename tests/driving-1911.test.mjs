import assert from 'node:assert/strict';
import {Traffic} from '../src/traffic.js';
const edge={id:1,lanes:2,laneWidth:3.25,dir:{x:0,z:1}};
const road={...edge,id:0};
const L={node:0,edge:0,edgeOut:1,tt:'left',dirIn:1,dirOut:1};
const city={edges:[road,edge],nodes:[{edges:[0,1]}],usableLength:()=>32,
 laneCenter:(e,d,i)=>({x:-i*3.25,z:0,h:0})};
const t=Object.assign(Object.create(Traffic.prototype),{time:0,city,
 signals:{nodes:new Map()},_approach:()=>({continuation:1,lanes:[{turns:['left']},{turns:['right']}]}),
 hash:{query:()=>[]}});
const b={v:7,laneStep:0};
assert(t._flowBend(L));
t.signals.nodes.set(0,{});assert(!t._flowBend(L));t.signals.nodes.clear();
city.nodes[0].edges.push(2);assert(!t._flowBend(L));city.nodes[0].edges.pop();
assert.equal(t._bendGoal(b,L,{tt:'right',edge:1},90),0);
const car={ref:{},kind:'car',x:-3.25,z:9,h:0,speed:0,len:5};
t.hash.query=()=>[car,{...car,z:17}];
t.time=3;
assert.equal(t._bendGoal(b,L,null,75),-3.25);
t.time=6;t.hash.query=()=>[];
assert.equal(t._bendGoal(b,L,null,12),-3.25);
console.log('1911 · 连续弯、信号与支路隔离、后续右转、排队择道、近弯锁定通过');
