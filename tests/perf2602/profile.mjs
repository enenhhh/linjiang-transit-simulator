// Optional per-draw query pass is for attribution only. Query overhead and
// driver batching make those timings different from uninstrumented full frames.
import {launch,options,openGame,prepare,write,getStats,sha} from './fixture.mjs';
import {depthStudy} from './depth-study.mjs';
import {parseArgs} from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
const {values:o,positionals:[file,out]}=parseArgs({allowPositionals:true,options:{
  scenes:{type:'string',default:'bus-driving,roam,street,depot,ring,hsr,airport,mall,heping,dense,metro'},
  quality:{type:'string',default:'low'},hour:{type:'string',default:'8'},weather:{type:'string',default:'clear'},
  frames:{type:'string',default:'10'},warmup:{type:'string',default:'4'},queries:{type:'string',default:'2'},
  'skip-depth':{type:'boolean',default:false},cpu:{type:'boolean',default:false},dt:{type:'string',default:String(1/30)},keep:{type:'boolean',default:false}
}});
if(!file||!out||!(+o.frames>0))throw Error('node tests/perf2602/profile.mjs file.html NEW-DIR [--scenes ...] [--cpu]');
const dir=path.resolve(out);fs.mkdirSync(dir,{recursive:true});
const log=(...s)=>console.log(new Date().toISOString(),...s);
const config=options({...o,dt:+o.dt}),browser=await launch(),results=[];
const save=()=>write(dir+'/summary.json',{config,options:o,results});
async function install(page){
  await page.evaluate(()=>{
    const {g,r,w,V,tr,gl}=f2602,T=__bussim.THREE;
    const p=f2602.probe={enabled:false,detail:false,stat:{},rows:[],queries:[],gl,ext:gl.getExtension('EXT_disjoint_timer_query_webgl2')};
    const wrap=(name,obj,k)=>{
      const f=obj?.[k];if(typeof f!=='function')return;
      let depth=0;
      obj[k]=function(...args){
        if(!p.enabled||depth)return f.apply(this,args);
        const start=performance.now();depth++;
        try{return f.apply(this,args)}finally{depth--;p.stat[name]=(p.stat[name]||0)+(performance.now()-start);p.count[name]=(p.count[name]||0)+1}
      };
    };
    for(const [name,obj,fn] of [['physics',g,'update'],['traffic',tr,'update'],['trafficView',tr,'_render'],['passengers',g.passengers,'update'],
      ['railOps',g.metroOps,'update'],['railView',V,'update'],['railJobs',V,'_runJobs'],['worldFrame',w,'finishVisualFrame'],['worldUpdate',w,'update'],
      ['streamChunks',w,'_streamChunks'],['street',w.streetFronts,'update'],['env',w.sky,'updateEnv'],['depots',w.busDepots,'update'],
      ['busModels',tr,'_busFull'],['shells',tr,'_busShell'],['yardModel',w.busDepots,'_model'],['board',w,'updateArrivalBoards'],
      ['instancePass',w._instancePass,'select'],['matrices',g.scene,'updateMatrixWorld'],['sceneBefore',g.scene,'onBeforeRender'],
      ['submit',r,'render'],['mirror',g,'updateMirror'],['hud',g.hud,'update'],['audio',g.audio,'updateScene'],
      ['flowDrain',g.passengers?.flow,'_drain'],['flowPump',g.passengers?.flow,'pump']])wrap(name,obj,fn);
    const labels=new Map(),matNames=new Map();
    for(const [prefix,x] of [['',w],['building.',w.bmats],['metro.',V.mats]])for(const [key,y] of Object.entries(x||{}))if(y?.isMaterial)matNames.set(y,prefix+key);
    p.nameRoots=()=>{
      labels.clear();for(const [k,v] of Object.entries(w))if(v?.isObject3D)labels.set(v,'world/'+k);
      for(const o of w.lmMeshes||[])labels.set(o,'world/landmarks');
      for(const o of w.metroMeshes||[])labels.set(o,'world/metroPermanent');
      for(const o of w.skyTiles||[])labels.set(o,'world/skyline');
      for(const o of w.facadeDetails||[])labels.set(o.root,'world/facades');
      for(const o of w.busDepots?.groups?.values()||[])labels.set(o.g,'yard/buildings');
      for(const o of w.busDepots?.large||[])labels.set(o.group,'yard/vehicles');
      for(const k of ['cars','buses','bikes','peds'])for(const x of tr[k])if(x.mesh)labels.set(x.mesh,'traffic/'+k);
      for(const v of V.stations.values())labels.set(v.g,'rail/station');
      for(const v of V.segs.values())labels.set(v.g,'rail/segments');
      for(const v of V.views.values())labels.set(v.root,'rail/train');
      for(const k of ['far','bogM','bogT','wheels','paxS','paxSit','root'])labels.set(V[k],'rail/'+k);
      labels.set(w.sky.mesh,'world/skyDome');labels.set(g.mesh,'player/bus');labels.set(g.avatar,'player/avatar');
      labels.set(w.chunkRoot,'world/chunks');labels.set(w.globalGrp,'world/global');labels.set(w.root,'world/root');
    };
    const classify=o=>{
      let root=o,tag=[];
      for(let x=o;x&&x!==g.scene;x=x.parent){
        if(x.name)tag.push(x.name.slice(0,44));
        if(labels.has(x))return [labels.get(x),tag.reverse().join('/')];
        root=x;
      }
      return [root?.name||'other/'+root?.type,tag.reverse().join('/')];
    };
    const draw=r.renderBufferDirect;
    r.renderBufferDirect=function(cam,sc,geo,mat,obj,group){
      if(!p.detail)return draw.apply(this,arguments);
      const before=r.info.render.triangles,calls=r.info.render.calls,rt=r.getRenderTarget(),
        pass=cam.isOrthographicCamera?'shadow':cam===g.mirrorCam?'mirror':rt?'offscreen':'screen';
      const q=p.ext?gl.createQuery():null;
      if(q)gl.beginQuery(p.ext.TIME_ELAPSED_EXT,q);
      try{draw.apply(this,arguments)}finally{if(q)gl.endQuery(p.ext.TIME_ELAPSED_EXT)}
      const [kind,tag]=classify(obj),rec={pass,kind,tag,object:obj.id,geo:geo.id,m:mat.id,mat:matNames.get(mat)??mat.name,
        color:mat.color?.getHexString(),type:mat.type,side:mat.side,tex:!!mat.map,alpha:mat.alphaTest,offset:mat.polygonOffset,transparent:mat.transparent,depthWrite:mat.depthWrite,
        count:obj.isInstancedMesh?obj.count:1,index:!!geo.index,positions:geo.attributes.position?.count,tri:r.info.render.triangles-before,draws:r.info.render.calls-calls,
        custom:mat.onBeforeCompile!==T.Material.prototype.onBeforeCompile,cast:!!obj.castShadow,receive:!!obj.receiveShadow,gpu:null};
      p.rows.push(rec);if(q)p.queries.push({q,rec});
    };
    for(const op of ['bufferData','bufferSubData','texImage2D','texSubImage2D','linkProgram','compileShader','generateMipmap']){
      const f=gl[op];
      gl[op]=function(...args){
        if(p.enabled){
          p.uploads[op]=(p.uploads[op]||0)+1;
          if(op==='bufferData'||op==='bufferSubData'){
            const a=args[op==='bufferData'?1:2],l=args[op==='bufferData'?4:4];
            const bytes=typeof a==='number'?a:l?l*a.BYTES_PER_ELEMENT:a?.byteLength??0;
            p.uploads.bytes+=bytes;
          }
        }
        return f.apply(this,args);
      };
    }
    p.run=async({detail,capture})=>{
      const {frame,sync,check,state,trace}=f2602;
      p.nameRoots();p.uploads={bytes:0};p.rows=[];p.queries=[];p.stat={};p.count={};p.detail=detail;
      const now=()=>performance.now(),rs=()=>[r.info.memory.geometries,r.info.memory.textures,r.info.programs.length,Math.round((performance.memory?.usedJSHeapSize||0)/1048576)];
      const before=rs(),prior=w.stats.chunksBuilt;r.info.reset();p.enabled=true;
      const t=now();frame();const sub=now();sync();const end=now();
      p.enabled=p.detail=false;check();
      let disjoint=false;
      if(detail&&p.ext){
        for(let k=0;k<80&&p.queries.length;k++){
          await new Promise(ok=>setTimeout(ok,k>8?5:0));
          if(gl.getParameter(p.ext.GPU_DISJOINT_EXT)){disjoint=true;break}
          while(p.queries.length&&gl.getQueryParameter(p.queries[0].q,gl.QUERY_RESULT_AVAILABLE)){
            const {q,rec}=p.queries.shift(),ns=gl.getQueryParameter(q,gl.QUERY_RESULT);gl.deleteQuery(q);
            if(ns>0&&Number.isFinite(ns))rec.gpu=ns/1e6;
          }
        }
        if(disjoint)for(const rec of p.rows)rec.gpu=null;
        for(const {q} of p.queries)gl.deleteQuery(q);
      }
      const info={t,ms:end-t,submit:sub-t,wait:end-sub,phases:p.stat,counts:p.count,uploads:p.uploads,before,after:rs(),built:w.stats.chunksBuilt-prior,
        state:state(),trace:trace(),render:{...r.info.render},detail,disjoint,pending:p.queries.length,rows:p.rows};
      if(capture)info.png=r.domElement.toDataURL().split(',')[1];
      if(detail){
        let all=0,visible=0;g.scene.traverse(()=>all++);g.scene.traverseVisible(()=>visible++);
        info.counts.objects=all;info.counts.visible=visible;
      }
      return info;
    };
  });
}
async function inspect(scene){
  const dest=dir+'/'+scene;fs.mkdirSync(dest);
  const a=await openGame(browser,file,config),{page,ctx}=a;
  const report={meta:a.meta,config,errors:a.errors,warnings:a.warnings,warming:[],samples:[],details:[]},flush=()=>write(dest+'/report.json',report);
  try{
    log('opened',scene,a.meta.browser);report.start=await prepare(page,scene,config);flush();await install(page);
    log('start',scene,report.start.point,report.start.spawn?.name,report.start.gfx.quality);
    const client=await ctx.newCDPSession(page);
    if(o.cpu){await client.send('Profiler.enable');await client.send('Profiler.setSamplingInterval',{interval:800});await client.send('Profiler.start')}
    const measure=async(detail,capture=false)=>{
      const rec=await page.evaluate(args=>f2602.probe.run(args),{detail,capture});
      rec.actor=sha(JSON.stringify(rec.trace));delete rec.trace;
      if(rec.png){
        const bytes=Buffer.from(rec.png,'base64');fs.writeFileSync(dest+'/canvas.png',bytes);rec.pngSha=sha(bytes);delete rec.png;
      }
      return rec;
    };
    for(let i=-Number(o.warmup);i<Number(o.frames);i++){
      const rec=await measure(false,i===Number(o.frames)-1);
      (i<0?report.warming:report.samples).push(rec);flush();
      if(i<0||i===+o.frames-1||i%5===0)log(scene,i,'round',Math.round(rec.ms),'submit',Math.round(rec.submit),'calls',rec.render.calls,'tri',rec.render.triangles);
    }
    if(o.cpu){const {profile}=await client.send('Profiler.stop');fs.writeFileSync(dest+'/cpu.cpuprofile.gz',gzipSync(JSON.stringify(profile)));await client.send('Profiler.disable')}
    report.longTasks=await page.evaluate(()=>longTasks);
    await page.screenshot({path:dest+'/hud.png'});
    for(let i=0;i<+o.queries;i++){
      const f=await measure(true);
      const map={};for(const row of f.rows){
        const key=row.pass+' '+row.kind+' '+(row.mat||row.type),v=map[key]??={ms:0,calls:0,tri:0,valid:0};
        if(row.gpu!=null){v.ms+=row.gpu;v.valid++}v.tri+=row.tri;v.calls+=row.draws;
      }
      f.groups=Object.fromEntries(Object.entries(map).sort((a,b)=>b[1].ms-a[1].ms));
      report.details.push(f);flush();log(scene,'query',i,'sum',Object.values(map).reduce((a,b)=>a+b.ms,0).toFixed(1),'top',Object.keys(f.groups).slice(0,4));
    }
    report.final=await page.evaluate(()=>({world:f2602.w.stats,rail:f2602.V.stats,flow:{...__bussim.flowSnapshot,vehicles:undefined,lines:undefined}}));
    if(a.errors.length)throw Error('Game error '+JSON.stringify(a.errors));
    const stats=fn=>getStats(report.samples.map(fn));
    const summary={scene,ms:stats(x=>x.ms),submit:stats(x=>x.submit),wait:stats(x=>x.wait),traffic:stats(x=>x.phases.traffic||0),calls:stats(x=>x.render.calls),tri:stats(x=>x.render.triangles),
      top:report.details.map(f=>Object.entries(f.groups).slice(0,10)),sha256:a.meta.sha256,classes:report.start.source};
    results.push(summary);log('done',scene,summary.ms);save();
    if(!o['skip-depth']&&['bus-driving','street','depot','dense','heping','metro','roam'].includes(scene)){
      const d=await depthStudy(page,v=>write(dest+'/depth-study.json',v));
      log('depth-only-screen',scene,Object.fromEntries(d.detail.methods.map(k=>[k,getStats(d.trials.filter(x=>x.which===k).map(x=>x.ms)).p50])),
        'pixel differences',d.warmup.map(x=>x.different));
    }
  }finally{flush();await ctx.close();save()}
}
try{
  for(const scene of o.scenes.split(',')){
    try{await inspect(scene)}catch(e){log('ERROR',scene,e);results.push({scene,error:String(e)});save();process.exitCode=1;if(!o.keep)break}
  }
}finally{await browser.close()}
