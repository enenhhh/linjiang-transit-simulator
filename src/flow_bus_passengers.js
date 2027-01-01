// Only the player and nearby pedestrian *views* live here. The queue, itinerary and
// vehicle manifest live in CityFlow, including while no vehicle mesh exists.
import { PassengerSystem, doorPath, walkToward } from './passengers.js';
import * as Models from './vehicles.js';
import { busServiceId, busStopId } from './flow_network.js';
import { getCityFlow } from './flow_system.js';
import { BusServiceClock, FLEET_CRUISE } from './bus_depot_ops.js';

const CELL=200, R=235, FILL=.34;
let session=0;
const rawStop=s=>typeof s==='number'?s:Number(String(s).split(':').at(-1));
const seqOf=(city,b)=>{const l=b.line??city.lines[b.lineId];return (b.rev?l?.stopsBack:l?.stops)??[];};
const sid=b=>busServiceId(b.lineId,!!b.rev);
const departure=b=>b.opsTrip?.plannedDeparture??b.opsTrip?.departure;
function hash(i,j){return ((Math.imul(i+1,1103515245)^Math.imul(j+17,2654435761))>>>0);}
function gridKey(x,z){return Math.floor(x/CELL)+','+Math.floor(z/CELL);}
function placeRider(out,st,z,y,i,f,c){const r=Math.floor(i/3),col=i%3,along=(z?.along??0)+(r%2?-1:1)*Math.ceil(r/2)*.64;
 const side=col*.55-(st.brt ? .95 : 1.2);
 out.x=st.x+f*along-c*side;out.y=y+(st.brt ? .20 : .08);out.z=st.z+c*along+f*side;}

