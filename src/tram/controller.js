import {limits, stops, T1} from './ops.js';
import {renew, clearing, separateTracks, approachGrace} from './priority.js';
import {occupiedTramPedCrossings, occupiedTramPedStopGap} from './ped_access.js';
import {RailRoadPhase} from '../signals.js';

// Chainage in metres, time in physical seconds. Only a train's own grant
// can remove its stop target; neither a request nor an expired timer can.
const PREPARE=4.5, HEADWAY=38, SERVICE=12.1, WITHDRAW=9;
const CELL=128, LOOK=320;
export function stopAt(ctx,distance,reason){
  if(!(distance>=0 && Number.isFinite(distance)))return;
  ctx.hardBlock=Math.min(ctx.hardBlock??Infinity,distance);
  if(distance<(ctx.block??Infinity)){ctx.block=distance;ctx.reason=reason;}
}

function closer(gap,current){
  return current<0 ? gap>current : gap>=0 && gap<current;
}

function before(a,b){
  return !b || (a.arrival-b.arrival || a.gap-b.gap || a.train.id-b.train.id)<0;
}

// Never release a stopped tail by elapsed time. The swept carriages in
// priority.js extend 12 m beyond the radius, plus 10 m to the last carriage
// centre and 2 m of clearance. Join adjacent gates with no safe storage
// between the first tail boundary and the following stop line.
function indexGates(traffic){
  const cells=[], {city,signals}=traffic;
  let section;
  for(const limit of limits){
    const {node,s}=limit,radius=Math.max(limit.turn?36:23,city.nodes[node]?.surfaceRadius||0);
    const info=signals.nodes?.get(node);
    const gate={node,s,radius,turn:limit.turn,speed:limit.kmh/3.6,road:info?new RailRoadPhase(signals,node,info):null};
    if(!section || s-radius-16>section.end+1){
      section={gates:[],requests:new Map(),first:gate,prepare:PREPARE,resume:0,owners:0};
    }
    section.last=gate;section.end=s+radius+24;section.gates.push(gate);
    if(info)section.prepare=Math.max(section.prepare,info.Y+info.R);
    for(let i=Math.max(0,Math.floor((s-LOOK)/CELL));i<=Math.floor((s+LOOK)/CELL);i++){
      const list=cells[i]??=[];
      if(list.at(-1)!==section)list.push(section);
    }
  }
  return cells;
}

// Demand controls only discretionary delay, not the stop line, yellow,
// all-red or the live clearance check. Do not infer demand from visibility:
// the same approaches must work without a renderer or a player vehicle.
function demand(traffic,section,now){
  if(now<section.senseAt)return section.busy;
  section.senseAt=now+.25;section.busy=true;
  for(const gate of section.gates){
    const n=traffic.city.nodes[gate.node];
    if(!n)continue;
    if(traffic.junctionOcc?.get(gate.node)?.size)return true;
    if(traffic.cwOcc?.size)for(const id of n.edges)if(traffic.cwOcc.get(gate.node+':'+id)>0)return true;
    const r=gate.radius+100,pl=traffic.player;
    if(pl && !pl.noHash && Math.abs(pl.x-n.x)<r && Math.abs(pl.z-n.z)<r)return true;
    for(let k=0;k<4;k++){
      const list=k===0?traffic.cars:k===1?traffic.bikes:k===2?traffic.buses:traffic.peds;
      if(list)for(const a of list)if(Math.abs(a.x-n.x)<r && Math.abs(a.z-n.z)<r ||
          a.decision?.node===gate.node || a._nl?.node===gate.node || a.node===gate.node)return true;
    }
  }
  return section.busy=false;
}

