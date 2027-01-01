// A single owner for both physical and timetable orders. All durations in this
// module are seconds of driving, not accelerated calendar seconds.
import {dist,clamp,signKey} from './roads.js';
export const CLASSES={
  cab:{label:'巡游出租',kind:'taxi',body:'sedan',model:'巡游轿车',base:10,included:2500,km:2.35,slow:.48,fee:0,capacity:4},
  eco:{label:'经济快车',kind:'sedan',body:'sedan',model:'纯电轿车',base:8,included:2000,km:1.95,slow:.32,fee:.16,capacity:4},
  plus:{label:'舒适专车',kind:'suv',body:'suv',model:'舒适 SUV',base:13,included:2400,km:2.65,slow:.48,fee:.18,capacity:4},
  van:{label:'商务出行',kind:'mpv',body:'mpv',model:'商务 MPV',base:18,included:2400,km:3.15,slow:.64,fee:.18,capacity:6},
};
const colors=[[0xe4e9ed,'珍珠白'],[0x23466e,'深海蓝'],[0x34373c,'石墨灰'],[0x831e32,'酒红色']];
export const money=x=>Math.round(x*100)/100;
export function tariff(kind,meters,slow,hour) {
  const k=CLASSES[kind],night=hour>=23||hour<5;
  const km=Math.max(0,meters-k.included)/1000;
  const kmFee=km*k.km+Math.max(0,meters-15000)/1000*k.km*.4;
  return money((k.base+kmFee+Math.max(0,slow)/60*k.slow)*(night?1.2:1));
}
export const estimate=(kind,route,hour)=>tariff(kind,route.meters,route.signals*9,hour);
export const defaultPrefs=()=>({auto:true,chain:true,radius:1000,length:'any',toward:false,area:'',closeAfter:false});
const terminal=o=>!o||o.state==='done'||o.state==='cancelled';
const place=(a,b)=>signKey(a)===signKey(b)&&Math.abs(a.s-b.s)<9;
const cell=(p,r=600)=>Math.floor(p.x/r)*8192+Math.floor(p.z/r);
class Grid {
  constructor(){this.map=new Map();this.keys=new Map();}
  delete(obj){
    const key=this.keys.get(obj);if(key===undefined)return;
    const v=this.map.get(key);v.delete(obj);if(!v.size)this.map.delete(key);this.keys.delete(obj);
  }
  put(obj,p){
    const k=cell(p);if(k===this.keys.get(obj))return;
    this.delete(obj);this.keys.set(obj,k);
    if(!this.map.has(k))this.map.set(k,new Set());
    this.map.get(k).add(obj);
  }
  near(p,r){
    const a=[],key=cell(p),n=Math.ceil(r/600);
    for(let x=-n;x<=n;x++)for(let z=-n;z<=n;z++){
      const list=this.map.get(key+x*8192+z);if(list)for(const item of list)a.push(item);
    }
    return a;
  }
}
const bucket=()=>({requested:0,assigned:0,picked:0,done:0,cancelled:0,reassigned:0,
  pre:0,linked:0,completedLinks:0,wait:0,pickup:0,empty:0,paid:0,fares:0,net:0,stars:0,pax:0,avoided:0});
