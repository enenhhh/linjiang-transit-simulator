import assert from 'node:assert/strict';import {clearPlatformVisits,indexPlatformVisit,platformDoorState,movingDoor} from '../src/metro/platform_state.js';
const stations=new Map([0,1,2,3,4].map(id=>[id,{id}]));
const dirs=['+','-','A','B'],states=['closed','closing','warning','opening','open'];let seed=7331;
const rnd=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);const trains=Array.from({length:169},(_,id)=>({id}));
const stats={frames:0,renderedGroups:0,iterationsCurrent:0,iterationsPrior:0};
function collect(list,sid,line,track,time,ref){
 let k=0,moving=false,wait=14,c=0,ids=[];
 for(const t of list){
   if(ref)stats.iterationsPrior++;else stats.iterationsCurrent++;
   if(t.stationId!==sid||t.lineId!==line||t.track!==track)continue;
   if(t.state!=='run'){
     const ph=t.doorState;
     if(ref){let d=t.doorSide||'left';if(!t.aEnd)d=d==='left'?'right':'left';
       k=d==='left'?ph.kLeft:ph.kRight;moving=[ph.left,ph.right].some(s=>['opening','closing','warning'].includes(s));
     }else{k=platformDoorState(t,ph);moving=movingDoor(ph);}ids.push(t.id);
   }
   if(t.inWindow&&t.flowExchange){wait+=Math.ceil(t.boardLeft);if(t.boardLeft>0&&time>=t.boardStart)c=(time-t.boardStart)%1;}
 }
 return {k,moving,wait,c,ids};
}
for(let f=0;f<450;f++){
 if(f%17===0){stations.delete(2);if(f%34===0)stations.set(2,{id:2});}
 const N=f%23===0?0:169,r=trains.slice(0,N);clearPlatformVisits(stations);for(const t of r){
   const v=rnd(),s=Math.floor(rnd()*7);
   Object.assign(t,{stationId:v<.70?null:s,lineId:Math.floor(rnd()*3),state:['run','dwell','layover'][Math.floor(rnd()*3)],track:dirs[Math.floor(rnd()*4)],inWindow:rnd()>.5,flowExchange:rnd()>.5,boardLeft:rnd()*10-1,boardStart:f+rnd()-.6,aEnd:rnd()>.5,doorSide:[undefined,'left','right'][Math.floor(rnd()*3)],doorState:{kLeft:rnd(),kRight:rnd(),left:states[Math.floor(rnd()*5)],right:states[Math.floor(rnd()*5)]}});
   indexPlatformVisit(stations,t);
 }
 for(const[sid,rec]of stations)for(let line=0;line<3;line++)for(const track of dirs){assert.deepEqual(collect(rec.frameTrains,sid,line,track,f,false),collect(r,sid,line,track,f,true));stats.renderedGroups++;}
 stats.frames++;
}
console.log(JSON.stringify({...stats,source:'deterministic 169-train fixture, not FPS; filtering+PSD+boarding equivalence with original whole-fleet scan, station eviction, duplicate services, run+inWindow and reverse doors'}));
