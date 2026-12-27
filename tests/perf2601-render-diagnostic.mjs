// Diagnostic only; temporary ablations cost attribution, NOT proposed rendering changes.
// Real local offline HTML, same baseline scene construction as perf-benchmark.
// CHROMIUM_PATH=/tmp/chromium node tests/perf2601-render-diagnostic.mjs INPUT.html OUTDIR low
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const [html, outdir, quality='low', scene='bus', mode='ablation', hourArg='12.116666666666667', weather='clear', sampleArg='5'] = process.argv.slice(2);
const sampleCount=Number(sampleArg);
fs.mkdirSync(outdir, {recursive:true});
const settings={quality,rev:11,resolution:1,viewScale:.75,shadows:false,shadowQuality:'off',clouds:true,reflections:'static',maxBuses:36,trafficDensity:1,passengerRate:1,timeOfDay:Number(hourArg),timeMode:'fixed',weather,volMaster:0,voiceAnnounce:false,showFps:true};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,deviceScaleFactor:2,offline:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
await page.addInitScript(settings=>{localStorage.setItem('bussim.settings.v1',JSON.stringify(settings));window.seed=()=>{let n=0x1445ae2;Math.random=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296)};seed()},settings);
try {
  console.log('opening',html,quality,scene);
  await page.goto(pathToFileURL(path.resolve(html)).href+'?debug',{timeout:240000});
  await page.waitForFunction(()=>!!window.__bussim?.city,null,{timeout:240000});
  const meta=await page.evaluate(async scene=>{
    const B=__bussim;B.garage.stop();B.ui.closeMenu();seed();
    if(scene==='roam'||scene==='metro')await B.startExplore();else await B.start({lineId:0,busType:'e12',rev:false,difficulty:'normal'});
    const g=B.game||B.explore,r=g.renderer,gl=r.getContext(),pos=g.player||g.phys;
    r.setAnimationLoop(null);g.clock.getDelta=()=>1/30;
    g.world.prime(new B.THREE.Vector3(pos.x,pos.y||0,pos.z),g.gfx.near,true);
    if(scene==='roam'){g.xcam.yaw+=1.95;g.xcam.pitch=.12}
    if(scene==='metro'){
      const station=B.city.metro.stations.find(s=>s.name==='西江');
      if(!station||!g.enterMetroStation(station.id,0)||!g.debugMetroCam({stationId:station.id,lineId:10,where:'platform'}))throw Error('10号线西江站台不可用');
      g.hud.bannerBar.hide();
    }
    window.diag={g,r,gl,THREE:B.THREE};
    r.info.autoReset=false;
    const ext=gl.getExtension('WEBGL_debug_renderer_info');
    return {quality:g.quality,gfx:g.gfx,size:[gl.drawingBufferWidth,gl.drawingBufferHeight],renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),timer:!!gl.getExtension('EXT_disjoint_timer_query_webgl2'),allLights:[]};
  },scene);
  console.log('initialized',meta);
  for(let i=0;i<6;i++){const t=await page.evaluate(()=>{const {g,r,gl}=diag;const a=performance.now();g.frame();gl.readPixels(10,10,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));return {dt:performance.now()-a,calls:r.info.render.calls}});console.log('warmup',i,t)}
  const stats=await page.evaluate(()=>{
    const {g,r,gl,THREE}=diag;
    const objKey=obj=>{const world=g.world;for(let x=obj;x&&x!==g.scene;x=x.parent){if(x===world.chunkRoot)return 'world:chunks';if(x===world.sky.mesh)return 'world:sky';if(x===world.globalGrp)return 'world:global';if(x===world.groundMesh)return 'world:ground';if(x===g.mesh)return 'playerBus';if(x===g.metroView?.root){
        const v=g.metroView;
        for(const k of ['far','bogM','bogT','wheels','paxS','paxSit']) if(obj===v[k])return 'metro:'+k;
        for(let m=obj;m&&m!==v.root;m=m.parent){for(const rec of v.stations.values())if(rec.g===m)return 'metro:station:'+rec.S.name;for(const rec of v.segs.values())if(rec.g===m)return 'metro:track';if(m.name)return 'metro:'+m.name;}
        return 'metro:other';
      }if(x.parent===world.root)return 'world:'+(x.name||x.type)+'#'+x.id;if(x.parent===g.scene)return x.name||x.type+'#'+x.id;}return 'other'};
    let groups={},mats={},rows=[];
    const draw=r.renderBufferDirect;r.renderBufferDirect=function(cam,sc,geo,mat,obj,group){const key=objKey(obj),rec=groups[key]??={calls:0,tri:0};const m=mats[mat.id]??={id:mat.id,type:mat.type,roughness:mat.roughness,metalness:mat.metalness,transparent:mat.transparent,side:mat.side,map:!!mat.map,draws:0,tri:0,color:mat.color?.getHexString(),env:!!mat.envMap,guard:mat.onBeforeCompile!==THREE.Material.prototype.onBeforeCompile};const old=r.info.render.triangles,oldCalls=r.info.render.calls;draw.apply(this,arguments);const calls=r.info.render.calls-oldCalls,tri=r.info.render.triangles-old;rec.calls+=calls;rec.tri+=tri;m.draws+=calls;m.tri+=tri;rows.push({key,geo:geo.id,mat:mat.id,obj:obj.id,calls,tri,name:obj.name,attrs:Object.keys(geo.attributes),count:obj.count,workers:obj.isInstancedMesh?obj.count:1});};
    let uploads={bytes:0,count:0,types:{}};
    const uploaders=['bufferData','bufferSubData','texImage2D','texSubImage2D'];const oldFns={};
    for(const k of uploaders){oldFns[k]=gl[k];gl[k]=function(...a){const arg=k==='bufferData'?a[1]:a[2];const bytes=typeof arg==='number'?arg:arg?.byteLength||0;uploads.bytes+=bytes;uploads.count++;uploads.types[k]=(uploads.types[k]||0)+1;return oldFns[k].apply(this,a)}}
    const now=()=>performance.now(),pixel=new Uint8Array(4);
    const a=now();r.info.reset();r.render(g.scene,g.camera);const b=now();gl.readPixels(10,10,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);const c=now();
    r.renderBufferDirect=draw;for(const k of uploaders)gl[k]=oldFns[k];
    let objects=0,visibleObjects=0,lights=[];g.scene.traverse(o=>{objects++;if(o.isLight)lights.push({kind:o.type,id:o.id,name:o.name,visible:o.visible,intensity:o.intensity,color:o.color.getHexString()})});g.scene.traverseVisible(()=>visibleObjects++);
    const worldItems=g.world.root.children.map(x=>({key:objKey(x),id:x.id,name:x.name,type:x.type,visible:x.visible}));
    const top=g.scene.children.map(x=>({key:objKey(x),id:x.id,name:x.name,type:x.type,visible:x.visible}));
    const info={groups,mats,rows,uploads,objects,visibleObjects,lights,worldItems,top,submit:b-a,sync:c-a,programs:r.info.programs.length,memory:r.info.memory,render:r.info.render};
    // Freeze at same actual state; compare only diagnostic rendering.
    diag.measure=(kind,n=7)=>{
      const prev=[],env=g.scene.environment;
      const hide=o=>{if(o&&o.visible){prev.push(o);o.visible=false}};
      if(kind==='no-sky')hide(g.world.sky.mesh);
      if(kind==='no-chunks')hide(g.world.chunkRoot);
      if(kind==='no-global')hide(g.world.globalGrp);
      if(kind==='no-player')hide(g.mesh);
      if(kind==='no-metro')hide(g.metroView?.root);
      if(kind==='no-environment')g.scene.environment=null;
      if(kind==='hide-zero-local')g.scene.traverse(o=>{if(o.isLight&&o.intensity===0&&(o.isPointLight||o.isSpotLight))hide(o)});
      if(kind==='hide-zero-all')g.scene.traverse(o=>{if(o.isLight&&o.intensity===0)hide(o)});
      const defaultSort=(a,b)=>a.groupOrder-b.groupOrder||a.renderOrder-b.renderOrder||a.material.id-b.material.id||a.z-b.z||a.id-b.id;
      const self=o=>objKey(o)==='playerBus';
      if(kind==='depth-order')r.setOpaqueSort((a,b)=>a.groupOrder-b.groupOrder||a.renderOrder-b.renderOrder||a.z-b.z||a.material.id-b.material.id||a.id-b.id);
      if(kind==='player-first')r.setOpaqueSort((a,b)=>a.groupOrder-b.groupOrder||a.renderOrder-b.renderOrder||Number(self(b.object))-Number(self(a.object))||defaultSort(a,b));
      if(kind==='no-world')for(const o of g.world.root.children){if(!o.isLight)hide(o)}
      // Diagnostic-only depth prepass with original main color ordering,
      // after the actual renderer collected objects and cleared depth.
      const oldDirect=r.renderBufferDirect,depthMats=new Map();
      let ran=false,selectedCount=0,depthTriangles=0;
      if(kind==='player-depth')r.renderBufferDirect=function(cam,sc,geo,mat,obj,group){
        if(!ran&&cam===g.camera&&sc===g.scene){
          ran=true;
          const view=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse));
          const center=new THREE.Vector3();
          g.mesh?.traverseVisible(mesh=>{
            const m=mesh.material;
            if(!mesh.isMesh||mesh.isInstancedMesh||Array.isArray(m)||!m||!m.visible||m.transparent||!m.depthWrite||!m.depthTest||m.depthFunc!==THREE.LessEqualDepth||
                m.alphaTest||m.alphaHash||m.displacementMap||m.wireframe||m.polygonOffset||m.clippingPlanes?.length||m.transmission||
                mesh.isSkinnedMesh||mesh.isBatchedMesh||mesh.onBeforeRender!==THREE.Object3D.prototype.onBeforeRender||!mesh.layers.test(cam.layers)||!view.intersectsObject(mesh))return;
            if(!(m.isMeshStandardMaterial||m.isMeshBasicMaterial||m.isMeshLambertMaterial))return;
            if(!mesh.geometry.boundingSphere)mesh.geometry.computeBoundingSphere();
            const sphere=mesh.geometry.boundingSphere;
            center.copy(sphere.center).applyMatrix4(mesh.matrixWorld).applyMatrix4(cam.matrixWorldInverse);
            const rad=sphere.radius*mesh.matrixWorld.getMaxScaleOnAxis();
            if(-center.z-rad>6||rad/Math.max(.1,-center.z)<.15)return;
            let dm=depthMats.get(m.side);
            if(!dm){dm=new THREE.MeshDepthMaterial({side:m.side,colorWrite:false,depthWrite:true,depthTest:true});depthMats.set(m.side,dm)}
            mesh.modelViewMatrix.multiplyMatrices(cam.matrixWorldInverse,mesh.matrixWorld);mesh.normalMatrix.getNormalMatrix(mesh.modelViewMatrix);
            const t=r.info.render.triangles;oldDirect.call(this,cam,sc,mesh.geometry,dm,mesh,null);depthTriangles+=r.info.render.triangles-t;selectedCount++;
          });
        }
        return oldDirect.apply(this,arguments);
      };
      const result=[],timer=gl.getExtension('EXT_disjoint_timer_query_webgl2');
      const matrixUpdate=g.scene.updateMatrixWorld,beforeHook=g.scene.onBeforeRender;
      const cullHooks=[],pose0=g.camera.position.clone(),rot0=g.camera.quaternion.clone();
      const forward=new THREE.Vector3(0,0,-1).applyQuaternion(rot0),yaw=new THREE.Quaternion(),up=new THREE.Vector3(0,1,0);
      let matrixMs=0,beforeRenderMs=0,cullHookMs=0;
      g.scene.updateMatrixWorld=function(...a){const t=now();try{return matrixUpdate.apply(this,a)}finally{matrixMs+=now()-t}};
      g.scene.onBeforeRender=function(...a){const t=now();try{return beforeHook.apply(this,a)}finally{beforeRenderMs+=now()-t}};
      if(kind==='sweep')g.scene.traverse(o=>{
        // Static visible-index hooks only. Leave normal object callbacks
        // and eligibility for dynamic instancing untouched.
        if(!o.isMesh||!o.geometry?.index||o.geometry.index.usage!==THREE.DynamicDrawUsage||
          o.onBeforeRender===THREE.Object3D.prototype.onBeforeRender)return;
        const old=o.onBeforeRender;cullHooks.push([o,old]);
        o.onBeforeRender=function(...a){const t=now();try{return old.apply(this,a)}finally{cullHookMs+=now()-t}};
      });
      try{for(let i=-2;i<n;i++){
        r.info.reset();ran=false;selectedCount=0;depthTriangles=0;matrixMs=0;beforeRenderMs=0;cullHookMs=0;
        if(kind==='sweep'){
          const s=Math.max(0,i),a=.16*Math.sin(s*.23);
          g.camera.position.copy(pose0).addScaledVector(forward,Math.min(8,s*.35));
          g.camera.quaternion.copy(rot0).multiply(yaw.setFromAxisAngle(up,a));g.camera.updateMatrixWorld();
        }
        const query=timer?gl.createQuery():null;
        if(query)gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
        const a=now();r.render(g.scene,g.camera);const b=now();
        if(query)gl.endQuery(timer.TIME_ELAPSED_EXT);
        gl.readPixels(10,10,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);const c=now();
        let gpuMs=null;
        if(query){
          if(gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)&&!gl.getParameter(timer.GPU_DISJOINT_EXT))gpuMs=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;
          gl.deleteQuery(query);
        }
        if(i>=0)result.push({submit:b-a,sync:c-a,gpuMs,matrixMs,beforeRenderMs,cullHookMs,pose:[...g.camera.matrixWorld.elements,...g.camera.projectionMatrix.elements],calls:r.info.render.calls,tri:r.info.render.triangles,selectedCount,depthTriangles})
      }}finally{for(const o of prev)o.visible=true;g.scene.environment=env;r.setOpaqueSort(null);r.renderBufferDirect=oldDirect;g.scene.updateMatrixWorld=matrixUpdate;g.scene.onBeforeRender=beforeHook;for(const [o,hook] of cullHooks)o.onBeforeRender=hook;if(kind==='sweep'){g.camera.position.copy(pose0);g.camera.quaternion.copy(rot0);g.camera.updateMatrixWorld()}for(const dm of depthMats.values())dm.dispose()}
      return {result,png:r.domElement.toDataURL()};
    };
    return info;
  });
  fs.writeFileSync(path.join(outdir,'diagnostic.json'),JSON.stringify({meta,stats,errors},null,2));
  console.log('groups',stats.groups,'lights',stats.lights,'all',stats.objects,stats.visibleObjects,'uploads',stats.uploads);
  const cases=mode==='profile'?['all']:mode==='sweep'?['sweep']:mode==='exact'?['all','hide-zero-local','player-first','depth-order','player-depth','all','player-depth','depth-order','player-first','hide-zero-local','all']:['all','no-sky','no-chunks','no-global','no-player','no-metro','no-world','no-environment','all'];
  const measurements=[];
  let cdp;try{cdp=await browser.newBrowserCDPSession()}catch{}
  const getCpu=async()=>{try{return (await cdp.send('SystemInfo.getProcessInfo')).processInfo}catch{return []}};
  const deltaCpu=(a,b)=>{const d={};for(const p of b){const q=a.find(x=>x.id===p.id);if(q)d[p.type]=(d[p.type]||0)+Math.max(0,p.cpuTime-q.cpuTime)}return d};
  for(let i=0;i<cases.length;i++){const kind=cases[i],a=await getCpu(),data=await page.evaluate(({kind,sampleCount})=>diag.measure(kind,sampleCount),{kind,sampleCount}),samples=data.result,cpuSec=deltaCpu(a,await getCpu());fs.writeFileSync(path.join(outdir,i+'-'+kind+'.png'),Buffer.from(data.png.split(',')[1],'base64'));measurements.push({kind,samples,cpuSec});console.log(kind,samples,cpuSec);fs.writeFileSync(path.join(outdir,'ablations.json'),JSON.stringify(measurements,null,2));}
  await page.evaluate(()=>diag.measure('all',1));await page.screenshot({path:path.join(outdir,'baseline.png')});
  if(errors.length)throw Error(JSON.stringify(errors));
}finally{await browser.close()}
