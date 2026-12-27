// Real offline lifecycle benchmark: enter/exit passenger cities repeatedly in one
// Chromium renderer, count GL geometry/texture/programs and retained JS heap.
// Explicit GC only at disposal checkpoints; no FPS claim about these sessions.
import {chromium} from 'playwright'; import {mkdirSync,writeFileSync} from 'node:fs';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
const [html,out,reps='3']=process.argv.slice(2);assert(html&&out&&+reps>=2);mkdirSync(out,{recursive:true});
const br=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--enable-precise-memory-info']});
const results=[],errors=[];try{
 const ctx=await br.newContext({offline:true,isMobile:true,hasTouch:true,deviceScaleFactor:2,viewport:{width:844,height:390}}),p=await ctx.newPage();p.setDefaultTimeout(200000);
 p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('External '+r.url());});
 const cdp=await ctx.newCDPSession(p);await p.addInitScript(()=>{let n=0x1445ae2; Math.random=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296);localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'low',viewScale:.75,resolution:1,dynamicResolution:false,shadows:false,shadowQuality:'off',reflections:'static',timeMode:'fixed',timeOfDay:12.1,weather:'clear',trafficDensity:1,passengerRate:1,volMaster:0,voiceAnnounce:false}));});
 await p.goto(pathToFileURL(resolve(html)).href+'?debug');await p.waitForFunction(()=>!!window.__bussim?.city);
 const snapshot=async k=>{
   await cdp.send('HeapProfiler.collectGarbage');const heap=await cdp.send('Runtime.getHeapUsage'),dom=await cdp.send('Memory.getDOMCounters');
   const state=await p.evaluate(()=>{const a=__bussim,r=a.renderer,g=a.game||a.explore||a.metro;return{active:!!g,geometry:r.info.memory.geometries,textures:r.info.memory.textures,programs:r.info.programs.length,canvases:document.querySelectorAll('canvas').length,lost:r.getContext().isContextLost(),sim:g?.simT??g?.time??null};});
   assert(!state.lost);const row={at:new Date().toISOString(),k,heap,dom,state};results.push(row);writeFileSync(out+'/cycles.json',JSON.stringify({results,errors},null,2));console.log(k,(heap.usedSize/1048576).toFixed(1)+'MiB',dom.nodes,state);
 };
 await p.evaluate(()=>__bussim.garage.stop());await snapshot('menu-cold');
 for(let i=1;i<=+reps;i++)for(const mode of ['bus','metro-platform']){
   const a=Date.now();
   await p.evaluate(async mode=>{const B=__bussim;B.garage.stop();B.ui.closeMenu();if(mode==='bus')await B.start({lineId:0,busType:'e12',rev:false,difficulty:'normal'});else{
     await B.startExplore();const x=B.city.metro.stations.find(s=>s.name==='西江');if(!x||!B.explore.enterMetroStation(x.id,0)||!B.explore.debugMetroCam({stationId:x.id,lineId:10,where:'platform'}))throw Error('No 10号线西江');
     const g=B.explore;
     if(!g.metroView.views.size){
       // Exercise a real running train, not a synthetic disposable placeholder.
       // A fixed timetable may have no train within the platform LOD zone.
       const F=t=>{const q=t.path.pointAt(t.d);return Math.hypot(q.x-x.x,q.z-x.z);};
       const t=g.metroOps.trains.filter(t=>t.lineId===10).sort((a,b)=>F(a)-F(b))[0];
       if(!t)throw Error('No actual line 10 train');
       const q=t.path.pointAt(t.d-60);g.metroView.prime(new B.THREE.Vector3(q.x,q.y+2,q.z));
       if(!g.debugMetroCam({stationId:x.id,lineId:10,where:'cabin',trainId:t.id}))throw Error('Could not observe actual train');
     }

   }},mode);
   await p.waitForFunction(()=>{const B=__bussim,g=B.game||B.explore;return !!g&&(g.simT??g.time??0)>.2&&!g.paused;});
   console.log('ready_ms',mode,Date.now()-a);
   await snapshot(i+'-'+mode+'-open');
   const expected=await p.evaluate(()=>{const B=__bussim,h=B.game||B.explore,v=h?.metroView;
     const coverage=new Set();
     for(const view of [...(v?.views?.values()??[]),...(v?.pool??[])]){
       for(const c of view.cabParts) c.grp.traverse(m=>{if(m.geometry)coverage.add(m.geometry);if(m.material)coverage.add(m.material);});
     }
     const a=window.__releaseTally={expected:coverage.size,disposed:0,duplicate:0};
     for(const r of coverage){let n=0;r.addEventListener('dispose',()=>{if(++n===1)a.disposed++;else a.duplicate++;});}return a.expected;
   });
   await p.evaluate(()=>{__bussim.quitToMenu(true);__bussim.garage.stop();});await p.waitForFunction(()=>!__bussim.game&&!__bussim.explore&&!!document.querySelector('.mm-quick'));await snapshot(i+'-'+mode+'-closed');
   if(mode==='metro-platform')assert.ok(expected>0,'No train-specific test coverage');
   const released=await p.evaluate(()=>window.__releaseTally);assert.equal(released.expected,expected);const row=results.at(-1);row.cabResources=released;
   writeFileSync(out+'/cycles.json',JSON.stringify({results,errors},null,2));console.log('Cab local geometry/material disposal',released);
   if(process.argv.includes('--require-release')){assert.equal(released.disposed,expected);assert.equal(released.duplicate,0);}
 }
 assert.equal(errors.length,0);
}finally{await br.close();}