function obstruction(q,live,ctx){
  const t=q.train,dir=q.dir;
  if(t.panic || (!t.auto && t.v<.1 && !(t.lever>0)))return '等待牵引';
  if(q.shared && t.obs?.block<q.distance-28 && t.risk!=='ped')return '共道清空';
  // A full platform backs up one train length + the protected headway for
  // every consist in front. Only count actual storage, not a predicted exit.
  if(q.exit>(stops[t.i].s-t.s)*dir)return '下游占用';
  for(const other of live){
    if(other===t || other.finished || other.dir!==dir)continue;
    const ahead=(other.s-t.s)*dir;
    if(ahead>0 && ahead<q.exit+HEADWAY+1)return '下游占用';
  }
  if(ctx && ctx.block<=q.gap && ctx.reason!=='行人过街')return ctx.reason||'轨道占用';
  return '';
}

// This tick precedes the road hash rebuild. For simultaneous gates, bound
// the live vehicle lists once, without borrowing stale obstacle positions.
// Unknown coordinates deliberately disable the early rejection.
function liveBounds(bounds, traffic, tick) {
  if (bounds.tick !== tick) {
    bounds.tick = tick;
    for (let i = 0; i < 3; i++) {
      const list = i === 0 ? traffic.cars : i === 1 ? traffic.bikes : traffic.buses;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      if (list) for (const a of list) {
        const x=a.x,z=a.z;
        if(typeof x==='number' && typeof z==='number' && x===x && z===z){
          if(x<x0)x0=x;if(x>x1)x1=x;
          if(z<z0)z0=z;if(z>z1)z1=z;
        }else{
          // Unknown coordinates must disable the affected-axis rejection.
          x0=Math.min(x0,x);x1=Math.max(x1,x);
          z0=Math.min(z0,z);z1=Math.max(z1,z);
        }
      }
      const b = bounds[i];
      b.x0 = x0; b.x1 = x1; b.z0 = z0; b.z1 = z1;
    }
  }
  return bounds;
}

export class TramController {
  constructor(traffic,locks){
    this.bounds = [{}, {}, {}];
    this.pedCrossings = [];
    this.traffic=traffic;this.locks=locks;
    this.control=traffic.signals.tramControl=new Map();
    this.cells=indexGates(traffic);this.active=new Set();this.tick=0;
  }

  gateAspect(node,dir){
    const lock=this.locks.get(node);
    if(!lock)return 0;
    let aspect=0;
    for(const [t,c] of lock.claims){
      if(c.dir!==dir || t.finished)continue;
      if(c.ready)return 2;
      aspect=1;
    }
    return aspect;
  }

  collect(t,now,live,ctx){
    const list=this.cells[Math.floor(t.s/CELL)];
    if(!list)return;
    const dir=t.dir,remaining=(stops[t.i].s-t.s)*dir;
    for(const section of list){
      const first=dir>0?section.first:section.last,last=dir>0?section.last:section.first;
      const distance=(first.s-t.s)*dir,gap=distance-first.radius-16;
      const exit=(last.s-t.s)*dir+last.radius+24;
      if(exit<0 || distance>LOOK || (gap>=0 && (t.phase!=='run' || distance>remaining+3)))continue;
      const speed=Math.max(t.v,Math.min(50/3.6,t.v+Math.max(0,t.a)*section.prepare));
      let q=section.requests.get(t);
      if(!q || q.dir!==dir){
        if(distance>Math.max(82,first.radius+23+speed*section.prepare+speed*speed/2.34))continue;
        q={train:t,dir,arrival:now+Math.max(0,gap)/Math.max(4,speed),
          shared:Math.abs(first.s-T1.mixed[dir>0?1:0])<1,owner:false,committed:false,
          retry:0,blockedSince:null,priority:{},selectedAt:0};
        section.requests.set(t,q);
        if(!this.active.has(section)){
          this.active.add(section);
          for(const gate of section.gates){
            gate.road?.enter(now);this.control.set(gate.node,gate.road);
          }
        }
      }
      q.seen=this.tick;q.distance=distance;q.gap=gap;q.exit=exit;
      q.reason=gap<0?'':obstruction(q,live,ctx);
      // A through train needs clearance one preparation interval before
      // service braking. A bending track already has a mandatory low-speed
      // approach; avoid occupying a whole phase while still far upstream.
      const run=first.turn?0:speed;
      q.due=gap<=Math.max(18,t.v*(section.prepare+.5)+2,run*section.prepare+run*run/2.34+7);
      if(gap<0){
        // Includes cold restoration inside a crossing. Such a body has to
        // be protected immediately even though it has no fresh approach.
        if(!q.owner){q.owner=true;q.cold=true;q.selectedAt=now;}
        q.committed=true;
      }
    }
  }

