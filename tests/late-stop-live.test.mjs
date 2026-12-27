// New platform demand only; production route, signals, berth, passenger decisions and bus motion.
// The label "tooLate" is not a permission to miss a feasible stop. Inspect safe stopping room.
import assert from 'node:assert/strict';import {pathToFileURL}from'node:url';import{resolve}from'node:path';
const root=process.argv[2]||'.',mod=n=>import(pathToFileURL(resolve(root,'src',n+'.js')));
const [{buildCity},{Traffic},{SignalSystem},{PassengerSystem},rules]=await Promise.all(['city','traffic','signals','passengers','stop_rules'].map(mod));
const C=buildCity(20261029),c=Object.assign(Object.create(C),{busDepots:[],depots:[]}),line=c.lines.find(x=>x.name==='102路');
for(const mode of ['newEligible','lateFast','full','otherLine','empty']){
 const opts={driverSeed:2419,maxBuses:0,maxCars:0,maxPeds:0,maxBikes:0,passengerRate:0,weather:'clear',timeOfDay:8};
 const sg=new SignalSystem(c),t=new Traffic(null,c,sg,opts),pax=new PassengerSystem(null,c,opts);
 const b=t._addBus(line,true,0,0,'b12','auto',{pace:7,lane:9,horn:5});b.ride=true;
 const ix=3,n=b.geo.stopAt[ix],k=n.stopId,after=b.geo.stopAt[ix+1].stopId,st=c.stops[k];
 Object.assign(b,{s:n.s-125,stopIdx:ix,pi:0,v:6,acc:0,_skip:false,_skipChecked:null});t._placeBus(b);pax.waiting[k].length=0;
 if(mode==='full')b.passengers=Array.from({length:b.capacity},(_,i)=>({id:'already'+i,dest:after}));
 let enter=null,observed=false,opened=null,boardedAt=null,passed=false,initial=null,peakBr=0;
 for(let j=1;j<=2200;j++){
  const d=n.s-b.s,wait=mode==='lateFast'?4:100;
  if(mode!=='empty'&&enter===null&&d<=wait){
   enter={d,v:b.v,room:rules.canReconsiderEmptyStop?.(b,d)??null};
   pax._queueAtPlatform({id:'arrival',stop:k,dest:after,lines:new Set([mode==='otherLine'?-1:line.id]),state:'wait',x:st.x,z:st.z,h:st.h,slot:0,seed:1,y:0,phase:0,patience:1000,wait:0,bellDone:false,missed:0});
  }
  t.time+=.1;t._dt=.1;sg.update(.1);t._rebuildHash(null);t._updateBus(b,.1,{timeOfDay:8,passengers:pax,weather:'clear',grip:1});
  if(initial===null&&b._skipChecked===k)initial=b._skip;
  if(enter&&b.s<=n.s+1)peakBr=Math.min(peakBr,b.acc);
  if(b.state==='dwell'&&b.curStop===k){observed=true; if(b.doorT>=1){opened??=j/10;pax.update(.1,{timeOfDay:8,weather:'clear',player:st,buses:[b]});if(b.passengers.some(q=>q.id==='arrival')){boardedAt=j/10;break;}}}
  if(b.stopIdx>ix){passed=true;break;}
 }
 const rec={mode,emptyAtFirst:initial,enter,opened,boardedAt,passed,waiting:pax.waiting[k].filter(p=>p.id==='arrival').length,peakBr:Math.round(peakBr*100)/100};
 console.log(JSON.stringify(rec));assert.equal(initial,mode==='full');
 if(process.env.COMPARE==='1')continue;
 if(mode==='newEligible'||mode==='lateFast'){if(mode==='newEligible')assert.equal(enter.room,true);assert(opened!==null&&boardedAt>=opened&&rec.waiting===0&&observed,'late platform arrival with braking room must receive real doors');}
 else {assert.equal(passed,true,mode);assert.equal(opened===null,mode==='full',mode);assert.equal(rec.waiting,mode==='empty'?0:1);}
 if(mode==='lateFast')assert(enter && enter.d<=4);
}
if(process.env.COMPARE!=='1'){
 const b={v:2.45,acc:0,P:{jDn:2.05},stopDecel:1.436,laneOffset:0};
 for(const [dist,v,off,ok]of [[109.17,2.45,0,true],[97.3,0,0,true],[2,15,0,false],[8,2,-7,false],[-.1,0,0,false],[1.5,0,0,true]])assert.equal(rules.canReconsiderEmptyStop({...b,v,laneOffset:off},dist),ok);
}
