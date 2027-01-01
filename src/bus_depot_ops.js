import {installCompactDuties,compactVehicleFor} from './compact_bus_dispatch.js';
import { depotDriverBoardingPath } from './bus_depot_layout.js';
import { busDeadheadGeometry } from './bus_deadhead.js';
import { busTimetable, fleetRunSeconds } from './bus_service.js';
import { busDirections } from './bus_directions.js';
import { zoneOrigin, retainedDutyOrigin } from './stop_zones.js';
import { allocateDuties } from './bus_duty_allocator.js';
import { installBrtPeakExtras } from './brt_peak_extras.js';
export const BUS_DAY = 86400;
export const FLEET_CRUISE = 7.6;
export const YARD_ALLOWANCE = 65;
const WALK_ALLOWANCE = 130;
export const CIRCULATION = 1.25;
const mod = (a,n) => ((a % n) + n) % n;
const magnitude = (a,b) => Math.hypot(a.x-b.x, a.z-b.z);
const empty = Object.freeze([]);
const lowerBound = (arr, t) => {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const m = (lo+hi) >>> 1; if (arr[m] < t) lo = m+1; else hi = m; }
  return lo;
};

export function yardPathLength(points) {
  return points.slice(1).reduce((sum,p,k) => sum + magnitude(points[k], p), 0);
}

export function yardPathPose(points, s) {
  for (let k=1; k<points.length; k++) {
    const a = points[k-1], b = points[k], len = magnitude(a,b);
    if (len < .03) continue;
    if (s <= len || k === points.length-1) {
      const t = Math.max(0, Math.min(1, s/len));
      return { x: a.x + (b.x - a.x)*t, z: a.z + (b.z - a.z)*t,
        targetH: b.reverse && Number.isFinite(b.h) ? b.h : null,
        y: (a.y || 0) + ((b.y || 0) - (a.y || 0))*t, h: Math.atan2(b.x-a.x,b.z-a.z) };
    }
    s -= len;
  }
  return { ...points[0] };
}

/** Clock is continuous across midnight. Fixed lighting never freezes bus service. */
export class BusServiceClock {
  constructor() { this.value = null; this.lastTod = null; this.elapsed = 0; }
  step(dt, tod, scale, fixed) {
    const seconds = mod((Number.isFinite(tod) ? tod : 12)*3600, BUS_DAY);
    if (this.value == null) this.value = seconds;
    // 日照跳变不能撤销已完成的班次、换乘或上客。新会话才读取起始时刻。
    else {
      const secondsElapsed=Math.max(0,dt);
      this.elapsed+=secondsElapsed;
      this.value+=secondsElapsed*Math.min(4, Math.max(1, scale || 4));
    }
    this.lastTod = seconds;
    return this.value;
  }
}

function roadEstimate(depot, stop) {
  return Math.max(15, magnitude(depot.gate || depot, stop)*1.4 / 8 + 30);
}
// Yard-to-yard blocks, rather than individual departures, are the unit of
// work. A relief driver may take over only after the vehicle has returned.
const MAX_DUTY = 9.5*3600;
const YARD_REST = 3*60; // service-clock seconds in the bay before a new walk
const TURN_WINDOW = 180; // maximum local turnaround slack at 4x
const phaseLabels = Object.freeze({
  'driver-walk':'司机出勤', 'yard-out':'场内出车', 'deadhead-out':'空驶接班',
  ready:'始发候客', service:'载客运营', turnaround:'折返调头',
  'deadhead-in':'空驶回场', 'yard-in':'入场停车', 'yard-dropoff':'场内清客',
  'terminal-dropoff':'终点清客', 'blocked-return':'回场受阻', 'blocked-out':'出场受阻',
  break:'场内待班', off:'未出勤', done:'已收班', reserve:'场内备用',
});

function splitShifts(blocks) {
  // Minimise handovers, then balance duty lengths; splitting between a pair
  // of opposite-direction runs at the public terminal is never permitted.
  const cost=[0], cut=[];
  for (let i=1;i<=blocks.length;i++) {
    cost[i]=Infinity;
    for (let j=i-1;j>=0;j--) {
      const span=blocks[i-1].end-blocks[j].start;
      if (span>MAX_DUTY && j<i-1) break;
      const score=cost[j]+1000+(span/3600)**2;
      if (score<cost[i]) { cost[i]=score; cut[i]=j; }
    }
  }
  const shifts=[];
  for (let i=blocks.length;i>0;i=cut[i]) {
    const group=blocks.slice(cut[i],i);
    const start=group[0].start, end=group.at(-1).end;
    const hour=mod(start,BUS_DAY)/3600;
    const shiftLabel=hour>=20 || hour<3 ? '夜班' : hour<9 ? '早班' : hour<14 ? '中班' : '晚班';
    const shift={start,end,shiftLabel,tripCount:0};
    for (const block of group) {
      block.shift=shift;
      shift.tripCount+=block.plan.next?.has(block.index)?2:1;
    }
    shifts.unshift(shift);
  }
  return shifts;
}