export class FlowBusPassengers extends PassengerSystem {
 constructor(scene,city,settings={},factory=Models,flow=null){
   super(scene,city,settings,factory,true);
   this.routed=true;this.flow=flow;this.session=++session;this.nextVisit=0;
   this.localClock=new BusServiceClock();this.now=(settings.timeOfDay??12)*3600;
   this.near=[];this.posStamp=null;this.nextView=0;this.cells=new Map();this.drawPool=[];
   this._collectPaxVisuals=false;this._lastPaxVisualCtx=null;
   this._activeDrawRiders=new Set();this._doorDrawByStop=new Map();
   for(const st of city.stops){const k=gridKey(st.x,st.z);let list=this.cells.get(k);if(!list)this.cells.set(k,list=[]);list.push(st);}
 }
 _ensure(){
   const f=this.flow??=getCityFlow(this.city,undefined,{timeScale:this.settings.timeScale||4,scale:this.settings.passengerRate??1});
   if(!this.rateInitialized){this.rateInitialized=true;f.setDemandScale?.(this.settings.passengerRate??1);}
   return f;
 }
 setDemandScale(n){this.settings.passengerRate=n;this._ensure().setDemandScale(n);}
 sampleClock(traffic,dt,tod){
   return Number.isFinite(traffic._ops?.clock?.value)?traffic._ops.now:this.localClock.step(dt,tod,this.settings.timeScale||4,this.settings.timeMode==='fixed');
 }
 syncOperations(traffic,dt,tod,now=this.sampleClock(traffic,dt,tod)){
   this.now=now;
   const f=this._ensure();
   if(traffic._ops && this.boundOps!==traffic._ops){f.bindBusOps?.(traffic._ops);this.boundOps=traffic._ops;}
   const scale=traffic._ops?.scale ?? Math.min(4,Math.max(1,this.settings.timeScale||4));
   if(f.opts && f.opts.timeScale!==scale){
     f.retimeHandoffs?.(scale);
     f.opts.timeScale=scale;
   }
   f.advanceTo(this.now);
   // Claim only real revenue trips / an actual outbound trip. Empty/withdrawn yards
   // must not start another revenue run through the passenger adapter.
   for(const b of traffic.buses){
     if(b.inService!==false || b.opsPhase==='yard-out' || b.opsPhase==='deadhead-out' || b.depotBoarding) this._claim(b);
   }
   this.clockSynced=true;
 }
 _key(bus){return Number.isFinite(departure(bus))&&!String(bus.opsTrip?.key??'').startsWith('manual-return:')
   ? sid(bus)+'@'+departure(bus) : 'livebus:'+this.session+':'+bus.id+':'+sid(bus);}
 _claim(bus){
   const s=this._bs(bus);s.bus=bus;
   const dep=departure(bus),tripKey=bus.opsTrip?.key,rev=!!bus.rev;
   // syncOperations(), physics and the view all claim the same live trip.
   // Avoid building transient service/id strings on every fixed tick.
   // Depot replacements, retiming, direction changes and manual-return keys
   // still pass through exactly the existing release/claim transitions.
   if(s.flowKey&&s._keyBusId===bus.id&&s._keyLine===bus.lineId&&s._keyRev===rev&&Object.is(s._keyDep,dep)&&s._keyTrip===tripKey)return s;
   s._keyBusId=bus.id;s._keyLine=bus.lineId;s._keyRev=rev;s._keyDep=dep;s._keyTrip=tripKey;
   const key=this._key(bus);if(key===s.flowKey)return s;
   if(s.flowKey)this._ensure().releaseVehicle({vehicle:s.flowKey,now:this.now,terminated:!s.scheduled||s.cleanEnd});
   s.flowKey=key;bus.cabinKey=key;bus.cabinSeq=0;bus.cabinClock=this.time;s.scheduled=Number.isFinite(departure(bus));s.cleanEnd=false;
   s.visit=null;s.lastPublicIndex=-1;s.lostTargets=new Map();
   const service=sid(bus), seq=seqOf(this.city,bus);
   const type=this.V.BUS_TYPES?.[bus.typeKey];s.seats=Math.min(bus.capacity,type?.seats??Math.round(bus.capacity*.36));
   const a=this._ensure().claimVehicle({vehicle:key,mode:'bus',line:bus.lineId,dir:bus.rev?-1:1,service,
     departure:s.scheduled?departure(bus):undefined,stopIndex:bus.stopIdx??(bus.nextStopId!=null?Math.max(0,seq.indexOf(bus.nextStopId)):0),
     capacity:bus.capacity,seats:s.seats,doors:bus.doorCount===1?1:undefined,now:this.now});
   this._apply(bus,s,a);
   // The local simulation can reappear ahead of the remote timetable. Ring
   // stops still ahead are NOT overdue. The ledger reroutes at the next real curb.
   const ix=bus.ai&&Number.isInteger(bus.stopIdx)?bus.stopIdx:seq.indexOf(bus.nextStopId),next=seq[ix];
   if(next!=null&&ix>0)for(const d of a.destinations||[]){const id=rawStop(d.stop);
     if(seq.lastIndexOf(id)>=0&&seq.lastIndexOf(id)<ix)s.lostTargets.set(id,next);}
   return s;
 }
 _apply(bus,s,a){
   if(!a)return;
   // A small per-destination receipt is enough for bells, seats, load mass and 3D.
   // Reuse placeholders for a group; their identity is never used as another OD.
   const list=bus.passengers,player=this.player.bus===bus?this.player.pax:null;
   let i=0;for(const d of a.destinations||[]){
     const id=rawStop(d.stop);let p=s.destRefs?.get(id);
     if(!p){(s.destRefs??=new Map()).set(id,p={id:'od:'+id,dest:id,state:'onboard',logical:true});}
     for(let j=0;j<d.count;j++)list[i++]=p;
   }
   if(player)list[i++]=player;list.length=i;s.logical=a.onboard??(i-(player?1:0));s.seated=a.seated;s.standing=a.standing;
 }
 registerBus(bus){this._bs(bus).bus=bus;} // reverse direction may be set after prepare()
 unregisterBus(bus,clock){
   const s=this.buses.get(bus.id);if(!s)return;
   if(s.flowKey){
     const seq=seqOf(this.city,bus);
     // An eviction with unserved passengers left at open doors resumes that
     // very stop in the remote ledger. A drive between stops resumes its next
     // physical target, not an older extrapolated timetable station.
     const index=s.depotPoint||['yard-out','deadhead-out'].includes(bus.opsPhase)?0:
       ['deadhead-in','yard-in','yard-dropoff'].includes(bus.opsPhase)?seq.length:
       s.stop!=null?Math.max(0,seq.indexOf(s.stop)):Number.isInteger(bus.stopIdx)?bus.stopIdx:
       Math.max(0,s.lastPublicIndex+1);
     // Same route coordinate and physical cruise as Traffic._opsSuitVirtual.
     // Hand over only a known, moving revenue section. Never infer a run
     // from an open door, depot geometry, loop seam or a passed stop.
     const prev=bus.geo?.stopAt?.[index-1],next=bus.geo?.stopAt?.[index];
     const seconds=s.scheduled && !s.cleanEnd && s.stop==null && bus.ai &&
       bus.opsPhase==='service' && bus.state==='drive' && index>0 &&
       prev?.stopId===seq[index-1] && next?.stopId===seq[index] &&
       prev && next && bus.s>=prev.s && bus.s<next.s ?
       (next.s-bus.s)/FLEET_CRUISE : undefined;
     this.flow?.releaseVehicle({vehicle:s.flowKey,now:Number.isFinite(seconds)&&Number.isFinite(clock)?clock:this.now,nextStopIndex:index,
       remainingSeconds:seconds,timeScale:this.settings.timeScale||4,
       resumeHere:s.stop!=null && !s.depotPoint && (s.doors || bus.state==='dwell'),
       stop:s.stop==null?(s.lastStop==null?undefined:busStopId(s.lastStop)):busStopId(s.stop),
       terminated:!s.scheduled||s.cleanEnd});
   }
   s.openDoors=[];s.entering=null;s.exiting=[];s.feed=[];this.buses.delete(bus.id);
 }
 _reserved(b){return this.player.bus===b||this.player.boarding===b?1:0;}
 waitingAt(stop,line){const f=this._ensure();return (line==null?f.waiting(busStopId(stop)):f.waitingByLine(busStopId(stop),line))+(this.playerWaitsFor(stop,line)?1:0);}
 _waitFor(b,stop){return stop==null?0:this._ensure().waiting(busStopId(stop),sid(b));}
 _want(b,s,stop,all=false){let n=0;for(const p of b.passengers)if(!p.player&&(all||p.dest===stop||s.lostTargets?.get(p.dest)===stop))n++;return n;}
 onboardStats(b,stop=this.nextStopOf(b)){const s=this._claim(b);const count=b.passengers.length;
   return {count,seated:Math.min(count,s.seats),standing:Math.max(0,count-s.seats),wantStop:this._want(b,s,stop)>0||(s.bellFor!=null&&s.bellFor===stop),capacity:b.capacity,load:count/Math.max(1,b.capacity)};}
 shouldStopAt(stop,b){const o=this.onboardStats(b,stop);return o.wantStop||o.count<b.capacity&&(this._waitFor(b,stop)>0||this.playerWaitsFor(stop,b.lineId));}
 emptyStopDemandUncertain(stop,b){
   if(b.passengers.length>=b.capacity)return false;
   const f=this.flow;
   // The authoritative queue may be behind when the planner is still
   // preparing. Never infer a guaranteed empty platform from a stale view.
   return !f?.ready || f.now==null || (f.target-f.now)>Math.max(5,f.opts.timeScale||4);
 }
 _newVisit(b,stop,boardable=true){const s=this._claim(b);
   s.stop=stop;s.lineId=b.lineId;s.openDoors=[];s.doors=false;s.terminal=false;s.alightQ=[];s.exiting=[];s.entering=null;s.feed=[];
   s.dwellLimit=this.settings?.maxDwell??Math.min(84,Math.max(30,7+.87*Math.min(b.capacity,this._waitFor(b,stop))));
   s.visualId=0;s.passThrough=false;s.visitStart=this.time;s.visit='busvisit:'+this.session+':'+(++this.nextVisit);s.serial=0;s.denied=false;s.boardable=boardable;
   return s;
 }
 busArrive(b,stop){let s=this._bs(b);if(s.visit&&s.stop===stop&&!s.depotPoint&&!s.layover)return;
   s=this._newVisit(b,stop);s.depotPoint=null;s.layover=false;
   s.terminal=this._isTerminal(this.city.lines[b.lineId],stop,!!b.rev);s.cleanEnd=false;
   this._call(b,s,'alight',0); // register even a zero-exchange public stop once
   this._emit({type:'busArrive',busId:b.id,stopId:stop,waiting:this._waitFor(b,stop)});}
 busDoors(b,open){const s=this._bs(b);s.bus=b;
   const n=b.doorCount??2;let any=false;
   for(let i=0;i<n;i++){const on=Array.isArray(open)?!!open[i]:!!open;any||=on;
     if(!on&&s.openDoors[i]){s.exiting[i]=null;if(!i){s.entering=null;s.feed=[];this.cancelPlayerBoard(b);}}
     s.openDoors[i]=on;}
   s.doors=any;
 }
 _call(b,s,phase,count,denied=false,overrideStop){
   const stop=overrideStop??s.stop; if(stop==null||!s.visit)return null;
   const seq=seqOf(this.city,b),index=(b.ai&&b.geo?.stopAt?.[b.stopIdx]?.stopId===stop)?b.stopIdx:seq.indexOf(stop);
   const res=this._ensure().stopCall({vehicle:s.flowKey,service:sid(b),mode:'bus',line:b.lineId,dir:b.rev?-1:1,
     stop:busStopId(stop),stopIndex:index,now:this.now,capacity:b.capacity,seats:s.seats,reserved:this._reserved(b),
     doors:b.doorCount??2,terminal:!!s.terminal,phase,boardAllowed:phase==='board'&&s.boardable!==false,alightAllowed:phase==='alight',
     boardLimit:phase==='board'?count:0,alightLimit:phase==='alight'?count:0,countDenied:denied,
     continuation:!!s.passThrough,visitId:s.visit,eventId:s.visit+':'+(++s.serial)});
   this._apply(b,s,res);
   return res;
 }
 _reportFull(b,s,stop=s.stop){if(s.denied||!s.visit||s.terminal||s.boardable===false||stop==null||b.passengers.length+Number(this.player.boarding===b)<b.capacity)return;
   s.denied=true;this._call(b,s,'board',0,true,stop);}
 missedAlighters(b,stop,next){
   const s=this._claim(b);if(b.passengers.length>=b.capacity&&this._waitFor(b,stop)>0&&s.stop!==stop){
     const arrival=s.visit;s.visit='pass:'+this.session+':'+(++this.nextVisit);s.serial=0;s.denied=false;s.boardable=true;s.terminal=false;s.passThrough=true;
     this._reportFull(b,s,stop);s.visit=arrival;s.passThrough=false;
   }
   if(s.bellFor===stop)s.bellFor=null;
   if(next!=null)for(const p of b.passengers)if(!p.player&&(p.dest===stop||s.lostTargets.get(p.dest)===stop))s.lostTargets.set(p.dest,next);
 }
 busDepart(b){const s=this._bs(b);this._reportFull(b,s);
   if(s.visit&&s.stop!=null&&!s.depotPoint && b.inService!==false){
     this.flow?.recordDwell?.({vehicle:s.flowKey,visitId:s.visit,service:sid(b),seconds:Math.max(0,this.time-s.visitStart),base:5});
     s.lastPublicIndex=seqOf(this.city,b).indexOf(s.stop);
   }
   if(s.stop!=null){s.lastStop=s.stop;const seq=seqOf(this.city,b),ix=seq.indexOf(s.stop);if(ix>=0&&this._want(b,s,s.stop)>0)this.missedAlighters(b,s.stop,seq[ix+1]??(b.line?.loop?seq[0]:null));}
   if(s.terminal&&!s.logical)s.cleanEnd=true;
   this.busDoors(b,false);const stop=s.stop,deferred=this.player.bus===b&&!s.terminal&&this.player.bellFor!=null&&this.player.bellFor!==stop?this.player.bellFor:null;
   s.stop=null;s.visit=null;s.bellFor=deferred;s.terminal=false;s.layover=false;
   if(this.player.bus===b)this.player.bellFor=deferred;if(this.player.hold===b.id)this.player.hold=null;
   this._emit({type:'busDepart',busId:b.id,stopId:stop});}
 busTerminalAlight(b){const s=this._claim(b);if(s.stop==null&&b.curStop!=null)this._newVisit(b,b.curStop);
   s.terminal=true;s.boardable=false;
   if(!s.visit&&s.logical){const seq=seqOf(this.city,b);this._newVisit(b,seq.at(-1),false);s.terminal=true;}
 }
 busTerminal(b){this.busTerminalAlight(b);this.busDoors(b,true);}
 beginDepotBoarding(b,origin,platform){const st=this.city.stops[origin],p=platform.wait??platform;
   // Never teleport public-platform commuters several km to a depot departure.
   // A curb shared by the actual origin and yard can serve that queue; at separate
   // yards the player still boards the real bus and rides its outbound deadhead.
   const shared=!!st&&Math.hypot(st.x-p.x,st.z-p.z)<=16&&Math.abs((st.y??0)-(p.y??0))<2&&Math.cos(st.h-platform.h)>.5;
   const s=this._newVisit(b,origin,shared);s.depotPoint=platform;s.terminal=false;s.layover=false;
 }
 endDepotBoarding(b){const s=this._bs(b);this.busDoors(b,false);s.depotPoint=null;s.stop=null;s.visit=null;}
 depotBoardingBusy(b){const s=this._bs(b);return !!(s.depotPoint&&s.boardable&&b.passengers.length<b.capacity&&(s.entering||this._waitFor(b,s.stop)));}
 canPlayerBoard(b){const s=this._bs(b);
   if(!s.entering||s.entering.step>=2)return super.canPlayerBoard(b);
   // A rider still approaching the doorway gives way to a player reaching it.
   const v=s.entering;s.entering=null;const ok=super.canPlayerBoard(b);s.entering=v;return ok;
 }
 reservePlayerBoard(b){if(!this.canPlayerBoard(b))return false;const s=this._bs(b);if(s.entering&&s.entering.step<2){(s.feed??=[]).unshift(s.entering);s.entering=null;}return super.reservePlayerBoard(b);}
 needsFrontDoor(b){const s=this._bs(b);return s.stop!=null&&s.boardable&&!s.terminal&&!s.openDoors[0]&&b.passengers.length<b.capacity&&this._waitFor(b,s.stop)>0;}
 busDwellDone(b){const s=this._bs(b);const timeout=b.ai&&b.dwell>=(s.dwellLimit??30);
   if(!s.doors||this.player.boarding===b||this.player.alighting?.bus===b)return false;
   if(!timeout&&(this.player.hold===b.id||this.player.bus===b&&this.player.bellFor!=null&&this.player.bellFor===s.stop))return false;
   return !s.entering&&!s.exiting.some(Boolean)&&!this._want(b,s,s.stop,s.terminal)&&
     (timeout||s.terminal||s.boardable===false||b.passengers.length>=b.capacity||!this._waitFor(b,s.stop));}
 _nextLocation(pos,force){
   if(!force&&this.posStamp&&Math.hypot(this.posStamp.x-pos.x,this.posStamp.z-pos.z)<18)return;
   this.posStamp={x:pos.x,z:pos.z};const next=[];
   for(let x=Math.floor((pos.x-R-18)/CELL);x<=Math.floor((pos.x+R+18)/CELL);x++)
   for(let z=Math.floor((pos.z-R-18)/CELL);z<=Math.floor((pos.z+R+18)/CELL);z++){
     for(const st of this.cells.get(x+','+z)??[])if(Math.hypot(st.x-pos.x,st.z-pos.z)<=R+18)next.push(st);}
   const keep=new Set(next.map(st=>st.id));for(const st of this.near)if(!keep.has(st.id)){this.drawPool.push(...this.waiting[st.id]);this.waiting[st.id].length=0;}this.near=next;
 }
 _platforms(player) {
    this._nextLocation(player, false);
    let budget = 560;
    this.near.sort(
      (o, a) =>
        (o.x - player.x) ** 2 + (o.z - player.z) ** 2 - (a.x - player.x) ** 2 - (a.z - player.z) ** 2
    );
    const atStop=new Map();
    for(const d of this.buses.values())if(d.doors&&d.stop!=null){
      let a=atStop.get(d.stop);if(!a)atStop.set(d.stop,a=[]);a.push(d);
    }
    for (const st of this.near) {
      const a = this.waiting[st.id],
        layout = this._zones[st.id];
      let l = 0;
      const stop = busStopId(st.id), target = Math.min(84, budget, this.flow.waiting(stop));
      if (target > 0) {
        const sin = Math.sin(st.h), cos = Math.cos(st.h), y = this._stopY[st.id];
        for (const zone of layout.zones) {
          let rank = 0;
          for (const line of zone.lines) {
            const p = Math.min(this.flow.waitingByLine(stop, line), target - l);
            for (let m = 0; m < p; m++, l++) {
              const rider = (a[l] ??= this.drawPool.pop() ?? {});
              placeRider(rider, st, zone, y, rank++, sin, cos);
              rider.id = 'bq:' + st.id + ':' + line + ':' + m;
              rider.seed = hash(st.id, l);
              rider.line = line; rider.h = st.h + Math.PI * 0.5;
              rider.phase = 0; rider.moving = false; rider.umb = rider.seed % 5 !== 0;
            }
            if (l >= target) break;
          }
          if (l >= target) break;
        }
      }
      for (; a.length > l;) this.drawPool.push(a.pop());
      budget -= l;
      const doors = atStop.get(st.id);
      if (!doors) continue;
      const h = new Set();
      for (const d of doors) {
          const f = u => {
            if (!u) return;
            let p = a.find(m => m.id === u.sourceId && !h.has(m.id));
            p != null || (p = a.find(m => m.line === d.lineId && !h.has(m.id)));
            u.sourceId = p?.id;
            if (p) {
              h.add(p.id);
            }
          };
          f(d.entering);
          for (const u of d.feed || []) f(u);
        }
    }
  }
 // Queue inside the platform until the rider is abreast of the actual door.
 // Continue through the same opening in reverse for alighting riders.
 _platformPath(bus,state,index){
   const path=doorPath(bus,index),st=this.city.stops[state.stop];
   if(!st?.brt||state.depotPoint)return path;
   const s=Math.sin(st.h),c=Math.cos(st.h),p=path.threshold;
   const side=-(p.x-st.x)*c+(p.z-st.z)*s;
   if(side>=-1.55)return path;
   const step=-1-side;
   path.portal={x:p.x-c*step,z:p.z+s*step,y:(st.y||0)+.35};
   path.run=step-.45;
   path.approach={x:p.x-c*.45,z:p.z+s*.45,y:(p.y||0)+.08};
   path.axis=st.h;
   return path;
 }
 // Local door animation is presentation only until feet cross the threshold. A
 // front door that closes halfway cancels the pending transfer without moving a rider.
 _tickDoors(bus, state, dt) {
    if (!state.doors || state.stop == null || !state.visit) return;
    const n = Math.max(1, bus.doorCount ?? 2),
      on = state.openDoors,
      open = [...Array(n).keys()].filter(L => on[L]),
      rear = open.filter(L => L > 0),
      exit = state.terminal ? open : rear.length ? rear : open.slice(0, 1),
      stopping = this._want(bus, state, state.stop, state.terminal);
    let assigned = state.exiting.reduce((L, U) => L + !!U, 0);
    for (const L of exit) {
      if (
        (this.player.alighting?.bus === bus && this.player.alighting?.door === L) ||
        (L === 0 && (state.entering || this.player.boarding === bus))
      )
        continue;
      let U = state.exiting[L];
      const Y = this._platformPath(bus,state,L);
      if (!U && assigned < stopping) {
        assigned++;
        state.exiting[L] = U = {
          ...Y.inside,
          y: Y.inside.y,
          step: 0,
          id: 'bx:' + state.visit + ':' + L,
          seed: hash(state.serial, L + 9),
          phase: 0,
        };
      }
      if (!U || ((U.phase += dt * 6), !walkToward(U, U.step ? Y.approach : Y.threshold, 1.55, dt)))
        continue;
      if (!U.step) {
        U.step = 1;
        continue;
      }
      const $ = this._call(bus, state, 'alight', 1);
      state.exiting[L] = null;
      if ($ != null && $.alighted) {
        Object.assign(U, {
          // Walk straight out through the gate before the 1.8 s closing stroke.
          t: Y.portal ? (Y.run+1.1)/1.55 : 3.8,
          v: Y.portal ? 1.55 : 1.15,
          id: 'walk:' + state.visit + ':' + state.serial,
          umb: false,
        });
        this.walkers.push(U);
        this.stats.alighted++;
        this._emit({
          type: 'alight',
          busId: bus.id,
          stopId: state.stop,
          count: bus.passengers.length,
        });
      }
    }
    if (
      !on[0] ||
      state.terminal ||
      !state.boardable ||
      bus.state === 'closing' ||
      this.player.boarding === bus ||
      (this.player.alighting?.bus === bus && this.player.alighting?.door === 0) ||
      state.exiting[0] ||
      (!rear.length && stopping)
    )
      return;
    if (bus.ai && bus.dwell >= (state.dwellLimit ?? 30) && !state.entering) {
      state.feed = [];
      return;
    }
    const waiting = this._waitFor(bus, state.stop),
      room = bus.capacity - bus.passengers.length;
    if (room <= 0 || !waiting) {
      state.entering = null;
      state.feed = [];
      return;
    }
    const path = this._platformPath(bus,state,0),
      lead = state.entering ? 1 : 0,
      sin = Math.sin(path.axis ?? bus.h ?? 0),
      cos = Math.cos(path.axis ?? bus.h ?? 0),
      approach = path.approach,
      queuePoint = rank => {
        // Bend the queue at the rail. Several riders can follow along
        // the crossing at the existing spacing and walking speed.
        if(path.portal && rank*.63 < path.run){
          const d=rank*.63;
          return {x:approach.x-cos*d,z:approach.z+sin*d,
            y:approach.y+(path.portal.y-approach.y)*d/path.run,across:true};
        }
        const anchor=path.portal||approach,offset = rank * 0.63-(path.run||0),
          bend = offset > 3.15 ? 0.56 : 0;
        return {
          x: anchor.x - sin * offset - cos * bend,
          z: anchor.z - cos * offset + sin * bend,
          y: anchor.y ?? path.threshold.y + 0.08,
        };
      },
      feed = (state.feed ??= []),
      need = Math.min(11, Math.max(0, Math.min(room, waiting) - lead));
    for (; feed.length > need && feed.length;) feed.pop();
    if(feed.length<need){
      const crowd = this.waiting[state.stop] || [],
        used = new Set();
      for(const rider of feed)used.add(rider.sourceId);
      if (state.entering) {
        used.add(state.entering.sourceId);
      }
      for (const other of this.buses.values())
        if (other !== state && other.stop === state.stop) {
          if (other.entering) {
            used.add(other.entering.sourceId);
          }
          for (const otherRider of other.feed || []) used.add(otherRider.sourceId);
        }
      for (; feed.length < need;) {
        const target = queuePoint(feed.length + lead);
        let local = null,
          nearestSq = 1 / 0;
        for (const candidate of crowd) {
          if (candidate.line !== bus.lineId || used.has(candidate.id)) continue;
          const distanceSq = (candidate.x - target.x) ** 2 + (candidate.z - target.z) ** 2;
          if (distanceSq < nearestSq) {
            nearestSq = distanceSq;
            local = candidate;
          }
        }
        const pt = local && nearestSq < 13 ** 2 ? local : path.portal && target.across ? path.portal : target,
          view = {
            x: pt.x,
            z: pt.z,
            y: pt.y ?? target.y,
            step: 0,
            id: 'be:' + state.visit + ':' + ++state.visualId,
            seed: local?.seed ?? hash(state.visualId, 17),
            phase: 0,
            sourceId: local?.id,
          },
          edge = path.portal || approach,
          pushBack = Math.max(0, -0.15 - ((view.z - edge.z) * sin - (view.x - edge.x) * cos));
        view.x -= cos * pushBack;
        view.z += sin * pushBack;
        feed.push(view);
        if (local) {
          used.add(local.id);
        }
      }
    }
    let entering = state.entering;
    if (!entering) {
      entering = feed.shift();
      if (!entering) return;
      state.entering = entering;
    }
    const lateral = (entering.x - approach.x) * cos - (entering.z - approach.z) * sin,
      progress = entering.step < 1 ? 1 : Math.sqrt(Math.max(0, 1 - (lateral / 0.63) ** 2));
    let previous = entering;
    for (let i = 0; i < feed.length; i++) {
      const rider = feed[i],
        slot = queuePoint(i + progress),
        target = slot.across && !rider.aligned ? path.portal : slot,
        gap = Math.hypot(rider.x - previous.x, rider.z - previous.z),
        spacing = 0.55;
      const speed =
        (target.x - rider.x) * (previous.x - rider.x) + (target.z - rider.z) * (previous.z - rider.z) > 0
            ? Math.min(1.74, Math.max(0, (gap - spacing) / dt))
            : 1.74;
      if(walkToward(rider, target, speed || 0, dt) && target===path.portal)rider.aligned=true;
      rider.moving = speed > 0 && rider.moving;
      if (rider.moving) {
        rider.phase += dt * 6;
      } else {
        rider.h = bus.h;
      }
      previous = rider;
    }
    entering.phase += dt * 6;
    let remaining = dt;
    for (; entering.step <= 2;) {
      const align = entering.step===0 && path.portal && !entering.aligned;
      const goal = align ? path.portal : entering.step === 0 ? queuePoint(0) : entering.step === 1 ? path.threshold : path.inside,
        walkingSpeed = entering.step === 2 ? 1.72 : 1.95,
        distance = Math.hypot(entering.x - goal.x, entering.z - goal.z, entering.y - goal.y);
      if (!walkToward(entering, goal, walkingSpeed, remaining)) return;
      remaining = Math.max(0, remaining - distance / walkingSpeed);
      if(align)entering.aligned=true;else entering.step++;
    }
    const result = this._call(bus, state, 'board', 1);
    state.entering = null;
    if (result != null && result.boarded) {
      bus.cabinSeq++;
      this.nextView = 0;
      this.stats.boarded++;
      this._emit({
        type: 'board',
        busId: bus.id,
        stopId: state.stop,
        count: bus.passengers.length,
      });
    }
  }
 update(dt, ctx = {}) {
    dt = Math.max(0, Math.min(0.1, dt));
    this.time += dt;
    this._onEvent = ctx.onEvent ?? null;
    this.clockSynced ||
      ((this.now = this.localClock.step(
        dt,
        ctx.timeOfDay ?? 12,
        this.settings.timeScale || 4,
        this.settings.timeMode === 'fixed'
      )),
      this._ensure().advanceTo(this.now));
    this.clockSynced = false;
    for (const p of ctx.buses || []) (!p.ai || p.inService !== false) && this._claim(p);
    const pos = ctx.player ?? {
      x: 0,
      z: 0,
    };
    if (
      this.time >= this.nextView ||
      !this.posStamp ||
      Math.hypot(pos.x - this.posStamp.x, pos.z - this.posStamp.z) > 35
    ) {
      this._platforms(pos);
      this.nextView = this.time + FILL;
    }
    for (const p of this.buses.values())
      p.bus &&
        ((p.bus.cabinClock = this.time),
        p.doors
          ? this._tickDoors(p.bus, p, dt)
          : p.stop == null && p.logical && this._bellTick(p.bus, p, dt),
        (p.bus.cabinLeaving = p.exiting.reduce((m, g) => m + !!g, 0)));
    for (let p = this.walkers.length - 1; p >= 0; p--) {
      const m = this.walkers[p];
      m.t -= dt;
      m.x += Math.sin(m.h) * m.v * dt;
      m.z += Math.cos(m.h) * m.v * dt;
      m.phase += dt * 5;
      if (m.t <= 0) {
        this.walkers.splice(p, 1);
      }
    }
    if (!this.scene) return;
    if(this._collectPaxVisuals){this._lastPaxVisualCtx=ctx;return;}
    this._renderPaxVisual(ctx);
  }
  beginVisualFrame(){this._collectPaxVisuals=true;this._lastPaxVisualCtx=null;}
  finishVisualFrame(){
    this._collectPaxVisuals=false;
    const ctx=this._lastPaxVisualCtx;this._lastPaxVisualCtx=null;
    if(ctx&&this.scene)this._renderPaxVisual(ctx);
  }
  _renderPaxVisual(ctx){
    const pos=ctx.player??{x:0,z:0};
    const n = this.lod;
    n.begin();
    const active = this._activeDrawRiders,
      rain = ctx.weather === 'rain',
      r = this._doorDrawByStop;
    active.clear();r.clear();
    for (const p of this.buses.values()) {
      if (p.doors && p.bus && p.stop != null) {
        const m = p.bus,
          g = Math.sin(m.h || 0),
          A = Math.cos(m.h || 0),
          y = this._platformPath(m,p,0).approach,
          x = r.get(p.stop) ?? [];
        x.push({
          f: g,
          c: A,
          a: y,
        });
        r.set(p.stop, x);
      }
      if (p.entering?.sourceId) {
        active.add(p.entering.sourceId);
      }
      for (const m of p.feed || []) {
        if (m.sourceId) {
          active.add(m.sourceId);
        }
        n.add(m);
      }
      for (const m of p.exiting) m && n.add(m);
      if (p.entering) {
        n.add(p.entering);
      }
    }
    for (const st of this.near)
      for (const m of this.waiting[st.id])
        if (!active.has(m.id)) {
          let g = m.x,
            A = m.z;
          const y = r.get(st.id);
          if (y)
            for (const { a: x, c: M, f: b } of y) {
              const w = g - x.x,
                v = A - x.z,
                S = w * b + v * M,
                k = -w * M + v * b;
              if (S < 2 && S > -18 && k < 0.56 && k > -3.2) {
                const z = 0.56 - k + 0.32 * (m.seed % 3);
                g -= M * z;
                A += b * z;
              }
            }
          m.umbrella = rain && m.umb;
          if (g === m.x && A === m.z) n.add(m);
          else {
            const x = (m.display ??= {});
            x.x = g;
            x.z = A;
            x.y = m.y;
            x.id = m.id;
            x.h = m.h;
            x.seed = m.seed;
            x.umbrella = m.umbrella;
            x.moving = false;
            n.add(x);
          }
        }
    for (const p of this.walkers) n.add(p);
    n.end(pos.x, pos.z);
  }
 nearPeds(x,z,r,out=[]){out.length=0;
   for(const st of this.near)if(Math.abs(st.x-x)<r+30&&Math.abs(st.z-z)<r+30)for(const p of this.waiting[st.id])if(Math.hypot(p.x-x,p.z-z)<r)out.push(p);
   for(const w of this.walkers)if(Math.hypot(w.x-x,w.z-z)<r)out.push(w);return out;}
 totalWaiting(){return this.flow?.live.waiting??0;}
 dispose(){this._collectPaxVisuals=false;this._lastPaxVisualCtx=null;for(const s of [...this.buses.values()])if(s.bus)this.unregisterBus(s.bus);this.near.length=0;this.drawPool.length=0;super.dispose();}
}
