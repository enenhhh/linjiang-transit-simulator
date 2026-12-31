// Explicitly armed only. Counts presented game callbacks, not display scan-out. The
// long watch uses no method wrappers, GPU queries, scans, DOM reads or timers
// on the gameplay path. It only reads existing counters once per ~second,
// plus a snapshot for an unusually long gap. All positions are in-game.
const finite=Number.isFinite, round=x=>finite(x)?Math.round(x*100)/100:null;
const limit=200, recovery=100, watchLimit=300000, tail=10000;
const stages=['traffic','railOps','railView','trafficView','passengers','paxView','boards','stream','railJobs','renderSubmit','mainSubmit','mirrorSubmit','offscreenSubmit'];

function point(g) {
  const w=g.world,tr=g.traffic,v=g.metroView??g.view,gl=g.renderer?.info,cp=g.camera?.position??g.phys??g.player;
  const flow=g.passengers?.flow??g.metroOps?.flow;
  const route=g.line?.name??g.state?.bus?.line?.name??g.train?.lineId??null;
  return {
    x:round(cp?.x),z:round(cp?.z),y:round(cp?.y),route,mode:g.mode??(g.phys?'公交驾驶':g.train?'地铁驾驶':null),
    view:g.rig?.mode??g.camMode??g.state?.view??null,quality:g.quality,weather:g.weather??g.settings?.weather,
    hour:round(g.tod),pending:round(g.simClock?.pendingSeconds),rail:v?.mode,
    chunks:w?.chunks?.size,built:w?.stats?.chunksBuilt,building:w?._cjob?.k??null,
    stationCount:v?.stations?.size,railJob:v?._job?.key??null,
    depot:w?.busDepots?.active?.name,parked:w?.busDepots?.stats?.instanced,
    traffic:[tr?.cars?.length,tr?.buses?.length,tr?.bikes?.length,tr?.peds?.length],
    planner:flow?.pending?.size,plannerDelay:round(flow?.target-flow?.now),
    geometries:gl?.memory?.geometries,textures:gl?.memory?.textures,programs:gl?.programs?.length
  };
}

export function createSceneTrace(g,watch=false) {
  let elapsed=0,start=0,frames=0,largest=0,count=0,severe=0,recovered=0,unfinished=0;
  let active=null,trigger=null,good=0,peakPending=0,streak=0,peakStreak=0;
  const rows=[],worst=[],maxima=watch?null:new Float64Array(stages.length);
  function flush(){
    if(!frames)return;
    const row={at:round(elapsed/1000),seconds:round((elapsed-start)/1000),fps:round(frames*1000/(elapsed-start)),frames,worstMs:round(largest),...point(g)};
    if(maxima){
      row.peakMs=Object.fromEntries(stages.map((k,i)=>[k,round(maxima[i])]));
      maxima.fill(0);
    }
    rows.push(row);
    // Keep context on both sides of the trigger even at very low frame rates.
    if(watch&&trigger==null&&rows.length>12)rows.shift();
    if(rows.length>42)rows.shift();
    start=elapsed;frames=largest=0;
  }
  function finish(reason) {
    if(!active)return;
    active.end=round(elapsed/1000);active.reason=reason;
    active.seconds=round((elapsed-active.since)/1000);delete active.since;
    if(reason==='recovered')recovered++;else unfinished++;
    worst.push(active);worst.sort((a,b)=>b.worstMs-a.worstMs||b.seconds-a.seconds);
    if(worst.length>4)worst.length=4;
    active=null;
  }
  return {
    interrupt(){
      flush();finish('interrupted');streak=good=0;
    },
    record(dt,bins){
      if(!(dt>0&&finite(dt)))return;
      const prev=elapsed;elapsed+=dt;frames++;largest=Math.max(largest,dt);
      peakPending=Math.max(peakPending,g.simClock?.pendingSeconds||0);
      if(bins&&maxima)for(let i=0;i<stages.length;i++)maxima[i]=Math.max(maxima[i],bins[stages[i]]||0);
      if(dt>=limit){
        severe++;streak++;peakStreak=Math.max(peakStreak,streak);
        if(!active){active={at:round(prev/1000),since:prev,worstMs:0,bad:0};count++}
        active.bad++;
        if(dt>active.worstMs){active.worstMs=round(dt);active.peak=point(g);active.peakAt=round(elapsed/1000)}
        if(watch&&trigger==null&&(streak>=2||dt>=500))trigger=elapsed;
      }else streak=0;
      if(active){
        good=dt<=recovery?good+1:0;
        if(good>=3)finish('recovered');
      }
      if(elapsed-start>=1000)flush();
    },
    get done(){return watch&&(elapsed>=watchLimit||(trigger!=null&&elapsed-trigger>=tail))},
    result(){
      flush();finish('end');
      return {watch,trigger:trigger==null?null:round(trigger/1000),seconds:round(elapsed/1000),
        thresholdMs:limit,recoveryMs:recovery,recoveryFrames:3,count,severe,peakStreak,peakPending:round(peakPending),
        recovered,unfinished,worst,windows:rows};
    }
  };
}

