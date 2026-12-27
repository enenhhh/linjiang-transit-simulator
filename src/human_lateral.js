// Short-horizon mirror forecast. Only use current, observed neighbours. Measured
// acceleration fades after 1.2 s; never extrapolate a stopped vehicle backwards.
const clamp=(n,a,b)=>Math.max(a,Math.min(n,b));
function travel(v,a,h){
  const w=Math.min(h,1.2,a<0?v/-a:Infinity);
  return v*w+.5*a*w*w+Math.max(0,v+a*w)*(h-w);
}
export function mirrorWindow(actor,now,target,f,r,horizon) {
  const m=actor._laneMirror??={};
  const v=Math.max(0,actor.v),h=clamp(horizon,1,2.4);
  // Take no credit for the ego speeding up or for neighbours giving way.
  const af=clamp(f.obj?.acc||0,-5,0), ar=clamp(r.obj?.acc||0,0,2.4);
  m.at=now;m.target=target;m.horizon=h;m.front=f.obj?f.gap:null;m.rear=r.obj?r.gap:null;
  m.frontId=f.obj?.ref?.id??null;m.rearId=r.obj?.ref?.id??null;
  m.predFront=f.obj?Math.min(f.gap,f.gap+travel(f.v,af,h)-v*h):null;
  m.predRear=r.obj?Math.min(r.gap,r.gap+v*h-travel(r.v,ar,h)):null;
  m.rearBrake=null;m.contender=null;m.stage='evaluate';m.reason='clear';
  return m;
}
export function gapDecision(m,stage,reason,allow=false){m.stage=stage;m.reason=reason;return allow;}

// Independently targeting a third lane creates a conflict before either body
// appears in that lane. Give the established manoeuvre/older signal first use
// of this LOCAL slot only; identical times use the stable fleet id, not iteration order.
export function mergingContender(t,a,target) {
  const e=a.e;
  if(e.lanes<3||target===0||target===e.lanes-1||typeof t.hash?.query!=='function')return null;
  const from=a.lc?.from??a.lane, mine=a.lc?.started??(a.lc?t.time-a.lc.t:Infinity);
  const radius=Math.min(66,23+Math.max(0,a.v)*2);
  for(const o of t.hash.query(a.x,a.z,radius,t._lcOthers??=[])){
    const r=o.ref,c=r?.lc;
    if(!c||r===a||r.e!==e||r.dir!==a.dir||r.mode!=='lane'||c.target!==target||c.returning||
       (from-target)*(c.from-target)>=0)continue;
    const delta=r.s-a.s, future=delta+(r.v-a.v)*2.2, nearest=delta*future<=0?0:Math.min(Math.abs(delta),Math.abs(future));
    if(nearest>(a.len+r.len)*.5+2+Math.min(r.v,a.v)*.5)continue;
    const stamp=c.started??(t.time-c.t);
    if(c.phase==='move'||stamp<mine-1e-6||(Math.abs(stamp-mine)<1e-6&&r.id<a.id))return r.id;
  }
  return null;
}

// Fifth-order lateral offset has peak normalized acceleration 10/sqrt(3).
// For a moving car, give its curve/ordinary lateral load a share of the comfort budget.
// Slow close passes are separately governed by measured available run, not this bound.
export function comfortableDuration(t,a,lc,U,nominal) {
  if(a.v<7||!t.city.laneCenter)return nominal;
  const span=Math.min(Math.max(0,U-a.s),Math.max(6,a.v*1.5));
  if(span<2)return nominal;
  const p=t.city.laneCenter(a.e,a.dir,a.lanePos,a.s),q=t.city.laneCenter(a.e,a.dir,a.lanePos,a.s+span);
  const delta=(q.h??a.h)-(p.h??a.h),turnLoad=a.v*a.v*Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta)))/span;
  const budget=clamp(2.65+.55*(a.driver?.lane??.5)-turnLoad,1.15,3.2);
  return Math.max(nominal, Math.sqrt(5.774*Math.abs(lc.target-a.lanePos)*a.e.laneWidth/budget));
}

// Signed overlap uses the seen leader's current bumper, not its speed frozen
// at the instant the signal went on. Road-basis projection ignores ego yaw.
export function observedPassRest(b,m,dt){
  const o=m.leader;
  if(!o||!Number.isFinite(o.x+o.z))return m.rest-(b.v-m.v)*dt;
  const h=b.h+(b._yawOff||0),x=o.x-b.x,z=o.z-b.z,fx=Math.sin(h),fz=Math.cos(h);
  if(Math.abs(x*fz-z*fx)>Math.abs(m.left)*1.65||Math.cos((o.h??h)-h)<.7)return -Infinity;
  return x*fx+z*fz+(b.len+(o.len||4.7))*.5;
}
