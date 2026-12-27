// Allocate a complete walk → pullout → public trip(s) → return → rest.
// A passenger run is never given a new identity at its final stop.
import { depotDriverBoardingPath } from './bus_depot_layout.js';
import { fleetBusWrap, fleetServiceFamily } from './bus_liveries.js';
import { depotOptions } from './bus_depot_roads.js';
import { FLEET_REGISTRY } from './baked/fleet_registry.js';

export function allocateDuties(ops, length, day, circulation, rest) {
  const {city,depots,factory}=ops;
  ops.siteById=new Map(depots.map(d=>[d.id,d]));
  const free=new Map();
  for (const d of depots) {
    ops.outdoor.set(d.id,new Map());
    ops.fleetByDepot.set(d.id,{pool:[],spare:[]});
    // Keep a signed visitor space for an unscheduled ride session. Prefer
    // the shorter ingress and walk for frequently dispatched buses.
    const spots=d.bays.filter(b=>b.index!==d.guestBayIndex && b.row+1<5+(d.extraRows||0)).map(b=>({
      b,long:b.col+(d.extraCols||0)>=3,score:length(b.ingress)+.5*length([d.room,...b.walkVia,b.walkTo]),
    })).sort((a,b)=>b.score-a.score||b.b.index-a.b.index);
    free.set(d,spots);
  }
  const options=depotOptions(city,depots), lines=new Map(), groups=[];
  for (const p of ops.plans) {
    let state=lines.get(p.line.id);
    if (!state) lines.set(p.line.id,state={
      plans:[],pool:[], ids:[...(FLEET_REGISTRY[p.line.id] || [])],
    });
    state.plans.push(p);
    const jobs=new Map();
    for (let i=0;i<p.table.length;i++) {
      if (p.prior?.has(i)) continue;
      const next=p.next?.get(i), last=next?.plan??p;
      if (!jobs.has(last)) jobs.set(last,[]);
      jobs.get(last).push({i,end:next?last.table[next.index]:p.table[i]});
    }
    for (const [last,events] of jobs) {
      const opts=options(p,last);
      if (!opts.length) throw Error('没有可通行的回场道路：'+p.line.name);
      for (const {depot,out,back} of opts) {
        p.outBySite.set(depot.id,out);
        last.backBySite.set(depot.id,back);
      }
      // First protect routes for which the next feasible garage is much
      // further away. The rule is stable across reloads and time scales.
      const priority=((opts[1]?.score??100000)-opts[0].score)*(1+Math.log(events.length))+Math.max(0,Math.max(opts[0].out,opts[0].back)-930)*1.8;
      const long=[0,1].some(n=>factory.busTypeForLine?.(p.line,n)==='b18');
      groups.push({p,last,state,opts,events,priority, long});
    }
  }
  let extraId=700000;
  const make=(p,d,state,reserve=false)=>{

    // Original numbers are not reissued. Keep their line and livery seed;
    // additional registrations are taken only when no asset is available.
    const prefix=10+depots.indexOf(ops.siteById.get(d.parentId||d.id));
    let pick=state.ids.findIndex(n=>n>0&&Math.floor(n/10000)===prefix);
    if (pick<0) pick=state.ids.findIndex(n=>n>0);
    const old=state.ids.length?state.ids.splice(Math.max(0,pick),1)[0]:extraId++;
    const fleetId=String(Math.abs(old));
    const typeKey=factory.busTypeForLine?.(p.line,Math.max(0,old))||
      (p.line.type==='community'?'b8':'b12');
    const list=free.get(d);
    let idx=list.length-1;
    if (typeKey==='b18') while (idx>=0 && !list[idx].long) idx--;
    if (idx<0) throw Error('没有适合该车型的独立车位：'+d.name+' '+p.line.name);
    const bay=list.splice(idx,1)[0].b;
    const v={fleetId,typeKey,family:fleetServiceFamily(p.line),wrapId:fleetBusWrap(p.line,fleetId,factory.BUS_TYPES?.[typeKey]),
      lineId:p.line.id,color:p.line.color,depot:d,reserve,busy:[],blocks:[]};
    const row=Object.freeze({fleetId,typeKey,wrapId:v.wrapId,color:v.color,
      x:bay.x,y:bay.y,z:bay.z,h:bay.h,bayIndex:bay.index,phase:'parked',door:0});
    ops.outdoor.get(d.id).set(fleetId,{vehicle:v,bayIndex:bay.index,row});
    v.boardPath=[d.room,...bay.walkVia,...depotDriverBoardingPath(bay,factory.BUS_TYPES?.[typeKey])];
    v.boardDistance=length(v.boardPath);
    v.walkTime=Math.ceil(v.boardDistance/1.55)+2;
    v.returnYardTime=Math.ceil(length(bay.ingress)/3.2)+7;
    v.yardTime=Math.ceil(length([bay,...bay.exit])/3.2)+7;
    state.pool.push(v); ops.roster.push(v); ops.fleetIndex.set(fleetId,v);
    const at=ops.fleetByDepot.get(d.id);
    at.pool.push(v);
    if (reserve) at.spare.push(v);
    return v;
  };
  // All times are on the 24-hour service clock. The 4x walk/out allowance
  // covers the fastest supported clock. Scales below 4 use the same fleet.
  groups.sort((a,b)=>b.long-a.long || b.priority-a.priority || a.p.key-b.p.key);
  const fits=(d,long)=>long?free.get(d).some(q=>q.long):free.get(d).length;
  for (const {p,last,state,opts,events,long} of groups) {
    for (const {i,end} of events) {
      let chosen, use, closestOpen;
      const from=(v,o)=>p.table[i]-(o.out+v.yardTime+v.walkTime+60)*4;
      const to=(v,o)=>end+(last.run+o.back+v.returnYardTime)*circulation+rest;
      for (const o of opts) {
        if (!closestOpen && fits(o.depot,long)) closestOpen=o;
        // Reuse a bus from the same corridor when the alternative costs just
        // a few extra seconds. Never borrow a vehicle that is still away.
        if (closestOpen && o.score>closestOpen.score+50) break;
        let prev=-Infinity;
        for (const v of state.pool) {
          if (v.depot!==o.depot) continue;
          const a=from(v,o), b=to(v,o);
          let busy=false, pre=-day*2;
          for (const [x,y] of v.busy) {
            if ((x<b&&y>a)||(x+day<b&&y+day>a)||(x-day<b&&y-day>a)) {busy=true;break;}
            if (y<=a && y>pre) pre=y;
          }
          if (!busy && pre>prev) {chosen=v;use=o;prev=pre;}
        }
        if (chosen) break;
      }
      if (!chosen) {
        if (!closestOpen) {
          closestOpen=options(p,last,true).find(q=>fits(q.depot,long));
          if (!closestOpen) throw Error('候选场站全部满位：'+p.line.name);
          p.outBySite.set(closestOpen.depot.id,closestOpen.out);
          last.backBySite.set(closestOpen.depot.id,closestOpen.back);
        }
        use=closestOpen; chosen=make(p,use.depot,state);
      }
      const a=from(chosen,use),b=to(chosen,use);
      chosen.busy.push([a,b]); p.assignment[i]=chosen; p.earliest[i]=a;
      const block={plan:p,index:i,start:a,end:b-rest};
      chosen.blocks.push(block); p.blocks[i]=block;
      const link=p.next?.get(i);
      if (link) link.plan.blocks[link.index]=block;
    }
  }
  // First allocate one usable reserve per terminal, then store surplus
  // vehicles. An idle vehicle has no scheduled route; the dispatcher checks
  // its actual gate and both legal roads before accepting an extra trip.
  const parked=(p,state)=>{
    const {plans}=state;
    const paired=plans.length===2&&!p.line.loop?plans.find(q=>q!==p):p;
    const ranked=options(p,paired);
    const long=[0,1].some(n=>factory.busTypeForLine?.(p.line,n)==='b18');
    let d=ranked.find(o=>fits(o.depot,long))?.depot;
    if (!d) {
      let best=Infinity;
      for (const q of depots) if (fits(q,long)) {
        const r=Math.hypot(q.gate.x-p.start.x,q.gate.z-p.start.z);
        if (r<best) {best=r;d=q;}
      }
    }
    if (!d) throw Error('无备用车位：'+p.line.name);
    return make(p,d,state,true);
  };
  for (const state of lines.values()) {
    for (const p of state.plans) parked(p,state);
    // A real, registered relief asset survives a shorter block. Allocate it
    // at its own line's normal place in the ID sequence and to a legal bay.
    const last=state.plans.at(-1), retain=last.line.retainedFleet||0;
    while(state.pool.length+state.ids.length<retain)parked(last,state);
  }
  for (const state of lines.values()) {
    const {plans,pool,ids}=state, spares=[];
    for (const v of pool) {
      v.blocks.sort((a,b)=>a.start-b.start);
      for (let i=1;i<v.blocks.length;i++) v.blocks[i-1].next=v.blocks[i];
    }
    // The old fleet does not disappear when a shorter pull-in frees a bus.
    // Keep every remaining identity available for relief on its own line.
    let i=0;
    while (ids.length) parked(plans[i++%plans.length],state);
    for (const v of pool) if (v.reserve) spares.push(v);
    for (const p of plans) {
      const assigned=[...new Set(p.blocks.map(b=>b.plan.assignment[b.index]))];
      const paired=plans.length===2&&!p.line.loop?plans.find(q=>q!==p):p;
      for (const {depot,out} of options(p,paired)) p.outBySite.set(depot.id,out);
      const rank=v=>p.outBySite.get(v.depot.id)??(20000+Math.hypot(v.depot.gate.x-p.start.x,v.depot.gate.z-p.start.z));
      p.vehicles=[...assigned,...[...spares].sort((a,b)=>rank(a)-rank(b))];
      const primary=p.assignment.filter(Boolean).sort((a,b)=>rank(a)-rank(b))[0]??p.vehicles[0];
      p.depot=primary.depot; p.out=p.outBySite.get(p.depot.id)??options(p,paired)[0].out;
      p.back=p.backBySite.get(p.depot.id)??options(p,p)[0].back;
      let rows=ops.byDepot.get(p.depot.id);
      if (!rows) ops.byDepot.set(p.depot.id,rows=[]);
      rows.push(p);
    }
  }
}
