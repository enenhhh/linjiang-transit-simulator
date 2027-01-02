// node tests/tram-controller.test.mjs — real track, four road arms, no city build or renderer.
import assert from 'node:assert/strict';
import {installRoadGeometry} from '../src/city.js';
import {SignalSystem} from '../src/signals.js';
import {TramNetwork} from '../src/tram/network.js';
import {limits,pose} from '../src/tram/ops.js';
import {clearing,restriction,renew} from '../src/tram/priority.js';
import {stopAt} from '../src/tram/controller.js';

// The two B straights at this curved gate have different physical conflicts.
// Only the local shape and plan are fixed here; the integration suite builds
// the complete city and tests the scheduled fleet and Community 7 together.
const gate=limits.find(g=>g.node===1299), node=gate.node, line=52;
const near={x:3551.6305076552144,z:4347.356610583727,y:0,noHash:true};
const far={x:1e6,z:1e6,noHash:true};
const nodes=Array.from({length:node+1},(_,id)=>({id,edges:[],x:0,z:0,y:0,grade:0}));
Object.assign(nodes[node],near,{surfaceRadius:26.5,signal:true});
const edges=[
  [-.9163248590483822,.400435703565457,1,4,3.5,6],
  [.6064611960265384,.7951130848590412,-1,3,3.5,6],
  [.37488168007203965,.9270726648684907,1,3,3.25,9.6],
  [-.8659676395411491,.5001000372600771,-1,4,3.25,9.6],
].map(([x,z,dir,lanes,laneWidth,median],id)=>{
  const length=160,a=dir===1?id:node,b=dir===1?node:id;
  nodes[a].edges.push(id);nodes[b].edges.push(id);
  Object.assign(nodes[id],{x:near.x-dir*x*length,z:near.z-dir*z*length});
  return {id,a,b,dir:{x,z},length,lanes,laneWidth,median,cls:'arterial',speedLimit:lanes===4?70:60,busLane:true,bikeW:2};
});
const city={nodes,edges};installRoadGeometry(city).set(node,26.5);
function setup(offset=5.30266796487073){
  const signals=new SignalSystem(city,7331),info=signals.nodes.get(node);
  Object.assign(info,{gA:48,gB:40,cycle:88+2*(info.Y+info.R),offset});
  assert.deepEqual([...info.groups.values()],['A','B','B','A']);
  const traffic={city,signals,cwOcc:new Map(),junctionOcc:new Map(),extraObstacles:[],obstacles:[]};
  const net=new TramNetwork(traffic);net.view.update=()=>{};net.seed(0,1);
  function add(dir,dist=105,speed=6){
    const train=net._insert(dir===1?15:16,dir,true,'extra');
    Object.assign(train,{s:gate.s-dist*dir,v:speed,i:dir===1?16:15,phase:'run',door:0,stopped:-1,serviceStart:-2500});
    return train;
  }
  function tick(dt=1/60,p=near){
    traffic.extraObstacles.length=0;signals.update(dt);net.tick(dt,p,0);
  }
  return {net,signals,info,traffic,add,tick};
}
const progress=t=>(t.s-gate.s)*t.dir;

// Attaching an idle network must not replace the ordinary clock, round a
// scaled timer a second time, or suppress an otherwise eligible extension.
for(const scale of [.5,1,2,3]){
  const {net,signals,info,tick}=setup(8);
  signals.setTimeScale(scale);
  for(let i=0;i<350;i++){
    tick(.1);
    assert.equal(signals.hasPriorityControl(node),false);
    for(const [edge,group] of info.groups){
      const ordinary=signals._groupState(info,group);
      assert.deepEqual(signals.rawState(node,edge),ordinary);
      assert.equal(signals.getState(node,edge).remain,Math.ceil(ordinary.remain));
    }
  }
  signals.time=info.cycle-info.offset+10;
  const expected=signals._groupState(info,'A');
  net.locks.set(node,{claims:new Map()});
  assert.equal(signals.hasPriorityControl(node),true);
  assert.equal(signals.getState(node,0).remain,Math.ceil(expected.remain));
  assert.equal(signals.extendGreen(node,0,2),0);
  net.locks.clear();
  assert.equal(signals.extendGreen(node,0,2),2);
}

// A physical stop line and a closer obstacle each retain their own minimum.
{
  const ctx={block:7,hardBlock:9,reason:'obstacle'};
  stopAt(ctx,8,'gate');stopAt(ctx,14,'other gate');
  assert.deepEqual(ctx,{block:7,hardBlock:8,reason:'obstacle'});
  stopAt(ctx,0,'gate');assert.equal(ctx.block,0);assert.equal(ctx.hardBlock,0);
}

