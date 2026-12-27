// Explicitly armed only, with reversible method wrappers and no GPU waits.
// Times are JS/inclusive wall durations (NOT hardware GPU durations). Render
// submit may wait for the driver. Nested stages must never be summed together.
import {sampleGpuDraws} from './local_gpu_probe.js';
export function localPhaseProbe(g,now=()=>performance.now(),includeGpu=false){
  const gpu=includeGpu?sampleGpuDraws(g.renderer):null;
  const undo=[],bins=Object.create(null),sum=Object.create(null),records=Object.create(null);
  let currentPorts=new Map(),allPorts=new Map(),paused=false;
  const wrap=(obj,key,label,ports=false)=>{
    if(!obj||typeof obj[key]!=='function')return;
    const original=obj[key],own=Object.prototype.hasOwnProperty.call(obj,key);let depth=0;
    const f=function(...args){
      if(paused)return original.apply(this,args);
      const rt=ports?obj.getRenderTarget?.():null,tag=ports?(!rt?'主画布':rt===g.mirrorRT?'后视镜 '+rt.width+'×'+rt.height:'离屏 '+rt.width+'×'+rt.height):null;
      const query=ports?gpu?.begin(tag):null,t=now(),outer=depth++===0;
      try{return original.apply(this,args);}finally{
        --depth;if(outer)bins[label]=(bins[label]||0)+(now()-t);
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
  const reset=()=>{for(const k in bins)bins[k]=0;currentPorts.clear();};
  return {reset,pause(){if(!paused)gpu?.pause();paused=true;reset();},resume(){paused=false;gpu?.resume();reset();},close(){gpu?.close();for(const end of undo.reverse())end();undo.length=0;},
    commit(trace,dt){trace?.record(dt,bins);gpu?.poll();for(const k in bins){records[k].push(bins[k]);sum[k]=(sum[k]||0)+bins[k];}for(const[k,n]of currentPorts)allPorts.set(k,(allPorts.get(k)||0)+n);reset();},
    result(){const aggregate={};for(const k of Object.keys(records)){const a=records[k];if(!a.length)continue;
      const s=[...a].sort((x,y)=>x-y),rd=x=>Math.round(x*100)/100;aggregate[k]={p50:rd(s[Math.ceil(.5*s.length)-1]),p95:rd(s[Math.ceil(.95*s.length)-1]),mean:rd(sum[k]/a.length),n:a.length};}
      return{stages:aggregate,gpu:gpu?.result()??null,renderPasses:Object.fromEntries(allPorts)};}};
}
