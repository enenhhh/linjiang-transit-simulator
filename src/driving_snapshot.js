// A record contains values only. Playback must never consult a live signal or agent.
import {drivingRisk,lanePreview} from './driving_debug_path.js';
import { inspectorPhase } from './explore/signal_display.js';
const q=x=>Number.isFinite(x)?Math.round(x*1000)/1000:null;
export function capture(tr,a,r){
  const y=r.y=q(a.y)||0;
  r.neighbors=[];
  const batch=tr.hash?.query(r.x,r.z,72,[])||[];
  for(const o of batch){
    const b=o.ref||o;
    if(b===a||Math.abs((o.y||0)-y)>2.7)continue;
    const x=q(b.x??o.x), z=q(b.z??o.z),d=Math.hypot(x-r.x,z-r.z);
    if(x==null||z==null||d>72)continue;
    // For a bus finishing a lane change, extrapolating its current yaw for two
    // seconds can create a spurious crossing. Use the same read-only lane preview.
    const forecast=o.kind==='bus' && d<=34 && b.geo && b.state==='drive' && !b._yard ?
      lanePreview(tr,b)?.points?.slice(0,10) : undefined;
    r.neighbors.push({forecast,id:b.id??o.id??o.kind,kind:o.kind,x,z,y:q(o.y)||0,h:q(b.h??o.h)||0,
      speed:q(b.v??o.speed)||0,len:q(o.len),wid:q(o.wid),d:q(d)});
  }
  r.neighbors.sort((a,b)=>a.d-b.d);
  const sn=Math.sin(r.heading),cs=Math.cos(r.heading);
  r.blind={left:[],right:[]};
  for(const o of r.neighbors){
    if(o.d>r.length+7)break;
    const dx=o.x-r.x,dz=o.z-r.z,lat=-dx*cs+dz*sn,along=dx*sn+dz*cs;
    if(Math.abs(lat)>r.width/2&&Math.abs(lat)<r.width/2+3.25&&along<r.length/2&&along> -r.length/2-4)
      r.blind[lat>0?'right':'left'].push(o.id);
  }
  r.risk=drivingRisk(r,r,r.neighbors);
  const priority=o=>[r.risk?.id,r.conflict?.id,r.perception?.id].includes(o.id)?-1:o.d;
  if(r.neighbors.length>32){r.neighbors.sort((a,b)=>priority(a)-priority(b));r.neighbors.length=32;}
  r.phases={};
  for(const edge of tr.city?.edgesNear?.(r.x,r.z,115)||[]){
    for(const n of [edge.a,edge.b]){
      const color = inspectorPhase(tr.signals, r, n, edge.id);
      if (color) r.phases[n+'/'+edge.id] = color;
    }
  }
  if(r.node!=null&&tr.roadControl?.snapshot){
    const {granted,waiting}=tr.roadControl.snapshot(r.node);
    const wait=waiting.find(v=>v.id===a.id);
    r.reservation={allowed:granted.some(v=>v.id===a.id),waiting:!!wait,blockedBy:wait?.blockedBy||[],
      active:granted.map(v=>v.id),queue:waiting.map(v=>v.id),age:q(wait?.waitAge)};
  }
  const st=tr.city?.stops?.[r.station];
  if(st)r.stopPoint={x:q(st.x),z:q(st.z),name:st.name};
  r.art=q(a.art);r.stress=q(a._stress);r.attention=q(a._attention);r.adhesion=q(a._adhesion);
  r.berth=a._berth?{...a._berth}:null;r.interval=q(a._interval);
  r.energy=a._pack?{soc:q(a._pack.soc),kw:q(a._pack.kw),wired:a._pack.wired,trolley:a._pack.trolley}:null;
  r.priority=a._priority?{...a._priority}:null;
  r.weather=tr._weather;r.tod=q(tr._tod);r.pace=a._experiment?.pace??1;
  r.motionState=a.mode||a.state||r.motionState;
  r.doors=q(a.doorT);r.load=a.passengers?.length??null;
  r.lateral.v=q(a._latV);r.lateral.wait=q(a._lcWait);
  r.flags.left=r.lights.indicator==='left';r.flags.right=r.lights.indicator==='right';
}
export function detectEvents(w,r){
  const a=w.vehicle;
  const newEvent=t=>t!=null&&t>(w.previousTime??r.time-r.tick)&&t<=r.time+.001;
  const active=[r.lateral?.phase==='move'&&r.blind?.[r.lights?.indicator]?.length?'侧方占用':null,r.risk?.type==='crossing'?'横穿预警':null,
    r.perception?.ttc!=null&&r.perception.ttc<1.55&&r.speed>.8?'短 TTC':null,
    r.flags?.speedWithinPosted===false?'超速':null,
    (r.motionPeakBrake??r.peakBrake??r.acceleration)<-3.5?'急刹':null,
    r.berthZero?'停稳归零':null,
    r.waitElapsed>35?'长停':null,r.rail?.eb?'紧急制动':null,r.rail?.sbi?'常用制动介入':null,
    newEvent(a._violationAt)?'闯红灯':null,newEvent(a._impactAt)?'碰撞':null,
    newEvent(a._missedStop?.at)?'错过站点':null].filter(Boolean);
  r.events=active.filter(e=>!w.active?.includes(e));w.active=active;w.previousTime=r.time;
  if(r.events.length)w.onEvent?.(r);
}
export function trainSample(w,t,cmd,dt){
  const now=t.ops.time;
  if(!w.due(now))return;
  const m=t.dmi,p=t.path.pointAt(t.d),path=[];
  for(let d=0;d<=140&&t.d+d<t.path.length;d+=4){
    const v=t.path.pointAt(t.d+d);path.push([q(v.x),q(v.z)]);
  }
  const ahead=t.path.pointAt(Math.min(t.path.length,t.d+.5)), last=w.latest;
  const auto=t.mode==='ATO'&&!t.atoHold&&t.state==='run'&&!t.eb;
  const r={schema:2,time:q(now),tick:q(dt),vehicle:t.id,kind:'metro',length:18,width:3,x:q(p.x),z:q(p.z),y:q(p.y),
    heading:Math.atan2(ahead.x-p.x,ahead.z-p.z),speed:q(t.v),posted:q(t.atp.vCeil),cap:q(t.atp.vPerm),
    desired:auto?q(t.ato.vRef):null,acceleration:q(t.a),command:q(t.dyn.aCmd),jerk:last&&now>last.time?q((t.a-last.acceleration)/(now-last.time)):null,
    reason:t.eb?'emergency':t.sbi?'ATP 制动':auto?'ATO · '+t.ato.phase:t.state!=='run'?'站内停车':t.atoHold?'保持制动':'人工驾驶',
    motionState:t.state,load:Math.round(t.displayLoad ?? t.load),station:m.nextStation,doors:Math.max(t.doorState.kLeft,t.doorState.kRight),
    pedal:{throttle:cmd.traction||0,brake:cmd.brake||0},road:p.elem,path,pathType:'rail',phases:{},neighbors:[],
    flags:{speedWithinPosted:t.v<=t.atp.vCeil+.05},rail:{mode:t.mode,phase:auto?t.ato.phase:null,binding:auto?t.ato.binding:null,ma:q(m.ma),maReason:m.maReason,
      maV:q(t.maV),sbi:m.sbi,eb:m.eb,ebReason:m.ebReason,doors:m.doors,err:q(m.stopErr),vEBI:q(m.vEBI),traction:q(m.traction),electric:q(m.brakeE),air:q(m.brakeAir),energy:{...m.energy},locked:t.doors.closedLocked,style:{...t.ato.p},target:q(m.dTarget)}};
  w.push(r);detectEvents(w,r);
}
