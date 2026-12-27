import assert from'node:assert/strict';import{pathToFileURL}from'node:url';import{resolve}from'node:path';
const root=process.argv[2]||'.',load=(m)=>import(pathToFileURL(resolve(root,'src',m+'.js')));const [{buildCity},{SignalSystem},{Traffic}]=await Promise.all(['city','signals','traffic'].map(load));const C=buildCity(20261029),c=Object.assign(Object.create(C),{depots:[],busDepots:[]}),line=c.lines.find(l=>l.name==='102路');
const results=new Map();
for(const mode of ['pair-visible-driver','pair-riding-avatar','pair-no-avatar','pedestrian','physical-obstacle']){
 const sg=new SignalSystem(c),T=new Traffic(null,c,sg,{driverSeed:7331,maxBuses:0,maxPeds:0,maxBikes:0,maxCars:0});
 const mk=(off,ds,wait)=>{const b=T._addBus(line,false,2,0,'b12','auto',{pace:7,lane:9,horn:5});b.ride=true;const g=b.geo,L=g.lines.find(x=>x.node===143&&x.edge===12823);assert(L);
   b.s=L.s-b.len/2-.3-19.61652642657891+ds;b.v=0;b.acc=0;b.pi=0;b.stopIdx=5;b.laneOffset=b.laneStep=off;b._lcWait=wait;b._latV=0;b._yawOff=0;b.skipChance=0;T._placeBus(b);return {b,L};};
 const pairs=[];pairs.push(mk(-7,0,57));pairs.push(mk(-10.5,.6,0));const tracked=new Map(pairs.map(x=>[x.b,{L:x.L}]));
 for(const n of ['_busLanePlan','_exitBlocked','_pathYieldP','_busCrossConflict','_busPath']){const orig=T[n];if(!orig)continue;T[n]=function(b,...x){const v=orig.call(this,b,...x),q=tracked.get(b);if(q)q[n]=Number.isFinite(v)||typeof v==='boolean'?v:v?.d!=null?{d:v.d,target:v.target,back:v.back,must:v.must,needLane:v.needLane}:null;return v;};}
 let success=[];const snap=[];for(let j=1;j<=700;j++){const dt=.1;T.time+=dt;T._dt=dt;sg.update(dt);const host=pairs[0].b;const pl=mode==='pair-no-avatar'?null:{x:host.x,z:host.z,h:host.h,y:host.y,len:mode==='pair-visible-driver'?12:.4,wid:mode==='pair-visible-driver'?2.55:.4,speed:host.v,noHash:mode==='pair-riding-avatar',ped:mode==='pedestrian'};T.player=pl;T._rebuildHash(pl);
  for(const [b,q]of tracked){T._updateBus(b,dt,{timeOfDay:8,weather:'clear',grip:1});if(b.s>q.L.sExit+12&&!success.some(z=>z.id===b.id))success.push({id:b.id,at:j/10});}
  if(j===1||j%100===0)snap.push({time:j/10,actor:[...tracked].map(([b,q])=>({id:b.id,s:b.s,at:[b.x,b.z,b.h],v:b.v,step:b.laneStep,off:b.laneOffset,wait:b._lcWait,hard:b._hardStop,signal:b._waitingSignal,py:q._pathYieldP,lead:b._plGap,exitQ:q._exitBlocked,cross:q._busCrossConflict,plan:q._busLanePlan}))});
  if(success.length===pairs.length)break;
 }
 results.set(mode,success.map(x=>x.at));
 console.log(JSON.stringify({mode,road:12823,arrived:success,stoppedAt:snap.at(-1).time}));
}

// Each case retains two real 12 m buses. The noHash object is exactly the
// passenger camera produced by explore/state_bus.js, not a third road user.
// Restoring it must not change the physical trajectory; real player/pedestrian
// objects sharing the test footprint keep all the original protective checks.
assert.deepEqual(results.get('pair-riding-avatar'),results.get('pair-no-avatar'));
assert.equal(results.get('pair-riding-avatar').length,2);
assert.equal(results.get('pair-visible-driver').length,0);
assert.equal(results.get('physical-obstacle').length,0);
assert.equal(results.get('pedestrian').length,1);
