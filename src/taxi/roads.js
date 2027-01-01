// Taxi stops are directed kerb positions. s uses the same stop-line datum as
// Traffic. A junction, the opposite verge and a bus bay are never substitutes.
import { roadSearch } from '../road_search.js';
import { hireRoadSearch } from './route_search.js';
import { takePreviewPath, takePreviewSite } from './route_preview.js';
import { canDrive } from '../road_vehicle.js';
export const dist = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
export const clamp = (x,a,b) => Math.min(b,Math.max(a,x));
export const signKey = p => p.edge*2+(p.dir===1?1:0);
const dot = (a,b) => a.x*b.x+a.z*b.z;
const end = (e,dir) => dir===1 ? e.b : e.a;
export const side = (p,m,along=0) => ({x:p.x-Math.cos(p.h)*m+Math.sin(p.h)*along,
  z:p.z+Math.sin(p.h)*m+Math.cos(p.h)*along,y:p.y||0,h:p.h});
export function canStop(e) {
  return e && !(e.removed||e.busLane||e.closed||e.bridge||e.elevated||e.gradeSep||
    e.ramp||e.stub||e.roundaboutRole||e.motorway||e.cls==='expressway'||e.cls==='highway'||
    e.speedLimit>60||e.lanes<1||e.tramMixed);
}
const speedByClass={branch:7.5,secondary:10,arterial:12,highway:21,expressway:17,ramp:9};
const baseSpeed = e => Math.min((e.speedLimit||30)/3.6,speedByClass[e.cls]||9);
function remember(m,k,p,max) {
  if(m.size>=max)m.delete(m.keys().next().value);
  m.set(k,p); return p;
}
export class RoadBook {
  constructor(city) {
    this.city=city;
    this.banned=new Map();this.cache=new Map();this.zones=new Map();this.delays=new Map();
    this.search=roadSearch(city.nodes,city.edges);
    this.solved=0;this.hits=0;this.delayRevision=0;
    const block=(s,r)=>{
      if(!s||!Number.isFinite(s.s))return;
      const k=s.edge*2+(s.dirSign===1?1:0);
      if(!this.banned.has(k))this.banned.set(k,[]);
      this.banned.get(k).push([s.s-r,s.s+r]);
    };
    for(const p of city.stops||[])block(p,p.terminal||p.brt?42:32);
    for(const d of city.busDepots||[])block(d.gate,38);
    for(const p of city.energyStations||[])block(p.gate,25);
  }
  legal(e,dir,s) {
    if(!canStop(e)||!canDrive(this.city,e,dir))return false;
    const apron=this.city.airport?.hireKerb;
    if(e.outer&&!(apron&&apron.edge===e.id&&apron.dir===dir&&s>=apron.lo&&s<=apron.hi))return false;
    const margin=18+Math.max(0,e.lanes-1)*4;
    if(s<margin||s>this.city.usableLength(e)-margin)return false;
    const ban=this.banned.get(e.id*2+(dir===1?1:0));
    return !ban?.some(([lo,hi])=>s>=lo&&s<=hi);
  }
  pos(e,dir,s,name=e.name,lane=e.lanes-1) {
    const p=this.city.laneCenter(e,dir,lane,s);
    const foot=side(p,e.laneWidth*.5+(e.bikeW||0)+.85);
    return {...p,edge:e.id,dir,s,lane,name:name||'路边',foot,road:e.name,zone:this.city.districtOf?.(p.x,p.z)?.name||e.sect||'城区'};
  }
  // Closest *valid* stopping points. A blocked projection can still have
  // a legal place on the same side, outside an exclusion interval.
  near(p,max=240,limit=6,free=null) {
    if(!Number.isFinite(p?.x+p?.z))return [];
    const c=this.city,out=[];
    // A zone needs just the first minimum in the original enumeration order.
    // Only build its full street/district record once. User-selected pickups
    // with a live vacancy predicate must still see every independent point.
    const one=limit===1&&!free&&this.pos===RoadBook.prototype.pos;
    const scratch=one?{}:null;
    let winner,winningDir,along,walking,score=Infinity;
    for(const e of c.edgesNear(p.x,p.z,max+60)) {
      if(!canStop(e))continue;
      const u=c.usableLength(e),m=18+Math.max(0,e.lanes-1)*4;
      if(u<2*m)continue;
      for(const d of [1,-1]){
        if(!canDrive(c,e,d))continue;
        const a=c.nodes[end(e,-d)],s0=clamp(((p.x-a.x)*e.dir.x+(p.z-a.z)*e.dir.z)*d-c.nodeRadius(a),m,u-m);
        const base=c.laneCenter(e,d,e.lanes-1,s0,scratch);
        if(dist(base,p)>max+12)continue;
        let best=null;
        const choices=[s0],apron=c.airport?.hireKerb;
        if(apron&&e.id===apron.edge&&d===apron.dir)choices.push((apron.lo+apron.hi)/2,apron.lo,apron.hi);
        for(const [lo,hi] of this.banned.get(e.id*2+(d>0?1:0))||[])if(s0>=lo&&s0<=hi)choices.push(lo-1,hi+1);
        if(free)choices.push(s0+11,s0-11,s0+22,s0-22);
        for(const s of choices){
          if(!this.legal(e,d,s))continue;
          const across=((p.x-a.x)*-e.dir.z+(p.z-a.z)*e.dir.x)*d<0;
          if(one){
            const pose=s===s0?base:c.laneCenter(e,d,e.lanes-1,s);
            const walk=dist(side(pose,e.laneWidth*.5+(e.bikeW||0)+.85),p);
            if(walk>max)continue;
            const cost=walk+(across?(e.lanes*10+10):0)+(e.cls==='arterial'?12:0);
            if(cost<score){winner=e;winningDir=d;along=s;walking=walk;score=cost;}
            continue;
          }
          const q=this.pos(e,d,s,p.name||e.name);
          q.walk=dist(q.foot,p);
          if(q.walk>max||(free&&!free(q)))continue;
          q.cost=q.walk+(across?(e.lanes*10+10):0)+(e.cls==='arterial'?12:0);
          if(!best||q.cost<best.cost)best=q;
        }
        if(best)out.push(best);
      }
    }
    if(one){
      if(!winner)return [];
      const q=this.pos(winner,winningDir,along,p.name||winner.name);
      q.walk=walking;q.cost=score;return [q];
    }
    return out.sort((a,b)=>a.cost-b.cost).slice(0,limit);
  }
  site(p) {
    if(!p)return null;
    if(this.zones.has(p))return this.zones.get(p);
    const preview=takePreviewSite(this,p);
    return remember(this.zones,p,preview===undefined?(this.near(p,260,1)[0]||null):preview,12000);
  }
  locate(p) {
    if(Number.isInteger(p?.edge)&&p.dir)return p;
    if(p?.e && p.mode==='lane')return {...this.pos(p.e,p.dir,p.s,p.e.name,p.lane),x:p.x,z:p.z};
    if(!Number.isFinite(p?.x+p?.z))return null;
    const l=this.city.nearestLane(p.x,p.z,p.y||0);if(!l)return null;
    const e=this.city.edges[l.edge],d=!e.oneway&&Number.isFinite(p.h)?
      (Math.sin(p.h)*e.dir.x+Math.cos(p.h)*e.dir.z>=0?1:-1):l.dirSign;
    const s=clamp(d===l.dirSign?l.s:this.city.usableLength(e)-l.s,0,this.city.usableLength(e));
    return this.pos(e,d,s,e.name,l.laneIdx);
  }
  // Traffic observations only adjust the expected time. Live drivers still
  // obey the original car controller, lights, lanes and collision envelope.
  observe(key,delay,now) {
    if(!Number.isFinite(delay))return;
    remember(this.delays,key,{extra:clamp(delay,0,65),until:now+90},256);
    this.delayRevision++;
  }
  path(a,b,now=0,pickups) {
    if(!a||!b)return null;
    const c=this.city,A=c.edges[a.edge],B=c.edges[b.edge];
    if(!canDrive(c,A,a.dir)||!canDrive(c,B,b.dir))return null;
    const source=signKey(a),target=signKey(b);
    let legs,mid;
    if(source===target&&a.s<=b.s)legs=[{edge:a.edge,dirSign:a.dir,s0:a.s,s1:b.s}];
    else{
      const from=end(A,a.dir),to=end(B,-b.dir),key=source*100000+target;
      mid=this.cache.get(key);
      if(mid===undefined){
        if(from===to && (A===B||!c.canTurn(from,A,B)))return null;
        const t=c.nodes[to];
        mid=typeof c.finalizeRoadGeometry==='function'
          ?(takePreviewPath(this,source,target)??hireRoadSearch(c,A,B,from,to))
          :this.search(from,to,i=>Math.hypot(c.nodes[i].x-t.x,c.nodes[i].z-t.z)/21,
          (g,e,d,n,inId)=>{
            const prev=inId===-1?A:c.edges[inId];
            if(e===prev||!canDrive(c,e,d)||!c.canTurn(n,prev,e)||
               (end(e,d)===to&&(e===B||!c.canTurn(to,e,B))))return Infinity;
            return g+e.length/baseSpeed(e)+(c.nodes[n].signal?6:0)+(Math.abs(dot(e.dir,prev.dir))<.65?2:0);
          });
        this.solved++;
        remember(this.cache,key,mid,2048);
      }else this.hits++;
      if(!mid)return null;
      legs=[{edge:a.edge,dirSign:a.dir,s0:a.s},...mid,{edge:b.edge,dirSign:b.dir,s1:b.s}];
      // Reuse only measured scalars, never the caller's mutable route. A
      // request callback can change the kerb, the clock or observed delays.
      const saved=pickups?.get(a);
      if(saved&&saved.mid===mid&&saved.source===source&&saved.target===target&&
         saved.start===a.s&&saved.stop===b.s&&saved.now===now&&saved.revision===this.delayRevision){
        return {legs,meters:saved.meters,seconds:saved.seconds,signals:saved.signals};
      }
    }
    let meters=0,seconds=0,signals=0;
    for(let i=0;i<legs.length;i++){
      const l=legs[i],e=c.edges[l.edge],s=(l.s1??c.usableLength(e))-(l.s0||0);
      if(s<-.1)return null;
      meters+=s;seconds+=s/baseSpeed(e);
      const ob=this.delays.get(e.id*2+(l.dirSign===1?1:0));
      if(ob?.until>now)seconds+=ob.extra;
      if(i+1<legs.length){
        const node=end(e,l.dirSign),next=legs[i+1],f=c.edges[next.edge];
        const bend=dot(e.dir,f.dir)*l.dirSign*next.dirSign;
        const len=c.nodeRadius(node)*(bend<-.65?1.2:bend<.6?1.7:2);
        meters+=len;seconds+=len/(bend<.6?4.8:8.5);
        if(c.nodes[node].signal){signals++;seconds+=9;}
      }
    }
    seconds+=Math.min(5,meters/10);
    if(pickups&&mid&&pickups.size<5&&typeof c.finalizeRoadGeometry==='function'){
      pickups.set(a,{mid,source,target,start:a.s,stop:b.s,now,revision:this.delayRevision,meters,seconds,signals});
    }
    return {legs,meters,seconds,signals};
  }
  journey(origin,dest,free=null) {
    const starts=this.near(origin,400,4,free),ends=this.near(dest,500,5,free);
    let best=null;
    for(const a of starts){
      if(best&&a.cost>starts[0].cost+25)break;
      for(const b of ends){
        if(best&&b.cost>ends[0].cost+60)break;
        const route=this.path(a,b);
        if(!route||route.meters<30)continue;
        const score=route.seconds+(a.cost*2+b.cost)/1.2;
        if(!best||score<best.score)best={a,b,route,score};
      }
    }
    return best;
  }
}
