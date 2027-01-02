import {lanePreview} from './driving_debug_path.js';
import {capture,detectEvents} from './driving_snapshot.js';
// Selected-actor diagnostics. No random numbers, commands,
// permissions or vehicle references in history. Distances: m; time: game s.
const number = x => Number.isFinite(x) ? +x.toFixed(4) : null;
const point = p => p && Number.isFinite(p.x) && Number.isFinite(p.z);
const idOf = o => o?.ref?.id ?? o?.id ?? null;
const rate = (v,a,dt) => dt > 0 ? (a-v)/dt : NaN;
function followGap(lead, v) {
  if (!lead?.obj || !Number.isFinite(lead.gap)) return null;
  const closing = v-lead.v;
  return { id:idOf(lead.obj), type:lead.obj.kind ?? null, gap:number(lead.gap), speed:number(lead.v),
    ttc:closing>.02 && lead.gap>=0 ? number(lead.gap/closing) : null,
    x:number(lead.obj.x), z:number(lead.obj.z),
    heading:number(lead.obj.h), length:number(lead.obj.len), width:number(lead.obj.wid) };
}
export function boundedPath(points=[],start=0,max=32) {
  if (points.length < 2) return [];
  const out=[]; let length=0;
  for (let i=Math.max(0,start);i<points.length && out.length<max;i++) {
    const p=points[i]; if(!point(p))continue;
    if(out.length){ const q=out[out.length-1]; length+=Math.hypot(p.x-q[0],p.z-q[1]); }
    if(length>85 && out.length>1)break;
    out.push([number(p.x),number(p.z)]);
  }
  return out;
}
export const MOTION_REASONS = {
  'queue-preview':'前方车流减速，提前松电门','berth-glide':'预判进站，渐收电门',
  'bike-crossing':'右转礼让同侧直行非机动车',
  'bus-reservation':'等待冲突车道清空', 'bus-lane':'等待合法转向车道',
  'junction-preview':'预判交叉来车，提前收速','brake-reserve':'制动余量不足，提前建压',
  'berth-queue':'站台满位，排队等待','berth-align':'低速对正站台','short-link-lane':'短路段转向车道约束','slow-junction':'路口减速观察',courtesy:'预留合流间隙',hold:'保持',brake:'制动',balance:'稳速',coast:'滑行',
  'turn-spacing':'同向转弯，提前错开长车','meeting':'对向会车，道内靠右',
  cruise:'巡航／自由加速', following:'真实前车', 'lane-follow':'目标车道前车',
  red:'红灯停车线', yellow:'黄灯可安全停车', 'start-reaction':'队列起步反应',
  'phase-approach':'信号时窗提前收油', queue:'接续出口没有整车储位', yield:'可靠通行间隙未满足',
  crosswalk:'行人横道占用', 'cross-yield':'给横向实体让行',
  'solid-body':'真实车身将进入扫掠轨迹', 'route-turn':'车道与转弯路线约束',
  'turn-speed':'实际曲率／湿滑／车型限速', 'ring-speed':'环道曲率／合流限速',
  'lane-gap':'在原道等待可用并线间隙', 'slot-coast':'提前松油门，跟入旁车后方',
  'bus-stop':'计算舒适靠站制动', 'depot-queue':'场站入口无空储位',
  'dwell':'开门服务', closing:'服务结束，关门／等出站空隙', layover:'终点待发',
  'terminal-dropoff':'终点乘客尚在下车', 'dead-end':'路段结束', 'physical-clamp':'物理位置终止线',
  'yard-travel':'场站路径移动', 'yard-hold':'场站等候：未确认具体限制', 'yard-dropoff':'场站清客',
  'yard-obstacle':'临时实体占用场站路径', 'outer-lane-cut-in':'让已入弯且横切外道的车辆先清空', 'yard-clearance':'场站净空未获准',
  free:'前方无车',spacing:'保持车距','queue-speed-match':'低速贴合队速','closing-speed':'趋近前车',
  'leader-braking':'刚感知前车减速','red-approach':'远端预见红灯','red-stop':'实际红灯约束',
  berth:'站台泊位','power-load-limit':'载荷与动力上限','other-road-constraint':'其它道路硬约束',
  'grade-or-actuator-bound':'坡度／车辆动力约束',
  driver:'司机常用斜率','queue-safe':'跟队停车余量充足','queue-braking':'跟队预判减速',
  'hard-stop':'停车硬约束','short-stopping-room':'停车余量不足','protected-brake':'保留防御制动',
  'berth-zero':'泊位停稳归零',motion:'行驶制动',
  emergency:'迫近冲突，安全制动优先', green:'绿灯', walk:'人行相关',
};
export function beginDriveReceipt(tr, actor, dt) {
  const watch=tr._driverWatches?.get(actor)??tr._driverWatch;
  if (!watch || watch.vehicle!==actor || !watch.due(tr.time)) return null;
  return { watch, limits:[], start:actor.v||0, dt, reason:'cruise', min:Infinity, cap:null,
    capReason:null, mode:actor.mode||actor.state, force:null, line:null,
    light:null, conflict:null, intent:null, path:null, lead:null };
}
export function recordConstraint(row, reason, candidate, details) {
  if (!row || !Number.isFinite(candidate)) return;
  row.limits.push({reason,a:number(candidate)});
  if(candidate>=row.min-1e-7)return;
  row.min=candidate;row.reason=reason;
  row.conflict=details??null;
}
export function recordCap(row, target, reason) {
  if (!row || !Number.isFinite(target) || (row.cap!=null && target>=row.cap)) return;
  row.cap=target;row.capReason=reason;
}
export function finishDriveReceipt(row, tr, a, observation = {}) {
  if(!row)return;
  const W=row.watch, v=a.v||0, prev=W.latest, p=a.driver || {}, live=a._humanDrive, lateral=a.lc, net=rate(row.start,v,row.dt);
  const acc=number(net), jerk=prev && prev.vehicle===a.id && tr.time>prev.time
    ? number(rate(prev.acceleration,acc,tr.time-prev.time)) : null;
  const intent=observation.plan;
  const md=a._laneMirror, freshLane=md?.at!=null && tr.time-md.at<1.25 ? md : null;
  const hd=live?.t!=null && Math.abs(tr.time-live.t)<.001 ? live : null;
  if (W.speedAt==null && row.dt>0) { W.speedAt=tr.time-row.dt; W.speed=row.start; }
  const controller=hd&&{desiredJerk:number(hd.desiredJerk),effectiveJerk:number(hd.effectiveJerk),
    overrideReason:hd.overrideReason??null,physicalJerk:number(hd.jerk),action:hd.action??null,followReason:hd.followReason??null,stopReason:hd.stopReason??null,
    reactionUntil:number(hd.reactUntil),stopDistance:number(hd.stopDistance),capReason:hd.capReason??null,followCommand:number(hd.followCommand),followTargetGap:number(hd.queuedGapTarget),
    predictedLeaderSpeed:number(hd.preview),signalCap:number(hd.signalCap)};
  const ss=a.driverStyle;
  const stop=observation.stop;
  const targetLane=a._centering?a.laneStep+(a._meetOffset||0):lateral?.target ?? (a._pass?(['return','returnSignal','abort'].includes(a._pass.phase)?0:a._pass.left):null) ?? intent?.goal ?? (a.laneStep !== a.laneOffset ? a.laneStep : null);
  const obsConflict=row.conflict || (a._pyObj ? {id:idOf(a._pyObj),kind:a._pyObj.kind,x:number(a._pyObj.x),z:number(a._pyObj.z)} : null);
  const safetyActual=observation.hard && net < (a.acc??observation.command??row.min)-.1;
  const reason=safetyActual?observation.hard:row.reason==='cruise'&&hd?.capReason&&hd.capReason!=='other-road-constraint'?hd.capReason:row.reason;
  const origin=followGap(observation.lead,row.start),adjacent=followGap(observation.targetLead,row.start);
  const wait=a.state==='dwell'?a.dwell:a.state==='closing'?a._yieldT:a.mode==='turn'?a.stuck:Math.max(a._stationary||0,a.waitT||0,a._lcWait||0);
  const phaseInfo=row.signal??a._phase;
  const reservationNode = a._busApproach?.L.node ?? a._rcNode ?? a._busClaims?.at(-1)?.L.node;
  const ticket = reservationNode != null ? tr.roadControl?.get?.(reservationNode, a.id) : null;
  // Normalized demand is an estimate, not a sampled pedal position.
  const effort=observation.command+9.81*Math.sin(a._rampDrivePitch??(a.pitch||0));
  const demand=observation.maxA>0&&observation.maxBrake>0&&Number.isFinite(effort)?{
    drive:number(Math.min(1,Math.max(0,effort/observation.maxA))),
    brake:number(Math.min(1,Math.max(0,-effort/observation.maxBrake)))}:null;
  const phase=a._centering?'meeting':lateral?.returning?'return':lateral?.holdSide?'hold':lateral?.phase ??
    (a._pass?.phase || (intent?.recenterRoll!=null?'recenter':intent?.needLane && (a._lcWait||0)>0?'wait':intent?.needLane?'align':null));
  W.push({
    wheelSpeed:number(row.wheelSpeed),safetyDeltaV:number(row.safetyDeltaV),emergencyRange:!!row.emergencyRange,
    schema:2,demand,limits:row.limits,applied:number(a.acc),clamped:!!safetyActual,signalSeconds:row.light && phaseInfo?.countdownKnown!==false ? number(phaseInfo?.remain/Math.max(.5,tr.signals?.timeScale||1)):null, time:number(tr.time), tick:number(row.dt), vehicle:a.id, kind:a.typeKey||a.kind||a.type||'vehicle',
    length:number(a.len), width:number(a.wid), road:a.roadEdge??a.e?.id??null, node:row.line?.node??a.jn??a.roadNode??null,
    x:number(a.x), z:number(a.z), heading:number(a.h), speed:number(v), acceleration:acc, jerk,
    command:number(observation.command??row.min), pedal:hd?.throttle==null?null:{ throttle:number(hd.throttle), brake:number(hd.brake) },controller,
    reason, cap:number(row.cap), capReason:row.capReason, posted:number(observation.posted),
    reservation:ticket ? { node:ticket.node, granted:ticket.granted, blockedBy:ticket.blockedBy, priority:number(ticket.waitAge) } : null,
    desired:number(observation.desired), stoppedBy:stop?.kind??null, light:row.light,
    line:row.line&&{node:row.line.node,distance:number(row.line.distance),downstream:!!row.line.downstream},
    driver:{ habit:a.habit, style:ss?[ss.pace,ss.lane,ss.horn].map(number):Array.isArray(p.levels)?p.levels.slice(0,3):[p.paceLevel,p.laneLevel,p.hornLevel].map(number),
      desiredHeadway:number(a.P?.T), comfortAccel:number(a.P?.a), comfortBrake:number(a.P?.b), jerkUp:number(a.P?.jUp), jerkDown:number(a.P?.jDn), efficiency:a.efficiency??p.tier??null },
    origin,adjacent,perception:row.targetBinds?adjacent:origin, conflict:obsConflict,
    lateral:{ phase, current:number(a.lanePos??a.laneOffset), target:number(targetLane), units:a.lane!==undefined?'lane-index':'m',
      signalling:typeof observation.blink==='string'?observation.blink:(a.blinkL?'left':a.blinkR?'right':null),
      frontGap:number(observation.targetLead?.gap??freshLane?.front), rearGap:number(observation.rearGap??freshLane?.rear),
      strategy:freshLane?.stage??null, reason:freshLane?.reason??null, intentLane:number(freshLane?.target),
      predFront:number(freshLane?.predFront), predRear:number(freshLane?.predRear), rearBrake:number(freshLane?.rearBrake), horizon:number(freshLane?.horizon) },
    motionState:a.mode||a.state||row.mode, station:observation.station?.stopId??a.curStop??null, doors:number(a.doorT),
    nextTurn:observation.turn??a.decision?.tt??null, waitElapsed:number(wait??0),
    lights:{brake:(a.acc||0)<(a.lane!==undefined?-.8:-.6)||v<.2,indicator:observation.blink|| (a.blinkL?'left':a.blinkR?'right':null)},
    flags:{speedWithinPosted:observation.posted>0 ? v<=observation.posted+.05 : null, hazard:a.panic>0,
      left:!!a.blinkL,right:!!a.blinkR}, steering:number(a._steer), pitch:number(a.pitch), opsPhase:a.opsPhase??null,
    pathType:observation.pathType??null, path:observation.path??[], load:a.passengers?.length??null,
  });
  W.lastWrite=tr.time;
}
// Read the final physical pose after the existing heading sweep. Trace data
// never enters a production collision query.
export function settleDriveReceipt(tr,W=tr._driverWatch) {
  const r=W?.latest,a=W?.vehicle;
  if(a&&!a._pendingDT&&W.speedAt!=null&&tr.time>W.speedAt){
    const net=(a.v-W.speed)/(tr.time-W.speedAt);
    const zero=a._berthZeroAt===tr.time && a.state==='dwell' && W.speed>0 && W.speed<.1 && a.v===0;
    if(zero) W.zero=true;
    else W.movingPeak=Math.min(W.movingPeak||0,net);
    if(net<(W.peak||0)){
      W.peak=net;W.peakSource=zero?'berth-zero':'motion';
      W.startSpeed=W.speed;W.deltaV=a.v-W.speed;
    }
  }
  if(a&&!a._pendingDT){W.speedAt=tr.time;W.speed=a.v;}
  if(!r||!a||W.lastWrite!==tr.time)return;
  r.x=number(a.x);r.z=number(a.z);r.heading=number(a.h);
  r.steering=number(a._yard?.wheelSteer??a._steer);
  r.preview=lanePreview(tr,a);
  r.peakBrake=number(Math.min(W.peak||0,r.acceleration||0));
  r.peakSource=W.peakSource??null;r.peakStartSpeed=number(W.startSpeed);r.peakDeltaV=number(W.deltaV);
  r.berthZero=!!W.zero;
  // 同一采样窗可以同时有真正的急刹和进站归零，分别保留。
  r.motionPeakBrake=number(Math.min(W.movingPeak||0,a._berthZeroAt===tr.time?0:r.acceleration||0));
  W.peak=0;W.zero=false;W.movingPeak=0;W.peakSource=W.startSpeed=W.deltaV=null;
  capture(tr,a,r);detectEvents(W,r);
  if(a.lc?.phase==='move' && r.lateral) {
    r.lateral.phase=a.lc.holdSide?'hold':a.lc.returning?'return':'move';
    r.lateral.current=number(a.lanePos);r.lateral.target=number(a.lc.target);
  }
}
export class DrivingWatch {
  constructor(vehicle, max=1440, hz=8) {
    this.vehicle=vehicle;this.max=Math.max(8,Math.min(2048,max));this.hz=Math.max(1,Math.min(12,hz));
    this.frames=new Array(this.max);this.head=0;this.size=0;this.latest=null;this.next=-Infinity;
  }
  due(now) { if(now+1e-4<this.next)return false;const interval=1/this.hz;this.next=(now-this.next>=interval?now:this.next)+interval;return true; }
  push(frame) { this.frames[this.head]=frame;this.head=(this.head+1)%this.max;this.size=Math.min(this.max,this.size+1);this.latest=frame; }
  recent(limit=this.size) {
    const size=Math.min(this.size,limit);
    return Array.from({length:size},(_,i)=>this.frames[(this.head-size+i+this.max)%this.max]);
  }
  history() {return this.recent();}
}
