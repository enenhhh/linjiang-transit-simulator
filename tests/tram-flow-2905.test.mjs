// Exercise the no-depot branch with the actual standalone passenger adapter,
// normal Traffic.update and CityFlow. Empty local scene only for clock isolation.
import assert from 'node:assert/strict';
import {Traffic} from '../src/traffic.js';
import {FlowBusPassengers} from '../src/flow_bus_passengers.js';
import {CityFlow} from '../src/flow_system.js';
import {TramNetwork} from '../src/tram/network.js';
import {pose,createTrain,installCorridor} from '../src/tram/ops.js';
import {SignalSystem} from '../src/signals.js';
import {defaults} from '../src/settings.js';
import {buildCitySteps} from '../src/city.js';
import fs from 'node:fs';
const html=fs.readFileSync(new URL('../dist_single/index.html',import.meta.url),'utf8');
const at=html.indexOf('{"seed":20261029,"routes":');assert(at>0);
const plan=JSON.parse(html.slice(at,html.indexOf("')",at)));
const it=buildCitySteps(20261029,false,{plan});let v;while(!(v=it.next()).done);
const city=v.value;
installCorridor(city);
const flow=new CityFlow(city,{tram:true,timeScale:4,sync:true,demand:{step(){return 0}}});
await flow.prepare();
assert.equal(flow.net.services.filter(s=>s.mode==='tram').length,2);
assert.equal(flow.net.walks.filter(w=>[w.from,w.to].some(x=>x.startsWith('tram:'))).length,18);
city.busDepots=[];city.depots=[];
const cfg={...defaults,driverSeed:7331,timeScale:4,timeOfDay:8,timeMode:'fixed',maxBuses:0,maxCars:0,maxPeds:0,maxBikes:0};
const signals=new SignalSystem(city,7331);
const traffic=new Traffic(null,city,signals,cfg);assert(!traffic._ops);
const net=traffic.trams=new TramNetwork(traffic);net.view.update=()=>{};
traffic.bindTramFlow(flow,28799/3600);
let opens=0;
const apply=flow._physicalTramEvent.bind(flow);
flow._physicalTramEvent=e=>{
 assert(Math.abs(e.call.now-flow.now)<1e-5);
 if(e.kind==='open')opens++;
 return apply(e);
};
const pax=new FlowBusPassengers(null,city,cfg,undefined,flow);
const clock=pax.localClock,step=clock.step.bind(clock),adv=flow.advanceTo.bind(flow);let steps=0,calls=0;
clock.step=(...a)=>{steps++;return step(...a)};flow.advanceTo=t=>{calls++;return adv(t)};
const player={...pose(createTrain()),noHash:true},dt=1/60,id='tram:T1:1@28800';
let birth=null,prev,train,expected=28799;
for(let k=0;k<=1800;k++){
 if(k===300)cfg.timeScale=1;
 if(k===600)cfg.timeScale=4;
 expected+=dt*cfg.timeScale;
 const tod=k<1?28799/3600:k<300?1:k<600?23.9:8;
 const ctx={player,passengers:pax,timeOfDay:tod,weather:'clear',grip:1};
 signals.update(dt);traffic.update(dt,ctx);pax.update(dt,{...ctx,buses:traffic.buses});
 assert.equal(steps,k+1);assert.equal(calls,steps);assert(!traffic._railClock);
 assert.equal(net.absoluteSeconds,clock.value);assert.equal(pax.now,clock.value);
 assert.equal(flow.target,clock.value);assert.equal(flow.now,clock.value);
 assert(Math.abs(expected-net.absoluteSeconds)<1e-6);
 assert.equal(flow.tramOwner,net);
 assert.equal(flow.tramScale,cfg.timeScale);
 assert.equal(flow.net.serviceById.get('tram:T1:1').arrivals.at(-1),2040*cfg.timeScale);
 const run=net.runs.get(id);
 if(!run){assert(clock.value<28800);prev=clock.value;continue}
 if(!birth){
  assert(prev==null||prev<28800);assert(clock.value>=28800);assert.equal(run.requestedAt,clock.value);
  train=net.live.find(t=>t.tripId===id);assert(train);assert.equal(train.v,0);
  const n=traffic.hash.query(player.x,player.z,19,[]).filter(o=>o.ref?.tram).length;
  assert.equal(n,3);birth={frame:k,now:clock.value,bodyParts:n,entityId:train.id};
 }
 assert.equal(net.live.filter(t=>t.tripId===id).length,1);
 assert.equal(net.live.find(t=>t.tripId===id),train);
 if(k===301)net.focal=train;if(k===601)net.focal=null;
 prev=clock.value;
}
assert(opens>0);assert(birth);assert.equal(steps,1801);assert(net.runs.get(id).departedAt>28800);
console.log(JSON.stringify({opens,steps,calls,birth,expected,clock:clock.value,flow:flow.now,tram:net.absoluteSeconds,first:net.runs.get(id).stops[0]}));
traffic.dispose();pax.dispose();
