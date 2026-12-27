// Optional, explicitly selected by a player. Passive normal mode creates no
// GL timer or rAF. Never call finish()/readPixels() or obtain an unavailable
// query. Out-of-window or disjoint records are discarded, not counted as 0.
export function sampleGpuDraws(renderer) {
  const gl=renderer?.getContext?.(),ext=gl?.getExtension?.('EXT_disjoint_timer_query_webgl2');
  const empty=()=>({supported:false,note:'当前浏览器未开放 WebGL2 异步计时器'});
  if(!ext||!gl.createQuery||!gl.getQueryParameter)return{begin(){},finish(){},poll(){},pause(){},resume(){},close(){},result:empty};
  let active=null,tick=0,paused=false,interrupted=0,lost=false,dropped=0,disjoint=0,zeros=0,errors=0;
  const queue=[],by=new Map(),del=q=>{try{gl.deleteQuery(q);}catch{}};
  const endOwned=q=>{if(gl.getQuery(ext.TIME_ELAPSED_EXT,gl.CURRENT_QUERY)!==q)return false;gl.endQuery(ext.TIME_ELAPSED_EXT);return true;};
  const poll=()=>{
    if(paused)return;++tick;if(lost||!queue.length)return;
    try{
      if(gl.isContextLost()){lost=true;return;}
      if(gl.getParameter(ext.GPU_DISJOINT_EXT)){++disjoint;while(queue.length)del(queue.shift().q);return;}
      while(queue.length&&gl.getQueryParameter(queue[0].q,gl.QUERY_RESULT_AVAILABLE)){
        const s=queue.shift();let ns;try{ns=gl.getQueryParameter(s.q,gl.QUERY_RESULT);}finally{del(s.q);}
        if(!(ns>0&&Number.isFinite(ns))){++zeros;continue;}let a=by.get(s.tag);if(!a)by.set(s.tag,a=[]);a.push(ns/1e6);
      }
    }catch{++errors;lost=true;}
  };
  return {poll,begin(tag){
    if(paused||lost||active||tick%4!==1)return;
    if(queue.length>=8){dropped++;return;}
    let q;try{
      if(gl.isContextLost()){lost=true;return;}
      // Do not interfere with another profiler or nested shadow/PMREM rendering.
      if(gl.getQuery(ext.TIME_ELAPSED_EXT,gl.CURRENT_QUERY)){++dropped;return;}
      q=gl.createQuery();if(!q){++dropped;return;}gl.beginQuery(ext.TIME_ELAPSED_EXT,q);if(gl.getQuery(ext.TIME_ELAPSED_EXT,gl.CURRENT_QUERY)!==q){++errors;del(q);return;}
      return active={q,tag};
    }catch{++errors;if(q)del(q);lost=true;}
  },finish(token){if(!token||token!==active)return;active=null;
    try{if(!endOwned(token.q)){++dropped;del(token.q);return;}queue.push(token);}catch{++errors;del(token.q);lost=true;}
  },pause(){paused=true;while(queue.length){del(queue.shift().q);++interrupted;}if(active){try{endOwned(active.q);}catch{}del(active.q);active=null;++interrupted;}},resume(){paused=false;},result(){const timings={};for(const[k,arr]of by){const a=[...arr].sort((x,y)=>x-y),get=p=>+a[Math.ceil(a.length*p)-1].toFixed(2);timings[k]={n:a.length,p50Ms:get(.5),p95Ms:get(.95)};}
    return{supported:true,partial:lost,sampledEvery:4,pending:queue.length,dropped,disjoint,zeros,errors,interrupted,timings};},
  close(){if(active){try{endOwned(active.q);}catch{}del(active.q);active=null;}while(queue.length)del(queue.shift().q);}
  };
}
