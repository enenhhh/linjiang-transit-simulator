// PERF_BASELINE=/path/to/pre-coldfix CHROMIUM_PATH=/path/to/chrome node tests/cold-sign-pair.browser.mjs [NEW.json]
// Compare actual bus pool/display code, initial raster caches and all sign pixels with the frozen integrated pre-coldfix tree.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve,relative} from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const out=process.argv[2];
if(out)assert(!existsSync(out),'use a fresh output file');
const root=fileURLToPath(new URL('../',import.meta.url));
const opts={absWorkingDir:root,bundle:true,write:false,platform:'browser'};
const css=await build({...opts,entryPoints:['src/fonts/fonts.css'],loader:{'.woff2':'dataurl'}});
const versions={A:(process.env.PERF_BASELINE?relative(root,resolve(process.env.PERF_BASELINE,'src')):'../../audio-r1-0105/bus-candidate/src'),B:'src'};
const sources={};
const executablePath=process.env.CHROMIUM_PATH || [chromium.executablePath(),
  'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(p=>existsSync(p));
const browser=await chromium.launch({headless:true,executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({offline:true,locale:'zh-CN'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^(https?|wss?):/.test(r.url()))errors.push(r.resourceType());});
  for(const [id,path] of Object.entries(versions)){
    const pack=await build({...opts,globalName:'Bus'+id,format:'iife',stdin:{resolveDir:root,contents:`
      export * as V from './${path}/vehicles.js';
      export {Traffic} from './${path}/traffic.js';
      export {prepareBusDisplayFonts} from './${path}/bus_display_fonts.js';
      export {Scene} from 'three';`}});
    await page.addScriptTag({content:pack.outputFiles[0].text});
    for(const name of ['vehicles','traffic','city_electric_6m','bus_lcd','bus_display_fonts']){
      const file=path+'/'+name+'.js';
      sources[file]=createHash('sha256').update(readFileSync(new URL('../'+file,import.meta.url))).digest('hex');
    }
  }
  const result=await page.evaluate(async css=>{
    const ensure=(ok,label)=>{if(!ok)throw Error(label);};
    const stops=['西城地铁东站公交枢纽','新华路浣花东路口','临江大学东校区公交总站'].map(name=>({name}));
    const geo={stopAt:stops.map((_,stopId)=>({stopId}))};
    const line={name:'高峰快线2',color:'#d500f9'};
    const counts={A:{measures:0,writes:0,reads:0},B:{measures:0,writes:0,reads:0}};
    const wrap=(k,field)=>{
      const p=CanvasRenderingContext2D.prototype,original=p[k];
      p[k]=function(...a){if(active)counts[active][field]++;return original.apply(this,a);};
      return ()=>{p[k]=original;};
    };
    let active,states=0,canvases=0,pixels=0;
    const reset=[wrap('measureText','measures'),wrap('putImageData','writes'),wrap('getImageData','reads')];
    const sessions=[BusA,BusB].map(({Traffic,V,Scene,prepareBusDisplayFonts},i)=>{
      const t=Object.assign(Object.create(Traffic.prototype),{V,scene:new Scene(),city:{stops},stats:{},meshPool:new Map(),time:1});
      return {id:i?'B':'A',V,t,prepareBusDisplayFonts};
    });
    const both=fn=>{for(const s of sessions){active=s.id;fn(s);active=null;}};
    function create(typeKey,extra={}){
      both(s=>{
        const b=s.b={typeKey,line,geo,wrapId:'plain',rev:false,fleetId:12345,...extra};
        b.mesh=s.t._busFull(b);s.u=b.mesh.userData;
      });
    }
    const signs=({b})=>{
      const maps=new Set();
      b.mesh.traverse(o=>{const t=o.material?.map,c=t?.image;
        if(c && (c.height===64 && (c.width===512 || c.width===256) || c.height===192 && c.width===512))maps.add(t);
      });
      return [...maps];
    };
    function check(tag){
      const [a,b]=sessions.map(signs);
      ensure(a.length===b.length && a.length>=3,tag+' texture count');
      if(sessions[0].b.typeKey==='b18')ensure(a.length>=5,'both articulated sections');
      for(let i=0;i<a.length;i++){
        const l=a[i],r=b[i],x=l.image,y=r.image;
        ensure(x.width===y.width && x.height===y.height && l.offset.equals(r.offset) && l.repeat.equals(r.repeat),tag+' UV');
        const rgba=c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data;
        const u=rgba(x),v=rgba(y);
        for(let j=0;j<u.length;j++)if(u[j]!==v[j])throw Error(`${tag} map ${i} byte ${j}: ${u[j]} vs ${v[j]}`);
        pixels+=x.width*x.height;canvases++;
      }
      const meta=({u})=>JSON.stringify([u.cabinLed._scrollSpan,u.cabinLed._scrollX,u.cabinLed._cfg,u.lcd?.state]);
      ensure(meta(sessions[0])===meta(sessions[1]),tag+' program');states++;
    }
    const info={line:line.name,color:line.color,mode:'run',dest:stops[2].name,next:stops[1].name,cur:'',
      routeStops:stops.map(s=>s.name),routeIndex:1,bell:false,tod:8,date:'2027-01-01',weather:'clear',load:.5};
    const drop=()=>both(({b,V})=>V.disposeObject3D(b.mesh));
    // Hold the readiness promise while the vehicle switches pages. After font
    // loading, the callback must redraw the live state, not the placeholder.
    const fonts=document.fonts,load=fonts.load.bind(fonts);let release;
    const gate=new Promise(done=>{release=done;});
    fonts.load=(...args)=>gate.then(()=>load(...args));
    create('e12');both(({u})=>{u.updateCabin(info,.1);u.setRearStatus('right',true);u.updateDisplays(.22);});
    check('fallback');const initial=sessions.map(s=>s.u.cabinLed.tex.version);
    const style=document.createElement('style');style.textContent=css;document.head.append(style);
    delete fonts.load;release();await Promise.all(sessions.map(s=>s.prepareBusDisplayFonts()));await fonts.ready;
    ensure(sessions.every((s,i)=>s.u.cabinLed.tex.version>initial[i]),'missing font redraw');
    check('loaded');drop();
    // An instrument face can initiate a separate load after the sign fonts.
    // Let it finish between vehicles, outside the creation and timing probes.
    const fresh=[];
    for(const type of ['e12','b12','b10','b18','city_electric_6m']){
      await fonts.ready;
      const before=structuredClone(counts);
      create(type,type==='b10'?{inService:false}:type==='b18'?{inService:false,opsPhase:'yard-out',opsTrip:{departure:31337}}:{});
      fresh.push([type,...['A','B'].map(k=>[counts[k].measures-before[k].measures,counts[k].writes-before[k].writes])]);
      check(type+' assigned');
      const loop={...line,name:'环城大站快线123路',loop:true,loopClockwise:true,stopsBack:[2,1,0]};
      for(const rev of [false,true]){
        both(s=>{const {b,t}=s,old=b.mesh;t._releaseBusMesh(b);
          Object.assign(b,{line:loop,rev,inService:true});b.mesh=t._busFull(b,false);
          ensure(b.mesh===old,'pool miss');s.u=b.mesh.userData;s.u.setRearStatus(null,false);});
        check(type+' loop '+rev);
      }
      const route={lineName:'临江大学高峰大站快线102路',origin:stops[0].name,destination:stops[2].name};
      both(({u})=>u.setDisplay(route));
      for(const [mode,bell,side,brake,dt] of [['run',false,null,false,.15],['run',false,null,false,1.32],
        ['run',false,'left',true,4.1],['arrive',true,'right',true,.17],['dwell',false,null,true,.12],
        ['doors',false,null,false,.3],['terminal',false,null,true,.21],['off',false,null,false,.2]]){
        both(({u})=>{u.setRearStatus(side,brake);u.updateDisplays(dt);u.updateCabin({...info,mode,bell},dt,true);});
        check(type+' '+mode);
      }
      both(({u})=>{u.setDisplay({off:true});u.setRearStatus('right');u.updateDisplays(.2);});check(type+' off');
      both(({u})=>{u.setDisplay(route);u.updateDisplays(.35);u.setRoadDetail(1);});check(type+' resume');drop();
    }
    await fonts.ready;
    create('e12');
    await fonts.ready;
    both(({u})=>{u.updateCabin(info,.1);u.updateDisplays(.16);});
    const startCounts=structuredClone(counts);
    for(let n=0;n<5;n++)both(({u})=>u.updateDisplays(.16));
    const repeated=['A','B'].map(id=>[counts[id].measures-startCounts[id].measures,counts[id].writes-startCounts[id].writes]);
    const sameService={lineName:'快速社区测试',origin:stops[0].name,destination:stops[2].name};
    const reps={A:[],B:[]};
    for(let k=0;k<6;k++){
      for(const ses of (k%2?[...sessions].reverse():sessions)){
        const {id,u}=ses;active=id;
        const before={...counts[id]},start=performance.now();
        for(let j=0;j<20;j++){
          u.setDisplay({lineName:'调度临时',origin:'临时',destination:'校验'});
          u.setDisplay(sameService);
        }
        reps[id].push({ms:performance.now()-start,reads:counts[id].reads-before.reads,writes:counts[id].writes-before.writes});active=null;
      }
      check('same-service '+k);
    }
    console.log('COLD_REPEATS',JSON.stringify(reps));

    check('repeated marquee');drop();
    ensure(repeated[1][0]===repeated[0][0] && repeated[1][1]===repeated[0][1] && repeated[1][1]>0,'warm marquee '+JSON.stringify(repeated));
    reset.forEach(fn=>fn());
    // Separate warm, uninstrumented timings. Do not include pixel readbacks.
    const rounds=[];
    for(let i=0;i<6;i++){
      const row={first:i%2?'B':'A'};
      for(const {id,t,V} of i%2?[...sessions].reverse():sessions){
        const b={typeKey:'e12',line,geo,wrapId:'plain',rev:false,fleetId:12345};
        const a=performance.now(),m=t._busFull(b),b1=performance.now();
        m.userData.updateCabin(info,.033,true);const b2=performance.now();
        row[id]=[b1-a,b2-b1];V.disposeObject3D(m);
      }
      rounds.push(row);
    }
    return {reps,states,canvases,pixels,counts,fresh,repeated,rounds};
  },css.outputFiles[0].text);
  assert.deepEqual(errors,[]);assert(result.counts.B.reads<result.counts.A.reads);assert(result.reps.B.every((r,i)=>r.reads<result.reps.A[i].reads && r.writes===result.reps.A[i].writes));
  for(const [type,a,b] of result.fresh)assert(b[1]===a[1],type+' same initial exterior writes (placeholder retained)');
  const report={method:'Chrome Canvas2D integrated pre-coldfix A vs selected B. Exact RGBA + UV + program state. Fresh counts [type,A,B] [measures,writes]. Warm e12 ms [new full model incl. route assignment, first cabin]. No city or FPS.',
    browser:browser.version(),sources,...result};
  if(out)writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(result));
}finally{await browser.close();}
