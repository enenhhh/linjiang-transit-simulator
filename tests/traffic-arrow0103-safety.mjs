import assert from 'node:assert/strict';import{readFileSync}from'node:fs';import{pathToFileURL}from'node:url';import{resolve}from'node:path';
const root=process.argv[2]||'.',src=pathToFileURL(resolve(root,'src')+'/'),load=n=>import(new URL(n+'.js',src));
const [{buildCitySteps},{Traffic},{SignalSystem},{getApproachLanes,allowedLaneIndices},{tuneCarDriver}]=await Promise.all(['city','traffic','signals','lane_rules','road_driver'].map(load));
const html=readFileSync(resolve(root,'dist_single/index.html'),'utf8'),at=html.indexOf('{"seed":20261029,"routes":');const plan=JSON.parse(html.slice(at,html.indexOf("')",at)));const gen=buildCitySteps(20261029,false,{plan});let cc;do{cc=gen.next()}while(!cc.done);const city=cc.value,c=Object.assign(Object.create(city),{busDepots:[],depots:[]});const n=c.nodes[2426];
for(const scenario of ['clear','uturn','queue','ped','bike']){
 const sg=new SignalSystem(c,7331),p=sg.nodes.get(2426).overlap,info=sg.nodes.get(2426);let rng=7331;Math.random=()=>((rng=Math.imul(1664525,rng)+1013904223>>>0)/4294967296);
 // Same original base phase: stem green, main red. Freeze only this phase
 // duration to isolate safety assumptions, actual signal and Traffic intact.
 const base=sg._groupState.bind(sg);sg._groupState=(i,g,t)=>i===info?{color:g===p.stemGroup?'green':'red',remain:100}:base(i,g,t);
 const T=new Traffic(null,c,sg,{driverSeed:7331,maxCars:0,maxBikes:0,maxBuses:0,maxPeds:0,passengerRate:0,trafficDensity:1});T._spawnBike=T._spawnCar=T._spawnPed=()=>false;const ctx={timeOfDay:12,weather:'clear',grip:1,player:{x:n.x,z:n.z,y:0,ped:true,noHash:true,h:0,len:.4,wid:.4,speed:0}};
 function car(eid,turn,id,d,v=1){const e=c.edges[eid],dir=e.b===n.id?1:-1,ap=getApproachLanes(c,e,dir),exit=ap.exits.find(q=>q.turn===turn),lane=allowedLaneIndices(ap,turn,{busLanePeak:false}).at(-1);
 const a={id,e,dir,lane,lanePos:lane,len:4.65,wid:1.88,v,vf:1,type:'car',kind:'sedan',s:c.usableLength(e)-4.65*.5-.3-d,mode:'lane',latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:3,roll:0,route:[{edge:exit.edgeId,dirSign:exit.dirSign}],P:{v0:1,T:1.5,s0:2,a:1.6,b:2,p:.3,th:.3,cool:10,honk:3.5,yellow:'smart',jUp:2,jDn:2.5}};
 T._drivers.take(a,'auto',{pace:5,lane:5,horn:5});tuneCarDriver(a);T._decide(a);T._place(a);T.cars.push(a);return a;}
 const r=car(12730,'right',101,scenario==='queue'?13:3.5,.5);
 const m=car(979,'left',102,31,7);
 if(scenario==='queue'){
  const s=r.s+8,q=c.laneCenter(r.e,r.dir,r.lane,s);
  T.extraObstacles.push({id:992,type:'car',kind:'car',mode:'lane',e:r.e,dir:r.dir,s,lane:r.lane,lanePos:r.lane,v:0,len:4.65,wid:1.88,...q});
 }
 if(scenario==='uturn'){
  const u=car(979,'uturn',103,10,0);
  T.cars.splice(T.cars.indexOf(u),1);T.extraObstacles.push({...u,kind:'car',speed:0});
 }
 if(scenario==='ped')T.setPlayerCrosswalk(n.id+':'+r.e.id);
 if(scenario==='bike'){
  const e=m.e,dir=m.dir,s=c.usableLength(e)-15,q=c.laneCenter(e,dir,0,s);
  T.extraObstacles.push({id:993,type:'bike',kind:'bike',bike:true,mode:'lane',e,dir,s,lane:0,lanePos:0,v:2,speed:2,len:1.8,wid:.65,...q});
 }
 let pass=null,arrowGreen=0,arrowRed=0,uncertain=0,zero=0,prev=r.v;
 for(let i=1;i<=18*60;i++){sg.update(1/60);T.update(1/60,ctx);const st=sg.rawState(n.id,12730,'right');if(st.arrow&&st.color==='green')arrowGreen++;if(st.arrow&&st.color==='red')arrowRed++;if(p.uncertain)uncertain++;
  if(prev>=2&&r.v<.1)zero++;prev=r.v;
  if(r.mode==='turn'||r.e.id!==12730||r.s>c.usableLength(r.e)-r.len*.5-.3){pass??=i/60;break;}
 }
 console.log(JSON.stringify({scenario,pass,arrowGreen,arrowRed,uncertain,zero,phase:p.stage,stage:p.events,redRuns:T.stats.redRuns,leftVehicle:m.e.id,stopGap:r.e.id===12730?c.usableLength(r.e)-r.s-r.len*.5-.3:null}));
 if(scenario==='clear'){assert(pass!==null);assert(arrowGreen>0);}else if(scenario==='uturn'){assert(pass===null);assert(arrowRed>0);}else if(scenario==='ped'||scenario==='queue')assert(pass===null);else if(scenario==='bike')assert.equal(arrowGreen,0);
 T.dispose();
}
