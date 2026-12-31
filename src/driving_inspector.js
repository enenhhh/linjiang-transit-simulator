import { MOBILE_BOOST } from './settings.js';
import { HABITS } from './bus_habits.js';
import { Vector3 } from 'three';
import { DrivingWatch, MOTION_REASONS } from './driving_observer.js';
import { DriveScope } from './driving_scope.js';
import './driving_inspector.css';
const $=(root,s)=>root.querySelector(s);
const names={sedan:'小汽车',suv:'SUV',mpv:'MPV',van:'面包车',truck:'货车',minibus:'小客车',pickup:'皮卡',moto:'摩托',taxi:'出租车',bus:'公交',b8:'8 米公交',b10:'10 米公交',b12:'12 米公交',b18:'铰接公交'};
const state={meeting:'会车微调',cruise:'巡航',evaluate:'观察',wait:'等待净空',signal:'提前打灯',commit:'执行并线',move:'变道',hold:'保持现轨迹',abort:'中止',return:'完成后回正',recenter:'回到合法道中心',align:'向合法出口车道排队'};
const displayed=(n,d=1)=>typeof n==='number'&&Number.isFinite(n)?n.toFixed(d):'—';
const tlabel=t=>({left:'左转',right:'右转',straight:'直行',uturn:'掉头'}[t]||'未安排');
const label=k=>MOTION_REASONS[k]||({depot:'场站',drive:'行驶'}[k])||k||'未测量';
import {brakingTrial} from './inspector_braking.js';
import {layout} from './inspector_layout.js';
import {mountWindow} from './inspector_window.js';
import {trainSample} from './driving_snapshot.js';
const rail=a=>!!a?.dyn&&!!a?.path;
const key=a=>rail(a)?'train-'+a.id:String(a.id);
function caption(a){return rail(a)?'地铁 '+a.lineId:a.line?.name||names[a.typeKey||a.kind]||a.typeKey||a.kind||'AI 车辆';}
function closestList(session) {
  const {traffic:t,camera:c}=session,p=c?.position??{x:0,z:0},ops=session.metroOps||session.ops;
  return [...t.buses,...t.cars,...t.bikes,...(ops?.trains||[])].map(v=>{
    const pos=rail(v)?v.path.pointAt(v.d):v;
    return {v,pos,dist:Math.hypot(p.x-pos.x,p.z-pos.z)};
  }).filter(q=>Number.isFinite(q.dist)&&q.v.id!=null).sort((a,b)=>a.dist-b.dist);
}
function download(content,mime,name) {
  const url=URL.createObjectURL(new Blob([content],{type:mime})), a=document.createElement('a');
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1200);
}
function traceCSV(frames){
  const flat=(obj,prefix='',out={})=>{
    for(const [key,v] of Object.entries(obj)){
      if(v==null)continue;
      if(Array.isArray(v))out[prefix+key]=JSON.stringify(v);
      else if(typeof v==='object')flat(v,prefix+key+'.',out);
      else out[prefix+key]=v;
    }
    return out;
  };
  const rows=frames.map(r=>({...flat(r),relativeTTC:r.perception?.ttc??''}));
  const keys=[...new Set(rows.flatMap(Object.keys))];
  const quote=v=>typeof v==='number'?v:'"'+String(v??'').replace(/^[=+@\-\t\r]/,"'$&").replace(/"/g,'""')+'"';
  return '\ufeff'+[keys.map(quote).join(','),...rows.map(r=>keys.map(k=>quote(r[k])).join(','))].join('\r\n');
}
function report(hist){
  if(!hist.length)return '暂无记录';
  let dist=0,stop=0,peak=0,jerk=0,close=Infinity,n=0;
  const counts={};
  hist.forEach((r,i)=>{
    const dt=i?r.time-hist[i-1].time:0;
    if(dt>0&&dt<1){dist+=Math.abs(r.speed+hist[i-1].speed)*dt/2;if(Math.abs(r.speed)<.2)stop+=dt;}
    peak=Math.min(peak,r.peakBrake??r.acceleration);jerk=Math.max(jerk,Math.abs(r.jerk||0));
    if(r.perception?.ttc!=null)close=Math.min(close,r.perception.ttc);
    for(const e of r.events||[]){counts[e]=(counts[e]||0)+1;n++;}
  });
  return ['时长 '+displayed(hist.at(-1).time-hist[0].time)+' s','约 '+displayed(dist)+' m','停驶 '+displayed(stop)+' s','最短 TTC '+displayed(close,2)+' s',
    '最低加速度 '+displayed(peak,2)+' m/s²','峰值 |Jerk| '+displayed(jerk,2)+' m/s³',n+' 个事件',...Object.entries(counts).map(([k,v])=>k+' × '+v)].join('  ·  ');
}
function validate(data){
  if(data?.schema!==2||!Array.isArray(data.history)||!data.history.length||data.history.length>2048)throw Error();
  let last=-Infinity;
  for(const r of data.history){
    if(![r.x,r.z,r.heading,r.speed,r.time].every(Number.isFinite)||r.time<=last)throw Error();
    for(const pts of [r.path,r.preview?.points])if(pts!=null&&(!Array.isArray(pts)||pts.length>96||pts.some(p=>!Array.isArray(p)||!p.every(Number.isFinite)||p.length!==2)))throw Error();
    if(r.blind&&(!Array.isArray(r.blind.left)||!Array.isArray(r.blind.right)))throw Error();
    if(!Array.isArray(r.neighbors)||r.neighbors.length>32||r.neighbors.some(o=>!o||![o.x,o.z,o.h].every(Number.isFinite))||
       !Array.isArray(r.events)||!r.events.every(e=>typeof e==='string')||!r.phases||
       r.risk?.point!=null&&!Array.isArray(r.risk.point)||r.limits!=null&&(!Array.isArray(r.limits)||r.limits.some(x=>!x))||
       r.driver?.style!=null&&!Array.isArray(r.driver.style)||r.reservation&&!Array.isArray(r.reservation.blockedBy))throw Error();
    last=r.time;
  }
  return data.history;
}
export class DrivingInspector {
  constructor(root){this.root=root;this.vec=new Vector3();this.tick=this.tick.bind(this);}
  open(session,trigger){
    if(!session?.traffic)return;
    if(this.el&&session===this.session){if(this.el.classList.contains('inspector-collapsed'))this.nodes.collapse.click();return;}
    if(this.el)this.close();
    this.session=session;this.trigger=trigger;this.ops=session.metroOps||session.ops;
    const el=document.createElement('aside');el.id='ai-driving-inspector';el.setAttribute('aria-label','AI 驾驶调试');
    el.innerHTML=layout;this.root.append(el);this.el=el;
    const L=this.nodes=Object.fromEntries([...el.querySelectorAll('[data-i]')].map(n=>[n.dataset.i,n]));
    for(const type of ['keydown','keyup','pointerdown','touchstart','touchmove','wheel','click'])el.addEventListener(type,e=>e.stopPropagation());
    this.scope=new DriveScope(L.route,L.trend);this.tab='tabTrend';
    this.slots=new Map();this.road=session.traffic._driverWatches=new Map();
    if(this.ops)this.ops._inspectTrain=(t,c,dt)=>{const w=this.slots.get(t);if(w)trainSample(w,t,c,dt);};
    for(const k of ['tabTrend','tabData','events','tools'])L[k].onclick=()=>this.selectTab(this.tab===k?'tabTrend':k);
    L.tabTrend.title='再点一次可隐藏或恢复曲线';
    L.tabTrend.onclick=()=>{
      if(this.tab==='tabTrend'){
        L.trend.hidden=!L.trend.hidden;L.trend.parentNode.style.gridTemplateColumns=L.trend.hidden?'1fr':'';
      }
      this.selectTab('tabTrend');
    };
    L.run.onclick=()=>{session.togglePause(!session.paused);this.paint(true);};
    L.close.onclick=()=>this.close(true);
    L.change.onclick=()=>{L.picker.hidden=!L.picker.hidden;if(!L.picker.hidden){this.refresh();L.filter.focus({preventScroll:true});}};
    L.filter.oninput=L.refresh.onclick=()=>this.refresh();
    L.vehicle.onchange=()=>this.choose(L.vehicle.value);
    L.aim.onclick=()=>this.aim();
    L.ride.onclick=()=>{const v=session.metroHook?.train||session.rideBus||session.train;if(v)this.choose(key(v));else L.summary.textContent='当前没有可绑定的乘坐车辆';};
    L.group.onchange=()=>{const a=[...this.slots.keys()].find(a=>key(a)===L.group.value);if(a)this.activate(this.slots.get(a));};
    L.drop.onclick=()=>{if(this.watch){this.drop(this.watch.vehicle);this.activate([...this.slots.values()].at(-1));}};
    L.rate.onchange=()=>session._inspectRate=Number(L.rate.value);
    L.step.onclick=()=>this.step();
    L.follow.onclick=()=>this.camera(!session._inspectCamera);
    L.hz.onchange=()=>{if(this.watch)this.watch.hz=+L.hz.value;};
    for(const b of el.querySelectorAll('[data-layer]'))b.onchange=()=>{this.scope.layers[b.dataset.layer]=b.checked;this.paint(true);};
    L.pace.oninput=()=>{const a=this.watch?.vehicle;if(!a||rail(a)||this.playback)return;
      a._experiment={pace:L.pace.value/100};L.factor.textContent=L.pace.value+'%';};
    L.normal.onclick=()=>{L.pace.value=100;L.pace.oninput();};
    L.trial.onclick=()=>{
      const results=[];
      for(const wet of [false,true]){
        const result=brakingTrial(this.watch?.vehicle,+L.trialSpeed.value,+L.trialRoom.value,wet);
        if(!result){L.trialResult.textContent='请选道路机动车，初速 1–120 km/h，距离 1–300 m';return;}
        results.push((wet?'湿地':'干地')+(result.stopped?'停车 '+displayed(result.x)+' m · '+displayed(result.t)+' s · '+(result.margin<0?'越标 ':'余量 ')+displayed(Math.abs(result.margin),2)+' m · 峰值 '+displayed(result.peak,2)+' m/s²':'70 秒内未停稳'));
      }
      L.trialResult.textContent=results.join('　｜　');
    };
    L.play.onclick=()=>{
      if(!this.playback)this.seek(0);
      const b=this.playback;if(!b)return;
      if(b.i===b.history.length-1)b.i=0;
      b.playing=!b.playing;b.anchor=performance.now();b.start=b.history[b.i].time;
      this.selectTab('tabTrend');
    };
    L.csv.onclick=()=>this.export('csv');L.json.onclick=()=>this.export('json');L.report.onclick=()=>this.export('txt');
    L.importer.onclick=()=>L.file.click();
    L.file.onchange=async()=>{
      const file=L.file.files[0];L.file.value='';if(!file)return;
      try{
        if(file.size>32*1024*1024)throw Error();
        const data=JSON.parse(await file.text()),history=validate(data);
        if(this.el!==el)return;
        this.seek(0,history,data);
      }catch{if(this.el===el){this.playback=null;this.selectTab('tabTrend');L.summary.textContent='无法读取，请选择 1909 / 1910 导出的诊断 JSON（≤32 MB）';}}
    };
    L.seek.oninput=()=>this.seek(+L.seek.value);L.prev.onclick=()=>this.seek((this.playback?.i??(this.watch?.size||0)-1)-1);
    L.next.onclick=()=>this.seek((this.playback?.i??0)+1);L.live.onclick=()=>{this.playback=null;this.paint(true);};
    this.refresh();this.cleanup=mountWindow(this);
    const ride=session.metroHook?.train||session.rideBus||session.train;
    if(ride){this.choose(key(ride));L.picker.hidden=false;L.vehicle.value='';}
    this.tick();
  }
  selectTab(k){
    this.tab=k;const L=this.nodes;
    for(const [b,p] of [['tabTrend'],['tabData','detailPane'],['events','eventPane'],['tools','toolPane']]){
      L[b].setAttribute('aria-pressed',String(k===b));if(p)L[p].hidden=b!==k;
    }
    this.paint(true);
  }
  refresh(){
    const L=this.nodes,filter=L.filter.value.toLowerCase().replace(/\s/g,'');
    const near=closestList(this.session).filter(({v})=>!filter||[v.id,v.kind,v.typeKey,v.line?.name,caption(v)].join(' ').toLowerCase().replace(/\s/g,'').includes(filter));
    L.vehicle.replaceChildren(new Option(near.length?'选择车辆（'+near.length+'）':'无匹配',''),...near.map(({v,dist})=>new Option(caption(v)+' #'+v.id+' · '+Math.round(dist)+' m',key(v))));
  }
  aim(){
    const camera=this.followCam||this.session.camera;
    let found=null,best=Infinity;
    for(const {v,pos,dist} of closestList(this.session)){
      if(dist<2||dist>430||!camera)continue;
      const q=this.vec.set(pos.x,(pos.y||0)+.8,pos.z).project(camera);
      const score=q.x*q.x+q.y*q.y+dist*.00038;
      if(q.z>1||q.z< -1||Math.abs(q.x)>.85||Math.abs(q.y)>.85||score>=best)continue;
      found=v;best=score;
    }
    if(found)this.choose(key(found));else this.nodes.summary.textContent='画面中央没有可观察车辆';
  }
  choose(id){
    const a=closestList(this.session).find(({v})=>key(v)===id)?.v;
    if(!a){this.nodes.summary.textContent='该对象无法接入驾驶控制，请刷新车辆列表';return;}
    let w=this.slots.get(a);
    if(!w){
      if(this.slots.size>=4)this.drop(this.slots.keys().next().value);
      w=new DrivingWatch(a,1440,+this.nodes.hz.value);
      w.onEvent=r=>{
        const L=this.nodes;
        if(L?.auto.checked&&(!L.rule.value||r.events.includes(L.rule.value))&&!this.session.paused){
          this.pendingEvent={w,r};
          this.session.togglePause(true);
        }
      };
      if(!rail(a)){this.road.set(a,w);a._humanInspect=true;}
      this.slots.set(a,w);
    }
    this.activate(w);this.selectTab('tabTrend');
  }
  activate(w){
    this.camera(false);this.playback=null;this.watch=w;this.last=null;
    const a=w?.vehicle,L=this.nodes;
    this.session.traffic._driverWatch=a&&!rail(a)?w:null;
    L.trialResult.textContent='使用当前司机和载荷，平路独立试算，无前车、无油门、无停车线强制截停。';
    L.group.replaceChildren(...[...this.slots.keys()].map(a=>new Option(caption(a)+' #'+a.id,key(a))));
    if(a)L.group.value=key(a);
    L.picker.hidden=!!a;L.filter.value='';L.vehicle.value='';L.hz.value=String(w?.hz||8);
    L.pace.value=Math.round((a?._experiment?.pace??1)*100);L.factor.textContent=L.pace.value+'%';
    this.paint(true);
  }
  drop(a){
    if(!rail(a)){a._humanInspect=false;delete a._experiment;this.road.delete(a);}
    this.slots.delete(a);
  }
  camera(active){
    const host=this.session,a=this.watch?.vehicle;
    host._inspectCamera=null;this.followCam=null;
    if(active&&a&&!this.playback){
      const c=this.followCam=host.camera.clone();
      host._inspectCamera=()=>{
        const r=this.watch.latest;if(!r)return host.camera;
        const x=a.x??r.x,z=a.z??r.z,h=a.h??r.heading,y=a.y??r.y??0;
        const d=rail(a)?24:Math.max(10,(a.len||4)*1.45);
        c.aspect=host.camera.aspect;c.fov=58;c.updateProjectionMatrix();
        c.position.set(x-Math.sin(h)*d,y+Math.min(12,4+d*.28),z-Math.cos(h)*d);c.lookAt(x,y+1.3,z);return c;
      };
    }
    this.nodes.follow.setAttribute('aria-pressed',String(!!host._inspectCamera));
  }
  step(){
    const s=this.session;if(!s.paused||s._exited||s.ended||s._serviceChoice||this.playback)return;
    s.paused=false;
    try{
      for(const w of this.slots.values())w.next=-Infinity;
      s.update(1/60,true);
      if(s.phys&&s.metroOps&&!s.ended)s.metroOps.update(1/60,{clockOwner:false,timeOfDay:s.tod,focus:{x:s.phys.x,z:s.phys.z},wet:s.weather==='rain'});
    }finally{if(!s.ended)s.paused=true;}
    this.paint(true);
  }
  seek(i,hist,data){
    const history=hist||this.playback?.history||this.watch?.history();if(!history?.length)return;
    if(!this.session.paused)this.session.togglePause(true);
    this.camera(false);
    this.playback={history,i:Math.max(0,Math.min(history.length-1,i)),data:data||this.playback?.data};
    this.selectTab('tabTrend');
  }
  export(ext){
    const hist=this.playback?.history||this.watch?.history();if(!hist?.length)return;
    const t=this.session.traffic;
    const info=this.playback?.data||{schema:2,version:import.meta.env.VITE_GAME_VERSION,sampleRate:this.watch.hz,driverSeed:t.driverSeed,spawnSeed:t.spawnSeed,
      units:{time:'s',speed:'m/s',acceleration:'m/s²',jerk:'m/s³',distance:'m',heading:'rad',power:'kW'},history:hist};
    const name='临江公交-'+hist[0].vehicle+'-AI诊断.'+ext;
    download(ext==='json'?JSON.stringify(info):ext==='csv'?traceCSV(hist):report(hist)+'\n'+hist.filter(r=>r.events?.length).map(r=>r.time+' s  '+r.events.join(' / ')+'  '+label(r.reason)).join('\n'),
      (ext==='json'?'application/json':ext==='csv'?'text/csv':'text/plain')+';charset=utf-8',name);
  }
  tick(){
    if(!this.el)return;
    const b=this.playback;
    if(b?.playing){
      const target=b.start+(performance.now()-b.anchor)*.001;
      while(b.i<b.history.length-1&&b.history[b.i+1].time<=target)b.i++;
      if(b.i===b.history.length-1)b.playing=false;
    }
    if(this.pendingEvent){
      const {w,r}=this.pendingEvent;this.pendingEvent=null;
      if(this.slots.has(w.vehicle)){this.activate(w);this.selectTab('events');this.nodes.summary.textContent='断点 · '+r.events.join(' / ');}
    }
    this.paint();
    const folded=this.el.classList.contains('inspector-collapsed');
    this.timer=setTimeout(this.tick,document.hidden?600:MOBILE_BOOST&&folded&&!b?.playing?380:115);
  }
  paint(force=false){
    const L=this.nodes,W=this.watch,a=W?.vehicle,s=this.session,t=s.traffic,B=this.playback;
    const r=B?B.history[B.i]:W?.latest;
    const simTime=rail(a)?this.ops?.time:t.time;
    const stale=!B&&a&&((r&&simTime-r.time>.8)||(!rail(a)&&s.view?.mode==='under'));
    const status=B?(B.data?'文件 +'+displayed(r.time-B.history[0].time):'回看 '+displayed(r.time))+' s':!a?'待选车':stale?'采样中断':s.paused?'已暂停':r?'实时':'待采样';
    const state=s.paused?'继续':'暂停';
    if(L.run.textContent!==state)L.run.textContent=state;L.step.disabled=!s.paused||!!B;L.run.disabled=!!B;
    L.follow.disabled=L.hz.disabled=!a||!!B;L.pace.disabled=L.normal.disabled=!a||!!B||rail(a);
    const same=L.status.textContent===status;
    if(!same){L.status.textContent=status;L.status.dataset.active=String(status==='实时');}
    if(this.el.classList.contains('inspector-collapsed')||document.hidden||(!force&&same&&this.last===r&&this.tab!=='tools'))return;
    this.last=r;
    const size=B?.history.length??W?.size??0;
    L.count.textContent=size+' / 1440';L.csv.disabled=L.json.disabled=L.report.disabled=!size;
    L.seek.max=String(Math.max(0,size-1));L.seek.value=String(B?.i??size-1);L.seek.disabled=!size;
    L.trial.disabled=!a?.driver||!!B;
    L.play.disabled=size<2;L.play.textContent=B?.playing?'Ⅱ':'▷';
    L.prev.disabled=!size||(B?.i??size-1)<=0;L.next.disabled=!B||B.i>=size-1;L.live.disabled=!B;
    L.hazard.hidden=true;
    const view=B?{recent:n=>B.history.slice(Math.max(0,B.i-n+1),B.i+1)}:W;
    if(this.tab==='tabTrend'){
      const risk=this.scope.paint(t,r,a,this.el.clientWidth<580,view);
      const spatial=this.scope.spatial&&!this.scope.failed&&!r?.rail;
      L.spatial.disabled=!!r?.rail||!!this.scope.failed;
      L.spatial.textContent=spatial?'3D':'俯视';
      L.spatial.setAttribute('aria-pressed',String(spatial));
      if(risk){
        L.hazard.textContent=(risk.type==='crossing'?'横穿预测':risk.type==='proximity'?'短 TTC':'避险约束')+(risk.ttc!=null?' '+displayed(risk.ttc)+' s':risk.id!=null?' #'+risk.id:'');
        L.hazard.hidden=false;
      }
      if(!L.trend.hidden)this.scope.plot(view,r);
    }
    L.speed.textContent=displayed(r?r.speed*3.6:null);
    L.target.textContent=displayed(r?.desired==null?null:r.desired*3.6);
    L.posted.textContent=displayed(r?.posted==null?null:r.posted*3.6,0);
    L.location.textContent=r?r.rail?'下站 '+(r.station??'—'):'道路 '+(r.road??'—')+' / 路口 '+(r.node??'—'):'';
    const signal=r?.light,distance=r?.line?.distance;
    L.signal.hidden=!signal||!Number.isFinite(distance)||distance<0;
    if(!L.signal.hidden){L.signal.dataset.color=signal;L.signal.textContent=(r.line?.downstream?'前方路口 · ':'')+({red:'红灯',yellow:'黄灯',green:'绿灯'}[signal]||signal)+' '+displayed(distance,0)+' m'+(r.signalSeconds!=null?' · '+displayed(r.signalSeconds)+' s':'');}
    L.title.textContent=B?.data?'记录 #'+r.vehicle:a?caption(a)+' #'+a.id:'未选车';
    L.title.title=L.title.textContent;
    if(this.tab==='tools'){
      L.groupState.textContent=[...this.slots.values()].map(w=>'#'+w.vehicle.id+'  '+(w.latest?displayed(w.latest.speed*3.6)+' km/h · '+label(w.latest.reason):'等候采样')).join('　|　');
    }
    if(this.tab==='events'){
      const hist=B?.history||W?.history()||[];
      L.stats.textContent=report(hist);
      const log=[];
      for(let i=hist.length-1;i>=0&&log.length<100;--i){
        if(!hist[i].events?.length)continue;
        const b=document.createElement('button');b.textContent=displayed(hist[i].time)+' s · '+hist[i].events.join(' / ');
        b.onclick=()=>this.seek(i,hist);log.push(b);
      }
      L.log.replaceChildren(...(log.length?log:['暂无异常。勾选后，观察组内任一车辆触发所选事件即暂停。']));
    }
    if(!r){
      L.summary.textContent=stale?'地下视角，地面交通仿真暂停':!a?'按编号、线路或车型选车':s.paused?'已接入，点「继续」或「单步」开始采样':'等待车辆进入活跃仿真';
      $(this.el,'.inspector-metrics').replaceChildren();this.cells=null;return;
    }
    L.summary.textContent=(stale?'末帧 · ':B?'回看 · ':'')+(r.controller?.action?label(r.controller.action)+' · ':'')+label(r.reason)+(r.lateral?.phase==='meeting'?' · 会车微调':'')+(r.nextTurn?' · '+tlabel(r.nextTurn):'')+(r.perception?.ttc!=null?' · TTC '+displayed(r.perception.ttc)+' s':'')+(r.events?.length?' · '+r.events.join(' / '):'');
    if(stale)this.camera(false);
    if(r.stoppedBy==='bike-crossing' && r.conflict?.speed!=null && L.hazard.hidden){
      const a=r.conflict;
      L.hazard.textContent='让行骑手 #'+a.id+' · '+(a.speed<.05?'静止':displayed(a.speed*3.6)+' km/h');
      L.hazard.hidden=false;
    }
    if(r.blind?.[r.lights?.indicator]?.length&&L.hazard.hidden){
      L.hazard.textContent=(r.lights.indicator==='right'?'右':'左')+'侧盲区有目标';L.hazard.hidden=false;
    }
    if(this.tab==='tabData')this.details(r);
  }
  details(r){
    const list=$(this.el,'.inspector-metrics');
    const lead=r.perception, lat=r.lateral||{}, style=r.driver?.style||[];
    const rows=[
      ...(HABITS[r.driver?.habit]?.name && Object.hasOwn(HABITS,r.driver.habit) ? [['司机个性', HABITS[r.driver.habit].name]] : []),
      ['实速 / 道路上限',displayed(r.speed*3.6)+' / '+displayed(r.posted==null?null:r.posted*3.6)+' km/h'],
      ['期望速度 / 局部上限',displayed(r.desired==null?null:r.desired*3.6)+' / '+displayed(r.cap==null?null:r.cap*3.6)+' km/h'],
      ['控制指令 / 实际加速度',displayed(r.command,2)+' / '+displayed(r.acceleration,2)+' m/s²'],
      ['限制来源 / 纵向状态',label(r.capReason||r.controller?.capReason)+' / '+label(r.controller?.action)],
      ['加速度变化率（采样）',displayed(r.jerk,2)+' m/s³'],
      ['提前观察',r.controller?label(r.controller.followReason)+' / '+label(r.controller.stopReason):'—'],
      ['前车 / 间距 / 收敛 TTC',lead?('#'+(lead.id??'未知')+' / '+displayed(lead.gap)+' m / '+displayed(lead.ttc)+' s'):'无有效前车'],
      ['灯色 / 停止线',({red:'红',yellow:'黄',green:'绿'}[r.light]||'—')+' / '+displayed(r.line?.distance)+' m'],
      ['冲突对象 / 停车原因',(r.conflict?'#'+(r.conflict.id??'占用者'): '—')+' / '+label(r.stoppedBy||r.reason)],
      ['车道阶段 / 当前 → 目标',(state[lat.phase??lat.strategy]||lat.phase||lat.strategy||'当前车道')+' / '+displayed(lat.current,2)+' → '+displayed(lat.target,2)+(lat.units==='m'?' m':'')],
      ['邻道前／后预计净距',displayed(lat.predFront??lat.frontGap)+' / '+displayed(lat.predRear??lat.rearGap)+' m'],
      ['并线判断 / 预测后车制动',({ 'other-targets-slot':'同一空位有车先申请','front-closing':'预计前距不足','rear-closing':'预计后距不足',
        'confirm-clear':'需再确认空位','occupied-after-commit':'新车占道，退回','signal-preview':'先打灯再并',
        'insufficient-pass-run':'真实前距不够安全绕行','front-gap':'前间隙不足','rear-gap':'后间隙不足','rear-brake':'邻车不能舒适让车',
        clear:'间隙允许' }[lat.reason]||'—')+' / '+displayed(lat.rearBrake,2)+' m/s²'],
      ['执行与灯光',r.pedal?('油 '+displayed(r.pedal.throttle*100,0)+'% / 刹 '+displayed(r.pedal.brake*100,0)+'%'):(r.lights?((r.lights.brake?'制动灯亮':'制动灯灭')+' / '+({left:'左转灯',right:'右转灯'}[r.lights.indicator]||'未打转向灯')):'仅记录动力指令')],
      ['驾驶三轴 / 车型',style.every(v=>v!=null)&&style.length===3?style.join(' / ')+' / '+r.kind:r.kind],
      ['载客 / 门 / 等候',r.load==null?'—':(r.load+' 人 / '+displayed(r.doors==null?null:r.doors*100,0)+'% / '+displayed(r.waitElapsed)+' s')],
    ];
    const f=displayed,b=r.berth,rc=r.reservation,rail=r.rail,energy=r.energy;
    const gap=p=>p?'#'+p.id+' · '+f(p.gap)+' m / '+f(p.speed*3.6)+' km/h':'—';
    if(rail){
      rows.splice(5);
      rows.push(['模式 / 阶段 / 主约束',[rail.mode,rail.phase,rail.binding].filter(Boolean).join(' / ')],
        ['下一站 / 对标误差',r.station+' / '+f(rail.err,2)+' m'],['车门 / 锁闭',rail.doors+' / '+(rail.locked?'已锁闭':'未锁闭')],
        ['移动授权 MA / 原因',f(rail.ma)+' m · '+(rail.maReason??'—')],['紧急制动阈值',f(rail.vEBI)+' km/h'],
        ['ATP 介入',rail.eb?'紧急制动 '+rail.ebReason:rail.sbi?'常用制动':'无'],['牵引 / 电制 / 空制',[rail.traction,rail.electric,rail.air].map(n=>f(n)).join(' / ')+' kN'],
        ['乘客 / 目标距离',r.load+' 人 / '+f(rail.target)+' m'],['牵引 / 再生 / 辅助耗能',[rail.energy?.traction,rail.energy?.regen,rail.energy?.aux].map(n=>f(n)).join(' / ')+' kWh']);
    }else rows.push(
      ['侧区占用 · 左 / 右',r.blind?[r.blind.left,r.blind.right].map(a=>a?.length?a.join(', '):'空').join(' / '):'—'],
      ['当前道 / 目标道前车',gap(r.origin)+' → '+gap(r.adjacent)],
      ['控制约束记录 (m/s²)',r.limits?.map(x=>label(x.reason)+' '+f(x.a,2)).join(' → ')||'自由行驶'],
      ['驱动 / 制动需求（估算）',r.demand?f(100*r.demand.drive,0)+'% / '+f(100*r.demand.brake,0)+'%':'—'],
      ['执行值 / 物理限位',f(r.applied,2)+' m/s² · '+(r.clamped?'触发':'未触发')],
      ['制动斜率 · 常用 / 本步',f(r.controller?.desiredJerk,2)+' / '+f(r.controller?.effectiveJerk,2)+' m/s³ · '+label(r.controller?.overrideReason)],
      ['峰值来源 / 起速 / 速度变化',label(r.peakSource)+' · '+f(r.peakStartSpeed,3)+' / '+f(r.peakDeltaV,3)+' m/s'],
      ['本周期最低加速度',f(r.peakBrake,2)+' m/s²'],['打灯 / 转向角 / 铰接角',(r.lights?.indicator??'—')+' / '+f(r.steering==null?null:r.steering*57.296)+'° / '+f(r.art==null?null:r.art*57.296)+'°'],
      ['灯相剩余 / 起步反应',f(r.signalSeconds)+' s / '+f(r.controller?.reactionUntil==null?null:Math.max(0,r.controller.reactionUntil-r.time))+' s'],
      ['路口预约 / 阻挡者',!rc?'—':rc.allowed?'已获准':rc.waiting?'等待 '+f(rc.age)+' s · '+rc.blockedBy.join(', '):'未申请'],
      ['站点 / 泊位',b?(r.stopPoint?.name??r.station)+' / '+(b.hold?'排队':b.valid?'已对正':'靠站中'):'—'],
      ['纵向余量 / 横偏 / 侧速',b?f(b.d,2)+' m / '+f(b.offset,2)+' m / '+f(lat.v,2)+' m/s':'—'],
      ['出站间隔 / 最近优先延长',f(r.interval)+' s / '+f(r.priority?.seconds)+' s'],
      ['估算电量 / 功率',energy?f(energy.soc*100)+'% / '+f(energy.kw)+' kW'+(energy.trolley?energy.wired?' · 接线':' · 离线':''):'—'],
      ['天气 / 附着修正 / 注意力', (r.weather||'—')+' / '+f(r.adhesion,2)+' / '+f(r.attention,2)],
      ['时间 / 步长 / 巡航系数',f(r.time,2)+' s / '+f(r.tick*1000)+' ms / '+f(r.pace,2)]);
    if(!this.cells||this.cells.length!==rows.length){
      list.replaceChildren();
      this.cells=rows.map(([k])=>{const term=document.createElement('dt'),data=document.createElement('dd');term.textContent=k;list.append(term,data);return data;});
    }
    rows.forEach(([,v],i)=>{if(this.cells[i].textContent!==v)this.cells[i].textContent=v;});
  }
  close(restore=false){
    if(!this.el)return;
    clearTimeout(this.timer);this.cleanup();this.camera(false);this.scope?.dispose();
    for(const a of this.slots.keys())this.drop(a);
    if(this.ops)this.ops._inspectTrain=null;
    this.session.traffic._driverWatch=null;this.session.traffic._driverWatches=null;
    delete this.session._inspectRate;
    this.el.remove();
    if(restore&&this.trigger?.isConnected)this.trigger.focus({preventScroll:true});
    for(const k of ['watch','session','ops','el','scope','nodes','cells','last','trigger','cleanup','pendingEvent','playback','road','slots'])this[k]=null;
  }
}
