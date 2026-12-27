// Light perceptual layer over the game's IDM and queue controller. SI units.
// Treiber/Kesting: https://traffic-simulation.de/info/info_IDM.html
// SUMO: https://sumo.dlr.de/docs/Car-Following-Models/index.html
import { anticipation, queueResponse } from './road_driver.js';
const bound=(n,a,b)=>Math.max(a,Math.min(b,n));
const finite=n=>Number.isFinite(n)?n:null;
const gapAt=(P,u)=>P.s0*(.86+.14*Math.min(1,u/3))+u*P.T*(.5+.5*Math.min(1,u/9));

// One scalar filter and an identity pointer per active follower; no history array,
// no second network query. A different lead vehicle does not inherit a brake pulse.
function continuous(x){return x?.type==='car' ? x.mode==='lane'&&!x.lc :
    x?.type==='bus' ? x.roadNode==null&&!x._roadSeam&&Math.abs(x._latV||0)<.35 : true;}
export function followCommand(a,free,lead,v0,dt,now,disableCue=false) {
 const D=a.driver,P=a.P, v=a.v, o=lead.obj, u=Math.max(0,lead.v), g=lead.gap;
 let result=free, mode=o?'spacing':'free', preview=null, la=null, desired=null;
 if(o){
  const ref=o.ref||o, same=a._seenLeader===ref;
  const du=same&&dt>0?(u-a._seenSpeed)/dt:0;
  const aligned=Number.isFinite(o.h)&&Math.cos(o.h-a.h)>.92;
  const sensed=aligned?bound(Number.isFinite(o.acc)?o.acc:du,-5,2.5):0;
  const w=Math.min(1,dt/(dt+.12));
  a._seenA=same?a._seenA+(sensed-a._seenA)*w:sensed;
  a._seenSpeed=u; a._seenLeader=ref;
  la=a._seenA; const H=D.previewTime??1.15;
  preview=Math.max(0,u+Math.min(0,la)*H);
  desired=gapAt(P,u);
  result=queueResponse(free,a,lead);
  if(result!==free)mode='queue-speed-match';
  const far=anticipation(v,lead,a,result);
  if(far<result){result=far;mode='closing-speed';}
  // A brake cue is visible BEFORE the speed difference grows. Only consider
  // plausible same-direction leaders; low-speed queue matching keeps its exact equilibrium.
  // Separate entry/release thresholds suppress flicker while brake pressure fades.
  // Seeing the tail of a car through a junction does not identify it as a
  // continuing lane leader. IDM and hard sweep constraints still include it.
  const ownEdge=a.e?.id??a.roadEdge, frontEdge=ref.e?.id??ref.roadEdge;
  const corridor=aligned&&continuous(a)&&continuous(ref)&&(ownEdge==null||frontEdge==null||ownEdge===frontEdge);
  a._brakeCue=!disableCue&&corridor&&v>5.5&&u>2.0&&la<(same&&a._brakeCue?-.28:-.62);
  if(a._brakeCue){
   const predictedGap=g+(u-v)*H-.5*(u-preview)*H;
   const head=gapAt(P,v), spare=predictedGap-head;
   const weight=bound(1-(spare-1)/Math.max(5,v*1.65),0,1);
   if(weight>0){
    const dv=v-preview;
    const matched=Math.min(0,(preview-v)*.4+.10*spare);
    const kinematic=dv>0?-dv*dv/(2*Math.max(1,predictedGap-P.s0)):0;
    // Forecast is an early comfort intervention, not a second emergency brake.
    // If stopping distance really collapses, unfiltered IDM and body guards still dominate.
    const predictive=Math.max(-P.b*.92,Math.min(matched,kinematic));
    const cap=result+weight*(Math.min(result,predictive)-result);
    if(cap<result-.001){result=cap;mode='leader-braking';}
   }
  }
 }else {a._seenLeader=null; a._brakeCue=false;}
 // Optional single-actor inspector (no per-tick data allocation unless requested).
 if(a._humanInspect){
  const q=a._humanDrive||(a._humanDrive={}); q.t=now;q.dt=dt;q.id=a.id;q.style=a.driverStyle;q.tier=D.tier;
  q.vehicleClass=a.type==='bus'?a.typeKey:a.kind;q.v0=v0;q.startV=v;q.gap=finite(g);q.leadV=o?u:null;q.leadId=o?.ref?.id??null;
  q.ttc=o&&v>u+.01?Math.max(0,g)/(v-u):null;q.leadA=la;q.preview=preview;q.queuedGapTarget=desired;
  q.followReason=mode;q.capReason=mode;q.followCommand=result;q._lowest=result;q.stopDistance=null;q.signalCap=null;q.stopReason=null;
 }
 return result;
}
// Records only caps that actually participated in selecting the commanded acceleration.
// A later limit at the same value does not overwrite the explanation.
export function driveCap(a,cmd,limit,reason,d=null){
 const q=a._humanInspect&&a._humanDrive;
 if(q){
  // Nearest evaluated stop, not the last stop visited in code. capReason records the active winner.
  if(d!=null && Number.isFinite(d) && (q.stopDistance==null || d<q.stopDistance || (d===q.stopDistance&&limit<cmd))){q.stopDistance=d;q.stopReason=reason;}
  if(reason==='red-approach')q.signalCap=finite(limit);
  if(cmd<q._lowest-1e-6){q._lowest=cmd;q.capReason='other-road-constraint';}
  if(limit<cmd-1e-6){q._lowest=limit;q.capReason=reason;}
 }
 return Math.min(cmd,limit);
}
export function endCommand(a,target,before,dt){
 const q=a._humanInspect&&a._humanDrive;if(!q||!(dt>0))return;
 if(target<q._lowest-1e-5)q.capReason='other-road-constraint';
 else if(target>q._lowest+1e-5)q.capReason='grade-or-actuator-bound';
 q.targetA=target;q.actualA=(a.v-before)/dt;q.jerk=q._prevT!=null&&Math.abs(q.t-q._prevT-dt)<.005?(q.actualA-q._prevA)/dt:null;
 q._prevA=q.actualA;q._prevT=q.t;q.reactUntil=a._lightWait?.readyAt??null;
 q.coasting=q.targetA<-.001&&q.targetA>=-a.driver.coast-.015&&a.v>.2;
 q.action=a.v<.02&&target<=.01?'hold':q.coasting?'coast':target<-.035?'brake':target>.035?'drive':'balance';
}
// Pedal take-up is progressive for the first metre/s. Keep the emergency down-rate
// separate. When exiting a junction we never attenuate an actual safety brake command.
export function takeUp(a,dt,cmd,up,dn,ready=false) {
 // A physical stop cancels the integrated negative acceleration. Do not bank
 // impossible wheel deceleration and spend seconds paying it back after green.
 const prev=a.v<.001&&cmd>=0?Math.max(0,a.acc||0):a.acc||0;
 const launch=a.v<1&&prev>=0&&cmd>0, take=ready?1:(a.driver.takeUp??.77);
 const j=launch?up*(take+(1-take)*Math.max(0,a.v)):up;
 // Separate brake-pressure release from traction application after an obstacle clears.
 if(a.type==='car'&&cmd>.1&&prev<-.3&&a.v<6.5){
   const release=Math.max(3.5,Math.min(7,2.2*dn)),t=Math.min(dt,-prev/release);
   const unwound=prev+t*release;
   return Math.min(cmd,unwound+Math.max(0,dt-t)*j);
 }
 return prev+bound(cmd-prev,-dn*dt,j*dt);
}
