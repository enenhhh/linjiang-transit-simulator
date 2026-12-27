// Mobile retained WebGL context comparison. Do not confuse this inspection
// fixture with a FPS test: diagnostic queries and explicit preset switches.
import {chromium} from 'playwright';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import {mkdirSync,writeFileSync} from 'node:fs';import assert from 'node:assert/strict';
const [html,dir,orders='low,high',n='8']=process.argv.slice(2),size={width:844,height:390};assert(html&&dir&&+n>=3);
const viaTouch=process.argv.includes('--touch-settings');mkdirSync(dir,{recursive:true});const result={method:'Real WebGL context; mobile 844×390 CSS, DPR=2, fixed 1/30s production frames, no FPS claim',results:[],errors:[]};
const save=()=>writeFileSync(dir+'/quality-switch.json',JSON.stringify(result,null,2));
const br=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try{for(const initial of orders.split(',')){
 assert(['low','high'].includes(initial));const ctx=await br.newContext({viewport:size,deviceScaleFactor:2,isMobile:true,hasTouch:true,offline:true}),p=await ctx.newPage();p.setDefaultTimeout(210000);
 await p.addInitScript(q=>{let n=7331;Math.random=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296);localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:q,resolution:1,viewScale:1,shadows:true,shadowQuality:'auto',reflections:'auto',clouds:true,dynamicResolution:false,trafficDensity:1,passengerRate:1,weather:'clear',timeOfDay:12,timeMode:'fixed',volMaster:0,voiceAnnounce:false}));},initial);
 p.on('pageerror',e=>result.errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))result.errors.push('Remote request');});
 await p.goto(pathToFileURL(resolve(html)).href+'?debug');await p.waitForFunction(()=>__bussim?.city);
 await p.evaluate(async()=>{const b=__bussim;b.garage.stop();b.ui.closeMenu();await b.start({lineId:0,busType:'e12',rev:false,difficulty:'normal'});b.game.renderer.setAnimationLoop(null);b.game.clock.getDelta=()=>1/30;});
 for(const [i,q]of[initial,initial==='low'?'high':'low',initial].entries()){
  let hint=null;if(viaTouch){
    const lifetime=await p.evaluate(()=>{window._gameAtFirst??=__bussim.game;__bussim.ui.showSettings();return performance.timeOrigin;});
    const pick=p.locator('.set-seg[aria-label="画质档位"] button[data-v="'+q+'"]');
    if(i)await pick.tap();assert.equal(await pick.getAttribute('aria-pressed'),'true');
    hint=await p.locator('[data-perf-quality-hint]').innerText();
    if(initial==='high'&&q==='low')assert.match(hint,/仍开着/);
    if(initial==='low'&&q==='high')assert.match(hint,/若需|要启用/);
    if(initial==='high'&&q==='low')await p.screenshot({path:dir+'/low-after-high-hint.png'});
    await p.locator('.set-head .primary').tap();
    assert(await p.evaluate(t=>performance.timeOrigin===t && __bussim.game===window._gameAtFirst,lifetime),'Changing quality must not reload or discard this journey.');
  }
  const v=await p.evaluate(({q,i,n,viaTouch})=>{const B=__bussim,g=B.game,r=g.renderer,gl=r.getContext(),initialContext=window._initialGl??=gl;
    if(i&&!viaTouch){B.settings.quality=q;B.ui.cb.onSettingsChanged('quality',q,B.settings);}
    const draws=new Map(),orig=r.render;
    r.render=function(...args){const t=r.getRenderTarget();const k=t?(t===g.mirrorRT?'mirror ':'offscreen ')+t.width+'x'+t.height:'main';draws.set(k,1+(draws.get(k)??0));return orig.apply(this,args);};
    try{for(let i=0;i<n;i++)g.frame();}finally{r.render=orig;}
    const gfx=g.gfx,shadow=g.world?.sun?.shadow,env=g.world?.sky?.envRT;
    return {q,phase:i,sameLiveGLContext:gl===initialContext,glAntialias:gl.getContextAttributes().antialias,mainSamples:gl.getParameter(gl.SAMPLES),
      screen:[window.innerWidth,window.innerHeight,window.devicePixelRatio],main:[gl.drawingBufferWidth,gl.drawingBufferHeight,r.getPixelRatio()],
      mirror:[g.mirrorRT.width,g.mirrorRT.height],configuredMirrorS:g._mirrorEvery,renderTargets:Object.fromEntries(draws),
      shadows:r.shadowMap.enabled,shadowSize:[shadow?.mapSize?.x,shadow?.mapSize?.y],reflection:[gfx.envSize,gfx.envEvery,env?.width,env?.height],
      viewScale:gfx.viewScale,px:gfx.px,quality:g.quality,dynamic:g.settings.dynamicResolution,renderLODs:[gfx.vehView,gfx.busLod,gfx.paxDetail,gfx.trees],simTime:g.simT,ticks:g.simClock.ticks};
  },{q,i,n:+n,viaTouch});v.hint=hint;assert.equal(v.q,v.quality);assert.equal(v.dynamic,false);assert(v.sameLiveGLContext);assert.equal(v.renderTargets.main,+n);
  result.results.push({initial,...v});save();console.log(JSON.stringify({initial,...v}));
 }
 await ctx.close();
}assert.equal(result.errors.length,0);}finally{await br.close();save();}
