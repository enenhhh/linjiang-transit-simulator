// Reproduce the 15.797 m reverse Route 102 connector between junctions 134 & 1299.
// 2026-12-18 release replay: regular 12 m B12 carried the rider in the 08:00 clear-weather
// run with driver seed 2419. The 18 m B18 below is an explicitly injected engineering
// stress vehicle, not a legal or scheduled Route 102 fleet assignment.
// In the fixture, no ambient producer is active. Two stationary traffic bodies occupy
// the target lane for the first 20 s, then are removed. No production motion, legal-lane,
// geometry, or signal methods are mocked. Observe stock steps .05, .10, and .20 s.
// Usage from source: node tests/road-102-short-link.test.mjs
// Usage from elsewhere: node road-102-short-link.test.mjs [candidate-root] [--baseline=project-root]
import assert from'node:assert/strict';import{fileURLToPath}from'node:url';import{pathToFileURL}from'node:url';import{resolve}from'node:path';
const load=(root,m)=>import(pathToFileURL(resolve(root,'src',m+'.js')));
const paths=process.argv.slice(2), input=paths.find(a=>!a.startsWith('--'));
const candidate=input||fileURLToPath(new URL('..',import.meta.url)), baseline=paths.find(a=>a.startsWith('--baseline='))?.slice(11);
const roots=baseline?[baseline,candidate]:[candidate];
const {buildCity}=await load(candidate,'city'),c=buildCity(20261029),l=c.lines.find(l=>l.name==='102路');
for(const root of roots){
 const [{Traffic},{SignalSystem}]=await Promise.all(['traffic','signals'].map(n=>load(root,n)));
 for(const dt of [.05,.1,.2])for(const size of ['b12','b18']){
  const sg=new SignalSystem(c);
  const t=new Traffic(null,c,sg,{driverSeed:2419,maxCars:0,maxPeds:0,maxBikes:0,maxBuses:0,busPriority:false});
  const b=t._addBus(l,true,2,-7,size,'auto',{pace:7,lane:9,horn:5});b.ride=true;
  const g=b.geo, ia=g.lines.findIndex(q=>q.node===134), A=g.lines[ia], B=g.lines[ia+1];
  assert(A.tt==='straight'&&B.node===1299&&B.tt==='left');
  const s=A.s-45;Object.assign(b,{s,v:8,pi:0,stopIdx:g.stopAt.findIndex(q=>q.s>s),skipChance:0,laneOffset:-7,laneStep:-7,laneTarget:-7});t._placeBus(b);
  const obstacle=(edge,dir,at)=>{
    const pos=c.laneCenter(edge,dir,0,at);t.extraObstacles.push({...pos,len:5,wid:1.95,speed:0});
  };
  const e=c.edges[A.edge],eB=c.edges[B.edge];obstacle(e,A.dirIn,c.usableLength(e)-8);obstacle(eB,B.dirIn,8);
  sg.update(900);
  let nose=-Infinity,enter=null,cross=null,lanes=[],overlap=0,minGap=Infinity;
  for(let i=0;i<Math.round(180/dt);i++){
    const now=(i+1)*dt;if(i===Math.round(20/dt))t.extraObstacles.length=0;
    t.time+=dt;t._dt=dt;sg.update(dt);t._rebuildHash(null);t._updateBus(b,dt,{timeOfDay:8,weather:'clear',grip:1});
    if(now<=20)nose=Math.max(nose,b.s+b.len*.5-A.s);
    if(b.s+b.len*.5>A.s && enter==null){enter=now;lanes.push(b.laneOffset);}
    if(b.s+b.len*.5>B.s && lanes.length===1)lanes.push(b.laneOffset);
    for(const o of t.extraObstacles){
      const dx=o.x-b.x,dz=o.z-b.z,S=Math.abs(Math.sin(o.h-b.h)), C=Math.abs(Math.cos(o.h-b.h));
      const mx=Math.max(Math.abs(dx*Math.sin(b.h)+dz*Math.cos(b.h))-(b.len+o.len*C+o.wid*S)/2,
        Math.abs(-dx*Math.cos(b.h)+dz*Math.sin(b.h))-(b.wid+o.wid*C+o.len*S)/2);
      minGap=Math.min(minGap,mx);if(mx<-.03)overlap++;
    }
    if(b.s>B.sExit+14){cross=now;break;}
  }
  const report={root,dt,size,len:b.len,via:A.node,turn:B.node,between:+(B.s-A.sExit).toFixed(3),nose:+nose.toFixed(2),lanes:lanes.map(x=>+x.toFixed(2)),
    cleared:cross,enter,minGap:+minGap.toFixed(3),overlap};
  console.log(JSON.stringify(report));
  if(root===candidate)assert(nose<0&&enter>20&&cross>enter&&overlap===0&&lanes[0]<-10.05,JSON.stringify(report));
 }
}