const pct=(list,p)=>list.length?[...list].sort((a,b)=>a-b)[Math.ceil(list.length*p)-1]:null;
const finite=(x,v)=>Number.isFinite(x)?x:v;
export class Dispatch {
  constructor(roads,opts={}){
    this.roads=roads;this.options=opts;
    this.time=0;this.calendar=0;this.drivers=new Map();this.players=new Set();this.active=new Map();this.riders=new Map();
    this.supply=new Grid();this.waiting=new Grid();this.claims=new Map();
    this.sequence=0;this.ident=0;this.history=[];this.released=[];this.events=opts.events||(()=>{});
    this.buckets=new Map();this.stats=bucket();this.samples=[];this.pickups=[];this.links=opts.chain!==false;
    this.temporary=0;this.created=0;this.recycled=0;
  }
  get hour(){return ((this.calendar/3600)%24+24)%24;}
  _bucket(k){if(!this.buckets.has(k))this.buckets.set(k,bucket());return this.buckets.get(k);}
  count(o,k,v=1){
    this.stats[k]+=v;
    for(const b of o.counters)b[k]+=v;
    if(o.driver)o.driver.stats[k]+=v;
  }
  register(pos,kind,extra={}){
    const id=++this.ident,[color,paint]=kind==='cab'?[0x168263,'临江绿']:colors[id%colors.length];
    const d={id,kind,pos,color,paint,plate:'临A·'+(kind==='eco'?'D':'')+String(10000+id).padStart(5,'0'),
      prefab:CLASSES[kind],online:true,opened:this.time,stats:bucket(),current:null,next:null,offer:null,
      available:this.time,prefs:defaultPrefs(),...extra};
    if(d.temp){this.created++;this.temporary++;}
    if(d.player)this.players.add(d);this.drivers.set(id,d);this.index(d);return d;
  }
  remove(d){
    if(!this.drivers.has(d.id)||d.current||d.next||d.offer)return false;
    this.supply.delete(d);this.drivers.delete(d.id);this.players.delete(d);
    if(d.temp){this.temporary--;this.recycled++;}
    return true;
  }
  source(d){
    if(!d.online||d.offer||d.next||d.prefs.closeAfter||d.retiring)return null;
    if(!d.current)return d.pos;
    if(!this.links||!d.prefs.chain||d.current.state!=='riding'||d.current.remaining>300)return null;
    return d.current.b;
  }
  index(d){const p=this.source(d);if(p)this.supply.put(d,p);else this.supply.delete(d);}
  free(p,except){
    for(const q of this.claims.get(signKey(p))||[])if(q.owner!==except&&place(p,q.p))return false;
    return true;
  }
  reserve(o,p){
    if(!this.free(p,o))return false;
    this.release(o);
    const k=signKey(p);if(!this.claims.has(k))this.claims.set(k,new Set());
    o.stop={p,owner:o};this.claims.get(k).add(o.stop);return true;
  }
  release(o){
    if(!o.stop)return;
    const k=signKey(o.stop.p),s=this.claims.get(k);s?.delete(o.stop);
    if(!s?.size)this.claims.delete(k);o.stop=null;
  }
  request({a,b,route,kind='eco',rider,source='city',n=1,channel='app',...meta}){
    if(!route||!a||!b||!CLASSES[kind]||n<1||n>CLASSES[kind].capacity||!rider||this.riders.has(rider))return null;
    const id=++this.sequence,stamp=this.hour;
    const o={...meta,a,b,route,id,rider,source,n,kind,channel,stamp,created:this.time,state:'open',
      driver:null,version:0,meters:0,slow:0,empty:0,charge:0,rough:0,hits:0,passed:0,remaining:0,
      quote:estimate(kind,route,stamp),counters:[this._bucket('src:'+source),this._bucket('hour:'+Math.floor(stamp)),
        this._bucket('region:'+a.zone),this._bucket('kind:'+kind)]};
    this.count(o,'requested');this.riders.set(rider,o);this.active.set(id,o);this.waiting.put(o,a);this.events('request',o);return o;
  }
  eligible(d,o){
    return !((o.party||o.source==='city')&&(d.temp||d.playerOnly)||o.source==='rider'&&d.player);
  }
  nearby(p,r){
    const pool=this.supply.near(p,r);
    for(const d of this.players)if(!pool.includes(d)&&this.source(d))pool.push(d);
    return pool;
  }
  quote(d,o,wide=false,pickups){
    if(!d||this.drivers.get(d.id)!==d||!o||!this.eligible(d,o)||o.state!=='open'||o.driver||d.kind!==o.kind||o.only&&o.only!==d||
      o.blocked===d&&o.blockUntil>this.time||o.channel==='hail'&&d.current)return null;
    const from=this.source(d);if(!from||!this.free(o.a,o))return null;
    const pref=d.prefs,lead=d.current?d.current.remaining+3:0;
    const radius=pref.radius||Infinity;
    const max=wide&&!d.player?Math.max(radius,2700):radius;
    if(dist(from,o.a)>max+10)return null;
    const pickup=this.roads.path(from,o.a,this.time,pickups);if(!pickup||pickup.meters>max)return null;
    const eta=lead+pickup.seconds;
    if(o.readyAt!=null && o.readyAt-this.time-eta>90)return null;
    const size=o.route.meters<3000?'short':o.route.meters<8500?'mid':'long';
    const mismatch=(pref.length!=='any'&&pref.length!==size?70:0)+(pref.area&&pref.area!==o.b.zone?110:0);
    let contra=0;
    if(pref.toward){
      const dir=d.current?{x:d.current.b.x-d.current.a.x,z:d.current.b.z-d.current.a.z}:
        {x:Math.sin(d.pos.h||0),z:Math.cos(d.pos.h||0)};
      if(dir.x*(o.b.x-o.a.x)+dir.z*(o.b.z-o.a.z)<0)contra=95;
    }
    const score=eta+pickup.meters*.027+mismatch+contra-(d.current?9:clamp((this.time-d.available)*.025,0,15));
    return {d,o,from,eta,score,pickup,pre:!!d.current,version:o.version,quoted:this.time};
  }
  choose(o,wide=false,pickups){
    if(!o||o.state!=='open')return null;
    // Separate shortlists: a queue of about-to-finish cars cannot hide a
    // nearby free cab. Human drivers have a separate user-selected radius.
    const shortlist=[[],[]],people=[];
    for(const d of this.nearby(o.a,this.players.size?wide?2700:1100:3000)){
      if(d.kind!==o.kind||!this.eligible(d,o)||o.only&&o.only!==d||o.blocked===d&&o.blockUntil>this.time)continue;
      const from=this.source(d);if(!from)continue;
      if(d.player){people.push(d);continue;}
      const m=dist(from,o.a);
      if(m>Math.max(d.prefs.radius||Infinity,wide?2700:0)+10)continue;
      shortlist[+!!d.current].push({d,t:m/12+(d.current?.remaining||0)});
    }
    const list=shortlist.flatMap(a=>a.sort((a,b)=>a.t-b.t||a.d.id-b.d.id).slice(0,6).map(u=>u.d)).concat(people);
    let idle=null,link=null;
    for(const d of list){
      const q=this.quote(d,o,wide,pickups);if(!q)continue;
      if(q.pre){if(!link||q.score<link.score)link=q;}
      else if(!idle||q.score<idle.score)idle=q;
    }
    if(!link)return idle;
    if(idle&&(idle.eta+35<link.eta||idle.score<=link.score))return idle;
    link.avoided=idle?Math.max(0,idle.pickup.meters-link.pickup.meters):0;
    return link;
  }
  assign(q,manual=false){
    if(!q)return false;
    const {d,o}=q;
    // Compare-and-set at the final mutation point. Quotes can be stale
    // after a manual accept, a cancellation or another dispatch on this tick.
    if(o.state!=='open'||o.driver||this.active.get(o.id)!==o||!this.eligible(d,o)||!this.source(d)||!!d.current!==q.pre||
       this.source(d)!==q.from||this.drivers.get(d.id)!==d||q.version!==o.version||this.time-q.quoted>3||
       o.blocked===d&&o.blockUntil>this.time||o.only&&o.only!==d||o.kind!==d.kind)return false;
    // A reservation locks a passenger, never a future parking space. Only
    // a car at a kerb may claim it, and it releases the lock on departure.
    o.driver=d;this.waiting.delete(o);o.version++;o.pickup=q.pickup;o.eta=q.eta;o.deadline=this.time+q.eta+120;
    if(!d.prefs.auto&&!manual){
      o.state='offer';d.offer=o;o.offerUntil=this.time+24;this.index(d);this.events('offer',o);return true;
    }
    this.count(o,'assigned');
    if(d.current){
      o.state='reserved';d.next=o;this.count(o,'pre');o.avoided=q.avoided||0;
    }else {d.current=o;o.state='pickup';o.startPickup=this.time;}
    this.index(d);this.events(o.state,o);return true;
  }
  accept(d){
    const o=d.offer;if(!o||!d.online||this.time>o.offerUntil)return false;
    this._detach(o);
    if(this.assign(this.quote(d,o,true),true))return true;
    this.count(o,'reassigned');o.blocked=d;o.blockUntil=this.time+30;
    this.events('requeue',o,d);return false;
  }
  _detach(o){
    const d=o.driver;if(!d)return;
    this.release(o);
    if(d.next===o)d.next=null;if(d.current===o)d.current=null;if(d.offer===o)d.offer=null;
    o.version++;o.driver=null;o.linked=false;o.avoided=0;o.state='open';this.waiting.put(o,o.a);this.index(d);
  }
  requeue(o,avoid=30){
    if(terminal(o)||o.state==='riding'||o.state==='drop'||!o.driver)return false;
    const d=o.driver;this.count(o,'reassigned');this._detach(o);o.blocked=d;o.blockUntil=this.time+avoid;
    this.events('requeue',o,d);if(!d.current)this.promote(d);return true;
  }
  pause(d,after=false){
    d.prefs.closeAfter=after;d.online=false;
    if(d.next)this.requeue(d.next);if(d.offer)this.requeue(d.offer);
    this.index(d);
  }
  resume(d){d.online=true;d.prefs.closeAfter=false;d.available=this.time;this.index(d);}
  predict(d,seconds){
    const o=d.current;if(!o)return;
    if(o.state==='riding')o.remaining=Math.max(0,finite(seconds,Infinity));
    else o.eta=Math.max(0,finite(seconds,Infinity));
    if(d.next){
      const n=d.next;n.eta=o.remaining+n.pickup.seconds+3;
      if(this.time+n.eta>n.deadline||!Number.isFinite(n.eta))this.requeue(n,90);
    }
    this.index(d);
  }
  arrive(d){
    const o=d.current;if(!o||o.state!=='pickup'||!this.reserve(o,o.a))return false;
    o.state='waiting';o.arrival=this.time;o.eta=0;o.version++;this.events('waiting',o);return true;
  }
  board(d){
    const o=d.current;if(!o||o.state!=='waiting'||this.time<(o.readyAt||0))return false;
    this.release(o);
    o.state='riding';o.boarded=this.time;o.meterHour=this.hour;o.remaining=o.route.seconds;o.version++;
    o.wait=o.arrival-o.created;this.count(o,'picked');this.count(o,'wait',o.wait);this.count(o,'pickup',o.empty);
    const i=(this.stats.picked-1)%4096;this.samples[i]=o.wait;this.pickups[i]=o.empty;
    this.index(d);this.events('riding',o);return true;
  }
  move(d,meters,dt,speed,acc=0){
    if(!(meters>=0&&dt>=0&&Number.isFinite(meters+dt)))return;
    const o=d.current;
    if(!o){if(d.online){d.stats.empty+=meters;if(!d.player&&!d.temp)this.cruise=(this.cruise||0)+meters;}return;}
    if(o.state==='riding'){
      o.meters+=meters;this.count(o,'paid',meters);
      if(speed<10/3.6)o.slow+=dt;
      if(acc < -4.5||acc>3.8)o.rough+=dt;
      o.charge=tariff(d.kind,o.meters,o.slow,o.meterHour);
    }else if(o.state==='pickup'){o.empty+=meters;this.count(o,'empty',meters);}
  }
  drop(d){
    const o=d.current;if(!o||o.state!=='riding'||!this.reserve(o,o.b))return false;
    o.state='drop';o.remaining=0;o.version++;this.events('drop',o);return true;
  }
  settle(d){
    const o=d.current;if(!o||o.state!=='drop')return false;
    o.state='done';o.ended=this.time;o.version++;
    o.charge=tariff(d.kind,o.meters,o.slow,o.meterHour);o.net=money(o.charge*(1-d.prefab.fee));
    const late=Math.max(0,this.time-o.boarded-o.route.seconds*1.45);
    o.rating=clamp(Math.round(5-o.rough*.23-o.hits*1.4-late/150-Math.max(0,o.meters/o.route.meters-1.2)*2),1,5);
    for(const [key,n] of [['done',1],['fares',o.charge],['net',o.net],['stars',o.rating],['pax',o.n]])this.count(o,key,n);
    if(o.linked){this.count(o,'completedLinks');this.count(o,'avoided',o.avoided||0);}
    this._close(o);this.promote(d,true);return true;
  }
  cancel(o,reason='cancel',force=false){
    if(terminal(o)||!force&&(o.state==='riding'||o.state==='drop'))return false;
    const d=o.driver,was=d&&d.current===o;
    o.reason=reason;o.state='cancelled';o.version++;this.count(o,'cancelled');this._close(o);
    if(was)this.promote(d);
    return true;
  }
  _close(o){
    const d=o.driver;this.release(o);this.active.delete(o.id);this.riders.delete(o.rider);this.waiting.delete(o);
    if(d){
      if(d.current===o){d.current=null;d.available=this.time;}
      if(d.next===o)d.next=null;if(d.offer===o)d.offer=null;
      this.index(d);
    }
    if(o.source!=='city'){
      this.history.unshift({id:o.id,state:o.state,a:o.a.name,b:o.b.name,fare:o.charge,net:o.net,rating:o.rating,
        meters:o.meters,plate:d?.plate,source:o.source,kind:o.kind,time:this.calendar});
      if(this.history.length>40)this.history.length=40;
    }
    this.events(o.state,o);
  }
  promote(d,completed=false){
    if(d.current||!d.next)return;
    const o=d.next,route=this.roads.path(d.pos,o.a,this.time);
    if(!route||!d.online||route.seconds+this.time>o.deadline){this.requeue(o,20);return;}
    d.next=null;d.current=o;o.state='pickup';o.linked=completed;if(!completed)o.avoided=0;o.version++;
    o.startPickup=this.time;o.pickup=route;o.eta=route.seconds;if(completed)this.count(o,'linked');this.index(d);this.events('pickup',o);
  }
  check(){
    for(const values of this.claims.values())for(const {owner} of values)
      if(!['waiting','drop'].includes(owner.state)||owner.driver?.current!==owner)throw Error('stale kerb');
    let locked=0;const seen=new Set();
    for(const d of this.drivers.values()){
      if(d.next&&!d.current)throw Error('reservation without current');
      for(const o of [d.current,d.next,d.offer])if(o){
        if(o.driver!==d||this.active.get(o.id)!==o||seen.has(o))throw Error('duplicate order owner');
        if(o===d.next&&(o.state!=='reserved'||o.boarded!==undefined||o.charge))throw Error('early meter');
        if(o===d.offer&&o.state!=='offer')throw Error('stale offer');
        seen.add(o);locked++;
      }
    }
    for(const o of this.active.values())if((o.driver&&!seen.has(o))||(!o.driver&&o.state!=='open')||this.riders.get(o.rider)!==o)throw Error('lost rider');
    if(this.riders.size!==this.active.size||locked+this.waiting.keys.size!==this.active.size||
       this.stats.requested!==this.active.size+this.stats.cancelled+this.stats.done)throw Error('unbalanced orders');
    return true;
  }
  summary(){
    let live=0,busy=0,free=0,reserved=0;
    for(const d of this.drivers.values()){
      if(d.online||d.current)live++;
      if(d.current?.state==='riding')busy++;
      if(!d.current&&d.online&&!d.offer)free++;
      if(d.next)reserved++;
    }
    const s=this.stats;
    return {...s,registered:this.drivers.size,live,busy,free,reserved,inProgress:this.active.size,open:this.waiting.keys.size,
      p95:pct(this.samples,.95),p95m:pct(this.pickups,.95),mean:s.picked?s.wait/s.picked:null,meanM:s.picked?s.pickup/s.picked:null,
      emptyRate:(s.empty+(this.cruise||0))/(s.empty+(this.cruise||0)+s.paid||1),cruise:this.cruise||0,
      created:this.created,recycled:this.recycled,temporary:this.temporary};
  }
}
