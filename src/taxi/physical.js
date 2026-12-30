// Bridge between signed itineraries and the existing 60 Hz traffic agents.
// No position writes, speed boosts, collision exemptions or off-camera jumps.
import {dist,side,signKey,clamp} from './roads.js';

import {planRoad} from '../road_nav.js';
export const SPEED_TARGET={fast:9,balanced:17,real:Infinity};
export function validFoot(w,p){
  if(!p)return false;
  if(!w)return true;
  return w.surface(p.x,p.z,p.y||0).kind==='walk'&&!w.pushOutLots(p.x,p.z,.37,p.y||0).hit&&
    !w.inLandmark(p.x,p.z,.36,p.y||0)&&!w.inWater(p.x,p.z,.5,p.y||0)&&!w.metroEntryAt(p.x,p.z,p.y||0);
}
// Only offer continuous walking on a short verified pavement. We do
// not jump an intersection, cut across a rail bed or enter a station.
export function clearPavement(w,p,q){
  const length=dist(p,q);
  if(!Number.isFinite(length)||length>125||length<.45)return false;
  let x=p.x,z=p.z,y=p.y||0;
  const steps=Math.ceil(length/.38);
  for(let i=0;i<=steps;i++){
    const nx=p.x+(q.x-p.x)*i/steps,nz=p.z+(q.z-p.z)*i/steps;
    const f=w.surface(nx,nz,y);
    if(f.kind!=='walk'||f.node||f.hall||Math.abs(f.y-y)>.32||w.metroEntryAt(nx,nz,y))return false;
    const m=w.moveCircle(x,z,nx,nz,.36,y);
    if(m.blocked||Math.hypot(m.x-nx,m.z-nz)>.01)return false;
    x=nx;z=nz;y=f.y;
  }
  return true;
}
export function viewTest(camera,at){
  if(!camera?.matrixWorld)return (p)=>dist(p,at)<36;
  const m=camera.matrixWorld.elements,tan=Math.tan(camera.fov*Math.PI/360);
  return p=>{
    if(dist(p,at)<23)return true;
    const x=p.x-m[12],z=p.z-m[14],y=(p.y||0)+1-m[13],forward=-(m[8]*x+m[9]*y+m[10]*z);
    return forward>-3&&Math.abs(m[0]*x+m[1]*y+m[2]*z)<forward*tan*camera.aspect+6&&
      Math.abs(m[4]*x+m[5]*y+m[6]*z)<forward*tan+4;
  };
}
export function upstream(r,to,target,hidden,free){
  const options=[],c=r.city,e=c.edges[to.edge],cost=(q,path)=>{
    if(path?.meters>=26&&path.seconds<=Math.max(49,target*3)){
      const speed=Math.min(7,q.s>30?7:5,c.edges[q.edge].speedLimit/3.6);
      const eta=path.seconds+Math.max(0,5-speed*.65);
      options.push({pos:q,path,eta,speed,score:Math.abs(eta-target)+path.signals*3});
    }
  };
  const consider=(f,d,s)=>{
    const u=c.usableLength(f);
    if(s<16||s>u-16||f.removed||f.closed||f.busLane||f.ramp||f.gradeSep||f.elevated||f.bridge||
       f.roundaboutRole||f.tramMixed||!c.canTraverse(f,d))return;
    if(r.banned.get(f.id*2+(d===1?1:0))?.some(([a,b])=>s>=a&&s<=b))return;
    const q=r.pos(f,d,s);
    if(!hidden(q)||!free(q))return;
    const path=r.path(q,to);
    if(!path||path.legs.length>6||path.meters>430)return;
    cost(q,path);
  };
  for(let m=30;m<Math.min(to.s,245);m+=13)consider(e,to.dir,to.s-m);
  const seen=new Set([e.id]);
  function visit(old,d,left,depth){
    const node=d===1?old.a:old.b;
    for(const id of c.nodes[node].edges){
      const f=c.edges[id];if(seen.has(id)||!c.canTurn(node,f,old))continue;
      const dir=f.b===node?1:-1;if(!c.canTraverse(f,dir))continue;
      seen.add(id);
      const u=c.usableLength(f);
      for(const m of [20,43,70,107,145])if(m<left)consider(f,dir,u-m);
      if(depth<2&&left>f.length+35&&options.length<24)visit(f,dir,left-f.length,depth+1);
    }
  }
  if(options.length<4)visit(e,to.dir,260-to.s,0);
  return options.sort((a,b)=>a.score-b.score);
}
export function driveTo(m,d,to,route=null){
  const a=d.agent;if(!a||a.mode!=='lane')return false;
  const from=m.roads.locate(a);route??=m.roads.path(from,to,m.time);
  if(!route)return false;
  const next=route.legs[1];
  // Never release an occupied junction, or rewrite a committed turn.
  if(a.decision&&next&&(a.decision.edge.id!==next.edge||a.decision.dir!==next.dirSign)){
    if(m.roads.city.usableLength(a.e)-a.s<Math.max(15,a.v*2.8)||a._rcNode!=null||a.lc)return false;
    a.decision=null;
  }
  if(!next&&!a.lc&&!a._rcBooking&&a._rcNode==null)a.decision=null;
  a.route=route.legs.slice(1);a.hireStop=to;a.deadEnd=false;
  d.route=route;d.lastEdge=signKey(from);d.estimate=route.seconds;d.reguide=0;
  return true;
}
export function travelGuide(G,m,d,to){
  const from=m.roads.locate(d.agent||G.location()),route=m.roads.path(from,to,m.time);if(!route||route.meters<4)return false;
  const dest={x:to.x,y:to.y,z:to.z,name:to.name||to.road};
  const nav=planRoad(G.city,from,dest,{mode:'drive',directed:route.legs,destName:dest.name});
  return nav&&G.startRoadNav(dest,'drive',nav);
}
export function inBay(car,p,max=4.8){
  if(!car||!p||Math.abs(car.speed??car.v)>.14||Math.abs((car.y||0)-(p.y||0))>1||
      Math.cos(car.h-p.h)<.967||dist(car,p)>max)return false;
  const lateral=-(car.x-p.x)*Math.cos(p.h)+(car.z-p.z)*Math.sin(p.h);
  return lateral>=-.65&&lateral<1.18&&(!car.e||(car.e.id===p.edge&&car.dir===p.dir&&
    car.mode==='lane'&&car.lane===p.lane&&!car.lc));
}
export function doorFree(tr,car,point){
  const end=side(car,(car.wid||car.width||1.84)/2+.55,-.7);
  for(const o of tr.hash.query(car.x,car.z,12,[])){
    if(o.ref===car||o.kind==='player'||Math.abs((o.y||0)-(car.y||0))>1.7)continue;
    const dx=o.x-end.x,dz=o.z-end.z;
    const f=dx*Math.sin(car.h)+dz*Math.cos(car.h),r=-dx*Math.cos(car.h)+dz*Math.sin(car.h);
    const x=-Math.cos(car.h)*(point.x-end.x)+Math.sin(car.h)*(point.z-end.z);
    if(r<-(o.wid||.7)/2-.5||r>x+(o.wid||.7)/2+.4)continue;
    const lead=(o.speed||0)*Math.cos((o.h||0)-car.h)*2;
    const pad=(o.len||1)/2+1.7;
    if(Math.min(f,f+lead)<=pad&&Math.max(f,f+lead)>=-pad)return false;
  }
  return true;
}
export function trackMovement(m,d,a,dt){
  const o=d.current,speed=Math.abs(a.speed??a.v??0),last=d.last;
  const moved=last?dist(last,a):0;
  if(moved<=Math.max(2,dt*65))m.move(d,moved,dt,speed,(speed-(last?.v??speed))/dt);
  d.last={x:a.x,z:a.z,v:speed};
  if(!o)return;
  const to=o.state==='riding'||o.state==='drop'?o.b:o.a;
  d.motion=speed>.3?0:(d.motion||0)+dt;
  if(d.reguide>0){d.reguide-=dt;return;}
  d.reguide=d.player?1.5:.8;
  if(a.e&&a.mode!=='lane')return;
  const now=m.roads.locate(a);if(!now)return;
  d.pos=now;
  if(o.state!=='pickup'&&o.state!=='riding')return;
  const edge=signKey(now),r=m.roads;
  if(d.motion>8)r.observe(edge,d.motion,m.time);
  if(!d.route||d.lastEdge!==edge||d.routeTarget!==to||d.player||a.hireStop!==to){
    const path=r.path(now,to,m.time);
    if(!path){m.predict(d,Infinity);return;}
    if(!d.player){
      const leg=path.legs[1];
      if(a.hireStop!==to||a.route[0]?.edge!==leg?.edge||a.route[0]?.dirSign!==leg?.dirSign){
        if(!driveTo(m,d,to,path))return;
      }
    }
    d.route=path;d.lastEdge=edge;d.routeTarget=to;d.startS=now.s;
  }
  const length=d.route.meters,progress=clamp(now.s-(d.startS??now.s),0,length);
  const eta=(length-progress)*d.route.seconds/Math.max(1,length)+Math.min(65,Math.max(0,d.motion-5));
  d.estimate=eta;m.predict(d,eta);
}
export class RoadHires {
  constructor(m,traffic,opts={}){
    this.m=m;this.traffic=traffic;this.opts=opts;this.local=new Set();this.now=0;
    this.counts={blocked:0,temporary:0,real:0,retry:0,retired:0};
  }
  feasible(spot,path){
    // An outer-lane spawn cannot execute a left turn 20 m later. Establish
    // the lane intent against the real approach before creating the agent.
    const t=this.traffic,c=t.city,e=c.edges[spot.edge],next=path.legs[1];
    if(!next)return true;
    const at=spot.dir===1?e.b:e.a,to=c.edges[next.edge];
    const tt=c.turnType(at,e,spot.dir,spot.lane,to,next.dirSign);
    const probe={e,dir:spot.dir,lane:spot.lane,busOK:false,decision:{edge:to,tt}};
    if(t._laneOK(probe,tt,to))return true;
    const count=Math.abs(t._desiredLane(probe,tt)-spot.lane);
    return c.usableLength(e)-spot.s>=42+Math.max(1,count)*34;
  }
  add(d,spot,speed){
    const m=this.m;
    if(d.agent||d.current||d.next||d.offer||!d.online||this.local.size>=5)return false;
    const a=this.traffic.spawnHire(spot,d.prefab.kind,null,speed);
    if(!a)return false;
    d.local=true;d.agent=a;d.pos=spot;d.offRoad=false;d.last=null;d.idleSince=this.now;
    a.hireDriver=d;
    if(this.opts.makeMesh){
      a.mesh=this.opts.makeMesh(d);
      if(a.mesh){a.len=a.mesh.userData.length;a.wid=a.mesh.userData.width;this.traffic.scene?.add(a.mesh);a.mesh.position.set(a.x,a.y||0,a.z);a.mesh.rotation.y=a.h;}
    }
    this.local.add(d);m.index(d);return true;
  }
  retire(d){
    if(d.current||d.next||d.offer)return false;
    const a=d.agent;if(!a)return false;
    const p=this.m.roads.locate(a);
    this.traffic.retireHire(a);this.opts.freeMesh?.(a.mesh);a.mesh=null;a.hireDriver=null;
    d.agent=null;d.local=false;d.offRoad=true;d.pos=p||d.pos;this.local.delete(d);
    if(d.temp)this.m.remove(d);else this.m.index(d);this.counts.retired++;
    return true;
  }
  match(o,ctx){
    const m=this.m,r=m.roads;
    if(!o||o.state!=='open')return false;
    const mode=o.response||'balanced',target=SPEED_TARGET[mode],real=mode==='real'||o.channel==='hail';
    const hidden=q=>!ctx.visible(q)&&dist(q,ctx.player)>23;
    const existing=[];
    for(const d of m.supply.near(o.a,real?3150:600)){
      if(d.kind!==o.kind||d.current||d.temp||d.player||d===o.blocked)continue;
      if(!d.agent&&!hidden(d.pos))continue;
      if(o.channel==='hail'&&dist(d.pos,ctx.player)>150)continue;
      const q=m.quote(d,o,true);if(!q||(!real&&q.eta>target*1.8))continue;
      if(d.agent?.mode==='turn'||d.agent?.lc)continue;
      existing.push(q);
    }
    existing.sort((a,b)=>a.eta-b.eta);
    for(const q of existing){
      const d=q.d;
      if(!d.agent&&(!this.feasible(d.pos,q.pickup)||!this.add(d,d.pos,0)))continue;
      if(!driveTo(m,d,o.a,q.pickup))continue;
      if(m.assign(q)){this.counts.real++;return true;}
    }
    if(real||m.temporary>=2||this.local.size>=5)return false;
    const options=upstream(r,o.a,target,hidden,p=>!ctx.obstructed?.(p)&&dist(p,ctx.player)>22);
    for(const opt of options){
      if(!this.feasible(opt.pos,opt.path))continue;
      const d=m.register(opt.pos,o.kind,{temp:true});
      if(!this.add(d,opt.pos,opt.speed)){m.remove(d);this.counts.blocked++;continue;}
      d.prefs.radius=0;
      if(driveTo(m,d,o.a,opt.path)&&m.assign(m.quote(d,o))){this.counts.temporary++;return true;}
      this.retire(d);
    }
    return false;
  }
  event(type,o,oldDriver){
    const d=o.driver||oldDriver;if(!d?.agent)return;
    const a=d.agent;
    if(type==='pickup'){driveTo(this.m,d,o.a);d.last=null;d.motion=0;}
    if(type==='riding'){driveTo(this.m,d,o.b);d.motion=0;}
    if(type==='waiting'||type==='drop')d.dwell=0;
    if(['done','cancelled','requeue'].includes(type)&&!d.current){
      a.hireStop=null;d.route=null;d.idleSince=this.now;
      if(d.temp){d.online=false;this.m.index(d);}
    }
  }
  step(dt,ctx){
    this.now+=dt;
    for(const d of this.local){
      const a=d.agent,o=d.current;
      if(o){
        trackMovement(this.m,d,a,dt);
        if(o.state==='pickup'&&inBay(a,o.a,1.3))this.m.arrive(d);
        else if(o.state==='riding'&&inBay(a,o.b,1.3))this.m.drop(d);
        else if(o.state==='waiting'||o.state==='drop'){
          d.dwell+=dt;
          if(o.party&&d.dwell>3){
            if(o.state==='waiting')this.m.board(d);else this.m.settle(d);
          }
        }
        if(o.state==='pickup'&&d.motion>37&&d.motion>(d.lastDelay||0)+8){
          d.lastDelay=d.motion;this.counts.retry++;
          if(o.party)this.m.requeue(o);else this.opts.stalled?.(o);
        }
      }else{
        if(this.now-d.idleSince>2&&!ctx.visible(a)&&dist(a,ctx.player)>50&&a.mode==='lane'&&!a.lc){
          this.retire(d);continue;
        }
        if(this.now>=(d.nextPlace||0)&&a.mode==='lane'){
          d.nextPlace=this.now+.75;d.pos=this.m.roads.locate(a);this.m.index(d);
        }
      }
      const k=d.current;
      a.mesh?.userData.meter?.(k?.state==='riding'?'¥ '+k.charge.toFixed(1):k?'已约':d.online?'空车':'收车',!k&&d.online);
    }
  }
}
