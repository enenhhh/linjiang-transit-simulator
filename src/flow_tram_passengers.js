// A scheduled departure owns the same real manifest from far/near logic.
import {T1,stops,endIndex,SPEC} from './tram/ops.js';
const seats=44,doors=4,stopIds=stops.map(s=>'tram:'+s.id),id=i=>stopIds[i];
export class FlowTramPassengers {
 constructor(network,flow){
  this.network=network;this.flow=flow;this.access=new Set(network.city.tramPedAccess.map(a=>a.station));
  for(const dir of [1,-1]){
   const svc=flow.net?.serviceById.get('tram:T1:'+dir);
   const seq=dir>0?stops:stops.slice().reverse(),times=seq.map(st=>dir>0?st.a:st.b);
   if(!svc||svc.mode!=='tram'||svc.stops.length!==stops.length||svc.capacity!==SPEC.capacity||svc.seats!==seats||
    svc.departures.length!==T1.departures.length||svc.departures.some((t,i)=>t!==T1.departures[i]*60)||
    svc.stops.some((stop,i)=>stop!=='tram:'+seq[i].id)||
    svc.travelSec.length!==seq.length-1||svc.travelSec.some((t,i)=>Math.abs(t-(times[i+1]-times[i])*network.serviceScale)>.001))
    throw Error('bound T1 manifest graph missing or incompatible');
  }
  flow.enablePhysicalTram(network);
  flow.tramScale??=network.serviceScale;
  for(const q of network.queues)q.fill(0);
  this.nextQueue=0;
 }
 // The original published schedule remains on the physical run. For
 // routing, project only unvisited platforms from the actual section.
 projection(){
  const net=this.network,active=[];
  for(const car of net.live){
   if(!car.tripId||car.finished)continue;
   const s=stops[car.i],dir=car.dir,ix=this.index(car.i,dir);
   const offset=st=>dir>0?st.a:st.b;
   let age=offset(s),first=ix;
   if(car.phase==='run'&&ix>0){
    const prev=stops[car.i-dir];
    const fraction=Math.min(1,Math.abs(s.s-car.s)/Math.abs(s.s-prev.s));
    age-=fraction*(offset(s)-offset(prev)-prev.wait);
   }else if(car.visited){
    first++;
    const doors=car.phase==='closing'?car.door*1.65:car.phase==='ready'?0:Math.max(0,car.hold)+1.65;
    age+=s.wait-doors;
   }
   active.push([car.serviceId,age,first]);
  }
  return {at:net.absoluteSeconds,active};
 }
 info(run){return {service:run.serviceId,vehicle:run.tripId,departure:run.plannedDepartureSec,mode:'tram',line:'T1',dir:run.dir,capacity:SPEC.capacity,seats,doors};}
 index(i,dir){return dir>0?i:stops.length-1-i}
 claim(car,run,time){
  this.flow.queuePhysicalTram(time,'claim',{...this.info(run),stopIndex:this.index(car.i,run.dir)},state=>{if(car.tripId===run.tripId)car.load=state.onboard;});
 }
 awaitOpen(car){
  const run=this.network.runs.get(car.tripId);
  if(!run||run.state!=='active'||run.entityId!==car.entityId||car.dir!==run.dir){car.load=0;car.ledgerPending=false;return;}
  if(!car._ledgerVisited?.has(car.i))car.ledgerPending=true;
 }
 open(car,run,i,time){
  if(car.tripId!==run.tripId||car.entityId!==run.entityId||run.dir!==car.dir||car.i!==i||car.v>.001||car.door<.999||car.phase!=='open'||Math.abs(car.s-stops[i].s)>.05)throw Error('physical tram exchange not at actual open door');
  const visited=car._ledgerVisited??=new Set();if(visited.has(i))return;visited.add(i);
  const ix=this.index(i,run.dir),terminal=i===endIndex(run.dir),visitId=run.tripId+':'+ix;
  this.flow.queuePhysicalTram(time,'open',{...this.info(run),stop:id(i),stopIndex:ix,eventId:visitId+':open',visitId,phase:'both',boardAllowed:this.access.has(i)&&!terminal,alightAllowed:this.access.has(i)||terminal,terminal},state=>{
   if(car.tripId!==run.tripId)return;
   car.load=state.onboard;car.board=state.boarded;car.alight=state.alighted;
   if(state.boarded||state.alighted){car.hold=Math.max(car.hold,state.dwell);car.initial=Math.max(car.initial||0,car.hold);}
   car.ledgerPending=false;
  });
 }
 finish(run,time){this.flow.queuePhysicalTram(time,'finish',{...this.info(run),stop:id(endIndex(run.dir))});}
 updateQueues(){
  if(this.network.time<this.nextQueue)return;this.nextQueue=this.network.time+.5;
  for(let i=0;i<stops.length;i++){
   const q=this.network.queues[i],accessible=this.access.has(i);
   q[0]=accessible?this.flow.waiting(id(i),'tram:T1:1'):0;
   q[1]=accessible?this.flow.waiting(id(i),'tram:T1:-1'):0;
  }
 }
}
