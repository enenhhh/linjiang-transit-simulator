import {createSceneTrace,sceneTraceLines} from './local_scene_trace.js';
import {localPhaseProbe} from './local_phase_probe.js';
// Optional, on-device only. No timer/listener until the player explicitly arms
// the sampler; no gl.readPixels, synchronous GPU queries, remote endpoints or
// busy loops. Counts delivered animation callbacks, not the display scan-out.
const KEY='bussim.local-frame-sample.v1';
const finite=Number.isFinite, round=x=>finite(x)?Math.round(x*100)/100:null;
export function reduceIntervals(ms){
  if(!ms.length)return null;
  const sorted=[...ms].sort((a,b)=>a-b),sum=ms.reduce((a,b)=>a+b,0),at=p=>sorted[Math.ceil(p*ms.length)-1];
  let run=0,longestRun=0,cum=0;const spikes=[];
  for(const dt of ms){cum+=dt;run=dt>100?run+1:0;longestRun=Math.max(run,longestRun);if(dt>100)spikes.push([round(cum/1000),round(dt)]);}
  spikes.sort((a,b)=>b[1]-a[1]);
  // Reciprocal of the mean interval in the slowest 1%, not 1000 / P99.
  const tail=sorted.slice(-Math.ceil(ms.length*.01));
  return{longestRunOver100:longestRun,worstFive:spikes.slice(0,5),intervals:ms.length,seconds:round(sum/1000),observedRafHz:round(1000*ms.length/sum),p50Ms:round(at(.50)),p95Ms:round(at(.95)),p99Ms:round(at(.99)),worstMs:round(at(1)),over100ms:ms.filter(x=>x>100).length,over50ms:ms.filter(x=>x>50).length,low1:round(1000*tail.length/tail.reduce((a,b)=>a+b,0))};
}
export function sampleText(a){
  if(!a)return '尚无本机采样。';
  const f=a.frame, h=a.start, s=a.end,st=a.phases?.stages||{};
  const phases=Object.entries({logic:'逻辑',traffic:'交通',railView:'地铁显示',railOps:'地铁运营',renderSubmit:'渲染提交'}).filter(([k])=>st[k]).map(([k,n])=>n+' '+st[k].p50+'/'+st[k].p95).join('；');
  const gpu=a.phases?.gpu,fmt=(x,y)=>x===y?(x??'—'):(x??'—')+' → '+(y??'—');
  const drawG=!gpu?'未启用':!gpu.supported?'浏览器不支持':Object.entries(gpu.timings).map(([k,v])=>k+' '+v.p50Ms+'/'+v.p95Ms+' ms (n='+v.n+')').join('；')||'未收到有效样本';
  return [(h.deviceCode||a.version)+' · '+a.finished, h.mode+(h.mode!==s.mode?' → '+s.mode:'')+' · '+h.quality+' · '+h.size+' → '+s.size,
    f.seconds+' 秒 · '+f.intervals+' 帧间隔 · rAF '+f.observedRafHz+' Hz'+
      (f.observedFps!=null?' · 实际出画 '+f.observedFps+' FPS（上限 '+fmt(h.limit||'不限',s.limit||'不限')+'）':''),
    ...(f.low1!=null?['1% low '+f.low1+' FPS · >50 ms '+f.over50ms+' 次']:[]),
    ...sceneTraceLines(a.incidents),
    ...(a.phases?.worst||[]).map(({at,ms,steps,x,z,phase:p})=>
      `${at}s · 单帧 JS ${ms} ms · ${x},${z} · ${steps??'—'} 步 · 交通 ${p.traffic??0} / 车模 ${p.trafficView??0} / 乘客显示 ${p.paxView??0} / 站牌 ${p.boards??0} / 街区 ${p.stream??0} / 轨道 ${p.railJobs??0} / 主画面 ${p.mainSubmit} / 后视镜 ${p.mirrorSubmit} / 其他离屏 ${p.offscreenSubmit} ms · 程序/贴图/几何净增 ${p.programs??'—'}/${p.textures??'—'}/${p.geometries??'—'}`),
    'P50 / P95 / P99：'+f.p50Ms+' / '+f.p95Ms+' / '+f.p99Ms+' ms',
    '最长 '+f.worstMs+' ms；>100ms '+f.over100ms+' 次（最长连续 '+(f.longestRunOver100??'—')+' 帧）',
    'DPR '+(h.deviceDpr??'—')+' / 实际渲染倍率 '+(h.renderDpr??'—')+'；WebGL抗锯齿 '+(h.aa==null?'未知':h.aa?'开':'关'),
    '档位 '+fmt(h.quality,s.quality)+'，阴影 '+fmt(h.shadow,s.shadow)+'，反射 '+fmt(h.reflections,s.reflections)+'，环境贴图 '+fmt(h.envTexture,s.envTexture)+'，后视镜 '+fmt(h.mirror?.join('×'),s.mirror?.join('×'))+'（更新间隔 '+fmt(h.mirrorInterval,s.mirrorInterval)+'s）',
    'GPU 分段 P50/P95（可选异步计时）：'+drawG+(gpu?.supported?'；未返回 '+gpu.pending+'、占用/队列满 '+gpu.dropped+'、时钟中断 '+gpu.disjoint+'、零值 '+gpu.zeros+'、错误 '+gpu.errors+'、暂停舍弃 '+(gpu.interrupted??0)+(gpu.partial?'；采样不完整':''):''),
    '各阶段P50/P95，ms（含子项，不相加）：'+(phases||'—'),
    '渲染提交（内置阴影不单计）：'+(Object.entries(a.phases?.renderPasses||{}).map(([k,v])=>k+' '+v).join('；')||'—'),
    ...(h.scene?['场景 '+(h.scene.route??'自由游览')+' / '+(h.scene.view??h.mode)+'，游戏时刻 '+(h.scene.hour??'—')+'，天气 '+(h.scene.weather??'—')+'；临江游戏内相机 x,z '+(h.scene.cameraXZ?.join(',')??'—'),
    '本地活动公交/汽车/非机动车/行人/列车：'+h.scene.models.map(v=>v??'—').join('/')+' → '+s.scene.models.map(v=>v??'—').join('/'),
    'Three 资源（几何/贴图/程序数，非MB）：'+h.scene.resources.map(v=>v??'—').join('/')+' → '+s.scene.resources.map(v=>v??'—').join('/')]:[]),
    '采样内模拟推进 '+(a.simSeconds??'—')+' 秒；累计物理步 '+(a.ticks??'—')+'；结束待补 '+(s.pending??'—')+' 秒',
    'JS 堆（若支持） '+(h.heap??'—')+' → '+(s.heap??'—')+' MiB','仅保存在本浏览器；rAF 不是屏幕扫描或 GPU 时间。'].join('\n');
}
export function createFrameSampler({activeHost,version,seconds=30,raf=requestAnimationFrame.bind(window),cancel=cancelAnimationFrame.bind(window),defer=setTimeout,clear=clearTimeout,doc=document,storage,now=()=>new Date().toISOString()}){
  let watch=false,trace=null,armed=false,includeGpu=false,latest=null,request=0,timeout=0,prev=NaN,host=null,probe=null,values=[],wall=0,start=null,simSum=0,tickSum=0,lastSim=null,lastTicks=null;
  try{latest=JSON.parse(storage?.getItem(KEY)??'null');if(latest&&(!latest.frame||!latest.start||!latest.end))latest=null;}catch{}
  const end=()=>{armed=false;if(request)cancel(request);if(timeout)clear(timeout);request=timeout=0;doc.removeEventListener('visibilitychange',interrupt);probe?.close();probe=null;trace=null;host=null;values=[];watch=false;};
  let lastFrame, callbackTime, callbackCount=0, callbackMs=0;
  const interrupt=()=>{
    prev=callbackTime=NaN;lastSim=lastTicks=null;lastFrame=host?._presentedFrames;
    probe?.pause();trace?.interrupt();
  };
  const read=g=>{const cv=g.renderer?.domElement,cl=g.simClock;
    // Context attributes & render target metadata only. No pixel/timer query.
    const aa=g.renderer?.getContext?.()?.getContextAttributes?.()?.antialias??null;
    const cam=g.camera?.position,mem=g.renderer?.info?.memory,tr=g.traffic,rail=g.metroOps??g.ops;
    const scene={route:g.line?.name??g.train?.lineId??null,view:g.rig?.mode??g.mode??null,
      hour:round(g.tod??rail?.hour),weather:g.weather??g.settings?.weather??null,
      cameraXZ:cam&&finite(cam.x)&&finite(cam.z)?[Math.round(cam.x),Math.round(cam.z)]:null,
      models:[tr?.buses?.length??null,tr?.cars?.length??null,tr?.bikes?.length??null,tr?.peds?.length??null,rail?.trains?.length??null],
      resources:[mem?.geometries??null,mem?.textures??null,g.renderer?.info?.programs?.length??null]};
    const env=g.world?.sky?.envRT,shadow=g.world?.sun?.shadow,tex=shadow?.map;
    return{scene,deviceCode:doc.getElementById?.('lj-stamp')?.textContent??null,shadow:g.renderer?.shadowMap?.enabled?(tex?tex.width+'×'+tex.height:'开（无活动贴图）'):'关',envTexture:env?env.width+'×'+env.height:'无活动贴图',deviceDpr:round(globalThis.devicePixelRatio),renderDpr:round(g.renderer?.getPixelRatio?.()),aa,mirror:g.mirrorRT?[g.mirrorRT.width,g.mirrorRT.height]:null,
      mirrorInterval:round(g._mirrorEvery),reflections:g.settings?.reflections??null,envSize:g.gfx?.envSize??null,envInterval:g.gfx?.envEvery??null,mode:g.mode??(g.train?'驾驶地铁':g.phys?'驾驶公交':'城市漫游'),quality:g.quality??g.settings?.quality??'—',size:cv?cv.width+'×'+cv.height:'—',
      limit:g.settings?.fpsLimit??0,pending:round(cl?.pendingSeconds),heap:round(globalThis.performance?.memory?.usedJSHeapSize/1048576)};};
  const step=t=>{
    request=0;if(!armed)return;
    const g=activeHost();if(!g||doc.hidden||g.paused||g.ended||g._serviceChoice||g._exited){interrupt();timeout=defer(()=>{timeout=0;request=raf(step);},250);return;}
    if(g!==host){probe?.close();probe=watch?null:localPhaseProbe(g,undefined,includeGpu);trace=createSceneTrace(g,watch);host=g;values=[];wall=0;simSum=tickSum=callbackCount=callbackMs=0;start=read(g);interrupt();}
    if (finite(callbackTime) && t > callbackTime) { ++callbackCount; callbackMs += t - callbackTime; }
    callbackTime = t;
    // A capped loop can intentionally skip rAF callbacks. Do not time those as
    // zero-cost game frames, and never bridge a pause or a host change.
    const tracked = finite(g._presentedFrames);
    if (tracked) {
      if (lastFrame===g._presentedFrames || !finite(g._presentedAt)) { request=raf(step); return; }
      lastFrame=g._presentedFrames; t=g._presentedAt;
    }
    const sim=g.simT??g.time??(g.train?g.ops?.time:null), ticks=g.simClock?.ticks;
    if(finite(prev)&&t>prev){
      const dt=t-prev;wall+=dt;values.push(dt);if(probe)probe.commit(trace,dt);else trace.record(dt);
      if(finite(sim)&&finite(lastSim))simSum+=sim-lastSim;if(finite(ticks)&&finite(lastTicks))tickSum+=ticks-lastTicks;
    }
    if(!finite(prev))probe?.resume();prev=t;lastSim=sim;lastTicks=ticks;
    if((watch?trace.done:wall>=seconds*1000)&&values.length){
      const frame=reduceIntervals(values);
      if (tracked) {
        frame.observedFps=frame.observedRafHz;
        frame.observedRafHz=callbackMs>0?round(1000*callbackCount/callbackMs):null;
      }
      latest={version,finished:now(),frame,phases:probe?.result(),incidents:trace.result(),start,end:read(g),simSeconds:finite(sim)?round(simSum):null,ticks:finite(ticks)?tickSum:null};
      try{storage?.setItem(KEY,JSON.stringify(latest));}catch{}end();
    }else request=raf(step);
  };
  return {get armed(){return armed;},get latest(){return latest;},get watching(){return armed&&watch;},arm(gpu=false,monitor=false){if(armed)return;watch=monitor===true;includeGpu=!watch&&gpu===true;armed=true;host=null;interrupt();doc.addEventListener('visibilitychange',interrupt);request=raf(step);},cancel:end};
}
