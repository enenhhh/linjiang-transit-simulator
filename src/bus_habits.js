// Bus-only behaviour. The five efficiency bands and manual 1–10 axes own
// cruise speed, headway, acceleration authority, lane changes and horn.
// These coefficients shape the path to the target, never grant right of way.
export const HABITS = Object.freeze({
 veteran: {name:'老师傅',scan:1.22,lift:1.00,pedal:1.02,settle:.48,desc:'提前看车流，先松电门再制动'},
 smooth:  {name:'舒适型',scan:1.13,lift:1.14,pedal:.89,settle:.38,desc:'起步轻，进站前较早滑行'},
 regular: {name:'普通型',scan:1,lift:.62,pedal:1,settle:.53,desc:'均衡起步和收油，平稳靠站'},
 timely:  {name:'效率型',scan:1.08,lift:.37,pedal:1.12,settle:.60,desc:'预读队列，空隙打开后跟进快'},
 direct:  {name:'激进型',scan:.96,lift:.22,pedal:1.16,settle:.67,desc:'电门响应直接，靠站滑行较短'},
 learner: {name:'新手型',scan:1.04,lift:.82,pedal:.83,settle:.44,desc:'起步试探，提前松开电门'},
});
const pool=['veteran','smooth','regular','timely','direct','learner','veteran','timely','regular','regular'];
const clip=x=>Math.max(0,Math.min(1,x));
export function assignHabits(b,choice,crew) {
 const d=b.driver;
 // Scheduled operators keep their profile even after a vehicle change.
 let seed=d.lightSeed>>>0;
 if(crew){seed=0;for(const c of String(crew))seed=(Math.imul(31,seed)+c.charCodeAt(0))>>>0}
 const key=Object.hasOwn(HABITS,choice)?choice:pool[seed%pool.length];
 const a=HABITS[key];
 b.habit=key;
 d.scanTime=(2.65-.46*d.pace)*a.scan;
 d.liftTime=a.lift*(1.14-.42*d.pace);
 d.takeUp=clip(d.takeUp*a.pedal);
 d.settle=a.settle*(.94+.12*d.pace);
}
// One extra short ray at most every 0.25 s, only in a moving straight queue.
// Require a closing gap or a clearly braking second car. Release as soon
// as the lead changes, accelerates away, or the bus starts a lane change.
export function queuePreview(t,b,lead,changing,heading) {
 const o=lead.obj,f=o?.ref,v=b.v;
 if(!f || changing || v<6 || b.roadNode!=null || lead.gap<4 || lead.gap>v*2.35+6 ||
    o.speed>v+1.4 || o.acc>.75 || f.lc || f.mode!=='lane' || f.type!=='car' ||
    f.e?.id!==b.roadEdge || Math.cos(o.h-heading)<.985){
   b._scanCar=null;return Infinity;
 }
 if(b._scanCar!==f || t.time>=b._scanAt){
   b._scanCar=f;b._scanAt=t.time+.25;b._liftCue=false;
   const far=t.probe(b,o.x,o.z,heading,Math.min(48,v*3.6),o.wid,o.len);
   const p=far.obj, r=p?.ref;
   if(r && r!==f && !r.lc && r.mode==='lane' && r.type==='car' &&
     r.e?.id===b.roadEdge && Math.cos(p.h-heading)>.985 && far.gap>0){
     const close=o.speed-far.v, brake=Math.max(0,-p.acc||0);
     const h=b.driver.scanTime;
     // Don't slow for an unrelated brake lamp far down a free lane.
     b._liftCue=(brake>1.1||close>3) && far.gap<o.speed*.95+Math.max(0,close)*h+
       .5*Math.min(3,brake)*h*h && lead.gap<b.P.s0+v*(b.P.T+.65);
   }
 }
 return b._liftCue?-b.driver.coast:Infinity;
}
// Predict when an accelerating bus would have to brake for a confirmed stop.
// Blend out traction first. Short approaches and low-speed queues are exempt.
export function liftForStop(b,dist,brake){
 const v=b.v,d=b.driver;
 if(v<5 || !(dist>0) || !(d.liftTime>0))return Infinity;
 const reserve=v*v/(2*brake)+v*(.43+1.35)+.13;
 const until=(dist-reserve)/v;
 if(until>d.liftTime)return Infinity;
 const w=clip(until/d.liftTime);
 return (b.P.a+d.coast)*w*w*(3-2*w)-d.coast;
}

// In a moving queue the driver has already taken up the slack. Use the
// existing positive jerk budget, never add traction or bypass a stop.
export function queueReady(b,lead,sameLead) {
 if(!sameLead||b.v>=1||lead.v<.55||lead.gap>16||lead.gap<b.P.s0+1||b.roadNode!=null)return false;
 const o=lead.obj,r=o?.ref;
 return !!r && r.type==='car' && r.mode==='lane' && !r.lc && !r.bike &&
   r.e?.id===b.roadEdge && Math.cos(o.h-b.h)>.98 && o.acc>=-.1;
}
