// 复用现有客流测试的起讫站和时钟，独立检验单门交接。没有改写任何配车表。
import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {createFlowNetwork,busStopId} from '../src/flow_network.js';
import {CityFlow} from '../src/flow_system.js';
import {FlowBusPassengers} from '../src/flow_bus_passengers.js';
import {BUS_TYPES} from '../src/vehicles.js';

const T=BUS_TYPES.city_electric_6m, now=8*3600;
const city=buildCity(),net=createFlowNetwork(city);
const svc=net.services.find(s=>s.name==='102路'&&s.dir===1);
const line=city.lines[svc.line],a=line.stops[0],z=line.stops.at(-1);
const flow=new CityFlow(city,{net,demand:{step(){}},sync:true});
flow.advanceTo(now);
const p=new FlowBusPassengers(null,city,{timeScale:1,timeOfDay:8},undefined,flow);
const b={id:'test-single-door',ai:false,rev:false,typeKey:T.key,doorCount:T.doors,doorLocalZ:T.doorAt,
  len:T.length,wid:T.width,capacity:T.maxPassengers,passengers:[],line,lineId:line.id,v:0,y:.15,state:'dwell'};
const events=[];
function fixture(id) {
  const st=city.stops[id];
  Object.assign(b,{x:st.x,z:st.z,h:st.h,nextStopId:id});
  return ()=>{p.clockSynced=true;p.update(.1,{player:st,buses:[b],timeOfDay:8,onEvent:e=>events.push(e)});};
}
const atStart=fixture(a);
p.now=now;p._claim(b);
flow.add({from:svc.stops[0],to:svc.stops.at(-1),count:21,purpose:'test',departSec:now,
  profile:{maxWalkM:0,maxWaitSec:3600}});
flow.advanceTo(now);assert.equal(flow.waiting(busStopId(a),svc.id),21);
p.busArrive(b,a);p.busDoors(b,[false]);
for(let i=0;i<20;i++)atStart();
assert.equal(b.passengers.length,0);
function dwell(tick) {
  p.busDoors(b,[true]);let i=0;
  for(;i<1500&&!p.busDwellDone(b);i++)tick();
  assert(i<1500);
  p.busDoors(b,false);return i/10;
}
const boarding=dwell(atStart);
const {seated,standing}=p.onboardStats(b);
assert.equal(b.passengers.length,18);assert.equal(seated,12);assert.equal(standing,6);
p.busDepart(b);assert.equal(flow.live.waiting,3);
const atEnd=fixture(z);
p.busArrive(b,z);p.busTerminalAlight(b);
const alighting=dwell(atEnd);
flow.advanceTo(now+.01);
assert.equal(b.passengers.length,0);
assert.equal(flow.live.completed,18);assert.equal(flow.live.waiting,3);
for(const type of ['board','alight'])assert.equal(events.filter(e=>e.type===type).length,18);
console.log(JSON.stringify({doors:b.doorCount,demand:21,seated,standing,completed:flow.live.completed,
  waiting:flow.live.waiting,boardingSec:boarding,alightingSec:alighting},null,2));
p.busDepart(b);p.dispose();