// A withdrawn request cannot drift over the boundary, including while the
// train is remote. The gate must reopen explicitly when the walker leaves.
for(const [dt,scale,manual] of [[1/60,1,false],[.05,3,true],[.1,.5,false]]){
  const {net,signals,traffic,add,tick}=setup(23);
  const t=add(-1,84,5);t.auto=!manual;t.lever=manual?1:0;
  signals.setTimeScale(scale);traffic.cwOcc.set(node+':3',1);
  let stopped=false,withdrawn=false,selected=false,restart=false,entered=false;
  for(let k=0;k<Math.round(450/dt);k++){
    if(manual && k*dt>40)t.lever=0;
    tick(dt,k%50<24?far:near);
    assert(progress(t)<=-line);assert(!t.priority?.ready && net.gateAspect(node,-1)!==2);
    assert(signals.hasPriorityControl(node));
    const lock=net.locks.get(node);
    if(t.v<.01)stopped=true;
    if(lock){
      selected=true;
      const p=signals.pedState(node,3);assert(!p.walk);assert.equal(p.displayRemain,null);assert.equal(p.countdownKnown,false);
      const s=signals.rawState(node,2);
      if(s.color==='red'){
        assert(s.remain>0 && Number.isFinite(s.remain));assert.equal(s.countdownKnown,false);
        assert.equal(signals.getState(node,2).remain,null);
      }
    }else if(stopped && selected)withdrawn=true;
  }
  assert(stopped && withdrawn);assert(!t.guards);
  traffic.cwOcc.clear();
  for(let i=0;i<120/dt&&progress(t)<=60;i++){
    // Hold traction on approach to the red; after release respect the 20 km/h curve.
    if(manual)t.lever=t.v<4.5?.5:0;
    const prev=progress(t);tick(dt,i%40<18?far:near);
    if(t.priority?.node===node && t.priority.ready)restart=true;
    if(prev<=-line && progress(t)>-line){
      assert.equal(t.priority.node,node);assert(t.priority.ready);assert.equal(net.gateAspect(node,-1),2);entered=true;
    }
  }
  assert(restart && entered && progress(t)>60,JSON.stringify({dt,scale,manual,restart,entered,progress:progress(t),v:t.v,priority:t.priority,permit:t.permit,panic:t.panic,trip:t.trip}));
}

// Scale changes only affect the signal-second interface. Physical times,
// actual lamp digits and the last pedestrian start stay on the local clock.
for(const scale of [.5,1,2,3]){
  const {net,signals,info,tick,add}=setup(75);
  const t=add(1,64,2);
  signals.setTimeScale(scale);tick(.05);
  assert.equal(net.gateAspect(node,1),1);
  assert.equal(net.gateAspect(node,-1),0);
  const amber=signals.rawState(node,2);
  assert.equal(amber.color,'yellow');
  assert(Math.abs(amber.remain/scale-info.Y)<1e-8);
  assert.equal(signals.getState(node,2).remain,Math.ceil(info.Y));
  const green=signals.rawState(node,1);
  assert.equal(green.color,'green');
  assert.equal(signals.getState(node,1).remain,Math.ceil(green.remain/scale));
  for(let k=1;k*.05<info.Y+info.R;k++){tick(.05);assert(!t.priority.ready);}
  // An uncommitted driver cancels. There is no persistent green for the
  // tram, no inherited yellow for the cross street and no authority leak.
  t.auto=false;t.lever=0;t.panic=true;
  for(let i=0;i<200;i++)tick(.05);
  assert(!net.locks.has(node));assert(!t.priority.ready);assert(progress(t)<=-line);
  assert.equal(net.gateAspect(node,1),0);
  t.panic=false;
  let walk=0,lastWalk,go,previous;
  for(let i=0;i<1500;i++){
    tick(.1);assert(!t.priority.ready);assert(progress(t)<=-line);
    const state=signals.rawState(node,2),ped=signals.pedState(node,2);
    assert(!(previous==='red'&&state.color==='yellow'));previous=state.color;
    if(ped.walk){
      if(!walk)assert(ped.displayRemain/scale>=6);
      walk++;lastWalk=net.time;assert.equal(state.color,'red');
    }
    if(lastWalk && state.color==='green'){go=net.time;break;}
  }
  assert(walk>=60 && go-lastWalk>=city.edgeHalfWidth(edges[2])*2-1e-8);
  net.dispose();assert(!signals.hasPriorityControl(node));
}