const label={low:'流畅',medium:'均衡',high:'高',ultra:'极致'};
const loc=p=>[p.route,p.mode,p.view,label[p.quality]??p.quality,p.x!=null?'游戏坐标 '+Math.round(p.x)+','+Math.round(p.z):'',p.depot].filter(x=>x!=null&&x!=='').join(' / ');
export function sceneTraceLines(s){
  if(!s?.windows?.length||!s?.worst)return [];
  const lines=[
    s.watch?(s.trigger!=null?'卡顿捕捉 · 第 '+s.trigger+' 秒触发':'卡顿捕捉 · 本次未触发'):'30 秒采样 · 卡顿记录',
    '≥0.2 秒的帧间隔 '+s.severe+' 次，最长连续 '+s.peakStreak+' 次。共 '+s.count+' 段，'+s.recovered+' 段已观察到恢复。',
    '连续 3 帧间隔均不超过 0.1 秒算恢复。暂停会截断记录。'
  ];
  for(const a of s.worst.slice(0,3)){
    const p=a.peak;
    lines.push('第 '+a.at+' 秒起 · '+loc(p)+' · 最长间隔 '+round(a.worstMs/1000)+' 秒 · '+
      (a.reason==='recovered'?a.seconds+' 秒后恢复':a.reason==='interrupted'?'采样中断':'采样结束时还在观察'));
  }
  // A long single interval is one observation. Never invent intermediate FPS
  // for time in which the browser delivered no callback.
  const focus=s.trigger??s.worst[0]?.peakAt??s.windows.reduce((a,b)=>a.fps<b.fps?a:b).at;
  const at=s.windows.findIndex(x=>x.at>=focus);
  const i=at<0?s.windows.length-1:at,from=Math.max(0,i-3),to=Math.min(s.windows.length,i+5);
  lines.push('附近实收帧率（每段约 1 秒，时间为段尾）');
  for(let j=from;j<to;j++){
    const a=s.windows[j],b=s.windows[j-1];
    const diff=(k,name)=>b&&finite(a[k])&&finite(b[k])&&a[k]!==b[k]?' '+name+(a[k]>b[k]?'+':'')+(a[k]-b[k]):'';
    lines.push(a.at+'s · '+a.fps+' 帧/秒'+
      (a.pending>0?' · 待补 '+a.pending+'s':'')+(a.building!=null?' 建街区':'')+(a.railJob?' 建车站/轨道':'')+
      diff('built','街区')+diff('programs','着色程序')+diff('textures','贴图')+
      (a.planner>0?' 待规划 '+a.planner:''));
  }
  const p=s.windows[i];
  if(p.peakMs){
    const m=p.peakMs;
    lines.push('相邻时段各阶段峰值（ms，含子项） · 交通 '+m.traffic+' / 车模 '+m.trafficView+' / 客流 '+m.passengers+
      ' / 街区 '+m.stream+' / 轨道加载 '+m.railJobs+' / 绘制提交 '+m.renderSubmit+
      (m.mainSubmit!=null?'（主画面 '+m.mainSubmit+' / 后视镜 '+m.mirrorSubmit+' / 其他离屏 '+m.offscreenSubmit+'） / 乘客显示 '+m.paxView+' / 站牌 '+m.boards:''));
  }
  return lines;
}