// Employee numbers are persistent. Each daily roster rotates WITHIN the same
// line, base and start-time band. A small relief pool supplies scheduled days
// off. No per-spawn lottery, no per-trip driver changes or cross-line swaps.
function makeEmployee(index) {
  const surnames='赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜谢邹苏潘葛范彭鲁韦马苗方俞任袁柳史唐薛雷贺倪罗郝安常傅齐康伍余顾孟黄汪刘夏蔡董程宋胡田邓高徐';
  const first='明佳宏文成永晓雪俊子玉嘉丽庆海建志春振思国新正慧家立广瑞一少雨景博';
  const last='平云伟芳英强敏刚宁涛华峰杰军梅玲辉东欣阳林琪晨川光远超涵霞洁燕宇安';
  const n=index*7919;
  const name=surnames[n%surnames.length]+first[Math.floor(n/surnames.length)%first.length]+
    last[Math.floor(n/surnames.length/first.length)%last.length];
  const profile=(index*683+139)%1000;
  const driverStyle=Object.freeze({pace:1+profile%10,lane:1+Math.floor(profile/10)%10,horn:1+Math.floor(profile/100)});
  return Object.freeze({driverId:'D'+String(index+1).padStart(5,'0'),driverName:name,driverStyle});
}
const member=(shift,day)=>shift.pool[mod(shift.position+day,shift.pool.length)];

function scheduledPhase(trip,now,scale) {
  if (now<trip.rollout) return 'driver-walk';
  if (now<trip.departure) {
    if (now>=trip.ready) return 'ready';
    if (trip.hasPrior) return 'turnaround';
    return now<trip.rollout+trip.yardTime*scale ? 'yard-out' : 'deadhead-out';
  }
  if (now<trip.serviceEnd) return 'service';
  return now>=trip.parked-(trip.returnYardTime??55)*(trip.circulation??CIRCULATION) ? 'yard-in' : 'deadhead-in';
}

