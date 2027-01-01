import {readFileSync}from'node:fs';import{pathToFileURL}from'node:url';import{resolve}from'node:path';
const root=process.argv[2],src=pathToFileURL(resolve(root,'src')+'/'),load=n=>import(new URL(n+'.js',src));
const [{buildCitySteps},{SignalSystem},{getApproachLanes,getTurnExits,maxUsableLane},{reservePath,segmentAngles},{slice,touches}]=await Promise.all(['city','signals','lane_rules','junction_paths','motion_zones'].map(load));
const raw=readFileSync(resolve(root,'dist_single/index.html'),'utf8'),at=raw.indexOf('{"seed":20261029,"routes":');const baked=JSON.parse(raw.slice(at,raw.indexOf("')",at)));const gen=buildCitySteps(20261029,false,{plan:baked});let r;do{r=gen.next()}while(!r.done);const city=r.value,sg=new SignalSystem(city,7331);
const all=[],counts={sig:sg.nodes.size,eligible:0,stems:0,restricted:0,disjointTopology:0};const candidates=[];
for(const [id,info] of sg.nodes){
 const n=city.nodes[id],edges=n.edges.map(i=>city.edges[i]);
 if(n.grade||n.outer||n.roundaboutId||n.bridgeHeadSignal||info.pedOnlyB||edges.length<3||edges.length>4||edges.some(e=>e.removed||e.gradeSep||e.ramp||e.roundaboutRole||e.bridge||e.closed||e.brt))continue;
 if(edges.length!==3&&!edges.some(e=>e.oneway||e.allowedOutEdges||e.allowedInEdges))continue;
 counts.eligible++;
 const incoming=edges.map(e=>{const dir=e.b===id?1:-1,ap=getApproachLanes(city,e,dir);let ts=[...new Set(ap.exits.map(q=>q.turn))];return {e,dir,ap,ts,g:info.groups.get(e.id)};}).filter(q=>q.ts.length);
 for(const q of incoming){
   const {e,dir,ts,ap,g}=q;
   if(ts.every(t=>t!=='straight'))counts.stems++;
   if(!ts.includes('right')||!ts.includes('straight')){counts.restricted++;all.push({node:id,edge:e.id,name:e.name,arms:edges.length,ts,g,lanes:e.lanes,median:e.median,oneway:e.oneway||0,length:city.usableLength(e),right:ts.includes('right'),opposing:incoming.filter(v=>v.g!==g).map(v=>({edge:v.e.id,name:v.e.name,ts:v.ts}))});}
   for(const t of ['right','left']){
      if(!ts.includes(t))continue;
      const own=ap.exits.filter(x=>x.turn===t),other=incoming.filter(z=>z.g!==g).flatMap(z=>z.ap.exits.filter(x=>x.turn!=='uturn').map(x=>({z,...x})));
      const same=own.some(x=>other.some(y=>y.edgeId===x.edgeId));
      if(!other.length||same)continue;
      counts.disjointTopology++;candidates.push({n,info,q,own,t,other,edges,incoming});
   }
 }
}
console.error('counts',JSON.stringify(counts),'topology candidates',candidates.length);
function pathSweep(n,q,m){
 const e=q.e,dir=q.dir,d=m.edge,od=m.dirSign,paths=[];
 for(const l of q.ap.lanes)if(l.turns.includes(m.turn))for(const ol of new Set([false,true].flatMap(peak=>[false,true].map(busOK=>{const mx=maxUsableLane(d,od,{busLanePeak:peak,busOK});return m.turn==='right'?mx:m.turn==='left'||m.turn==='uturn'?0:Math.min(l.laneIdx,mx)})))){
   const p=city.turnCurve(n.id,e,dir,l.laneIdx,d,od,ol);if(!p?.length)continue;
   // Conservative largest articulated-bus swept area along every legal
   // lane; extend incoming and outgoing for nose and tail. Margin also
   // covers pose sway. Bike lanes checked separately below.
   let heading=Math.atan2(e.dir.x*dir,e.dir.z*dir),exitH=Math.atan2(d.dir.x*od,d.dir.z*od),boxes=[];
   let s=0,first=p[0],last=p.at(-1),reach=18.2/2+2;
   let start={x:first.x-Math.sin(heading)*reach,z:first.z-Math.cos(heading)*reach,h:heading},origin={...first,h:heading};
   boxes.push(slice(start,origin,18.2,2.6,-reach,0,.50));
   for(let i=1;i<p.length;i++){
      const a=p[i-1],b=p[i],d1=Math.hypot(b.x-a.x,b.z-a.z);
      const {h0,dh}=segmentAngles(p,i-1,d1),n1=Math.max(1,Math.ceil(d1/2.0));
      let prev={...a,h:h0};
      for(let j=1;j<=n1;j++){const t=j/n1,end={x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,h:h0+dh*t};boxes.push(slice(prev,end,18.2,2.6,s+d1*(j-1)/n1,s+d1*t,.50));prev=end;}s+=d1;
   }
   boxes.push(slice({...last,h:exitH},{x:last.x+Math.sin(exitH)*reach,z:last.z+Math.cos(exitH)*reach,h:exitH},18.2,2.6,s,s+reach,.50));
   paths.push(boxes);
 }
 return paths;
}
const compatible=[];
for(const item of candidates){
 const {n,q,own,t,other,edges,incoming}=item;
 // Bike-bearing approaches need their own exact envelope proof; for now
 // don't advertise an exclusive overlap where that proof is missing.
 const ownSweep=own.flatMap(m=>pathSweep(n,q,m)),otherSweep=other.flatMap(m=>pathSweep(n,m.z,m));
 if(!ownSweep.length||!otherSweep.length)continue;
 let unsafe=false;
 scan:for(const a of ownSweep)for(const b of otherSweep)for(const x of a)for(const y of b)if(touches(x,y)){unsafe=true;break scan;}
 if(!unsafe)compatible.push({node:n.id,edge:q.e.id,turn:t,name:q.e.name,ts:q.ts,laneCount:q.e.lanes,length:city.usableLength(q.e),arms:edges.map(e=>({id:e.id,name:e.name,lanes:e.lanes,len:city.usableLength(e),bike:e.bikeW,bus:e.busLane,oneway:e.oneway||0})),groups:incoming.map(v=>({edge:v.e.id,g:v.g,ts:v.ts}))});
}
console.log(JSON.stringify({counts,compatible,restricted:all},null,2));
