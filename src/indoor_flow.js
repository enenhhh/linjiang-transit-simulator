// Pedestrians on the public side of a station. All positions in metres. The
// timetable is local to the scene, never part of the transport ledger or RNG.
const PI=Math.PI, TAU=2*PI;
const smooth=x=>x*x*(3-2*x);
const angle=(a,b,t)=>a+((b-a+PI*3)%TAU-PI)*t;
const clamp=x=>Math.max(0,Math.min(x,1));
const wait=(x,z,dwell=0,yaw=null,kind='wait')=>({x,z,dwell,yaw,kind});
export function plan(seed){
  return {people:[],routes:[],gates:[],seed};
}
function actor(p,role,options){
  const id=p.people.length;
  let k=Math.imul(id+13+p.seed,0x7feb352d);
  k=Math.imul(k^(k>>>16),0x846ca68b);k=(k^(k>>>16))>>>0;
  const a={id,role,k,x:0,z:0,yaw:0,stride:0,speed:0,sit:0,mode:role,phase:(k&1023)*.0061, ...options};
  p.people.push(a);return a;
}
function stay(p,x,z,yaw,role,options){
  return actor(p,role,{x,z,yaw,sit:role==='seat'?1:0,...options});
}
// A bottleneck has one service interval per person. People at adjacent marks
// start advancing slightly later than the person ahead. No teleport at wrap.
function line(nodes,positions,headway,yaw,service){
  for(let i=0;i<positions.length;i++){
    const [x,z]=positions[i], last=i===positions.length-1;
    const q=wait(x,z,headway-1.14-(i*.13),yaw,last?service:'queue');
    if(!last)q.duration=1.01;
    nodes.push(q);
  }
}
function loop(p,role,nodes,n,speed,offset,options={},spacing=0){
  let t=0,total=0,free=0;
  for(let i=0;i<nodes.length;i++){
    const a=nodes[i],b=nodes[(i+1)%nodes.length];
    a.dx=b.x-a.x;a.dz=b.z-a.z;a.len=Math.hypot(a.dx,a.dz);
    a.h=Math.atan2(a.dx,a.dz);a.s=total;total+=a.len;
    t+=a.dwell+(a.duration||0);if(!a.duration)free+=a.len;
  }
  if(spacing) {
    n=Math.max(2,Math.round((t+free/speed)/spacing));
    speed=free/(n*spacing-t);
  }
  t=0;
  for(let i=0;i<nodes.length;i++){
    const a=nodes[i],prev=nodes[(i+nodes.length-1)%nodes.length];
    a.start=t;a.leave=t+a.dwell;a.end=t=a.leave+(a.duration||a.len/speed);
    a.inH=prev.h;a.next=nodes[(i+1)%nodes.length];
  }
  const r={nodes,period:t,total,role,count:n};p.routes.push(r);
  for(let i=0;i<n;i++){
    const a=actor(p,role,{route:r,offset:((i+offset)*t/n)%t,...options});
    if(options.bags)a.bag=(i+options.bags)%3===1?2:((i+2)%3===0?1:0);
  }
  return r;
}
// The distance curve has short ease-in and ease-out sections; constant speed
// through ordinary waypoints. A leg cycle advances with distance, not wall time.
export function sample(a,clock){
  const r=a.route;if(!r)return a;
  const raw=clock+a.offset,cycles=Math.floor(raw/r.period),t=raw-cycles*r.period;
  let i=a.index||0;if(t<r.nodes[i].start)i=0;
  while(i+1<r.nodes.length&&t>=r.nodes[i].end)i++;
  const n=r.nodes[i],b=n.next;a.index=i;
  const moving=t>=n.leave,dt=n.end-n.leave;
  const yieldIn=n.dwell?Math.min(.26,.26/dt):0,yieldOut=b.dwell?Math.min(.26,.26/dt):0;
  const v=Math.max(0,(t-n.leave)/dt),rate=1/(1-(yieldIn+yieldOut)*.5);
  let progress=v-.5*yieldIn, gain=1;
  if(v<yieldIn){gain=v/yieldIn;progress=.5*v*gain}
  if(1-v<yieldOut){gain=(1-v)/yieldOut;progress=1/rate-.5*(1-v)*gain}
  progress=moving?clamp(progress*rate):0;
  a.x=n.x+n.dx*progress;a.z=n.z+n.dz*progress;
  a.stride=(cycles*r.total+n.s+progress*n.len)*4.67+a.phase;
  a.speed=moving?n.len/dt*rate*gain:0;
  a.mode=moving?'walk':n.kind;
  a.until=moving?0:n.leave-t;
  a.sit=(!moving&&n.kind==='seat')?smooth(clamp(Math.min(t-n.start,n.leave-t)/.72)):0;
  if(!moving){
    const dwellH=n.yaw??n.h;
    a.yaw=angle(angle(n.inH,dwellH,smooth(clamp((t-n.start+.285)/.57))),n.h,smooth(clamp((t-n.leave+.35)/.35)));
  }else{
    a.yaw=n.h;
    if(!n.dwell&&t-n.leave<.21)a.yaw=angle(n.inH,n.h,.5+.5*smooth((t-n.leave)/.21));
    if(n.end-t<.21)a.yaw=angle(n.h,b.yaw??b.h,.5*smooth(1-(n.end-t)/.21));
  }
  return a;
}
export function hubPlan(h){
  const air=h.air,p=plan(air?307:151),g=h.gap;
  for(const b of h.items) {
    if(b.type==='desk'){
      stay(p,b.x+b.w*.25,b.z-b.d/2-.43,0,'staff');
      continue;
    }
    if(b.type!=='bench')continue;
    const back=b.tag==='back';
    for(const j of (back?[-1,1]:[ -2,0,1 ])){
      if(b.x===-26&&j===-2)continue;
      stay(p,b.x+j*.83,b.z+(back?-.04:.04),back?PI:0,'seat');
    }
  }
  // A reader walks over to the departures board, then returns to a free seat.
  loop(p,'reader',[wait(-4.14,-9.37,22,PI,'seat'),wait(-4.14,-14.6),
    wait(-1.5,-17.55,8,PI),wait(-4.14,-14.6)],1,1.16,.16);
  // Two streams across the concourse. The turns are at the sides of the
  // entrance, clear of the door leaves and of the centre of the information desk.
  loop(p,'transfer',[
    wait(-g-.85,-5.23),wait(-g-.85,-2.1,1.1,0),wait(-g+.93,-2.1),
    wait(-g+.93,-5.27),wait(-g+2,-6.57),wait(g-2,-6.57),
    wait(g-.82,-5.18),wait(g-.82,-2.05,.85,0),wait(g+.92,-2.05),
    wait(g+.92,-6.4),wait(g-.2,-7.56),wait(-g-.14,-7.56),wait(-g-.85,-6.64)
  ],air?10:11,1.34,.54,{bags:1});
  // In each queue the first traveller clears the counter and leaves down the
  // other side of the belt. The queue steps forward one marker at a time.
  const lanes=air?[-23,-12]:[15,23,27];
  for(let i=0;i<lanes.length;i++){
    const u=lanes[i],x=u-(air?1.18:u===27?.58:.22),z=air?-14.09:-18.18;
    const side=u+(air?1.48:u===27?1.42:1.15),headway=air?6.4+i:5.15+i*.65;
    const nodes=[];
    line(nodes,[[x,z+3.51],[x,z+2.34],[x,z+1.17],[x,z]],headway,PI,air?'checkin':'security');
    const ret=air?-8.83:u===27?-8.43:-9.42;
    nodes.push(wait(side,z+.23),wait(side,ret-.51),wait(side-.37,ret),wait(x,ret));
    loop(p,air?'checkin':'security',nodes,0,1.25,.13+i*.31,{bags:i+1},headway);
  }
  if(air){
    loop(p,'arrivals',[wait(13.18,-9.55),wait(20.44,-9.55,3.7,PI),wait(25.84,-10.76),wait(25.84,-16.9),
      wait(20.01,-17.32,6.4,PI),wait(12.93,-16.7)],4,1.17,.51,{bags:2});
    stay(p,7.18,-15.82,PI,'wait',{bag:2});
    stay(p,9.21,-15.87,PI,'wait');
  }else{
    for(const x of [-24,-20,-16])stay(p,x,-13.99,PI,'wait',{bag:x===-20?2:1});
    loop(p,'inquiry',[wait(-14,-9.4),wait(-14,-17.45),wait(-18.76,-18.47,5.6,PI),
      wait(-26.6,-17.55),wait(-27,-13.1),wait(-26.5,-12.6),wait(-15,-12.6)],4,1.25,.73,{bags:2});
    stay(p,2.54,-17.36,PI,'wait',{bag:2});
  }
  return p;
}

