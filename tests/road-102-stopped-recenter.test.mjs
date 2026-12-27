import assert from 'node:assert/strict';import {pathToFileURL,fileURLToPath}from'node:url';import{resolve}from'node:path';
// Reverse 102, 1793, 08:00 original replay, sampled junction 1290.
// B12 recoverable partial lane offset. The staged 12s impediments do not
// alter the production optimizer/motion. Green selected from real SignalSystem;
// only the forced-red engineering variant overrides actual phase in the fixture.
const argv=process.argv.slice(2);
const candidate=argv.find(a=>!a.startsWith('--'))||fileURLToPath(new URL('..',import.meta.url));
const baseline=argv.find(a=>a.startsWith('--baseline='))?.slice(11);
const paths=baseline?[baseline,candidate]:[candidate];const load=(r,m)=>import(pathToFileURL(resolve(r,'src',m+'.js')));
const {buildCity}=await load(candidate,'city'),c=buildCity(20261029),l=c.lines.find(l=>l.name==='102路');
function pos(x){return typeof x==='number'?+x.toFixed(3):x}
for (const root of paths){
 const [{Traffic},{SignalSystem}]=await Promise.all(['traffic','signals'].map(m=>load(root,m)));
 for(const kind of ['recenter','leftThere','settled','frontBlock','sideBlock','rearBlock','pedBlock','red','tightRoom']){
  const dt=.1,sg=new SignalSystem(c), T=new Traffic(null,c,sg,{driverSeed:1793,maxBuses:0,maxPeds:0,maxBikes:0,maxCars:0,busPriority:false});
  const b=T._addBus(l,true,2,0,'b12','auto',{pace:7,lane:9,horn:5});b.ride=true;const g=b.geo,i=g.lines.findIndex(q=>q.node===1290),L=g.lines[i];
  const e=c.edges[L.edge];assert(L&&e.id===539);
  const s=L.s-6.3-10.605483996978545+(kind==='tightRoom'?4:0), off=-3.9073188553041622, lw=e.laneWidth;
  const startStep=kind==='leftThere'?L.offIn:kind==='settled'?off:Math.round(off/lw)*lw;
  Object.assign(b,{s,speed:0,v:0,acc:0,pi:0,stopIdx:g.stopAt.length-1,skipChance:0,
    laneOffset:off,laneStep:startStep,_lcWait:.1,_latV:0,_yawOff:.063});
  T._placeBus(b);
  const target=c.laneCenter(e,L.dirIn,Math.round(e.lanes-1+startStep/lw),c.usableLength(e) - b.len*.5 - .3 - 10.605483996978545 + 9.65);
  const key=L.node+':'+L.edge;
  if(kind==='frontBlock')T.extraObstacles.push({x:b.x+Math.sin(b.h)*9.65,z:b.z+Math.cos(b.h)*9.65,h:b.h,len:4.65,wid:1.88,speed:0});
  if(kind==='sideBlock')T.extraObstacles.push({...target,len:4.65,wid:1.88,speed:0});
  if(kind==='rearBlock')T.extraObstacles.push({x:b.x-Math.sin(b.h)*9.6,z:b.z-Math.cos(b.h)*9.6,h:b.h,len:4.65,wid:1.88,speed:0});
  if(kind==='pedBlock'){
   const w=T._cwState(key); w.peds.push({off:T._latOn(e,b.x,b.z),offV:.1});T.cwOcc.set(key,1);
  }
  // Select an observed green from the real signal controller. Red case holds
  // only the recorded signal phase (test fixture), not production motion.
  for(let k=0;k<500;k++){const q=sg.rawState(L.node,e.id);if(q?.color==='green'&&q.remain>20)break;sg.update(1);}
  assert.equal(sg.rawState(L.node,e.id)?.color,'green');
  const orig=sg.rawState.bind(sg);
  if (kind==='red')sg.rawState=(n,e)=>(n===L.node&&e===L.edge&&T.time<12)?{color:'red',remain:12-T.time}:orig(n,e);
  let acted=null, firstRoll=null, startS=b.s,cross=null, clearS=null, least=Infinity, contacts=0, minNose=Infinity, preRecoveryMoved=0;
  const samples=[];
  const watch=[], trace={}; 
  for(const f of ['_busLanePlan','_exitBlocked','_busCrossConflict','_pathYieldP']){
   const fn=T[f];T[f]=function(a,...z){const result=fn.call(this,a,...z);
    if(a===b)trace[f]=typeof result==='number'&&!Number.isFinite(result)?null:result;return result}
  }
  for(let k=0;k<650;k++) {
   T.time+=dt;T._dt=dt;sg.update(dt);T._rebuildHash(null);for(const k of Object.keys(trace))delete trace[k];
   if(k===120){T.extraObstacles.length=0;T.cwOcc.delete(key);}
   T._updateBus(b,dt,{timeOfDay:8,weather:'clear',grip:1});
   if (b.v>.2 && firstRoll==null) firstRoll=pos(T.time);
   if(k===119)clearS=pos(b.s-startS);
   if (b.s+b.len*.5>=L.s && cross==null)cross={t:pos(T.time),off:pos(b.laneOffset),light:sg.rawState(L.node,e.id)?.color};
   if (trace._busLanePlan?.recenterRoll != null && k<130)preRecoveryMoved=Math.max(preRecoveryMoved,b.v);
   for(const o of T.extraObstacles){
    const dx=o.x-b.x,dz=o.z-b.z,S=Math.abs(Math.sin(o.h-b.h)), C=Math.abs(Math.cos(o.h-b.h));
    const gap=Math.max(Math.abs(dx*Math.sin(b.h)+dz*Math.cos(b.h))-(b.len+o.len*C+o.wid*S)/2,
      Math.abs(-dx*Math.cos(b.h)+dz*Math.sin(b.h))-(b.wid+o.wid*C+o.len*S)/2);
    least=Math.min(least,gap);if(gap<-.03)contacts++;
   }
   if(k<5||k%100===0)watch.push({t:pos(T.time),s:pos(b.s),v:pos(b.v),offset:pos(b.laneOffset),step:pos(b.laneStep),
    wait:pos(b._lcWait),signal:b._waitingSignal,light:sg.rawState(L.node,e.id)?.color,why:{...trace}});
   if(b.s>L.sExit+12){acted=pos(T.time);break;}
  }
  console.log(JSON.stringify({version:root===candidate?'candidate':'baseline',kind,road:e.id,lanes:e.lanes,lw,leftGoal:L.offIn,s:pos(s),startStep,exit:acted,firstRoll,cross,whileBlockedM:clearS,recoveryMps:pos(preRecoveryMoved),minGap:pos(least),contacts,watch}));
  if(root===candidate) {
   if(['frontBlock','sideBlock','rearBlock','pedBlock','red'].includes(kind))assert(clearS===0&&acted>12&&contacts===0,kind+' guard');
   else if(kind==='tightRoom')assert(firstRoll==null,kind+' guard');
   else if(kind==='recenter')assert(acted>0&&preRecoveryMoved<.95,kind+' recovery');
  }
 }
}
