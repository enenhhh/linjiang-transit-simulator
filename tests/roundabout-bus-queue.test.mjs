import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';import assert from 'node:assert/strict';
const root=(process.argv[2]?pathToFileURL(resolve(process.argv[2],'src')+'/'):new URL('../src/',import.meta.url)),load=n=>import(new URL(n+'.js',root));
const [{buildCity},{Traffic},{SignalSystem}]=await Promise.all(['city','traffic','signals'].map(load)),c=buildCity(20261029);
const lines=c.lines.filter(l=>l.legs?.some(k=>c.edges[k.edge].roundaboutRole==='ring'));
console.log(JSON.stringify({realLines:lines.map(l=>l.name)}));
for(const dir of ['in','out']){
 const t=new Traffic(null,c,new SignalSystem(c),{driverSeed:7331,maxCars:0,maxBuses:0,maxBikes:0,maxPeds:0});
 const l=lines[0];if(!l) break;
 const b=t.addRideBus(l.id,'normal','b12',false);
 const L=b.geo.lines.find(q=>c.nodes[q.node].roundaboutRole==='junction' && 
   (dir==='in'?c.edges[q.edge].roundaboutRole==='approach':c.edges[q.edgeOut].roundaboutRole==='approach'));
 assert(L,dir);
 const s=L.s-b.len/2-.3-9;Object.assign(b,{s,v:3,pi:0,stopIdx:b.geo.stopAt.findIndex(q=>q.s>s),skipChance:0});t._placeBus(b);
 const edge=c.edges[L.edgeOut];const off=L.tt==='straight'?b.laneStep:L.tt==='left'&&L.offIn< -1?L.offOut:0;
 const lane=Math.max(0,Math.min(edge.lanes-1,Math.round(edge.lanes-1+(off||0)/edge.laneWidth)));
 const fixed={...c.laneCenter(edge,L.dirOut,lane,4),len:7.2,wid:2.3,speed:0};t.extraObstacles.push(fixed);
 let min=Infinity,halt=0,after;const dt=.1;for(let i=0;i<550;i++){
  if(i===150)t.extraObstacles.length=0;
  t.time+=dt;t._dt=dt;t.signals.update(dt);t._rebuildHash(null);t._updateBus(b,dt,{weather:'clear',timeOfDay:12});
  if(i<150){min=Math.min(min,L.s-b.s-b.len/2-.3);if(b.v<.15)halt+=dt;}
  else if(b.s>L.sExit+4){after=t.time-15;break;}
 }
 console.log(JSON.stringify({kind:dir,line:l.name,min:+min.toFixed(2),halt:+halt.toFixed(2),after,entry:c.edges[L.edge].id,exit:L.edgeOut}));assert(min>=-.05 && halt>4&& after>0);
}