// Mid-crossing and cold-restored bodies keep ownership by position even
// when motion stops. A queued train has no claim and cannot grant itself.
{
  const {net,signals,add,tick}=setup(70);
  const first=add(1,-4,0),later=add(-1,65,3);first.panic=true;
  for(let j=0;j<360;j++){
    tick(.1,j%2?far:near);
    assert.equal(net.locks.get(node).claims.size,1);
    assert(net.locks.get(node).claims.get(first).committed);
    assert(!later.priority?.ready && progress(later)<=-line);
    assert.notEqual(signals.rawState(node,2).color,'green');
  }
  first.panic=false;
  for(let j=0;j<1200 && progress(later)<60;j++)tick(.1);
  assert(progress(first)>60 && progress(later)>60);
}

// A stopped consist downstream leaves less than one usable headway.
{
  const {net,add,tick}=setup(30),head=add(1,-80,0),follower=add(1,75,4);head.panic=true;
  for(let i=0;i<600;i++){tick(.05);assert(!net.locks.has(node));assert(progress(follower)<=-line);}
  assert.equal(follower.priority.reason,'下游占用');
  head.panic=false;for(let i=0;i<2000 && progress(follower)<60;i++)tick(.05);
  assert(progress(follower)>60);
}

function order(reverse){
  const {net,add,tick}=setup(24);const a=add(1,70,5),b=add(-1,70,5);
  if(reverse)net.live.reverse();
  const history=[];
  for(let i=0;i<800;i++){
    tick(.1);
    history.push([a.s,b.s,!!a.priority?.ready,!!b.priority?.ready,net.gateAspect(node,1),net.gateAspect(node,-1)]);
  }
  assert(progress(a)>60 && progress(b)>60);return history;
}
assert.deepEqual(order(false),order(true));

// A late arrival cannot restart preparation, take the leader's aspect or
// amend the already-selected batch, even with physically separate tracks.
{
  const {net,signals,tick,add}=setup(75);
  const lead=add(1,64,2);tick(.05);
  const batch=net.locks.get(node),since=batch.since;
  const later=add(-1,65,2);
  let crossed=false,restored=false;
  for(let k=0;k<2400;k++){
    const prev=progress(later);tick(.05);
    const lock=net.locks.get(node);
    if(lock===batch){
      assert.equal(lock.since,since);assert.equal(lock.claims.size,1);
      assert(lock.claims.has(lead));assert(!later.priority.ready);
      assert.equal(net.gateAspect(node,-1),0);
    }else if(!lock && signals.hasPriorityControl(node)){
      restored=true;assert.equal(signals.extendGreen(node,1,1,5,true),0);
    }
    if(prev<=-line && progress(later)>-line){
      assert(restored && lock!==batch && lock.claims.has(later));
      assert(later.priority.ready);crossed=true;break;
    }
  }
  assert(crossed);
}

// A car nose, bicycle and bus tail can all be committed before/after the
// road hash registers a centre in the intersection.
{
  const {traffic}=setup(),t={dir:1,s:gate.s-70},claim=renew({},t,city,gate,36,0);
  const e=edges[2],a={mode:'lane',e,dir:1,decision:{tt:'straight'},s:city.usableLength(e)-2,len:5,wid:1.8,...near};
  assert(!clearing(traffic,claim));
  traffic.cars=[a];assert(clearing(traffic,claim));traffic.cars=[];
  traffic.bikes=[{...a,bike:true}];assert(clearing(traffic,claim));traffic.bikes=[];
  const bus={len:12,wid:2.55,s:54,geo:{lines:[{node,s:0,sExit:50,edge:2,tt:'straight'}]},...near};
  traffic.buses=[bus];assert(clearing(traffic,claim));
  bus.s=57;assert(!clearing(traffic,claim));
}

// A linked pair has no storage between the gates. Do not commit at the
// first line while the second gate is occupied; after entry, a new blockage
// still acts on the second line, without withdrawing the first protection.
{
  const {net,signals,traffic,tick}=setup();
  const [up,down]=limits.filter(g=>g.node===1008 || g.node===1009);
  const t=net._insert(5,1,true,'extra');
  Object.assign(t,{s:up.s-65,v:4,i:6,phase:'run',stopped:-1,door:0});
  const occupied=new Set([{mode:'turn',e:edges[0],decision:{tt:'straight'}}]);
  traffic.junctionOcc.set(down.node,occupied);
  const here=pose(t);
  for(let i=0;i<300;i++){tick(.05,here);assert(t.s<=up.s-39);}
  assert(!signals.isSignalized(down.node));assert(signals.hasPriorityControl(up.node));
  occupied.clear();
  for(let i=0;i<1200&&t.s<=up.s-39;i++)tick(.05,here);
  assert(t.s>up.s-39);assert.equal(t.priority.node,up.node);assert(t.priority.ready);
  occupied.add({mode:'turn',e:edges[0],decision:{tt:'straight'}});
  for(let i=0;i<600;i++){
    tick(.05,here);assert(t.s<=down.s-39);assert(net.locks.has(up.node));
    assert.equal(t.priority.node,down.node);assert(!t.priority.ready);
  }
  occupied.clear();
  for(let i=0;i<600&&t.s<=down.s+47;i++)tick(.05,here);
  assert(t.s>down.s+47);
}

