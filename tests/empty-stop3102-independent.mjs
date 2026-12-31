import assert from 'node:assert/strict';
import {readFileSync}from'node:fs';import {pathToFileURL}from'node:url';import{resolve}from'node:path';
const root=process.argv[2]||'.',mod=n=>import(pathToFileURL(resolve(root,'src',n+'.js')));
const [{buildCitySteps},{Traffic},{SignalSystem},{PassengerSystem}]=await Promise.all(['city','traffic','signals','passengers'].map(mod));
const data=readFileSync(process.env.PLAN,'utf8'),at=data.indexOf('{"seed":20261029,"routes":'),plan=JSON.parse(data.slice(at,data.indexOf("')",at)));
const it=buildCitySteps(20261029,false,{plan});let v;do{v=it.next()}while(!v.done);const C=v.value;
const c=Object.assign(Object.create(C),{busDepots:[],depots:[]});
for(const [id,ix]of [[0,10],[193,2],[121,2]]){
 const line=c.lines.find(l=>l.id===id);
 for(const mode of ['empty','waiting','alight','full','bell']){
 const opts={driverSeed:2419,maxBuses:0,maxCars:0,maxPeds:0,maxBikes:0,passengerRate:0,weather:'clear',timeOfDay:8};
 const sg=new SignalSystem(c),t=new Traffic(null,c,sg,opts),pax=new PassengerSystem(null,c,opts);
 const b=t._addBus(line,false,0,0,'b12','auto',{pace:7,lane:9,horn:5});b.ride=true;
 const n=b.geo.stopAt[ix],k=n.stopId,after=b.geo.stopAt[ix+1].stopId,st=c.stops[k]; const district=c.districtOf(st.x,st.z);
 Object.assign(b,{s:n.s-140,stopIdx:ix,pi:0,v:9,acc:0,_skip:false,_skipChecked:null});t._placeBus(b);
 pax.waiting[k].length=0;
 // Model a player aboard in both empty and demand cases; no bell until requested.
 pax.player.bus=b;
 const addWaiting=()=>pax._queueAtPlatform({id:'arrival',stop:k,dest:after,lines:new Set([line.id]),state:'wait',x:st.x,z:st.z,h:st.h,slot:0,seed:1,y:0,phase:0,patience:1000,wait:0,bellDone:false,missed:0});
 if(mode==='full'){b.passengers=Array.from({length:b.capacity},(_,i)=>({id:'already'+i,dest:after}));addWaiting()}
 if(mode==='waiting')addWaiting();
 if(mode==='alight')b.passengers.push({id:'off',dest:k,state:'ride',seed:1,y:0,phase:0});
 if(mode==='bell'){pax.player.bellFor=k;pax._bs(b).bellFor=k;}
 let opened=null,passed=false,min=Infinity,max=0,time=0,atStop=null,brake=0;
 for(let j=1;j<=1600;j++){
  t.time+=.05;t._dt=.05;sg.update(.05);t._rebuildHash(null);t._updateBus(b,.05,{timeOfDay:8,passengers:pax,weather:'clear',grip:1});
  time=j*.05;const dist=n.s-b.s;
  if(dist<55&&dist>=-7){min=Math.min(min,b.v*3.6);max=Math.max(max,b.v*3.6);if(Math.abs(dist)<=.8)atStop=b.v*3.6;}
  brake=Math.min(brake,b.acc);
  if(b.state==='dwell'&&b.curStop===k&&b.doorT>=1){opened=time;break}
  if(b.stopIdx>ix){passed=true;break}
 }
 let rec={line:line.name,station:st.name,district:district?.name,outer:!!district?.suburb,mode,opened,passed,time:+time.toFixed(2),minKmh:+min.toFixed(2),maxKmh:+max.toFixed(2),atStop:atStop==null?null:+atStop.toFixed(2),peakBrake:+brake.toFixed(2)};
 console.log(JSON.stringify(rec));
 if(process.env.CHECK==='1'){if(['waiting','alight','bell'].includes(mode))assert(opened!==null,'demand must open doors');else assert(passed&&opened===null,'empty/full pass through');}
 }
}
