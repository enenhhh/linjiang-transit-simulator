// 运营集成回归：真实城市、线网、路由、队列、列车、车门和ATO；只控制本实验OD输入与班次起点。
// 与全天自然OD/全城调度测试分开：本测试的1500人压力不能当作自然客流预测。
import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {createFlowNetwork,metroServiceId,metroStopId} from '../src/flow_network.js';
import {CityFlow} from '../src/flow_system.js';
import {MetroOps} from '../src/metro/ops.js';
import {METRO_SEATS,metroCarPax,metroSeatOrder} from '../src/metro/train.js';
import {TRAIN_SEATS,seatTaken,standingPax} from '../src/metro/walk.js';
import {trainGeos} from '../src/metro/render_train.js';

const city=buildCity(),net=createFlowNetwork(city), hour=8, zero={step(){}};
const f=new CityFlow(city,{net,demand:zero,sync:true}); f.setPhysicalMetro(true); f.advanceTo(hour*3600);
const ops=new MetroOps(city,{flow:f, timeOfDay:hour,trains:false,maxTrains:1,atoSeed:224,atoEfficiency:3});
const ln=ops.lines.get(1), svc=net.serviceById.get(metroServiceId(1)), [a,b,c]=svc.stops;
const raw=id=>+id.slice(6);
function inject(from,to,count){f.add({from,to,count,departSec:f.now,purpose:'controlled-stress',profile:{maxWalkM:60,maxWaitSec:5400}});f.advanceTo(f.now);}
inject(a,b,800);inject(a,c,700);assert.equal(f.waiting(a,svc.id),1500);
const t=ops._spawnAtTerminal(ln,'A','+',12);
const stationZero=ops.platformWaiting(raw(a),1,'+')+ops.platformWaiting(raw(a),1,'-');assert.equal(stationZero,1500,'两股道待乘总数不能重复');
assert.equal(t.load,0);assert.equal(ops.trains.length,1);
let dep=null,firstExchange=null,secondExchange=null;
let denseDwell, denied, startMass=t.dyn.mass;
for(let i=0;i<600*4;i++) {
  ops.update(.25,{timeOfDay:(hour+(i+1)*.25/3600)%24,focus:{x:1e7,z:1e7}});
  if(!t.doors.anyOpen && firstExchange==null)assert.equal(t.load,0,'正确侧门全开之前不可交易');
  if(t.flowExchange && firstExchange==null){
    firstExchange=ops.time;denseDwell=t.dwellTarget;denied=t.flowExchange.denied;
    assert.equal(t.flowExchange.boarded,1440);assert.equal(t.load,1440);
    assert.equal(t.seated,276);assert.equal(t.standing,1164);assert.equal(denied,60);assert.equal(f.waiting(a,svc.id),60);
    assert.equal(f.live.metro,1440);assert.equal(t.dyn.mass-startMass,1440*t.dyn.spec.paxMass);
  }
  if(t.state==='run' && !dep)dep=ops.time;
  if(t.stationId===raw(b) && t.flowExchange?.alighted){secondExchange=ops.time;assert.equal(t.flowExchange.alighted,800);assert.equal(t.load,640);assert.equal(f.live.metro,640);break;}
}
assert(secondExchange,'实车应运行到下一站并开门，仅目的地为此站的乘客下车');
assert(dep>60,'客流量应使12秒发车槽实际延误');
f.advanceTo(f.now); assert.equal(f.live.completed,800);assert.equal(f.waiting(a,svc.id),60);
// 门还开着、上一批仍在过门时有7人来到站台，应在同一列车、同一站停续登。
inject(b,c,7); const beforeVisits=f.daily.ops.get('metro:1/1/8').calls;
for(let i=0;i<21;i++) ops.update(.25);
assert.equal(t.topupSeq,1);assert.equal(t.load,647);assert.equal(f.waiting(b,svc.id),0);
assert.equal(f.daily.ops.get('metro:1/1/8').calls,beforeVisits,'1号线续登不得作为新停站');
const t2=ops.addPlayerTrain({lineId:10,dir:1,mode:'CM',express:true});
const fast=net.serviceById.get(metroServiceId(10,1,true)), local=net.serviceById.get(metroServiceId(10));
assert.deepEqual(t2.path.stops.map(x=>metroStopId(x.stationId)),fast.stops);
assert.equal(local.stops.length-fast.stops.length,15);
const localOnly=local.stops.find(s=>!fast.stops.includes(s)); inject(fast.stops[0],localOnly,17);
let before=f.waiting(fast.stops[0],local.id);assert.equal(before,17);
const rider=ops.trains.find(q=>q===t2);
rider.ctrl.doorOpen=rider.doorSide==='left'?'right':'left';
for(let i=0;i<14;i++)ops.update(.25);
assert(!rider.flowExchange,'错侧开门无交易');
rider.ctrl.doorOpen=rider.doorSide;
for(let i=0;i<16;i++)ops.update(.25);
assert(rider.flowExchange,'玩家手动开对侧门后交易');assert.equal(rider.flowExchange.boarded,0,'快车不接停站表外旅客');
assert.equal(f.waiting(fast.stops[0],local.id),17);
assert.equal(f.daily.boardings,1447);assert.equal(f.daily.alighted,800);
const geos=trainGeos('#00aabb');
assert.deepEqual(TRAIN_SEATS.map(s=>s.length),METRO_SEATS);
assert.equal(geos.Tc.seats.length,42);assert.equal(geos.M.seats.length,48);
for(let n=0;n<=1440;n++){
  const fake={load:n,id:11}, cars=METRO_SEATS.map((_,i)=>metroCarPax(fake,i));
  assert.equal(cars.reduce((v,x)=>v+x.seated+x.standing,0),n);
  assert.equal(cars.reduce((v,x)=>v+x.seated,0),Math.min(n,276));
  for(let i=0;i<6;i++)assert.equal(seatTaken(fake,i).size,cars[i].seated);
  if([0,1,276,277,1440].includes(n))assert.equal(standingPax(fake).length,cars.reduce((v,c)=>v+c.visibleStanding,0));
}
for(const n of [42,48])assert.equal(new Set(Array.from({length:n},(_,i)=>metroSeatOrder(i,n))).size,n);
const sample=f.daily.ops.get('metro:1/1/8');
assert.equal(sample.physicalStops,1); assert.equal(sample.physicalDwellSec,dep);
const probe={measuredDepartures:sample.physicalStops,measuredDwellSec:sample.physicalDwellSec,start:'08:00',route:svc.id,scheduledDepartureSec:12,actualDepartureSec:dep,firstDoorAt:firstExchange,
   secondDoorAt:secondExchange,denseDwell,sparseDwell:rider.dwellTarget,capacity:1440,seats:276,lateBoardedAtSameVisit:7,boarded:f.daily.boardings,alighted:f.daily.alighted,denied,leftBehind:f.waiting(a,svc.id),
   localOnlyWaiting:before,fastStops:fast.stops.length,localStops:local.stops.length,seatConservationCases:1441,generated:f.live.generated};
ops.dispose(); assert(!f.physicalMetro);assert.equal(f.live.metro,0);
console.log('METRO_FLOW_TEST_OK',JSON.stringify(probe,null,2));