// An approach that has just started a real green gets bounded grace.
// New arrivals cannot refresh it, nor can another TSP rewrite recovery.
{
  const {net,signals,traffic,add,tick}=setup(75);
  const t=add(-1,64,3);
  traffic.buses=[{v:4,_nl:{node,edge:2,tt:'straight',d:8}}];
  tick(.05);assert(signals.hasPriorityControl(node));assert(!net.locks.has(node));
  assert.equal(signals.extendGreen(node,2,2),0);
  for(let i=0;i<55;i++)tick(.05);
  const lock=net.locks.get(node);assert(lock?.claims.has(t));
  assert.equal(signals.rawState(node,2).color,'yellow');
  assert.equal(signals.rawState(node,1).color,'green');
  assert(!t.priority.ready);
  traffic.buses=[];
  for(let i=0;i<1000&&net.locks.has(node);i++)tick(.05);
  assert(!net.locks.has(node));assert(signals.hasPriorityControl(node));
  for(let i=0;i<4500 && signals.hasPriorityControl(node);i++)tick(.05);
  assert(!signals.hasPriorityControl(node));
}

// The real calendar on a small crossing, not a traffic or network benchmark.
// Record complete periods only; a two-tick flash is not a service.
function timetable(){
  const {net,signals,traffic}=setup();
  net.seeded=false;net.absoluteSeconds=28800;net.seed(8,4);
  const hz=60,dt=1/hz,rows=Array.from({length:8},()=>({spans:[],last:0,gap:0,total:0}));
  const seen=new Map(),trips=[];
  for(let k=1;k<=600*hz;k++){
    const now=k*dt;traffic.extraObstacles.length=0;signals.update(dt);
    net.tick(dt,near,8);net.syncSchedule(28800+4*now,4);
    const lock=net.locks.get(node);
    for(const t of net.live){
      const d=progress(t);if(d< -210||d>100)continue;
      let r=seen.get(t);
      if(!r){r={dir:t.dir,at:now};seen.set(t,r);trips.push(r);}
      if(lock?.claims.has(t))r.pick??=now;
      if(r.prev<= -line&&d> -line){
        assert.equal(t.priority.node,node);assert(t.priority.ready);assert.equal(net.gateAspect(node,t.dir),2);
      }
      if(d>0)r.center??=now;if(d>55)r.clear??=now;r.prev=d;
    }
    for(let i=0;i<rows.length;i++){
      const r=rows[i],edge=i%4,walk=i>=4;
      const l=walk?signals.pedState(node,edge):signals.rawState(node,edge);
      const on=walk?l.walk:l.color==='green';
      assert(!(on&&restriction(lock,edge,walk?'walk':'straight')));
      if(!walk){assert(!(r.color==='red'&&l.color==='yellow'));r.color=l.color;}
      if(on)r.start??=k;
      else if(r.start){
        const n=k-r.start;
        if(n>=(walk?6:12)*hz){r.total+=n;r.gap=Math.max(r.gap,r.start-r.last);r.last=k;}
        r.spans.push([r.start/hz,n/hz]);r.start=null;
      }
    }
  }
  const end=600*hz+1;
  for(let i=0;i<rows.length;i++){
    const r=rows[i],minimum=i<4?12:6;
    if(r.start && end-r.start>=minimum*hz){
      r.total+=end-r.start;r.gap=Math.max(r.gap,r.start-r.last);r.last=end;
    }
    r.gap=Math.max(r.gap,end-r.last);
    assert(r.gap<=(i<4?1:2)*signals.nodes.get(node).cycle*hz+1,
      `no service for ${r.gap/hz} s on ${i}: ${JSON.stringify(r.spans)}`);
    for(const [start,span] of r.spans)if(start>dt)assert(span>=minimum,
      `unusable ${span}s service on ${i} at ${start}`);
    if(i>=4)assert(r.spans.filter(([start,n])=>start>dt&&n>=minimum).length>=3);
  }
  assert(rows[1].total>=216*hz && rows[3].total>=262*hz,'compatible straights');
  assert(rows[0].total>=146*hz && rows[2].total>=120*hz,'conflicting straights');
  for(const r of trips)if(r.at<=480)assert(r.clear,JSON.stringify(r));
  console.log('PASS controller; effective seconds, longest gap:',rows.map(r=>
    [+(r.total/hz).toFixed(2),+(r.gap/hz).toFixed(2)]));
}
timetable();
