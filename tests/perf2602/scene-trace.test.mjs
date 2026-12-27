import assert from 'node:assert/strict';
import {createSceneTrace,sceneTraceLines} from '../../src/local_scene_trace.js';
import {createFrameSampler,sampleText} from '../../src/local_frame_sample.js';
const g={camera:{position:{x:3,z:-71,y:1.8}},quality:'low',rig:{mode:'cab'},line:{name:'1路'},weather:'clear',simT:0,
  simClock:{ticks:0,pendingSeconds:0},renderer:{domElement:{width:949,height:438},info:{memory:{textures:8},programs:[]}},
  world:{chunks:new Map(),stats:{chunksBuilt:5}},traffic:{cars:[],buses:[{}],bikes:[],peds:[]}};
{
  const t=createSceneTrace(g);
  for(const ms of [16,202,220,98,101,90,95,99,20,210])t.record(ms,{traffic:15,stream:4});
  t.interrupt();
  for(const ms of [500,50,80])t.record(ms,{railJobs:20});
  const s=t.result();
  assert.deepEqual([s.count,s.recovered,s.unfinished,s.peakStreak,s.severe],[3,1,2,2,4]);
  assert.deepEqual(s.worst.map(x=>x.reason),['end','recovered','interrupted']);
  assert.equal(s.worst[0].peak.traffic[1],1);
  assert.equal(s.windows[0].peakMs.stream,4);assert.equal(s.windows.at(-1).peakMs.railJobs,20);
  assert.match(sceneTraceLines(s).join('\n'),/1路.*游戏坐标 3,-71/);
}
{
  const t=createSceneTrace(g,true);
  for(let i=0;i<1200;i++)t.record(25);
  t.record(210);t.interrupt();t.record(210);t.record(80);
  assert.equal(t.done,false);
  t.record(206);t.record(201);
  g.world.stats.chunksBuilt++;g.renderer.info.programs.push('new');
  for(let i=0;i<199;i++)t.record(50);
  assert.equal(t.done,false);t.record(50);assert(t.done);
  const s=t.result();
  assert.equal(s.trigger,30.91);assert(s.windows[0].at>15);
  assert(s.windows.length<=23);assert.equal(s.windows.at(-1).built,6);
  assert(!s.windows.some(x=>'peakMs' in x));
  assert.match(sceneTraceLines(s).join('\n'),/卡顿捕捉/);
}
{
  const t=createSceneTrace(g,true);
  for(let i=0;i<36000;i++)t.record(8.34);
  assert(t.done);
  const s=t.result();assert.equal(s.trigger,null);assert.equal(s.count,0);
  assert(s.windows.length<=12);assert.match(sceneTraceLines(s).join('\n'),/未触发/);
}
{
  const listeners=new Map(),doc={addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k)},calls=new Map();
  let tick=0,stored=null,host=g,ctx=0;
  const frame=dt=>{const [,f]=calls.entries().next().value;calls.clear();tick+=dt;g.simT+=0.1;f(tick)};
  const original=()=>{throw Error('must not be called')};g.renderer.render=original;g.traffic.update=original;
  g.renderer.getContext=()=>({getContextAttributes(){ctx++;return {antialias:false}},getExtension:original,readPixels:original});
  const s=createFrameSampler({doc,storage:{getItem:()=>null,setItem:(_,v)=>stored=v},activeHost:()=>host,version:'2602',
    raf:f=>(calls.set(1,f),1),cancel:i=>calls.delete(i)});
  assert.equal(calls.size+listeners.size,0);s.arm(false,true);assert(s.watching);
  frame(0);frame(550);assert.equal(g.traffic.update,original);assert.equal(g.renderer.render,original);
  for(let i=0;i<200;i++)frame(50);
  assert(!s.armed);assert.equal(ctx,2);assert.equal(calls.size+listeners.size,0);
  const saved=JSON.parse(stored);assert.equal(saved.incidents.trigger,.55);assert.equal(saved.incidents.recovered,1);
  assert.equal(saved.frame.intervals,201);assert.match(sampleText(saved),/已观察到恢复/);
  s.arm(false,true);frame(600);s.cancel();assert(!s.watching);assert.equal(calls.size+listeners.size,0);
  s.arm(false,true);frame(0);frame(501);host={...g,simT:0};frame(10);frame(100);
  assert(s.watching);for(let i=0;i<105;i++)frame(100);assert(s.watching);s.cancel();
}
console.log('PASS local scene capture: pause discontinuity, threshold, recovery, timeout, rolling context, cleanup, session change and passive GL.');
