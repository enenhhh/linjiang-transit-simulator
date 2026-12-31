// Real production visual frame boundaries. No world build or WebGL.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {FlowBusPassengers} from '../src/flow_bus_passengers.js';
import {World} from '../src/world.js';
import {Traffic} from '../src/traffic.js';
import {MetroView} from '../src/metro/render.js';
import {SIM_DT,SimTickClock} from '../src/sim_tick_clock.js';
import {pacedLoop} from '../src/frame_pacing.js';
const hook=registerHooks({load(url,ctx,next){return url.endsWith('.css')?{format:'module',source:'',shortCircuit:true}:next(url,ctx);}});
const {Game}=await import('../src/game.js');
const {ExploreGame}=await import('../src/explore.js');
hook.deregister();
const noop=()=>{};
function passenger() {
 const walker={id:4,x:0,z:0,h:0,t:2,v:3,phase:0};
 const buses=[1,2].map(id=>({bus:{id,h:0},doors:true,stop:0,exiting:[],feed:id===1?[{sourceId:2,id:10}]:[]}));
 const calls={begin:0,end:[],add:[],claims:0,doors:0};
 return Object.assign(Object.create(FlowBusPassengers.prototype),{
   scene:{},calls,time:0,posStamp:{x:0,z:0},nextView:1e3,buses:new Map(buses.map(p=>[p.bus.id,p])),walkers:[walker],
   _claim(){calls.claims++},_tickDoors(){calls.doors++},_activeDrawRiders:new Set(),_doorDrawByStop:new Map(),
   near:[{id:0,x:0,z:0}],waiting:[[{id:1,x:0,z:0,h:0,y:0,seed:3,umb:true},{id:2,x:1,z:1}]],
   _platforms:noop,_platformPath:b=>({approach:{x:b.id===1?20:0,z:0}}),
   lod:{begin(){calls.begin++},add(m){calls.add.push({...m})},end(x,z){calls.end.push([x,z])}}
 });
}
const step=(p,i)=>{p.clockSynced=true;p.update(SIM_DT,{player:{x:i,z:-i},weather:'rain',buses:[{id:1}]});};
{
 const p=passenger(),q=passenger();p.beginVisualFrame();
 for(let i=1;i<=3;i++){step(p,i);step(q,i);assert.equal(p.calls.begin,0);}
 assert.equal(p.calls.claims,q.calls.claims);assert.equal(p.calls.doors,6);assert.deepEqual(p.walkers,q.walkers);
 p.finishVisualFrame();assert.deepEqual(p.calls.end,[[3,-3]]);assert.equal(p.calls.begin,1);
 assert.deepEqual(p.calls.add,q.calls.add.slice(-p.calls.add.length));
 p.beginVisualFrame();p.finishVisualFrame();assert.equal(p.calls.begin,1);
}
for(const T of [Game,ExploreGame]){
 const p=passenger(),world=Object.create(World.prototype),view=Object.create(MetroView.prototype),traffic=Object.create(Traffic.prototype);
 let frames=0,ticks=0,raw=.05;
 const camera={position:{x:0}},seen=[];
 const host=Object.assign(Object.create(T.prototype),{
   world,traffic,metroView:view,passengers:p,settings:{},fpsN:0,fpsAcc:0,paused:false,ended:false,camera,rig:{update:noop},
   mesh:{userData:{}},phys:{x:0,z:0},input:{pollPad:noop,poll:noop,pollPause:noop},aq:{tick:noop},
   clock:{getDelta:()=>raw},player:{x:0,z:0},state:{name:'walk',updateCamera:noop},metroOps:{update:noop},
   update(dt){assert.equal(dt,SIM_DT);assert(p._collectPaxVisuals);step(p,++ticks);camera.position.x=ticks},
   updateMirror:()=>false,renderer:{render(){assert.equal(view._frameBuildBudget,null);assert.equal(world._frameBuildBudget,null);assert.equal(p._collectPaxVisuals,false);frames++}}});
 world.updateMobileShadows=noop;view.update=(dt,c)=>{assert.equal(c,camera);seen.push([dt,camera.position.x])};
 host.frame();assert.equal(ticks,3);assert.equal(p.calls.begin,1);
 raw=.5;host.frame();assert.equal(ticks,9);assert.equal(p.calls.begin,2);assert(host.simClock.pendingSeconds>.39);
 host.paused=true;host.frame();assert.equal(ticks,9);assert.equal(p.calls.begin,2);
 host.paused=false;raw=0;host.frame();assert.equal(ticks,15);assert.equal(p.calls.begin,3);
 while(host.simClock.pendingSeconds>=SIM_DT-1e-10)host.frame();
 assert.equal(host.simClock.ticks,33,'all active .55 seconds preserved');
 assert.equal(host.simClock.pendingSeconds<1e-9,true);
 console.log(T.name,{ticks:host.simClock.ticks,paxPresentations:p.calls.begin,frames,metroPresentations:seen.length,remaining:host.simClock.pendingSeconds});
}
for(const refresh of [60,90,120,144])for(const fpsLimit of [0,30,40,60]){
 let t=0,last=0;
 const clock=new SimTickClock(),host={renderer:{xr:{}},settings:{fpsLimit},frame(){clock.advance((t-last)/1000,noop);last=t;}};
 const run=pacedLoop(host);
 for(let n=0;n<=refresh*3;n++){t=n*1000/refresh;run(t)}
 // The live presentation cap may skip the last callback, but doesn't read or
 // discard its time. Advancing an uncapped next frame repays every tick.
 host.settings.fpsLimit=0;t=3000;run(t);
 assert.equal(clock.ticks,180,[refresh,fpsLimit]);assert(clock.pendingSeconds<1e-9);
}
console.log('PASS all physics debt retained; per-step boarding and per-frame views; 16 optional cap combinations');