// Reject the entire swept segment, including between sample positions. The
// walk model is read only. In particular we never toggle a real fare barrier.
const rectBounds=new WeakMap();
export function clearSegment(sw,y,x,z,X,Z,gateA,gateB,r=.30){
  const loX=Math.min(x,X)-r,hiX=Math.max(x,X)+r,loZ=Math.min(z,Z)-r,hiZ=Math.max(z,Z)+r;
  for(const b of sw.blockers){
    if(y<b.y0||y>b.y1||b===gateA?.flap||b===gateB?.flap)continue;
    const f=b.F;
    let bb=rectBounds.get(b);
    if(!bb){
      const q=b.poly;
      let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
      for(const t of q){x0=Math.min(x0,t[0]);x1=Math.max(x1,t[0]);z0=Math.min(z0,t[1]);z1=Math.max(z1,t[1])}
      bb={x0,z0,x1,z1};rectBounds.set(b,bb);
    }

    if(bb.x0>hiX||bb.x1<loX||bb.z0>hiZ||bb.z1<loZ)continue;
    const u=(x-f.x)*f.fx+(z-f.z)*f.fz,v=(x-f.x)*f.rx+(z-f.z)*f.rz;
    const du=(X-x)*f.fx+(Z-z)*f.fz,dv=(X-x)*f.rx+(Z-z)*f.rz;
    let a=0,c=1;
    if(Math.abs(du)<1e-8){if(u<b.u0-r||u>b.u1+r)continue}
    else {const p=(b.u0-r-u)/du,q=(b.u1+r-u)/du;a=Math.max(a,Math.min(p,q));c=Math.min(c,Math.max(p,q));if(a>c)continue}
    if(Math.abs(dv)<1e-8){if(v<b.v0-r||v>b.v1+r)continue}
    else {const p=(b.v0-r-v)/dv,q=(b.v1+r-v)/dv;a=Math.max(a,Math.min(p,q));c=Math.min(c,Math.max(p,q));if(a>c)continue}
    return false;
  }
  return true;
}
export function metroPlan(sw,lid){
  const p=plan(sw.sid*67+lid*7+41),per=sw.per[lid],F=per.F,cc=per.concCell,y=cc.y;
  const point=(u,v,d=0,yaw=null,kind='wait')=>wait(F.fx*u+F.rx*v,F.fz*u+F.rz*v,d,yaw,kind);
  const main=sw.gates.filter(g=>g.kind==='line'&&g.lineId===lid);
  const level={blockers:sw.blockers.filter(b=>y>=b.y0&&y<=b.y1)};
  const clear=(a,b,g,k)=>clearSegment(level,y,a.x+F.x,a.z+F.z,b.x+F.x,b.z+F.z,g,k,.276);
  const ok=(A,g,k)=>A.every((a,i)=>clear(a,A[(i+1)%A.length],g,k));
  const gateYaw=s=>Math.atan2(F.fx*s,F.fz*s);
  p.x=F.x;p.z=F.z;p.y=y;p.lid=lid;p.banks=0;
  let leftLimit=-Infinity,rightLimit=Infinity;
  for(const end of [-1,1]){
    const bank=main.filter(g=>g.paidDir===-end).sort((a,b)=>a.v-b.v);
    if(bank.length<2)continue;
    const mid=(bank.length-1)*.5;
    let chosen=null;
    // Most cases use two lanes 2.7 m apart. Shrink depth or move the
    // circuit only where a transfer well, shaft or information counter intrudes.
    bankSearch:for(const [outer,inner] of [[10.4,6.5],[8.6,4.1],[6.4,2.8],[4.7,1.55],[3.95,1.22],[2.95,1.15],[2.1,1.22]]){
      for(let d=Math.min(3,bank.length-1);d>=1;d--){
        const pairs=bank.slice(0,bank.length-d).map((g,i)=>[g,bank[i+d],Math.abs(i+d*.5-mid)]).sort((a,b)=>a[2]-b[2]);
        for(const [g,k] of pairs){
          const u=g.u,from=u+end*outer,to=u-end*inner;
          if(from<cc.u0+.48||from>cc.u1-.48)continue;
          const A=[point(from,g.v),point(to,g.v),point(to,k.v),point(from,k.v)];
          if(!ok(A,g,k))continue;
          chosen={g,k,u,from,to};break bankSearch;
        }
      }
    }
    if(chosen){
      const {g,k,u,from,to}=chosen;
      if(end<0)leftLimit=to+.91;else rightLimit=to-.91;
      const mark=(du,v)=>{const a=point(u+end*du,v);return [a.x,a.z]};
      const nodes=[],spacing=3.65+((sw.sid+lid+(end+1)*2)%5)*.19;
      line(nodes,[mark(3.49,g.v),mark(2.31,g.v),mark(1.13,g.v)].slice(Math.abs(from-u)>3.9?0:Math.abs(from-u)>2.75?1:2),spacing,gateYaw(-end),'tap');
      nodes.push(point(to,g.v),point(to,k.v));
      const q=point(u-end*1.04,k.v,1.05,gateYaw(end),'tap');
      if(Math.abs(to-u)>2.33)nodes.push(q);
      nodes.push(point(from,k.v),point(from,g.v));
      const route=loop(p,'gate',nodes,0,1.35,.28+(end>0?.32:0),{},spacing);
      route.bank=[g,k];
      for(const gate of route.bank){
        const pt=point(gate.u,gate.v);p.gates.push({gate,x:pt.x,z:pt.z,idx:gate.idx,route});
      }
      p.banks++;
      // Stand beside the gate bank with a clear central path to the machines.
      for(const s of [-1,1]){
        const v=s<0?g.v-1.62:k.v+1.62;
        const a=point(u+end*4.87,v);
        if(v>cc.v0+.75&&v<cc.v1-.75&&clear(a,a))stay(p,a.x,a.z,gateYaw(-end)+s*.32,'wait');
      }
    }
    const u=bank[0].u;
    const tvm=sw.blockers.find(b=>b.tvm&&b.F===F&&Math.sign(b.u0)===end);
    if(tvm){
      const v=tvm.v1+.62,front=point((tvm.u0+tvm.u1)/2,v);
      const h=F.h+PI*.5;
      for(let j=0;j<3;j++){
        const a=point((tvm.u0+tvm.u1)/2-end*(j===0?1:0),v+(j===2?1.14:0));
        if(clear(a,front))stay(p,a.x,a.z,h,j===2?'queue':'wait');
      }
    }
    // Unpaid space from entrance passage to the ticket hall.
    for(const v of [-1.5,1.72,-4.9,4.9]){
      const a=u+end*11.6,b=end>0?cc.u1-1.5:cc.u0+1.5;
      if(Math.abs(a-b)<5||Math.abs(b)<Math.abs(a))break;
      const A=[point(a,v,.8),point(b,v),point(b,v+1.18,1.6),point(a,v+1.18)];
      if(ok(A)){loop(p,'entrance',A,3,1.29,.76);break}
    }
  }
  // Clear longitudinal tracks on both sides of the paid concourse, avoiding
  // lifts and platform staircases. At interchanges choose unobstructed spans.
  const paid=sw.st.concourses.find(c=>c.lineId===lid).paid;
  for(const s of [-1,1]){
    let best=null,max=6;
    for(const v0 of [5.25,6.35,7.55,8.8,1.6]){
      if(v0+1.2>cc.v1-.46)continue;
      const v=s*v0,w=s*(v0+1.14);
      const lo=Math.max(paid.u0+6.9,leftLimit),hi=Math.min(paid.u1-6.9,rightLimit);
      let start=lo;
      for(let i=lo;i<hi-.1;i+=3.5){
        const j=Math.min(i+3.5,hi);
        const A=[point(i,v),point(j,v),point(j,w),point(i,w)];
        if(!ok(A))start=j;
        if(j-start>max){
          max=j-start;best=[point(start,v,1.35),point(j,v),point(j,w,2.4),point(start,w)];
        }
      }
      if(max>.85*(hi-lo))break;
    }
    if(best)loop(p,'hall',best,Math.max(2,Math.round(max/6.3)),1.22+(s+1)*.09,s<0?.23:.69);
  }
  return p;
}