  select(section,now){
    let first,second,owners=0;
    for(const q of section.requests.values()){
      const t=q.train;
      if(q.seen!==this.tick){section.requests.delete(t);continue;}
      q.wait=q.reason;
      // Only a verified standstill outside the line can surrender a turn.
      // Leave the request in the queue with its own independent stop target.
      if(q.owner && !q.committed && t.v<.03 && q.gap>=0 &&
          (q.reason==='等待牵引' || q.blockedSince!=null && now-q.blockedSince>=WITHDRAW)){
        q.owner=false;q.retry=now+SERVICE;q.blockedSince=null;q.arrival=q.retry;
      }
      if(q.owner){owners++;continue;}
      if(!q.due || q.reason || now<q.retry)continue;
      if(before(q,first)){second=first;first=q;}else if(before(q,second))second=q;
    }
    if(section.owners && !owners){
      // Use actual continuous recovery already achieved after a directional
      // tail cleared. A node-wide cooldown on top of that green would
      // double-charge the railway, especially at a second, adjacent gate.
      section.resume=now+SERVICE;
      if(section.servingSince!=null)section.resume=section.servingSince+SERVICE;
      section.servingSince=null;
    }
    section.owners=owners;
    // A batch is sealed at selection, never renewed by following requests.
    if(owners || !first)return;
    const occupied=(first.exit-first.gap)/Math.min(section.first.speed,section.last.speed);
    const protect=occupied>=SERVICE || demand(this.traffic,section,now);
    if(now<section.resume-(protect?0:SERVICE*.5))return;
    let pair=second && second.dir!==first.dir &&
      second.gap/Math.max(4,second.train.v)<=first.gap/Math.max(4,first.train.v)+2;
    for(const gate of section.gates){
      if(gate.road && !gate.road.mayClose(gate,first,section.prepare,protect))return;
      if(pair && (!separateTracks(this.traffic.city,gate,first.train,second.train) ||
          gate.road && !gate.road.mayClose(gate,second,section.prepare,protect)))pair=false;
    }
    if(section.graceUntil==null){
      section.graceUntil=now;
      for(const gate of section.gates){
        const grace=approachGrace(this.traffic,gate,first);
        section.graceUntil=Math.max(section.graceUntil,now+grace);
        if(pair)section.graceUntil=Math.max(section.graceUntil,now+approachGrace(this.traffic,gate,second));
      }
    }
    if(now<section.graceUntil)return;
    section.graceUntil=null;
    first.owner=true;first.selectedAt=now;section.owners=1;
    if(pair){second.owner=true;second.selectedAt=now;section.owners++;}
  }

  protect(section,gate,now){
    const {node,road,radius}=gate;
    let lock=this.locks.get(node),changed=!!road?.changed,cold=false;
    if(lock)for(const t of lock.claims.keys()){
      const q=section.requests.get(t);
      if(!q?.owner || (t.s-gate.s)*t.dir>radius+24){lock.claims.delete(t);changed=true;}
    }
    for(const q of section.requests.values()){
      const t=q.train;
      if(!q.owner || (t.s-gate.s)*t.dir>radius+24)continue;
      if(!lock){lock={since:now,claims:new Map()};this.locks.set(node,lock);}
      const prev=lock.claims.get(t);
      const claim=renew(lock,t,this.traffic.city,gate,radius,now);
      if(claim!==prev || claim.progress>claim.nextRelease)changed=true;
      if(claim!==prev && q.cold)cold=true;
      claim.committed=claim.progress> -radius-16;
      // Until the first crossing, check the entire short section. After
      // commitment, keep the first gate protected but recheck the remaining
      // gates: an intrusion there still requires a stop at THEIR own line.
      if(!claim.committed && !q.wait){
        if(claim.age<section.prepare)q.wait='路口清空';
        else q.wait=clearing(this.traffic,claim, this.locks.size > 1
          ? liveBounds(this.bounds, this.traffic, this.tick) : null);
      }
    }
    if(lock && !lock.claims.size){this.locks.delete(node);lock=null;}
    if(road && changed){
      if(lock)for(const c of lock.claims.values())c.nextRelease=Infinity;
      road.apply(lock,cold);
    }
  }

