// Debug-only readouts. Never write an actor or pass predicted results to traffic control.
import {medianRate,getLateralRate,stepLateral} from './bus_driving.js';
const finite=Number.isFinite;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const quintic=k=>k*k*k*(10+k*(-15+6*k));
const step=.25;
export function lanePreview(t,a) {
  const speed=Math.max(0,a.v||0),city=t.city;
  const x=a.x,z=a.z;
  if(!finite(x)||!finite(z))return null;
  const points=[[x,z]];
  if(speed<.001)return {points:[...points,[x,z]],step,kind:'hold'};
  if(a.kind==='bus'&&a.geo&&!a._yard&&a.state==='drive'&&t._busXZ) {
    const edge=city.edges[a.roadEdge], jc=a._jc;
    const start=a.laneOffset||0, target=finite(a.laneStep)?a.laneStep+(a._meetOffset||0):start;
    const moving=(!jc||a._centering)&&!a._passHold&&(Math.abs(target-start)>.07||Math.abs(a._latV||0)>.07);
    const run=a._pass, maxAccel=a._centering?.56:run?.crawlSlope ? .55 : run ? 1.9 : 2;
    let maxRate=speed<.2?0:getLateralRate(speed,run?.left?-run.left:(edge?.laneWidth||3.5),a.driver?.laneTime??2.6);
    if(run?.crawlSlope&&run.phase==='out'&&speed>=.2)maxRate=Math.max(maxRate,Math.min(-run.left/(a.driver?.laneTime??2.6),run.crawlSlope*speed));
    if(a._centering)maxRate=Math.min(.28,maxRate);
    const ghost={geo:a.geo,_jc:jc,s:a.s,pi:a.pi,laneOffset:start,laneStep:a.laneStep};
    let lat=start,vLat=a._latV||0;
    for(let i=1;i<=16;i++){
      if(moving){const p=stepLateral(lat,target,vLat,step,{maxRate:run||a._centering?maxRate:medianRate(a,edge,lat,target,vLat,step,maxRate),maxAccel});lat=p.offset;vLat=p.velocity;}
      ghost.laneOffset=lat;
      const p=t._busXZ(ghost,a.s+speed*i*step);
      points.push([p.x,p.z]);
    }
    return {points,step,kind:a._centering?'meeting':moving?'merge':jc?'turn':'lane'};
  }
  if(a.mode==='turn'&&a.pts?.length>1&&a.cum?.length===a.pts.length&&finite(a.ts)){
    let j=clamp(a.pi||0,0,a.pts.length-2);
    for(let i=1;i<=16;i++){
      const s=Math.min(a.cum[a.cum.length-1],a.ts+speed*i*step);
      while(j>0&&a.cum[j]>s)j--;
      while(j+1<a.pts.length-1&&a.cum[j+1]<s)j++;
      const p=a.pts[j],q=a.pts[j+1], k=clamp((s-a.cum[j])/Math.max(.001,a.cum[j+1]-a.cum[j]),0,1);
      const h=Math.atan2(q.x-p.x,q.z-p.z), u=clamp(s/Math.max(1,a.cum[a.cum.length-1]),0,1);
      const blend=u*u*(3-2*u), off=(a.latExtra||0)*(1-blend)+(a.latExtraOut||0)*blend;
      points.push([p.x+(q.x-p.x)*k-Math.cos(h)*off,p.z+(q.z-p.z)*k+Math.sin(h)*off]);
      if(s===a.cum[a.cum.length-1])break;
    }
    return {points,step,kind:'turn'};
  }
  if(a.mode==='lane'&&a.e&&finite(a.s)&&finite(a.lanePos)) {
    const U=city.usableLength(a.e), lc=a.lc;
    const moving=lc?.phase==='move'&&!lc.holdSide;
    const gain=speed<.25?0:lc?.passRun?speed*lc.dur/lc.passRun:Math.min(1,speed/3.5);
    for(let i=1;i<=16;i++){
      const s=Math.min(U,a.s+speed*i*step);
      const k=moving?clamp((lc.t+i*step*gain)/(lc.dur||3),0,1):0;
      const lane=moving?lc.from+(lc.target-lc.from)*quintic(k):a.lanePos;
      const p=city.laneCenter(a.e,a.dir,lane,s);
      const h=p.h||0,o=a.latExtra||0;
      points.push([p.x-Math.cos(h)*o,p.z+Math.sin(h)*o]);if(s>=U)break;
    }
    return {points,step,kind:moving?'merge':lc?.holdSide?'hold':'lane'};
  }
  return null;
}
const WATCH_REASONS=new Set(['emergency','solid-body','yard-obstacle','crosswalk','cross-yield']);
export function drivingRisk(r,a,others) {
  const ttc=r.perception?.ttc;
  if(WATCH_REASONS.has(r.reason)||WATCH_REASONS.has(r.stoppedBy)||r.flags?.hazard) {
    const hit=r.conflict?.x!=null?r.conflict:r.perception;
    return {type:'controller',id:hit?.id??null,kind:hit?.type??hit?.kind??null,point:hit&&[hit.x,hit.z],ttc};
  }
  if(finite(ttc)&&ttc<=1.55&&r.speed>.8)return {type:'proximity',id:r.perception.id,point:[r.perception.x,r.perception.z],ttc};
  // This separate, labelled two-second probe is a display estimate only:
  // same level, near actor, current velocity and orientation, short swept boxes.
  const plan=r.preview, points=plan?.points;
  if(r.speed<.75||!points||points.length<2||r.pathType==='yard-path')return null;
  let risk=null;
  for(const o of others){
    const b=o.ref||o;
    if(!b||b===a||Math.abs((o.y||0)-(a?.y||0))>2.7)continue;
    const h=finite(b.h)?b.h:o.h, v=finite(b.v)?b.v:o.speed;
    const x=b.x??o.x,z=b.z??o.z;
    if(!finite(h)||!finite(v)||!finite(x)||!finite(z)||Math.hypot(x-r.x,z-r.z)>34)continue;
    const heading=Math.abs(Math.cos(h-r.heading));
    if(heading>.92&&Math.cos(h-r.heading)>0&&o.kind!=='ped'&&o.kind!=='player')continue; // ordinary longitudinal following uses actual receipt TTC, not this estimate
    const forecast=o.kind==='bus'&&plan.step===step?o.forecast:null;
    for(let i=1;i<points.length&&i*plan.step<=2;i++){
      const t=i*plan.step, [px,pz]=points[i];
      if(risk&&t>=risk.ttc)break;
      const bh=finite(points[i+1]?.[0])? Math.atan2(points[i+1][0]-points[i-1][0],points[i+1][1]-points[i-1][1]):r.heading;
      const future=forecast?.[i],f=forecast?.[i+1],p=forecast?.[i-1];
      let angle=h;
      if(f&&p&&Math.hypot(f[0]-p[0],f[1]-p[1])>.05){
        const delta=Math.atan2(f[0]-p[0],f[1]-p[1])-h;
        angle+=Math.atan2(Math.sin(delta),Math.cos(delta))*Math.min(1,t/.55);
      }
      const sn=Math.sin(angle),cs=Math.cos(angle);
      const ox=future?.[0]??x+sn*v*t,oz=future?.[1]??z+cs*v*t,dx=ox-px,dz=oz-pz,sh=Math.sin(bh),ch=Math.cos(bh);
      const ac=Math.abs(Math.cos(angle-bh)),as=Math.abs(Math.sin(angle-bh));
      const lw=(o.len||2)*.5,ww=(o.wid||.8)*.5, al=(r.length||4.6)*.5,aw=(r.width||2)*.5;
      const pad=.28;
      if(Math.abs(dx*sh+dz*ch)>al+lw*ac+ww*as+pad||Math.abs(-dx*ch+dz*sh)>aw+ww*ac+lw*as+pad||
        Math.abs(dx*sn+dz*cs)>lw+al*ac+aw*as+pad||Math.abs(-dx*cs+dz*sn)>ww+aw*ac+al*as+pad)continue;
      risk={type:'crossing',id:b.id,kind:o.kind,point:[ox,oz],ttc:t};break;
    }
  }
  return risk;
}
