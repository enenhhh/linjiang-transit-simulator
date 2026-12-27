import assert from 'node:assert/strict';
import {CityFlow} from '../src/flow_system.js';
const st=['bus:0','bus:1','metro:0','metro:1'].map((id,i)=>({id,mode:id.split(':')[0],name:id,x:i*60,z:i*55}));
const b={id:'bus:0:1',mode:'bus',line:0,dir:1,name:'102路',stops:['bus:0','bus:1'],arrivals:[0,30],travelSec:[30],departures:[],seats:1,capacity:2};
const m={id:'metro:10:1:local',mode:'metro',line:10,dir:1,name:'10号线',stops:['metro:0','metro:1'],arrivals:[0,45],travelSec:[45],departures:[],seats:3,capacity:8};
function fixture(){const net={stops:st,services:[b,m],serviceById:new Map([b,m].map(v=>[v.id,v])),plan(from,to,p,ctx){if(ctx.avoidService===b.id)return null;
 return [b,m].filter(s=>!from.startsWith('metro')||s===m).filter(s=>!to.startsWith('bus')||s===b).map(s=>({from:s.stops[0],to:s.stops[1],boardIndex:0,alightIndex:1,service:s.id,walkSec:s===m?15:0}));}};
 return new CityFlow({}, {net,demand:{step(){}},sync:true});}
function check(f){const l=f.live;assert.equal(l.generated,l.planning+l.walking+l.waiting+l.bus+l.metro+l.completed+l.abandoned);const s=f.snapshot();assert.equal(s.waiting,s.stops.reduce((x,y)=>x+y.waiting,0));assert.equal(s.boardings,s.hours.reduce((x,y)=>x+y.boardings,0));assert.equal(s.onboardMetro+s.onboardBus,s.vehicles.reduce((x,y)=>x+y.onboard,0));}

const f=fixture();f.advanceTo(0);
f.add({from:'bus:0',to:'bus:1',count:3,profile:{maxWaitSec:1800,maxWalkM:800},departSec:0});f.advanceTo(1);
for(let i=0;i<=3;i++) f.stopCall({service:b.id,vehicle:'local',stop:b.stops[0],stopIndex:0,visitId:'1',eventId:i,capacity:6,seats:4,now:1,boardLimit:i?1:0});
const bucket=[...f.daily.ops.values()][0]
console.log(f.daily.boardings,bucket)
assert.deepEqual([f.daily.boardings,bucket.calls,bucket.paxSum,bucket.peakLoad],[3,1,3,.5])
