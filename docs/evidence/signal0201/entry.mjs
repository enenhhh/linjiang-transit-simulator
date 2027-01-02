import {chromium} from 'playwright';import{writeFileSync,mkdirSync}from'node:fs';import{resolve}from'node:path';import{pathToFileURL}from'node:url';import assert from'node:assert/strict';
const isBase=process.argv[2]==='base',out=isBase?'entry-base':'actual-entry',html=isBase?'../merge-coldfix/release/dist_single/index.html':'candidate/dist_single/index.html';mkdirSync(out,{recursive:true});
const settings={rev:12,quality:'medium',resolution:1,viewScale:.75,shadowQuality:'auto',shadows:false,reflections:'static',mobileBoost:true,dynamicResolution:false,fpsLimit:0,timeMode:'fixed',timeOfDay:8,timeScale:4,eventDay:'workday',weather:'clear',maxBuses:36,trafficDensity:1,passengerRate:1,difficulty:'easy',driverSeed:7331,showFps:true,controlMode:'touch',volMaster:.65,voiceAnnounce:true};
const br=await chromium.launch({executablePath:'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']});
try{
 const p=await br.newPage({viewport:{width:1200,height:600},isMobile:true,hasTouch:true,deviceScaleFactor:1,locale:'zh-CN',timezoneId:'Asia/Shanghai',offline:true});
 const errors=[],net=[];p.on('pageerror',e=>{errors.push(e.message);console.log('page-error',e.message)});p.on('request',r=>{if(/^https?:|^wss?:/.test(r.url()))net.push(r.url())});p.setDefaultTimeout(120000);
 await p.addInitScript(S=>{localStorage.setItem('bussim.settings.v1',JSON.stringify(S));let n=7331;Math.random=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296)},settings);
 const url=pathToFileURL(resolve(html));url.search='debug';await p.goto(url.href,{timeout:120000});
 await p.waitForFunction(()=>__bussim?.city&&document.querySelector('.mm-quick')&&!document.querySelector('#loading'));
 const line=await p.evaluate(()=>{const l=__bussim.city.lines.find(l=>l.name==='66路');return {id:l.id,name:l.name};});console.log('menu',line);
 await p.evaluate(()=>{const A=__bussim;A.garage.stop();window.saveRender=A.renderer.render;A.renderer.render=()=>{};const fn=A.renderer.setAnimationLoop.bind(A.renderer);A.renderer.setAnimationLoop=f=>{if(!f)fn(null);else window.liveLoop=f};});
 await p.locator('.mm-item').filter({hasText:'出车运营'}).tap();await p.locator('.dp-search').fill(line.name);await p.locator('.ln-row[data-id="'+line.id+'"]').tap();
 await p.getByRole('button',{name:'线路起点',exact:true}).tap();await p.getByRole('button',{name:'发车',exact:true}).tap();
 await p.waitForFunction(()=>__bussim.game?.phys&&!document.querySelector('#loading'));console.log('driving');
 const all=await p.evaluate(()=>{
  const g=__bussim.game,A=__bussim,c=g.city,sg=g.signals,world=g.world;
  window.sampleSite=(node,edgeId,phase='own-green',position=true,close=false)=>{
   const n=c.nodes[node],e=c.edges[edgeId],dir=e.b===node?1:-1,s=world.sigs.find(q=>q.node===node&&q.edge===edgeId),info=sg.nodes.get(node),group=info.groups.get(edgeId);
   if(position){
    const loc=c.laneCenter(e,dir,0,Math.max(0,c.usableLength(e)-35));
    A.renderer.render=()=>{};g.phys.reset(loc.x,loc.z,loc.h||Math.atan2(e.dir.x*dir,e.dir.z*dir),loc.y||0,0);g.trackRoute(loc.x,loc.z,true);world.prime({x:loc.x,y:loc.y||0,z:loc.z},420,true);
    g.clock.getDelta=()=>1/60;for(let i=0;i<36;i++)g.frame();
    A.renderer.render=window.saveRender;
   }
   const phaseT=phase==='own-green'?(group==='A'?5:info.gA+info.Y+info.R+5):phase==='ped-green'?info.gA+info.Y+info.R+1:(group==='A'?info.gA+info.Y+info.R+2:2);
   sg.time=phaseT-info.offset+info.cycle;
   if(!close){g.clock.getDelta=()=>1/60;g.frame();}
   else {
    const h=world._directionSignals.heads.filter(q=>q.node===node&&q.edge===edgeId);
    const x=h.length?(h.reduce((a,q)=>a+q.x,0)+s.cd.x)/(h.length+1):(s.head.x+s.cd.x)*.5;
    const z=h.length?(h.reduce((a,q)=>a+q.z,0)+s.cd.z)/(h.length+1):(s.head.z+s.cd.z)*.5;
    g.camera.position.set(x+Math.sin(s.h)*13,6.05,z+Math.cos(s.h)*13);g.camera.lookAt(x,5.46,z);g.camera.updateMatrixWorld();A.renderer.render(g.scene,g.camera);
   }
   const heads=world._directionSignals.visible.filter(q=>q.node===node&&q.edge===edgeId).map(q=>({turn:q.turn,color:q.color,remain:q.remain,permissive:q.permissive,offset:q.offset}));
   const raw=Object.fromEntries(['straight','left','right','uturn'].map(t=>[t,sg.rawState(node,edgeId,t)]));
   return {node,edge:edgeId,road:e.name,bank:sg.arrowBank(node,edgeId),directional:s.directional,heads,timer:{turn:s.countdownTurn,color:s.timerColor,remain:s.timerRemain},phase:{gA:info.gA,gB:info.gB,Y:info.Y,R:info.R,cycle:info.cycle,pedOnlyB:info.pedOnlyB,group},ped:sg.pedState(node,edgeId),raw,redReds:sg.entryReds(node,edgeId),traffic:[g.traffic.cars.length,g.traffic.bikes.length,g.traffic.buses.length,g.traffic.peds.length],renderer:{...A.renderer.info.render},localSignals:{roundLenses:world.sigLamps.count,digits:world.sigDigits.count,arrowCabinets:world._directionSignals.cabinets.count,arrowFaces:world._directionSignals.faces.count,yieldSigns:world._directionSignals.plates.count,instancedStreams:world._directionSignals.meshes.length},hud:g.signalAhead(c.nearestLane(g.phys.x,g.phys.z,g.phys.y||0),e)};
  };
  window.measureSignalCPU=()=>{
    const camera=g.camera;camera.updateMatrixWorld();const m=camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements;
    const arr=[[m[3]-m[0],m[7]-m[4],m[11]-m[8],m[15]-m[12]],[m[3]+m[0],m[7]+m[4],m[11]+m[8],m[15]+m[12]],[m[3]+m[1],m[7]+m[5],m[11]+m[9],m[15]+m[13]],[m[3]-m[1],m[7]-m[5],m[11]-m[9],m[15]-m[13]],[m[3]-m[2],m[7]-m[6],m[11]-m[10],m[15]-m[14]],[m[3]+m[2],m[7]+m[6],m[11]+m[10],m[15]+m[14]]];
    const view={planes:arr.map(a=>{const d=Math.hypot(a[0],a[1],a[2]);return{normal:{x:a[0]/d,y:a[1]/d,z:a[2]/d},constant:a[3]/d};})};
    const t=sg.time;let samples=[];for(let k=0;k<5;k++){for(let i=0;i<20;i++){sg.time=t+i/60;world._updateSignals(view);}const a=performance.now();for(let i=0;i<300;i++){sg.time=t+i/60;world._updateSignals(view);}samples.push((performance.now()-a)/300);}sg.time=t;
    return {method:'CPU only, fixed actual camera, 5x300 updates, no GPU submission',samples,visible:world._sigSelector(view.planes).length,median:samples.slice().sort((a,b)=>a-b)[2]};
  };
  return {line:g.line.name,controllerSame:world._signalController===sg,totalApproaches:world.sigs.length,directional:world.sigs.filter(q=>q.directional).length,totalHeads:world._directionSignals.heads.length,oneAtlas:world._directionSignals.faces.material.map.image.width+'x'+world._directionSignals.faces.material.map.image.height,streams:world._directionSignals.meshes.length,railNetwork:!!g.traffic.trams};
 });
 const first=await p.evaluate(()=>sampleSite(1656,9102,'own-green',true,false));
 assert.equal(all.controllerSame,true);assert.equal(all.totalApproaches,3866);assert.equal(all.directional,isBase?395:492);
 if(!isBase){
  assert(first.directional);assert.equal(first.bank,'natural-left');
  // Advance original simulation and UI clock through its normal HUD cadence.
  await p.evaluate(()=>{const g=__bussim.game,A=__bussim;A.renderer.render=()=>{};for(let i=0;i<20;i++)g.frame();A.renderer.render=window.saveRender;g.frame();});
  await p.screenshot({path:out+'/1656-driver.png',timeout:30000});
 }
 // The diagnostic CPU camera is identical in both source versions and
 // independent of any change in the signal pole's lateral/longitudinal position.
 const cpu=await p.evaluate(()=>{const g=__bussim.game,c=g.city,n=c.nodes[1656],e=c.edges[9102],dir=e.b===n.id?1:-1,loc=c.laneCenter(e,dir,0,c.usableLength(e)-35);
  g.camera.position.set(loc.x,3.6,loc.z);g.camera.lookAt(n.x,3.6,n.z);g.camera.updateMatrixWorld();
  const r=measureSignalCPU();return {...r,camera:g.camera.position.toArray(),projection:g.camera.projectionMatrix.toArray()};});
 const green=await p.evaluate(()=>sampleSite(1656,9102,'own-green',false,true));
 assert.equal(green.timer.color,'green');
 if(!isBase){
  // Hide unrelated driver UI in real diagnostic road close-ups; the WebGL
  // scene itself is not changed, and the normal driver screenshot is kept.
  await p.evaluate(()=>{const q=document.querySelector('#ui');if(q)q.style.visibility='hidden';});
  await p.screenshot({path:out+'/1656-natural-green.png',timeout:30000});
 }
 const red=await p.evaluate(()=>sampleSite(1656,9102,'other-green',false,true));
 if(!isBase){assert.equal(red.heads.find(h=>h.turn==='right').color,'none');assert.equal(red.heads.find(h=>h.turn==='left').color,'red');await p.screenshot({path:out+'/1656-red-right-yield.png',timeout:30000});}
 if(isBase){writeFileSync(out+'/actual.json',JSON.stringify({all,first,green,red,cpu,errors,net},null,2));console.log('PASS baseline');}
 else{
  const ped=await p.evaluate(()=>sampleSite(1217,13336,'ped-green',true,true));assert.equal(ped.bank,'ped-right-ban');assert.equal(ped.heads.find(h=>h.turn==='right').color,'red');assert(ped.redReds.right);await p.screenshot({path:out+'/1217-ped-red-right-ban.png',timeout:30000});
  const ordinary=await p.evaluate(()=>sampleSite(1217,521,'ped-green',false,true));assert(!ordinary.directional);await p.screenshot({path:out+'/1217-other-ordinary.png',timeout:30000});
  const existing=await p.evaluate(()=>sampleSite(2426,12730,'own-green',true,true));assert(existing.directional&&existing.bank==='right-main');await p.screenshot({path:out+'/existing-2426.png',timeout:30000});
  const rail=await p.evaluate(()=>{
   const g=__bussim.game,sg=g.signals;
   const q=g.world.sigs.find(s=>s.bank==='rail-signal'&&s.directional&&sg.tramLocks?.has(s.node)&&s.directionOffsets.straight!==undefined);
   if(!q)return {available:false};
   const v=sampleSite(q.node,q.edge,'other-green',true,true);return{...v,available:true,actualLock:sg.tramLocks?.has(q.node)};
  });
  if(rail.available)await p.screenshot({path:out+'/existing-T1.png',timeout:30000});
  writeFileSync(out+'/actual.json',JSON.stringify({all,first,green,red,cpu,ped,ordinary,existing,rail,errors,net,method:'离线正式入口66路；实际游戏相机和原相位时间选取的诊断截图，非示意图；非FPS。'},null,2));
  assert.equal(errors.length,0);assert.equal(net.length,0);console.log('PASS candidate',all,green.phase,ped.phase);
 }
}finally{await br.close();}
