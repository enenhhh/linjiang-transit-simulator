// The real 102 road/stops, multimodal route planner, class used by both web
// entry points, and the production CityFlow ledger. Only demand size and the
// isolated test bench clock are controlled; no prewritten counts are returned.
import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {createFlowNetwork,busStopId} from '../src/flow_network.js';
import {CityFlow} from '../src/flow_system.js';
import {FlowBusPassengers} from '../src/flow_bus_passengers.js';
import {BUS_TYPES} from '../src/vehicles.js';
const city=buildCity(),net=createFlowNetwork(city),svc=net.services.find(s=>s.name==='102路'&&s.dir===1);
const line=city.lines[svc.line],a=line.stops[0],z=line.stops.at(-1),st=city.stops[a],sz=city.stops[z];
const T=Object.entries(BUS_TYPES).find(([k,t])=>t.maxPassengers===45),now=8*3600;
const dep=svc.departures.find(t=>t>now);
function run(n,player=false){
 const flow=new CityFlow(city,{net,demand:{step(){}},sync:true});
 flow.advanceTo(now);
 const p=new FlowBusPassengers(null,city,{timeScale:1,timeOfDay:8},undefined,flow);
 const b={id:'mode:'+n,ai:!player,rev:false,typeKey:T[0],doorCount:T[1].doors,capacity:T[1].maxPassengers,
   passengers:[],line,lineId:line.id,nextStopId:a,opsTrip:player?null:{departure:dep+155,plannedDeparture:dep},x:st.x,z:st.z,h:st.h,y:.15,v:0,state:'dwell'};
 p.now=now;p._claim(b);if(!player){assert(flow.runs.get(svc.id+'@'+dep)?.physical,'delayed run claims the original timetable slot');assert(!flow.runs.has(svc.id+'@'+(dep+155)));}flow.add({from:svc.stops[0],to:svc.stops.at(-1),count:n,purpose:'test-102',departSec:now,profile:{maxWalkM:0,maxWaitSec:3600}});
 flow.advanceTo(now);assert.equal(flow.waiting(busStopId(a),svc.id),n,'chosen real line 102');
 const events=[],tick=(dt=.1,pl=st)=>{p.clockSynced=true;p.update(dt,{player:pl,buses:[b],timeOfDay:8,onEvent:e=>events.push(e)});};
 p.busArrive(b,a);p.busDoors(b,[false,true]);for(let i=0;i<25;i++)tick();
 assert.equal(b.passengers.length,0,'rear door cannot admit new riders');assert.equal(p.waiting[a].length,n);
 p.busDoors(b,[true,true]);tick();p.busDoors(b,false);
 assert.equal(flow.waiting(busStopId(a),svc.id),n,'closing before threshold retains queue');
 p.busDoors(b,[true,true]);let time=0;
 for(;time<500&&!p.busDwellDone(b);time+=.1)tick();
 assert(time<500,'cannot deadlock on new demand');
 const load=Math.min(b.capacity,n),left=n-load;assert.equal(b.passengers.length,load);
 for(const r of b.passengers) assert.equal(r.dest,z);
 p.busDepart(b);p.busDepart(b);assert.equal(flow.live.waiting,left);assert.equal(flow.daily.denied,left);
 if(left){tick(.1,{x:99000,z:99000});assert.equal(p.waiting[a].length,0,'old viewpoints release all visuals');tick();assert.equal(p.waiting[a].length,left,'revisit matches real queue');}
 const seated=p.onboardStats(b).seated,stand=p.onboardStats(b).standing;
 if(!player){p.unregisterBus(b);assert.equal(flow.live.bus,load);assert(!flow.runs.get(svc.id+'@'+dep).physical);b.passengers.length=0;
   p.registerBus(b);p._claim(b);assert.equal(b.passengers.length,load,'same trip regains its manifest');}
 Object.assign(b,{x:sz.x,z:sz.z,h:sz.h,nextStopId:z});p.busArrive(b,z);p.busTerminalAlight(b);p.busDoors(b,true);let unloading=0;
 for(;unloading<500&&!p.busDwellDone(b);unloading+=.1)tick(.1,sz);
 flow.advanceTo(now+.01);assert.equal(b.passengers.length,0);assert.equal(flow.live.completed,load);assert.equal(flow.live.waiting,left);assert.equal(flow.live.bus,0);
 assert.equal(events.filter(e=>e.type==='board').length,load);assert.equal(events.filter(e=>e.type==='alight').length,load);
 p.busDepart(b);p.dispose();assert.equal(flow.live.physicalStops,2);assert(flow.live.physicalDwellSec+.11>=time+unloading);
 return {mode:player?'player':'AI',demand:n,capacity:b.capacity,seated,standing:stand,boarded:load,retained:left,denied:flow.daily.denied,boardDwellSec:+time.toFixed(1),alightDwellSec:+unloading.toFixed(1),arrived:flow.live.completed,physicalStops:flow.live.physicalStops,recordedDwellSeconds:+flow.live.physicalDwellSec.toFixed(1),conservation:flow.live.generated===flow.live.completed+flow.live.waiting};
}
function afterMissedAlight(){
 // Create a real queued OD to a mid-line stop, board remotely, then claim
 // the same manifest with the 3D bus one stop farther on than its timetable.
 const flow=new CityFlow(city,{net,demand:{step(){}},sync:true});flow.advanceTo(now);
 const p=new FlowBusPassengers(null,city,{timeScale:1,timeOfDay:8},undefined,flow);p.now=now;
 const ix=3,due=svc.stops[ix],next=svc.stops[ix+1],missed=line.stops[ix],recovery=line.stops[ix+1];
 flow.add({from:svc.stops[0],to:due,count:2,purpose:'LOD-missed-stop',departSec:now,profile:{maxWalkM:0,maxWaitSec:3600}});
 flow.advanceTo(now);assert.equal(flow.waiting(svc.stops[0],svc.id),2);
 flow.stopCall({vehicle:svc.id+'@'+dep,service:svc.id,stop:svc.stops[0],stopIndex:0,capacity:45,seats:16,now,departure:dep});flow.releaseVehicle({vehicle:svc.id+'@'+dep,now,nextStopIndex:1});
 const real=city.stops[recovery],b={id:'102-LOD-reclaim',ai:true,rev:false,typeKey:T[0],doorCount:2,capacity:45,passengers:[],line,lineId:line.id,opsTrip:{departure:dep},stopIdx:ix+1,x:real.x,z:real.z,h:real.h,y:.15,state:'dwell'},state=p._claim(b);
 assert.equal(b.passengers.length,2);assert.equal(state.lostTargets.get(missed),recovery);assert(p.shouldStopAt(recovery,b));assert.equal(flow.waiting(next,svc.id),0);
 p.busArrive(b,recovery);p.busDoors(b,[false,true]);for(let i=0;i<250&&!p.busDwellDone(b);i++){p.clockSynced=true;p.update(.1,{buses:[b],player:real});}
 assert.equal(b.passengers.length,0);assert.equal(flow.live.bus,0);assert.equal(flow.live.reroutes,2);assert(recovery!==z);p.busDepart(b);p.dispose();
 return {missed:city.stops[missed].name,nextStop:real.name,terminal:sz.name,rerouted:flow.live.reroutes,recoveryDepth:1};
}
const light=run(2,true),heavy=run(52);
assert(heavy.boardDwellSec>30&&heavy.boardDwellSec>light.boardDwellSec*4);
const out={scenario:'controlled OD, actual 102 route, isolated door animation, real CityFlow and vehicle geometry',line:line.name,from:st.name,to:sz.name,light,heavy,lateHandoff:afterMissedAlight()};console.log(JSON.stringify(out,null,2));