// History rehearsal and a real playing session independently construct
// operations around the same immutable city. Opposing timetable turnaround
// lengths are independent of day, fleet, drivers, and the active time scale.
// Retain only numeric estimates, not roads, roster, plans, or live trips.
// Synthetic road graphs and custom duty-road recording remain uncached.
const turnaroundEstimates=new WeakMap();
function staticTurnLength(city,from,to){
  const compute=()=>busDeadheadGeometry(city,from,to)?.length??Infinity;
  if(!city.buildTimes||!city.roadGeometryEpoch||city.recordDutyRoad||!from||!to)return compute();
  let memo=turnaroundEstimates.get(city.roadGeometryEpoch);
  if(!memo)turnaroundEstimates.set(city.roadGeometryEpoch,memo=new Map());
  const key=from.edge+':'+from.dirSign+':'+from.s+'>'+to.edge+':'+to.dirSign+':'+to.s;
  if(memo.has(key))return memo.get(key);
  const value=compute();
  if(memo.size<2048)memo.set(key,value);
  return value;
}
export class BusDepotOperations {
  constructor(city, depots, factory, scale = 4) {
    this.city=city; this.factory=factory; this.depots=depots; this.scale=scale; this.clock=new BusServiceClock();
    this.plans=[]; this.byKey=new Map(); this.byDepot=new Map(); this.outdoor=new Map(); this.roster=[]; this.fleetByDepot=new Map(); this.overrides=new Map(); this.bySite=new Map();
    this.fleetIndex=new Map(); this.deferredTurns=new Map(); this._dispatchCache=new Map();
    this._nearWindows=new Map();
    for (const line of city.lines || []) {
      for (const rev of busDirections(line)) {
        const ids = rev ? line.stopsBack : line.stops;
        const start = city.stops[ids?.[0]], end = city.stops[ids?.at(-1)];
        if (!start || !end || !depots.length) continue;
        const legs = rev ? line.legsBack || line.legs : line.legs;
        const length = (legs || []).reduce((sum,leg) => sum + (city.edges[leg.edge]?.length || 0), 0);
        const table = busTimetable(line, rev, true);
        if (!table.length) continue;
        // B1/B3 infill fits the existing published nominal running allowance in actual full-route tests.
        // Preserve original duty plan/vehicle availability; this is not a claim of new punctuality.
        const run = fleetRunSeconds(length,line.retainedDutyStopCount?.[Number(rev)] ?? ids.length);
        const plan = { line, rev, depot:null, table, length, out:0, back:0, run, start, end,
          key: line.id*2+Number(rev), bb:null,g:null, vehicles:[], assignment:[],earliest:[], blocks:[], outBySite:new Map(),backBySite:new Map() };
        this.plans.push(plan); this.byKey.set(plan.key,plan);
      }
    }
    // Allocate opposing timetable slots to the same bus when a realistic
    // turn and break fit. At most one return journey is chained per pull-out.
    for (const p of this.plans) {
      if (p.rev || p.line.loop) continue;
      const back=this.byKey.get(p.key+1);
      if (!back) continue;
      for (const q of [p,back]) {
        q.next = new Map(); q.prior = new Map();
        const other=q===p?back:p;
        q.turnLength=staticTurnLength(city,q.end,retainedDutyOrigin(city,other.start,other.line.id));
      }
      // Opposite departures form a bipartite graph. Seed it chronologically,
      // then augment only the unpaired slots: a greedy choice early in the
      // morning otherwise strands a bus on the wrong side of town at night.
      // The original public timetables and turnaround margins stay intact.
      const order=[...p.table.map((t,i)=>[t,i,p,back]),...back.table.map((t,i)=>[t,i,back,p])];
      order.sort((a,b)=>a[0]-b[0]);
      const pairs=p.table.map(()=>[]), inbound=new Int32Array(back.table.length).fill(-1);
      const outbound=new Int32Array(p.table.length).fill(-1);
      // A low-frequency night route may use up to five minutes of terminal
      // turn slack; not an all-night hold on the passenger platform.
      const wait=p.line.type==='night'?300:TURN_WINDOW;
      for (const [t,i,a,b] of order) {
        if (!Number.isFinite(a.turnLength)) continue;
        const base=t+a.run*CIRCULATION+4*Math.max(28,a.turnLength/5.6+18);
        for (let j=lowerBound(b.table,base); j<b.table.length && b.table[j]<=base+wait*4; j++) {
          const x=a===p?i:j, y=b===back?j:i;
          pairs[x].push({y,slack:b.table[j]-base});
          if (inbound[y]<0 && outbound[x]<0) {inbound[y]=x;outbound[x]=y;}
        }
      }
      for (const list of pairs) list.sort((a,b)=>a.slack-b.slack || a.y-b.y);
      const seen=new Int32Array(inbound.length);
      function augment(x,id) {
        // Prefer an unoccupied slot, then try a short displacement chain.
        for (let busy=0;busy<=1;busy++) for (const {y} of pairs[x]) {
          if (seen[y]===id || (inbound[y]>=0)!==!!busy) continue;
          seen[y]=id;
          if (inbound[y]<0 || augment(inbound[y],id)) {
            inbound[y]=x; outbound[x]=y; return true;
          }
        }
        return false;
      }
      for (let i=0;i<outbound.length;i++) if (outbound[i]<0) augment(i,i+1);
      for (let i=0;i<outbound.length;i++) {
        const j=outbound[i];
        if (j<0) continue;
        if (p.table[i]<back.table[j]) {
          p.next.set(i,{plan:back,index:j}); back.prior.set(j,{plan:p,index:i});
        } else {
          back.next.set(j,{plan:p,index:i}); p.prior.set(i,{plan:back,index:j});
        }
      }
    }
    allocateDuties(this,yardPathLength,BUS_DAY,CIRCULATION,YARD_REST);
    installCompactDuties(this,yardPathLength,CIRCULATION,YARD_REST);
    const siteById=this.siteById;
    const groups=new Map();
    for (const v of this.roster) {
      v.shifts=splitShifts(v.blocks);
      if (v.reserve) v.relief={shiftLabel:'机动班',tripCount:0};
      for (const shift of v.reserve?[v.relief]:v.shifts) {
        const groupKey=[v.lineId,v.depot.id,v.reserve?'spare':Math.floor(shift.start/10800)].join(':');
        let pool=groups.get(groupKey);
        if (!pool) groups.set(groupKey,pool=[]);
        shift.pool=pool; shift.position=pool.length; pool.push(null);
      }
    }
    let staff=0;
    for (const pool of groups.values()) {
      pool.length+=Math.ceil(pool.length/6);
      for (let i=0;i<pool.length;i++) pool[i]=makeEmployee(staff++);
    }
    this.employeeCount=staff;
    // Baseline allocation and all staff pools are frozen before B3 supplements.
    installBrtPeakExtras(this, CIRCULATION, YARD_REST);
    for (const p of this.plans) {
      const assigned=[...new Set([...p.blocks.map(b=>b.plan.assignment[b.index]),...p.vehicles.filter(v=>v.compactPilot||v.compactSecondary)])];
      p.sites=new Set(assigned.map(v=>v.depot.id));
      p.maxYard=Math.max(YARD_ALLOWANCE,...assigned.map(v=>v.yardTime??0));
      p.maxWalk=Math.max(WALK_ALLOWANCE,...assigned.map(v=>v.walkTime??0));
      for (const id of p.sites) {
        let set=this.bySite.get(id);
        if (!set) this.bySite.set(id,set=new Set());
        set.add(p);
      }
      p.sites=[...p.sites].map(id=>siteById.get(id)).filter(Boolean);
      p.rangeOut=Math.max(p.out,...p.sites.map(q=>p.outBySite.get(q.id)??0),...(p.brtPeakBlocks||[]).map(b=>b.peakExtra.out));
      p.turnLead=Math.max(0,...[...(p.prior?.values()||[])].map(a=>a.plan.blocks[a.index]?.peakExtra?.turn*this.scale||this.turnLead(a.plan)));
      // A direct pair need only be queried back to the next departure:
      // even if split via the yard, its first leg must be parked by then.
      p.scanBack=Math.max(p.run*CIRCULATION,...p.blocks.map((b,i)=>{
        const link=p.next?.get(i);
        return (link?link.plan.table[link.index]:b.end)-p.table[i];
      }),...assigned.map(v=>(p.run+(p.backBySite.get(v.depot.id)??0)+(v.returnYardTime??55))*CIRCULATION));
    }
  }
  reserveFor(trip,live,preferred=null,reserved=null) {
    const home=trip.home, available=home.vehicles;
    return available.find(v=>(!preferred || preferred===v.typeKey) &&
      v.reserve&&!v.compactPilot&&!v.compactSecondary&&!reserved?.has(v.fleetId)&&!live.has(v.fleetId)&&![...this.overrides.values()].some(x=>x===v));
  }
  swapVehicle(trip,vehicle) {
    // Explicit relief only. Keep the reverse leg with its outbound block;
    // never let a spare inherit the rest of another driver's duty sheet.
    if (!vehicle?.reserve || (vehicle.compactPilot||vehicle.compactSecondary) || vehicle.lineId!==trip.plan.line.id) return trip;
    const block=trip.plan.blocks[trip.index], start=block.plan;
    const link=start.next?.get(block.index), last=link?.plan??start, d=vehicle.depot;
    const a=busDeadheadGeometry(this.city,d.gate,zoneOrigin(this.city,start.start,start.line.id));
    const b=busDeadheadGeometry(this.city,last.line.loop?last.start:last.end,d.gate);
    if (!a || !b) return trip;
    if (!start.outBySite.has(d.id)) this.noteDeadheadTime(start,d.id,Math.max(20,a.length/7.1+30));
    if (!last.backBySite.has(d.id)) last.backBySite.set(d.id,Math.max(20,b.length/7.1+30));
    for (const p of new Set([start,last])) {
      if (!p.sites.includes(d)) p.sites.push(d);
      let set=this.bySite.get(d.id);
      if (!set) this.bySite.set(d.id,set=new Set());
      set.add(p);
      p.maxWalk=Math.max(p.maxWalk,vehicle.walkTime); p.maxYard=Math.max(p.maxYard,vehicle.yardTime);
    }
    last.scanBack=Math.max(last.scanBack,(last.run+last.backBySite.get(d.id)+vehicle.returnYardTime)*CIRCULATION);
    this.overrides.set(start.key+':'+(trip.day*start.table.length+block.index),vehicle);
    if (link) this.overrides.set(link.plan.key+':'+(trip.day*link.plan.table.length+link.index),vehicle);
    this._dispatchCache.clear(); this._nearWindows.clear();
    return this.trip(trip.plan,trip.day,trip.index);
  }
  // The same block choice is read by physical dispatch, duty cards and the
  // remote passenger runs. Explicit larger replacement retains its priority.
  vehicleForTrip(plan,day,i,choices=this.compactSelections) {
    const block=plan.blocks[i],key=plan.key+":"+(day*plan.table.length+i);
    return this.overrides.get(key)||compactVehicleFor(this,block,day,choices)||block?.plan?.assignment[block.index];
  }
  setCompactChoice(slotId,day,value) {
    if(!this.compactSlotById?.has(slotId))return false;
    const key=day+'@'+slotId;
    if(this.compactSelections.get(key)===value)return true;
    this.compactSelections.set(key,value);
    this._nearWindows.clear();this._dispatchCache.clear();
    return true;
  }
  get now() { return this.clock.value ?? 0; }
  timeOfDay() { return mod(this.now, BUS_DAY); }
  getTable(lineId,rev) { return this.byKey.get(lineId*2+Number(!!rev))?.table || empty; }
  turnLead(plan) {
    return (plan.turnLength/FLEET_CRUISE+6)*CIRCULATION+18*this.scale;
  }
  reliefFor(spare, day=0) {
    const shift=spare?.relief;
    return shift ? {...member(shift,day),shiftLabel:shift.shiftLabel} : null;
  }
  trip(plan, day, i, follow = true) {
    const scale=this.scale, midnight=day*BUS_DAY, departure=midnight+plan.table[i];
    const block=plan.blocks[i], key=plan.key+":"+(day*plan.table.length+i);
    const prior=plan.prior?.get(i), link=plan.next?.get(i);
    const home=block.plan, vehicle=this.vehicleForTrip(plan,day,i);
    const depot=vehicle.depot, shift=vehicle.relief||block.shift, crew=member(shift,day);
    const reroute=this.deferredTurns.get(prior ? home.key+":"+(day*home.table.length+block.index) : key);
    const turning=!!prior&&!reroute, direct=link&&!reroute;
    const yardTime=vehicle.yardTime??YARD_ALLOWANCE, walkTime=vehicle.walkTime??WALK_ALLOWANCE;
    const returnYardTime=vehicle.returnYardTime??55;
    const peak=block.peakExtra;
    const out=turning ? 0 : prior && reroute ? reroute.out : peak?.out ?? plan.outBySite.get(depot.id) ??
      (depot===plan.depot?plan.out:roadEstimate(depot,plan.start));
    const ready=departure-18*scale;
    const rollout=turning ? departure-(peak?peak.turn*scale:this.turnLead(home)) :
      vehicle.reserve ? ready-(out+yardTime)*scale :
      Math.max(midnight+block.start+walkTime*scale,ready-(out+yardTime)*scale);
    const walkStart=turning ? rollout : rollout-walkTime*scale;
    // Reserve the actual reverse-lane connector, not a teleport nor a long
    // wait at a passenger stop. For a longer gap there is NO direct link.
    const serviceEnd=direct ? midnight+link.plan.table[link.index]-(peak?peak.turn*scale:this.turnLead(plan)) :
      link && reroute ? reroute.arrival : departure+(peak ? peak.run*scale : plan.run*CIRCULATION);
    const back=direct ? 0 : link&&reroute ? Math.max(.01,(reroute.parked-serviceEnd)/CIRCULATION-returnYardTime) :
      peak?.back??plan.backBySite.get(depot.id)??roadEstimate(depot,plan.line.loop?plan.start:plan.end);
    const parked=direct ? serviceEnd : link&&reroute ? reroute.parked :
      serviceEnd+(back+returnYardTime)*(peak?scale:CIRCULATION);
    const after=!direct && (link||(!vehicle.reserve && block.next));
    return {day,index:i,home,depot,yardTime,walkTime,returnYardTime,back,hasPrior:turning,
      next:follow && direct ? this.trip(link.plan,day,link.index,false) : null,
      nextViaDepot:!!after,nextDuty:follow && after ? this.trip(after.plan,day,after.index,false) : null,
      key,plan,vehicle,departure,rollout,walkStart,ready,serviceEnd,parked,
      ...(peak?{circulation:scale,peakExtra:true}:{}),
      driverId:crew.driverId,driverName:crew.driverName,driverStyle:crew.driverStyle,shiftLabel:shift.shiftLabel};
  }
  deferLinkedTripViaDepot(trip, now=this.now) {
    // Only a genuinely early arrival with two legal roads, a full park,
    // rest, driver walk, yard exit and boarding margin may split the pair.
    const next=trip.next, depot=trip.depot, v=trip.vehicle, s=this.scale;
    if (!next || next.departure-now<YARD_REST+((v.walkTime??WALK_ALLOWANCE)+
      (v.yardTime??YARD_ALLOWANCE)+(v.returnYardTime??55)+18)*s) return false;
    const back=busDeadheadGeometry(this.city,trip.plan.end,depot.gate);
    const outward=busDeadheadGeometry(this.city,depot.gate,zoneOrigin(this.city,next.plan.start,next.plan.line.id));
    if (!back || !outward) return false;
    const out=Math.max(outward.length/6.2+35,next.plan.outBySite.get(depot.id)??0);
    const parked=now+(back.length/6.2+35+(v.returnYardTime??55))*s;
    const walkStart=next.ready-(out+next.walkTime+next.yardTime)*s;
    if (parked+YARD_REST>walkStart) return false;
    for (const [key,q] of this.deferredTurns) if (q.parked<now-BUS_DAY) this.deferredTurns.delete(key);
    this.deferredTurns.set(trip.key,{arrival:now,parked,out});
    next.plan.rangeOut=Math.max(next.plan.rangeOut,out);
    this._dispatchCache.clear(); this._nearWindows.clear();
    Object.assign(trip,this.trip(trip.plan,trip.day,trip.index));
    return true;
  }
  dutyFor(vehicleOrFleetId, day=0) {
    const vehicle=typeof vehicleOrFleetId==='object'?vehicleOrFleetId:this.fleetIndex.get(String(vehicleOrFleetId));
    if (!vehicle) return null;
    const {fleetId,lineId,depot,reserve}=vehicle;
    const trips=[], shifts=[];
    let blocks=vehicle.compactBlocks??vehicle.blocks;
    if (reserve && this.overrides.size) {
      const jobs=new Set(blocks);
      for (const [key,v] of this.overrides) {
        if (v!==vehicle) continue;
        const [keyId,num]=key.split(':').map(Number), plan=this.byKey.get(keyId);
        if (Math.floor(num/plan.table.length)===day) jobs.add(plan.blocks[mod(num,plan.table.length)]);
      }
      blocks=[...jobs].sort((a,b)=>a.start-b.start);
    }
    for (const b of blocks) {
      const tr=this.trip(b.plan,day,b.index,false);
      if (tr.vehicle!==vehicle) continue;
      trips.push(tr);
      const link=b.plan.next?.get(b.index);
      if (link) trips.push(this.trip(link.plan,day,link.index,false));
    }
    for (let i=0;i<trips.length;i++) {
      const tr=trips[i], next=trips[i+1];
      if (next?.hasPrior) tr.next=next;
      else if (next) tr.nextDuty=next;
      tr.nextViaDepot=!!tr.nextDuty;
      let shift=shifts.at(-1);
      if (shift?.driverId!==tr.driverId) {
        shift={driverId:tr.driverId,driverName:tr.driverName,driverStyle:tr.driverStyle,
          shiftLabel:tr.shiftLabel,start:tr.walkStart,end:tr.parked,tripCount:0};
        shifts.push(shift);
      }
      shift.end=tr.parked; shift.tripCount++;
    }
    const crew=shifts[0]||this.reliefFor(vehicle,day);
    return {day,fleetId,lineId,depot,reserve,vehicle,trips,shifts,
      bayIndex:this.outdoor.get(depot.id)?.get(fleetId)?.bayIndex??-1,
      driverId:crew?.driverId,driverName:crew?.driverName,driverStyle:crew?.driverStyle,shiftLabel:crew?.shiftLabel};
  }
  releaseDispatchCache() {
    this._dispatchCache.clear();
  }
  dispatchRows(now=this.now,live,completed,extras,knownParked) {
    // This is a projection over the same assignments used by Traffic, not a
    // second spawn simulation. Lazy day cache is bounded, and only built
    // while the dashboard is actually inspected.
    const day=Math.floor(now/BUS_DAY), tod=mod(now,BUS_DAY);
    for (const n of this._dispatchCache.keys()) if (Math.abs(n-day)>1) this._dispatchCache.delete(n);
    const special=new Map();
    for (const trip of extras?.values()||[]) {
      if (!completed?.has(trip.key)) special.set(trip.vehicle.fleetId,trip);
    }
    const rows=[];
    for (const vehicle of this.roster) {
      const id=vehicle.fleetId, current=live?.get(id)||null, extra=special.get(id);
      const mark=knownParked?.get(id);
      const actualParked=!current && !!mark && mark.depotId===vehicle.depot.id;
      // Night lines run past midnight. Display the previous SERVICE DAY
      // until that driver's return, not a day-0 copy of tonight's roster.
      let date=current?.opsTrip?.day??day;
      if (!current && vehicle.blocks.length) {
        if (tod<vehicle.blocks.at(-1).end-BUS_DAY) date--;
        else if (tod>=vehicle.blocks[0].start+BUS_DAY) date++;
      }
      let cache=this._dispatchCache.get(date);
      if (!cache) this._dispatchCache.set(date,cache=new Map());
      let duty=cache.get(id);
      if (!duty) { duty=this.dutyFor(vehicle,date); cache.set(id,duty); }
      const trips=extra ? [...duty.trips,extra] : duty.trips;
      const shifts=extra ? [...duty.shifts,{driverId:extra.driverId,driverName:extra.driverName,
        driverStyle:extra.driverStyle,shiftLabel:extra.shiftLabel,start:extra.walkStart,
        end:extra.parked,tripCount:1}] : duty.shifts;
      let active=current?.opsTrip||null, next=null, completedCount=0;
      if (actualParked && mark.trip && mark.trip.walkStart<=now) active=mark.trip;
      for (const tr of trips) {
        if (completed?.has(tr.key)) {completedCount++;continue;}
        if (!active && tr.walkStart<=now && now<tr.parked &&
            (!actualParked || (!mark.trip && tr.walkStart>=mark.t && now<tr.rollout))) active=tr;
        if (tr.key===active?.key) {
          if (current ? ['deadhead-in','yard-in','yard-dropoff','blocked-return'].includes(current.opsPhase) :
            now>=tr.serviceEnd) completedCount++;
        } else if (tr.serviceEnd<=now && !(current?.opsTrip && tr.departure>(current.opsTrip.plannedDeparture??current.opsTrip.departure))) completedCount++;
        else if (!next && tr.departure>(active?.plannedDeparture??active?.departure??now)) next=tr;
      }
      let status=current?.opsPhase || (current?'service':active?scheduledPhase(active,now,this.scale):
        vehicle.reserve?'reserve':!next?'done':completedCount?'break':'off');
      if (status==='service' && current?._startDeparture>now) status='ready';
      if (status==='service' && current?.state==='layover') status='terminal-dropoff';
      if (actualParked && active) status=now<active.rollout?'driver-walk':'break';
      // A projected clock cannot assert a delay. Report missed milestones
      // only while the actual bus is still present in the observed scene.
      let overdueSeconds=0, overdueLabel='';
      if (current?.opsTrip) {
        const run=current.opsTrip;
        const returning=['deadhead-in','yard-in','yard-dropoff','blocked-return'].includes(current.opsPhase);
        const boarding=current._startDeparture!=null ||
          ['yard-out','deadhead-out','turnaround','blocked-out'].includes(current.opsPhase);
        const due=returning?run.parked:boarding?(run.plannedDeparture??run.departure):run.serviceEnd;
        overdueSeconds=Math.max(0,now-due);
        if (overdueSeconds>=60) {
          const milestone=returning?'归位':boarding?'发车':'到达终点';
          overdueLabel='已过计划'+milestone+'时间 '+Math.floor(overdueSeconds/60)+' 分钟';
        }
      }
      const crew=active||next||trips.at(-1)||duty;
      rows.push({...duty,trips,shifts,overdueSeconds,overdueLabel,driverId:crew.driverId,driverName:crew.driverName,
        driverStyle:crew.driverStyle,shiftLabel:crew.shiftLabel,status,phaseLabel:phaseLabels[status]||status,
        active,next,current,actualParked,completedCount,tripCount:trips.length});
    }
    return rows;
  }
  noteDeadheadTime(plan, id, seconds) {
    if (plan.outBySite.get(id)!==seconds) {
      this._dispatchCache.clear();
      this._nearWindows.delete(plan);
      this._nearWindows.delete(this.byKey.get(plan.key ^ 1)); // 同辆车的另一方向也可能引用此班次。
    }
    plan.outBySite.set(id,seconds);
    if(seconds>plan.rangeOut)plan.rangeOut=seconds;
  }
  releaseOverride(key) {
    if (this.overrides.delete(key)) { this._nearWindows.clear(); this._dispatchCache.clear(); }
  }
  visit(plan, start, end, callback, follow=true, window=null) {
    const table = plan.table;
    if (!table.length) return;
    for (let day=Math.floor(start/BUS_DAY)-1; day<=Math.floor(end/BUS_DAY); day++) {
      const from = start-day*BUS_DAY, to=end-day*BUS_DAY;
      let i=lowerBound(table,from);
      if(window&&i<table.length&&table[i]<=to)
        window.until=Math.min(window.until,day*BUS_DAY+table[i]+window.back);
      for (; i<table.length && table[i]<=to; i++) {
        if (!window) { callback(this.trip(plan,day,i,follow)); continue; }
        const ordinal=day*table.length+i;
        let trip=window.byOrdinal.get(ordinal);
        if (!trip) window.byOrdinal.set(ordinal,trip=this.trip(plan,day,i,false));
        if (ordinal<window.first) window.first=ordinal;
        window.last=ordinal;
        callback(trip);
      }
      // The earliest currently excluded departure entering the scan window.
      if(window&&i<table.length)
        window.until=Math.min(window.until,day*BUS_DAY+table[i]-window.lead);
    }
  }
  // 只有虚拟调度与场站占用可借用只读记录。时钟跨日时序号连续，倒拨、
  // 估时改变、换班或临时拆解折返都会重新求值。每个方向仅保留本次窗口。
  current(plan, callback, readOnly=false) {
    const now=this.now, s=this.scale, back=plan.scanBack,
      lead=Math.max(plan.turnLead||0,(plan.rangeOut+plan.maxYard+plan.maxWalk+24)*s);
    let view=null;
    if (readOnly) {
      view=this._nearWindows.get(plan);
      if (!view || view.scale!==s) {
        view={scale:s,at:NaN,until:NaN,byOrdinal:new Map(),active:[]};
        this._nearWindows.set(plan,view);
      }
      // The previous visit proved its exact active set until the first
      // clock boundary (window membership, start/parked, or day rollover).
      // Still emit every callback in original order, with live now used by
      // the caller. Direction-specific mutations invalidate the same cache.
      if(view.back===back&&view.lead===lead&&now>=view.at&&(now===view.at||now<view.until)){
        for(const trip of view.active)callback(trip);return;
      }
      view.back=back;view.lead=lead;
      view.until=Math.min((Math.floor((now-back)/BUS_DAY)+1)*BUS_DAY+back,
                         (Math.floor((now+lead)/BUS_DAY)+1)*BUS_DAY-lead);
      view.first=Infinity; view.last=-Infinity; view.active.length=0;
    }
    this.visit(plan,now-back,now+lead,trip=>{
      if(view){
        if(trip.walkStart>now)view.until=Math.min(view.until,trip.walkStart);
        else if(now<trip.parked)view.until=Math.min(view.until,trip.parked);
      }
      if (trip.walkStart>now || now>=trip.parked) return;
      const link=plan.next?.get(trip.index);
      if (link && !trip.nextViaDepot && !trip.next) trip.next=this.trip(link.plan,trip.day,link.index,false);
      if (view) view.active.push(trip);
      callback(trip);
    },false,view);
    if (view) {
      view.at=now;
      // Conservative microsecond cushion for inverse subtraction/addition
      // rounding at an exact timetable boundary; never postpone a callback.
      view.until-=1e-6;
      for (const k of view.byOrdinal.keys()) if (k<view.first || k>view.last) view.byOrdinal.delete(k);
    }
  }
  depotOccupancy(id, live, completed, extraTrips, knownParked) {
    const now=this.now, plans=this.bySite.get(id)||empty;
    const depot=this.siteById.get(id);
    if (!depot?.bays?.length) return { buses:[], drivers:[] };
    const occupied=new Map(),walkers=new Map();
    for (const plan of plans) {
      this.current(plan,trip=>{
        if (trip.depot.id!==id || completed?.has(trip.key)) return;
        if (now>=trip.rollout) occupied.set(trip.vehicle.fleetId,trip);
        else walkers.set(trip.vehicle.fleetId,trip);
      },true);
    }
    for (const trip of extraTrips?.values()||[]) {
      if(trip.depot.id!==id||now<trip.walkStart||now>=trip.parked)continue;
      if(now<trip.rollout)walkers.set(trip.vehicle.fleetId,trip);
      else occupied.set(trip.vehicle.fleetId,trip);
    }
    // A late, physically observed arrival wins over a projected departure.
    // The same bus remains visible while its next driver walks to the bay.
    for (const [fleetId,mark] of knownParked||[]) {
      if (mark.depotId!==id || live?.has(fleetId)) continue;
      occupied.delete(fleetId);
      if (mark.trip || walkers.get(fleetId)?.walkStart<mark.t) walkers.delete(fleetId);
      if (mark.trip && now>=mark.trip.walkStart && now<mark.trip.rollout) walkers.set(fleetId,mark.trip);
    }
    const canIdle=vehicle=>!occupied.has(vehicle.fleetId)&&!live?.has(vehicle.fleetId);
    const keep=this.outdoor.get(id) || new Map();
    const results = [], drivers=[];
    for (const [fleetId,{vehicle,bayIndex,row:fixed}] of keep) {
      if (!canIdle(vehicle)) continue;
      const bay=depot.bays[bayIndex], trip=walkers.get(fleetId);
      if (!trip) { results.push(fixed); continue; }
      const row={...fixed,phase:'driver-walk'};
      results.push(row);
      const points=vehicle.boardPath || [depot.room,bay.walkTo||bay];
      const length=vehicle.boardDistance ?? yardPathLength(points), walked=length - Math.max(0,(trip.rollout-now)/this.scale)*1.55;
      if (walked < 0) continue;
      row.door=Math.min(1,Math.max(0,(4-(length-walked))*1.4));
      const t=Math.max(0,Math.min(1,walked/Math.max(1,length)));
      const pose=yardPathPose(points,walked);
      drivers.push({ ...pose,id:trip.driverId,driverId:trip.driverId,driverName:trip.driverName,shiftLabel:trip.shiftLabel,seed:Number(fleetId),moving:true,phase:t*6 });
    }
    // Overflow parks under the opaque garage. Only the next driver or
    // occupied departure receives the door approach; no shared-position cars.
    if (depot.storage) for (const trip of [...walkers.values()].filter(q=>!keep.has(q.vehicle.fleetId)&&!live?.has(q.vehicle.fleetId))
      .sort((a,b)=>a.rollout-b.rollout).slice(0,1)) {
      const bay=depot.storage, points=[depot.room,...(bay.walkVia||[]),...depotDriverBoardingPath(bay,this.factory.BUS_TYPES?.[trip.vehicle.typeKey])];
      const len=yardPathLength(points), walked=len-Math.max(0,(trip.rollout-now)/this.scale)*1.55;
      if (walked>=0) drivers.push({...yardPathPose(points,walked),id:trip.driverId,driverId:trip.driverId,driverName:trip.driverName,shiftLabel:trip.shiftLabel,
        seed:Number(trip.vehicle.fleetId),moving:true,phase:(walked/Math.max(1,len))*6});
    }
    return { buses:results, drivers };
  }
  bayFor(trip) {
    return this.outdoor.get(trip.depot.id)?.get(trip.vehicle.fleetId)?.bayIndex ?? -1;
  }
}
