// CityFlow keeps the original OD and passenger counts. The hire market may
// remove a party from it once, before it queues, or replace the last walk.
// No dedicated demand generator or parallel completion ledger is involved.
import {RoadBook,dist,clamp} from './roads.js';
import {Dispatch,CLASSES,estimate} from './dispatch.js';
const plus=(m,k,n)=>m.set(k,(m.get(k)||0)+n);
const sector=(h)=>h<5?'night':h<10?'am':h<16?'day':h<20?'pm':'late';
export function attachMarket(f,opts={}){
  if(f.hire)return f.hire;
  const market=new CityMarket(f,opts);
  f.hire=market;f.live.hireWait=0;f.live.hireRide=0;
  if(f.now!=null)market.start(f.now);
  return market;
}
function transitCost(g,r,scale,wet) {
  if(!r?.legs?.length)return Infinity;
  const p=g.profile;let t=(r.access+r.egress)/1.3*p.walkWeight*wet;
  for(const l of r.legs){
    t+=(l.walkSec||0)*p.walkWeight*wet+(l.waitSec||0)*p.waitWeight/scale;
    t+=(l.rideSec||0)/(l.mode==='tram'?scale:1)*(p.timeWeight+p.crowdWeight*Math.max(0,(l.crowding||0)-.45));
    t+=(l.fareYuan||0)*p.fareWeight;
  }
  return t+(r.legs.length-1)*p.transferPenaltySec;
}
class CityMarket extends Dispatch {
  constructor(f,opts){
    super(new RoadBook(f.city),opts);this.flow=f;
    this.scale=clamp(opts.scale||f.opts.timeScale||4,1,4);this.weather=opts.weather;
    this.events=(event,o,d)=>this._event(event,o,d);this.selected=0;this.returned=0;this.delivered=0;this.channels={};
    this.hubs=[...(f.city.railHubs||[]),...(f.city.airport?[{...f.city.airport.terminal,name:'临江机场'}]:[]),
      ...(f.city.landmarks||[]).filter(p=>/万象城|会展|国贸/.test(p.name))];
    this.stands=[];this.calendar=null;this.fleet=opts.fleet??240;
  }
  start(at){
    if(this.calendar!=null)return;
    this.calendar=this.first=at;
    const zones=this.flow.demand.zones||[],r=this.roads,all=[];
    for(const p of this.hubs){
      const q=r.near(p,700,3).find(q=>q.road&&!all.some(b=>dist(q,b)<12));
      if(q){q.name=p.name+'候客区';this.stands.push(q);all.push(q);}
    }
    // Deterministic fleet supply. The random stream for OD, signals and
    // ambient traffic is never used here. Idle cars occupy off-road stands.
    const zoneCount=zones.length;let seed=(this.flow.opts.seed||102)>>>0;
    const draw=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    let tries=0;
    while(all.length<this.fleet&&zoneCount&&tries++<this.fleet*8){
      const s=zones[Math.floor(draw()*zoneCount)],q=r.site(s);
      if(q&&!all.some(a=>dist(q,a)<45))all.push(q);
    }
    for(const [i,p] of all.slice(0,this.fleet).entries()){
      const k=i< this.stands.length?'cab':['eco','cab','eco','plus','cab','eco','van','eco','cab','plus'][i%10];
      const d=this.register(p,k,{stand:i<this.stands.length?p:null,offRoad:true,shift:i%8});
      d.prefs.radius=1000;
    }
    this.shifts();this.schedule(120,'shift');
  }
  shifts(){
    const band=sector(this.hour);if(this.band===band)return;
    this.band=band;
    for(const d of this.drivers.values()){
      if(d.player||d.temp)continue;
      const wanted=d.stand||d.shift<(band==='night'?3:band==='late'?6:band==='day'?7:8);
      if(!wanted&&d.online)this.pause(d,true);
      if(wanted&&!d.online)this.resume(d);
    }
  }
  clock(){
    const t=this.flow.now;if(t>this.calendar){this.time+=(t-this.calendar)/this.scale;this.calendar=t;}
  }
  retime(scale){
    this.clock();if(this.scale===scale)return;
    const f=this.flow;
    for(const e of f.heap.a)if(e.tag==='hire')e.t=f.now+Math.max(0,e.t-f.now)*scale/this.scale;
    f.heap.a.sort((a,b)=>a.t-b.t||a.n-b.n);this.scale=scale;
  }
  schedule(sec,kind,o=null){
    this.flow._schedule(this.flow.now+Math.max(.01,sec)*this.scale,'hire',{kind,o,version:o?.version});
  }
  _portal(id){
    const s=this.flow.net.stopById.get(id);
    if(!s||s.mode==='tram')return null;
    const p=s.mode==='metro'?this.flow.city.metro?.stations?.[s.rawId??Number(id.slice(6))]?.entrances?.find(e=>!e.closed):s;
    if(!p)return null;
    const q=this.roads.site(p);
    return q&&q.walk<=160?{...q,name:s.name+(s.mode==='metro'?'地铁口':'站附近')}:null;
  }
  // Returns remaining cohort size. Allocation happens only for a real
  // compatible driver, not a fixed share of the city or a newly drawn OD.
  offer(g,result,after=null){
    if(g.hired||g.attempt||!g.demandId||result?.walkOnly||!g.n)return g.n;
    const f=this.flow,z=f.demand.zones,orig=z[g.orig],dest=z[g.dest];if(!orig||!dest)return g.n;
    this.clock();
    const physical=this.scale,p=g.profile,wet=this.weather==='rain'?1.36:1;
    const urgent=/medical|hospital|rail|airport/.test(g.purpose||'')||dest.hubId||orig.hubId;
    const walkWeight=p.walkWeight*wet, value=p.fareWeight*(urgent?.73:1);
    const limit=p.maxWalkM||750;
    let comparison=after?(g.egress||0)*walkWeight/1.3:transitCost(g,result,physical,wet);
    // A failed PT search doesn't make an unlimited taxi fare affordable.
    if(!Number.isFinite(comparison))comparison=(urgent?2500:1450)+dist(orig,dest)*.125+(this.hour<6||this.hour>=22?240:0);
    if(comparison<8*value+40||after&&g.egress<380)return g.n;
    const a=after?this._portal(after):this.roads.site(orig);if(!a||a.walk>limit)return g.n;
    const list=this.nearby(a,2250);
    if(!list.length)return g.n;
    const candidates=[];
    for(const d of list){
      const from=this.source(d);if(!from||d.temp||d.playerOnly)continue;
      if(d.current?.until)d.current.remaining=Math.max(0,d.current.until-this.time);
      const m=dist(from,a);
      if(d.player?m>(d.prefs.radius||Infinity):m>2200||d.current&&m>1000)continue;
      candidates.push({d,m,weight:m/9+(d.current?d.current.remaining:0)+d.prefab.base*value});
    }
    if(!candidates.length)return g.n;
    candidates.sort((a,b)=>a.weight-b.weight);
    const options=[];
    const to=this.roads.site(dest);
    if(to)options.push({b:to,leg:null});
    if(!after && result?.legs?.length && result.access>=350){
      const b=this._portal(result.from);
      if(b)options.push({b,leg:result});
    }
    // Only this synchronous offer shares pickup measurements. Re-quote each
    // driver for both destinations and again after the request callbacks.
    let best=null,pickups;
    for(const {b,leg} of options){
      const straight=dist(a,b),walk=(a.walk+b.walk)*1.18;
      if(straight<220||walk>limit||walk>straight*.85)continue;
      const cap=leg?result.access*walkWeight/1.3:comparison;
      if(walk*walkWeight/1.3+straight/17*p.timeWeight+value*(8+Math.max(0,straight-2000)*.00195)>cap)continue;
      const route=this.roads.path(a,b,this.time);if(!route)continue;
      for(let i=0;i<5&&i<candidates.length;i++){
        const {d}=candidates[i];
        const fare=estimate(d.kind,route,this.hour),base=route.seconds*p.timeWeight+fare*value+walk/1.3*walkWeight+10;
        if(base>=cap)continue;
        const test={a,b,kind:d.kind,state:'open',route,source:'city',readyAt:this.time+Math.max(0,a.walk*1.18/1.3-(g.initialWalk||0)/physical)};
        pickups??=new Map();
        const q=this.quote(d,test,true,pickups);if(!q||q.eta>Math.min(300,p.maxWaitSec/physical))continue;
        const cost=base+Math.max(0,q.eta-a.walk/1.3)*p.waitWeight;
        if(cost>=cap)continue;
        const gain=cap-cost-q.pickup.meters*.018+(q.pre?8:0);
        if(!best||gain>best.gain)best={gain,q,b,leg,route};
      }
    }
    if(!best)return g.n;
    const {q,b,leg,route}=best,kind=q.d.kind;
    // CityFlow cohorts are not a single bus-sized party. Never bill or
    // displace the rest of a cohort when a car only has a few seats.
    const n=Math.min(q.d.prefab.capacity,g.n);
    const rider=g.demandId+'@'+g.id+'-'+g.n;
    const party={...g,n,hired:true,state:'hireWait',accessChoices:null,egressChoices:null};
    const channel=kind==='cab'?(orig.hubId?'rank':q.pickup.meters<=240&&!q.pre?'hail':'app'):'app';
    const o=this.request({a,b,route,kind,n,rider,channel,party,after,leg,result,
      readyAt:this.time+Math.max(0,a.walk*1.18/1.3-(g.initialWalk||0)/physical)});
    if(!o)return g.n;
    this.selected+=n;f.live.hireWait+=n;g.n-=n;this.channels[channel]=(this.channels[channel]||0)+1;
    const preferred={...q,o,version:o.version};
    const alt=this.choose(o,true,pickups);
    const pick=alt&&alt.eta<q.eta+25?alt:preferred;
    if(!this.assign(pick))this.cancel(o,'已无空车');
    return g.n;
  }
  _event(event,o,previous){
    const f=this.flow,d=o.driver;
    if(o.party){
      const g=o.party;
      if(event==='riding'){
        f.live.hireWait-=g.n;f.live.hireRide+=g.n;g.state='hireRide';
        if(o.after)plus(f.daily.completedTransfers,g.lastMode+'→hire',g.n);
      }
      if(event==='done'||event==='cancelled'){
        if(g.state==='hireRide')f.live.hireRide-=g.n;else f.live.hireWait-=g.n;
        g.initialWalk=0;
        if(event==='done'){
          this.delivered+=g.n;
          if(o.leg){
            g.lastMode='hire';plus(f.daily.transfers,'hire→'+o.leg.legs[0].mode,g.n);
            f.live.planning+=g.n;f._accept(g,{...o.leg,access:o.b.walk*1.18});
          }else this._finishWalk(g,o.b.walk*1.18);
        }else{
          this.returned+=g.n;
          if(o.after)this._finishWalk(g,g.egress);
          else {f.live.planning+=g.n;f._accept(g,o.result);}
        }
      }
    }
    if(event==='requeue'&&o.party)this.schedule(1,'retry',o);
    if(event==='offer')this.schedule(24,'expireOffer',o);
    if(d&&!d.player&&!d.local){
      if(event==='pickup'){
        d.offRoad=false;
        o.untilPickup=this.time+o.pickup.seconds;
        this.schedule(o.pickup.seconds,'arrive',o);
      }
      if(event==='waiting')this.schedule(Math.max(2.5,(o.readyAt||0)-this.time+2.5),'board',o);
      if(event==='riding'){
        o.until=this.time+o.route.seconds;
        if(this.links&&o.remaining>300)this.schedule(o.remaining-299,'eligible',o);
        this.schedule(o.remaining,'end',o);
      }
      if(event==='drop')this.schedule(3,'settle',o);
      if(event==='done'||event==='cancelled')d.offRoad=!d.current;
    }
    this.localEvent?.(event,o,previous);
    this.options.audit?.(event,o,this.time);
  }
  _finishWalk(g,m){
    g.state='walk';this.flow.live.walking+=g.n;
    this.flow._schedule(this.flow.now+Math.max(0,m||0)/1.3,'egress',g);
  }
  process({o,version,kind}){
    this.clock();
    if(kind==='shift'){this.shifts();this.schedule(120,'shift');return;}
    if(o.version!==version||!this.active.has(o.id))return;
    if(kind==='retry'){
      const patience=(o.party?.profile?.maxWaitSec||1800)/this.scale;
      if(this.time-o.created>=patience||!this.assign(this.choose(o,true)))this.cancel(o,'附近无空车');
      return;
    }
    const d=o.driver;if(!d)return;
    if(kind==='expireOffer'){if(d.offer===o)this.requeue(o);return;}
    if(d.local||d.player||d.current!==o)return;
    if(kind==='arrive'){
      if(!this.free(o.a,o)){this.schedule(3,'arrive',o);return;}
      this.move(d,o.pickup.meters,o.pickup.seconds,o.pickup.meters/Math.max(.01,o.pickup.seconds));
      d.pos=o.a;this.arrive(d);
    }else if(kind==='board'){if(!this.board(d))this.schedule(1,'board',o);}
    else if(kind==='eligible')this.predict(d,o.until-this.time);
    else if(kind==='end'){
      if(!this.free(o.b,o)){this.schedule(4,'end',o);if(d.next)this.predict(d,4);return;}
      d.pos=o.b;this.move(d,o.route.meters,Math.max(0,o.route.seconds-o.route.signals*9),8);
      this.move(d,0,o.route.signals*9,0);this.drop(d);
    }else if(kind==='settle')this.settle(d);
  }
  check(){
    super.check();
    const l=this.flow.live;
    if(this.selected!==this.delivered+this.returned+l.hireWait+l.hireRide)throw Error('unbalanced CityFlow taxi passengers');
    return true;
  }
  summary(){return {...super.summary(),passengers:this.selected,returned:this.returned,delivered:this.delivered,channels:{...this.channels}};}
}
