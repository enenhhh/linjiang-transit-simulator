// 60Hz actual controllers; deterministic boundary arrivals; no ambient/manual route shortcuts.
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from'node:url';
const[root,sites='13334,10366,13366',out='result.json']=process.argv.slice(2),mod=x=>import(pathToFileURL(path.resolve(root,'src',x+'.js')));const [{buildCitySteps},{Traffic},{SignalSystem},{getApproachLanes,maxUsableLane},{tuneCarDriver}]=await Promise.all(['city','traffic','signals','lane_rules','road_driver'].map(mod));
const h=fs.readFileSync(process.env.PLAN_HTML || path.resolve(root,'dist_single/index.html'),'utf8'),k=h.indexOf('{"seed":20261029,"routes":'),g=buildCitySteps(20261029,false,{plan:JSON.parse(h.slice(k,h.indexOf("')",k)))});let q;do{q=g.next()}while(!q.done);const c=q.value;
const dt=1/60, all=[],seed=+(process.env.SEED||7331),light=process.env.FLOW==='light';
const overlap=(a,b)=>{let d=b.h-a.h,dx=b.x-a.x,dz=b.z-a.z,co=Math.abs(Math.cos(d)),si=Math.abs(Math.sin(d)),fun=(p,q)=>Math.max(Math.abs(dx*Math.sin(p.h)+dz*Math.cos(p.h))-(p.len+q.len*co+q.wid*si)/2,Math.abs(dx*Math.cos(p.h)-dz*Math.sin(p.h))-(p.wid+q.wid*co+q.len*si)/2);return Math.max(fun(a,b),fun(b,a));};
for(const id of sites.split(',').map(Number)){
 const e=c.edges[id],dir=id===13366?-1:1,U=c.usableLength(e),ap=getApproachLanes(c,e,dir),node=ap.nodeId,r=ap.exits.find(x=>x.turn==='right'),st=ap.exits.find(x=>x.turn==='straight');
 if(!r||!st)throw Error('missing test movements '+id);
 let rng=seed;Math.random=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/2**32);
 const sg=new SignalSystem(c,seed),T=new Traffic(null,c,sg,{driverSeed:seed,maxBuses:0,maxCars:0,maxBikes:0,maxPeds:0,passengerRate:0,busPriority:false});
 T.busLanePeak=true;
 const line={id:c.lines.length,name:'同需求测试线路',type:'normal',stops:[],stopsBack:[],loop:false,legs:[{edge:e.id,dirSign:dir},{edge:st.edgeId,dirSign:st.dirSign}]};c.lines.push(line);
 const bg=T._routeGeo(line.id,false),L=bg.lines.find(l=>l.node===node),last=e.lanes-1,travel={right:[],bus:[],straight:[]},pending=[],demand=[],live=new Map(),wrong=[],illegal=[],contacts=new Map();let serial=0;
 // Real-world arrival sequence approximately 8-12 cars in general lanes plus a bus every 18 seconds.
 for(let t=0;t<75;t+=(light?12:9))demand.push({id:++serial,t,kind:'right',lane:last-1,exit:r.edgeId,dir:r.dirSign});
 for(let t=2;t<75;t+=(light?17:11))demand.push({id:++serial,t,kind:'straight',lane:last-1,exit:st.edgeId,dir:st.dirSign});
 for(let t=4;t<75;t+=(light?36:18))demand.push({id:++serial,t,kind:'bus',lane:last,exit:st.edgeId,dir:st.dirSign});
 demand.sort((a,b)=>a.t-b.t||a.id-b.id);let ai=0,borrowed=0,missed=0,highest=0,hard=0,red=0;
 function admit(d,now){
   const s=9,kind=d.kind,sz=kind==='bus'?12:4.65,wid=kind==='bus'?2.55:1.82,p=c.laneCenter(e,dir,d.lane,s);
   for(const a of [...T.cars,...T.buses]){if(Math.hypot(a.x-p.x,a.z-p.z)<(a.len+sz)/2+4 && Math.abs((a.x-p.x)*Math.cos(p.h)-(a.z-p.z)*Math.sin(p.h))<(a.wid+wid)/2+1)return false;}
   let a;
   if(kind==='bus'){a=T._addBus(line,false,L.s-(U-s),0,'b12','auto',{pace:5,lane:5,horn:5});a.v=8;a.laneCooldown=100;T._placeBus(a);}
   else{a={id:d.id,e,dir,lane:d.lane,lanePos:d.lane,len:sz,wid,v:8,acc:0,vf:1,type:'car',kind:'sedan',s,mode:'lane',latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:0,roll:0,route:[{edge:d.exit,dirSign:d.dir}],P:{v0:1,T:1.6,s0:2,a:1.6,b:2,p:.3,th:.3,cool:10,honk:3.5,yellow:'smart',jUp:2,jDn:2.5}};T._drivers.take(a,'auto',{pace:5,lane:5,horn:5});tuneCarDriver(a);T._decide(a);T._place(a);T.cars.push(a);}
   live.set(a,{d,birth:now,stop:0,lastV:a.v,borrow:false,prevLane:a.lanePos??last});return true;
 }
 for(let i=1;i<=180/dt;i++){
  let now=i*dt;
  while(demand[ai]?.t<=now)pending.push(demand[ai++]);
  for(let j=0;j<pending.length;){if(admit(pending[j],now))pending.splice(j,1);else j++;}
  T.time+=dt;T._tod=8;T._dt=dt;T.roadControl.advance(dt);sg.update(dt);T._rebuildHash(null);
  for(const a of T.cars){if(a.mode==='lane')T._updateLaneAgent(a,dt,{weather:'clear',timeOfDay:8});else T._updateTurnAgent(a,dt,{weather:'clear',timeOfDay:8});T._place(a);}
  for(const b of T.buses)T._updateBus(b,dt,{weather:'clear',timeOfDay:8});
  let actors=[...T.cars,...T.buses];highest=Math.max(highest,actors.length+pending.length);
  for(let j=0;j<actors.length;j++)for(let k=j+1;k<actors.length;k++){
    const a=actors[j],b=actors[k];if(Math.hypot(a.x-b.x,a.z-b.z)>(a.len+b.len)/2+3)continue;const p=overlap(a,b);
    if(p<-.1){const ids=[a.id,b.id].sort().join('/'),prev=contacts.get(ids);if(prev)prev.peak=Math.max(prev.peak,-p);else contacts.set(ids,{a:a.id,b:b.id,t:now,peak:-p});}
  }
  for(const a of actors){const v=live.get(a),d=v.d;v.stop+=a.v<.25?dt:0;if(v.lastV-a.v>2&&a.v<.25)hard++;v.lastV=a.v;
    if(d.kind!=='bus' && a.e===e && a.dir===dir&&a.mode==='lane' && a.lanePos>last-.5){
     if(!v.borrow){v.borrow=true;borrowed++;if(d.kind!=='right'||!ap.sharedRight||U-a.s>ap.sharedRight.start+.25||U-a.s<ap.sharedRight.guide-.25)illegal.push({id:d.id,t:now,kind:d.kind,dist:U-a.s,phase:a.lc?.phase});}
    }
    const passed=d.kind==='bus'?a.s>L.sExit+a.len/2+4:a.mode==='lane'&&a.e.id!==e.id&&a.s>Math.min(12,c.usableLength(a.e)*.7);
    if(!passed)continue;
    if(d.kind!=='bus'&&(a.e.id!==d.exit||a.dir!==d.dir))wrong.push({id:d.id,kind:d.kind,wanted:d.exit,actual:a.e.id,t:now});
    else travel[d.kind].push({id:d.id,total:now-d.t,queue:v.stop+v.birth-d.t,borrow:v.borrow});
    T._rcRelease(a);const list=d.kind==='bus'?T.buses:T.cars;list.splice(list.indexOf(a),1);live.delete(a);
  }
 }
 const metrics={};for(const d of ['right','straight','bus']){const r=travel[d];const doneIds=new Set(r.map(x=>x.id));const avg=k=>r.length?r.reduce((s,x)=>s+x[k],0)/r.length:null;metrics[d]={demand:demand.filter(x=>x.kind===d).length,done:r.length,
      unresolved:demand.filter(x=>x.kind===d&&!doneIds.has(x.id)).length,
      cappedTotal:r.reduce((a,x)=>a+x.total,0)+demand.filter(x=>x.kind===d&&!doneIds.has(x.id)).reduce((a,x)=>a+180-x.t,0),meanTravel:avg('total'),meanQueue:avg('queue'),p95:r.map(x=>x.total).sort((a,b)=>a-b)[Math.max(0,Math.ceil(r.length*.95)-1)]??null,undrained:[...live.values()].filter(x=>x.d.kind===d).length+pending.filter(x=>x.kind===d).length};}
 const result={edge:id,dir,node,dt,seed,profile:light?'light':'busy',shared:ap.sharedRight??null,demand,metrics,travel,illegal,wrong,contacts:[...contacts.values()],hard,borrowed,highest,pending,live:[...live].map(([a,v])=>({id:v.d.id,kind:v.d.kind,e:a.e?.id??a.roadEdge,v:a.v,s:a.s,lane:a.lane,route:a.decision?.tt}))};
 all.push(result);console.log(JSON.stringify({edge:id,shared:!!ap.sharedRight,metrics,borrowed,illegal:illegal.length,wrong:wrong.length,contacts:contacts.size,hard,live:result.live.length}));c.lines.pop();
}
fs.writeFileSync(out,JSON.stringify(all,null,2));