  authorize(section,now,contexts){
    for(const q of section.requests.values()){
      const t=q.train, ctx=contexts.get(t);
      if(q.owner && !q.committed && t.v<.03 && q.wait && now-q.selectedAt>=section.prepare)q.blockedSince??=now;
      else q.blockedSince=null;
      let nearest;
      for(const gate of section.gates){
        const distance=(gate.s-t.s)*q.dir,gap=distance-gate.radius-16;
        const claim=this.locks.get(gate.node)?.claims.get(t);
        const ready=!!claim && !t.panic && (claim.committed || !q.wait);
        if(claim)claim.ready=ready;
        const reason=ready?'':q.wait || (q.owner?'路口清空':'等待道路放行');
        if(ctx && !ready)stopAt(ctx,gap,reason);
        if(!nearest || closer(gap,nearest.gap)){
          nearest=q.priority;nearest.node=gate.node;nearest.d=distance;nearest.gap=gap;
          nearest.ready=ready;nearest.reason=reason;
        }
      }
      // A previous gate may still own the tail. Show the particular authority
      // for the nearest stop line *ahead* on the tick that it is crossed.
      if(!t.priority || closer(nearest.gap,t.priority.gap))t.priority=nearest;
    }
  }

  update(now,live,contexts,only=null){
    this.tick++;
    // Occupancy cannot change inside this synchronous interlocking pass.
    // Resolve the three actual zebra keys once, not per approaching train.
    const crossings=occupiedTramPedCrossings(this.traffic.city,this.traffic.cwOcc,this.pedCrossings);
    for(const t of live){
      if(t.finished || (only && only!==t))continue;
      const ctx=contexts.get(t);
      t.priority=null;
      if(ctx && crossings.length)stopAt(ctx,occupiedTramPedStopGap(crossings,t),'行人过街');
      this.collect(t,now,live,ctx);
    }
    for(const section of this.active){
      if(only){
        if(!section.requests.has(only))continue;
        for(const [t,q] of section.requests)if(t!==only){
          if(!q.committed && !section.gates.some(g=>this.locks.get(g.node)?.claims.has(t))){
            if(q.owner)section.owners--;
            section.requests.delete(t);
          }else if(live.includes(t))this.collect(t,now,live,contexts.get(t));
        }
      }
      for(const gate of section.gates)gate.road?.advance(now);
      // Recovery still follows its physical clock. No train owns or requests
      // this section, so there are no vehicle decisions to make this tick.
      if(!section.requests.size && !section.owners){
        let done=now>=section.resume;
        for(const gate of section.gates){
          if(gate.road?.changed)gate.road.apply(null);
          if(gate.road && !gate.road.canLeave())done=false;
        }
        if(done)this.leave(section);
        continue;
      }
      this.select(section,now);
      let serving=section.owners>0;
      for(const gate of section.gates){
        this.protect(section,gate,now);
        const road=gate.road;
        if(!road || !road.fullService || now>=road.greenEnd || road.fresh)serving=false;
      }
      if(serving)section.servingSince??=now;
      else section.servingSince=null;
      this.authorize(section,now,contexts);
      if(!section.requests.size && now>=section.resume && section.gates.every(g=>!g.road || g.road.canLeave())){
        this.leave(section);
      }
    }
  }

  leave(section){
    for(const g of section.gates){g.road?.leave();this.control.delete(g.node);}
    this.active.delete(section);
  }

  dispose(){
    for(const s of this.active){s.requests.clear();for(const g of s.gates)g.road?.leave();}
    this.active.clear();this.control.clear();this.locks.clear();
  }
}
