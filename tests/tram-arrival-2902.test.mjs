import assert from 'node:assert/strict';
import {TramNetwork} from '../src/tram/network.js';
import {T1,stops,pose,pos,createTrain,endIndex} from '../src/tram/ops.js';
import {tramPublicTimes,tramArrivalStatus,tramArrivalLabel} from '../src/tram/public_info.js';
import {BusServiceClock} from '../src/bus_depot_ops.js';
import {OnFootState} from '../src/explore/state_foot.js';
import {registerHooks} from 'node:module';
// Use the real phone card renderer; ignore only CSS in Node (browser verifies actual styling).
registerHooks({load(url,ctx,next){if(url.endsWith('.css'))return {format:'module',source:'',shortCircuit:true};return next(url,ctx)}});
const {TransitPhone}=await import('../src/transit_phone.js');
const dt=1/60,far={x:1e6,z:1e6,y:0},m=T1.departures.at(-1),last=m*60;
const net=()=>{const city={seed:-1,tram:T1,stops:[],nodes:[],metro:{stations:[]}},n=new TramNetwork({city,signals:{},cwOcc:new Map(),extraObstacles:[],obstacles:[]});n.view.update=()=>{};return n};
const phone=(n,i,dir)=>TransitPhone.prototype._tramStopCard.call({city:n.city,_tramIndex:i,_tramDir:dir,_trams:n,_hour:()=>n.seconds/3600});
const foot=(n,i)=>{let toast='',board=null;const G={traffic:{trams:n},player:{...pos(stops[i].s),y:.485},hud:{toast(x){toast=x}},setState(_,q){board=q.car}};Object.assign(Object.create(OnFootState.prototype),{G,near:{},visit:{action:()=>false}}).action('tramBoard');return {toast,board}};
for(const scale of [1,4])for(const dir of [1,-1]){
 const n=net(),i=endIndex(-dir),j=i+dir,id='tram:T1:'+dir+'@'+last,clock=new BusServiceClock();
 n.seconds=last-.5;n.min=m-1;
 // Actual last trip cannot spawn: the three-section footprint is occupied.
 // Block both origins to isolate the direction-specific display, then release one.
 for(const d of [1,-1]){
  const b=createTrain(endIndex(-d),d,true),o={...pose(b,-10),len:4.1,wid:1.8,kind:'sedan'};
  n.traffic.obstacles.push(o);
 }
 const tick=()=>{const old=n.time;n.traffic.extraObstacles.length=0;clock.step(dt,((last-.5+old*scale)%86400)/3600,scale,true);n.tick(dt,far,(last-.5+old*scale)%86400/3600);n.syncSchedule(clock.value,scale)};
 for(let k=0;k<120;k++)tick();
 const status=tramArrivalStatus(n,i,dir);
 assert.equal(tramPublicTimes(i,dir,n.seconds).next,null); // Old UI announced the schedule was over.
 assert.equal(n.pending.size,2);assert(n.pending.has(id));assert.equal(n.live.length,0);
 assert.equal(status.kind,'pending');assert.equal(status.pendingCount,1);assert.equal(status.sec,null);
 assert.equal(tramArrivalLabel(status),'始发待发');assert.equal(tramArrivalStatus(n,j,dir).kind,'pending');
 const waitingToast=foot(n,i).toast;assert.match(waitingToast,/始发待发/);assert.doesNotMatch(waitingToast,/结束运营/);
 const waitingCard=phone(n,i,dir);assert.match(waitingCard,/车辆延误 · 始发待发/);assert.match(waitingCard,/23:00 始发，1 班待发/);assert.doesNotMatch(waitingCard,/今日运营结束|今日计划已发完/);
 const before=n.time;n.traffic.obstacles.splice(dir===1?0:1,1);
 while(n.pending.has(id)&&n.time-before<1)tick();
 const train=n.live.find(t=>t.tripId===id);assert(train);assert.equal(n.pending.has(id),false);
 const at=tramArrivalStatus(n,i,dir);assert.equal(at.kind,'open');assert.equal(at.pendingCount,0);assert.equal(at.sec,0);
 assert.equal(foot(n,i).board,train);assert.match(phone(n,i,dir),/正在上客/);assert.doesNotMatch(phone(n,i,dir),/待发|今日运营结束/);
 const coming=tramArrivalStatus(n,j,dir);assert.equal(coming.kind,'live');assert(coming.sec>0);
 const actualTripId=train.tripId;for(let k=0;k<30*60;k++)tick();
 assert.equal(train.tripId,actualTripId);assert(train.s!==stops[i].s);assert.equal(n.live.filter(t=>t.tripId===id).length,1);
 assert.equal(tramArrivalStatus(n,i,dir).kind,'closed'); // Last car passed, no pending/future origin departures.
 assert.match(phone(n,i,dir),/今日运营结束/);
 assert.equal(n.absoluteSeconds,clock.value);assert.equal(train.scheduleScale,scale);
 const elapsed=n.time;
 console.log(JSON.stringify({scale,dir,id,releaseDelayPhysical:n.time-before-30,elapsed,tram:n.absoluteSeconds,bus:clock.value,pending:status.kind,waitingToast,departedToast:foot(n,i).toast,at:at.kind,downstream:coming.kind,after:'closed',nextStop:train.i,travel:Math.abs(train.s-stops[i].s)}));
}
// No false future train from a passed or completed service's downstream timetable.
{
 const n=net(),i=7,dir=1,dep=last;
 n.seconds=dep+30;
 assert(tramPublicTimes(i,dir,n.seconds).next>n.seconds);
 assert.equal(tramArrivalStatus(n,i,dir).kind,'closed');
 const run=n.dispatch(m,dir,0);
 assert(run&&tramArrivalStatus(n,i,dir).kind==='live');
 run.phase='run';run.v=0;run.staticTime=35;
 assert.equal(tramArrivalStatus(n,i,dir).kind,'held');
 assert.equal(tramArrivalStatus(n,i,dir).sec,null);
 assert.match(phone(n,i,dir),/车辆延误/);
 n.live=[];n.runs.get(run.tripId).state='completed';assert.equal(tramArrivalStatus(n,i,dir).kind,'closed');
}
{
 const n=net();n.seconds=7*3600+22;
 const st=tramArrivalStatus(n,7,1);
 assert.equal(st.kind,'planned');assert(st.plannedAt>n.seconds);assert.match(phone(n,7,1),/计划到站/);
 assert.equal(tramArrivalStatus(n,18,1).kind,'terminal');assert.match(phone(n,18,1),/终点站 · 仅下客/);
 // The next new day has normally scheduled service; yesterday's cancelled ID is not revived.
 n.absoluteSeconds=86400+5*3600;
 assert.equal(tramArrivalStatus(n,0,1).kind,'planned');assert.equal(tramArrivalStatus(n,0,1).plannedAt,21600);
}
console.log('PASS 2902 actual dispatch/queue/stop, same UI status, shared1x/4x, both directions, true closed, late service, future day');
