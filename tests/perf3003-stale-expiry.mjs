import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const root=process.argv[2]??'.';
const {CityFlow}=await import(pathToFileURL(resolve(root,'src/flow_system.js')));
const count=Number(process.argv[3]??60),seconds=Number(process.argv[4]??1200);
const stops=['bus:0','bus:1'].map((id,i)=>({id,mode:'bus',name:id,x:i*100,z:0}));
const s={id:'bus:0:1',mode:'bus',line:0,dir:1,name:'测试',stops:stops.map(x=>x.id),arrivals:[0,5],travelSec:[5],departures:[],seats:count,capacity:count*2};
const direct={from:s.stops[0],to:s.stops[1],boardIndex:0,alightIndex:1,service:s.id,walkSec:0};
const net={stops,services:[s],serviceById:new Map([[s.id,s]]),plan(){return [direct]}};
const f=new CityFlow({}, {net,demand:{step(){}},sync:true});f.advanceTo(0);global.gc?.();
const start=performance.now(),mem0=process.memoryUsage().heapUsed,lat=[];
for(let t=0;t<seconds;t+=5){
 const a=performance.now();
 for(let i=0;i<count;i++)f.add({from:s.stops[0],to:s.stops[1],count:1,departSec:t,direct,profile:{maxWaitSec:1800,purpose:'work'}});
 f.advanceTo(t+0.1);
 let v=f.stopCall({service:s.id,vehicle:'bus',stop:s.stops[0],stopIndex:0,capacity:count,now:f.now,eventId:'b'+t});
 assert.equal(v.boarded,count);
 f.advanceTo(t+4);
 v=f.stopCall({service:s.id,vehicle:'bus',stop:s.stops[1],stopIndex:1,terminal:true,now:f.now,eventId:'a'+t});assert.equal(v.alighted,count);
 f.advanceTo(t+5);lat.push(performance.now()-a);
}
global.gc?.();const mem1=process.memoryUsage().heapUsed;
const saved={queued:f.heap.a.length,liveExpiry:f.heap.a.filter(e=>e.tag==='expire'&&e.d&&e.d.g.state==='wait'&&e.d.g.token===e.d.token).length,retained:f.heap.a.filter(e=>e.tag==='expire'&&e.d).length,heapGrowthBytes:mem1-mem0,elapsed:performance.now()-start,median:lat.sort((a,b)=>a-b)[Math.floor(lat.length*.5)],p95:lat[Math.floor(lat.length*.95)],completed:f.live.completed,walking:f.live.walking,generated:f.live.generated};
f.advanceTo(seconds+2000);assert.equal(f.live.completed,count*Math.ceil(seconds/5));assert.equal(f.live.waiting,0);assert.equal(f.heap.a.length,0);
console.log(JSON.stringify(saved));
