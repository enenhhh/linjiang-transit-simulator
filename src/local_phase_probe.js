// Explicitly armed only, with reversible method wrappers and no GPU waits.
// Times are JS/inclusive wall durations (NOT hardware GPU durations). Render
// submit may wait for the driver. Nested stages must never be summed together.
import {sampleGpuDraws} from './local_gpu_probe.js';
export function localPhaseProbe(g,now=()=>performance.now(),includeGpu=false){
  const gpu=includeGpu?sampleGpuDraws(g.renderer):null;
  const undo=[],bins=Object.create(null),sum=Object.create(null),records=Object.create(null);
  const worst = [];
  let elapsed = 0, currentPorts=new Map(),allPorts=new Map(),paused=false;
  const rd = x => Math.round(x*100)/100;
  // Rank individual JS frames, not maxima taken from different frames in one second.
  function recordFrame(dt) {
    elapsed += dt || 0;
    const ms = bins.frame ?? bins.renderSubmit ?? 0;
    if (ms < 40 || (worst.length === 5 && ms <= worst[4].ms)) return;
    const p = g.camera?.position;
    const row = {at:rd(elapsed/1000), ms:rd(ms), steps:g.simClock?.lastSteps,
      x:Math.round(p?.x), z:Math.round(p?.z), phase:{}};
    for (const k in bins) row.phase[k] = rd(bins[k]);
    worst.push(row); worst.sort((a,b)=>b.ms-a.ms);
    if (worst.length > 5) worst.pop();
  }
  const wrap=(obj,key,label,ports=false)=>{
    if(!obj||typeof obj[key]!=='function')return;
    const original=obj[key],own=Object.prototype.hasOwnProperty.call(obj,key);let depth=0;
    const f=function(...args){
      if(paused)return original.apply(this,args);
      const rt=ports?obj.getRenderTarget?.():null,tag=ports?(!rt?'主画布':rt===g.mirrorRT?'后视镜 '+rt.width+'×'+rt.height:'离屏 '+rt.width+'×'+rt.height):null;
      const query=ports?gpu?.begin(tag):null,t=now(),outer=depth++===0;
      const info = label === 'frame' && outer ? g.renderer?.info : null;
      const programs=info?.programs?.length, textures=info?.memory?.textures, geometries=info?.memory?.geometries;
      try{return original.apply(this,args);}finally{
        --depth;
        if (outer) {
          const ms = now()-t;
          bins[label] += ms;
          if (ports) bins[!rt?'mainSubmit':rt===g.mirrorRT?'mirrorSubmit':'offscreenSubmit'] += ms;
          if (info) {
            if (programs != null) bins.programs = info.programs.length - programs;
            if (textures != null) bins.textures = info.memory.textures - textures;
            if (geometries != null) bins.geometries = info.memory.geometries - geometries;
          }
        }
        if(ports){gpu?.finish(query);
          currentPorts.set(tag,(currentPorts.get(tag)||0)+1);}
      }
    };
    try{obj[key]=f;if(obj[key]!==f)return;}catch{return;}
    records[label]=[];bins[label]=0;
    undo.push(()=>{if(obj[key]===f){if(own)obj[key]=original;else delete obj[key];}});
  };
  wrap(g,'update','logic');wrap(g.traffic,'update','traffic');wrap(g.metroView??(g.train?g.view:null),'update','railView');
  wrap(g.metroOps??(g.train?g.ops:null),'update','railOps');wrap(g.renderer,'render','renderSubmit',true);
  wrap(g.passengers,'update','passengers');wrap(g.traffic,'_render','trafficView');
  wrap(g.world,'_streamChunks','stream');wrap(g.metroView??g.view,'_runJobs','railJobs');
  wrap(g,'frame','frame');
  wrap(g.passengers,'_renderPaxVisual','paxView');
  wrap(g.world,'_flushArrivalBoards','boards');
  for (const key of ['mainSubmit','mirrorSubmit','offscreenSubmit']) { records[key]=[]; bins[key]=0; }
  const reset=()=>{for(const k in bins)bins[k]=0;currentPorts.clear();};
  return {reset,pause(){if(!paused)gpu?.pause();paused=true;reset();},resume(){paused=false;gpu?.resume();reset();},close(){gpu?.close();for(const end of undo.reverse())end();undo.length=0;},
    commit(trace,dt){
      recordFrame(dt);trace?.record(dt,bins);gpu?.poll();
      for(const k in records){records[k].push(bins[k]);sum[k]=(sum[k]||0)+bins[k];}
      for(const[k,n]of currentPorts)allPorts.set(k,(allPorts.get(k)||0)+n);reset();
    },
    result(){const aggregate={};for(const k of Object.keys(records)){const a=records[k];if(!a.length)continue;
      const s=[...a].sort((x,y)=>x-y);aggregate[k]={p50:rd(s[Math.ceil(.5*s.length)-1]),p95:rd(s[Math.ceil(.95*s.length)-1]),p99:rd(s[Math.ceil(.99*s.length)-1]),mean:rd(sum[k]/a.length),n:a.length};}
      return{stages:aggregate,worst,gpu:gpu?.result()??null,renderPasses:Object.fromEntries(allPorts)};}};
}
