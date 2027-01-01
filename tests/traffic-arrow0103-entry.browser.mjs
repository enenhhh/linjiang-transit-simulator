import {chromium} from 'playwright';import {writeFileSync,mkdirSync} from 'node:fs';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
const [html='dist_single/index.html',out='test-results/traffic-arrow0103']=process.argv.slice(2);mkdirSync(out,{recursive:true});
const settings={rev:12,quality:'medium',resolution:1,viewScale:.75,shadowQuality:'auto',shadows:false,reflections:'static',mobileBoost:true,dynamicResolution:false,fpsLimit:0,timeMode:'fixed',timeOfDay:8,timeScale:4,eventDay:'workday',weather:'clear',maxBuses:36,trafficDensity:1,passengerRate:1,difficulty:'easy',driverSeed:7331,showFps:true,controlMode:'touch',volMaster:.65,voiceAnnounce:true};
const br=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']});
try {
 const p=await br.newPage({viewport:{width:1200,height:600},isMobile:true,hasTouch:true,deviceScaleFactor:1,locale:'zh-CN',timezoneId:'Asia/Shanghai',offline:true});
 const errors=[],net=[];p.on('pageerror',e=>{errors.push(e.message);console.log('page-error',e.message)});p.on('request',r=>{if(/^https?:|^wss?:/.test(r.url()))net.push(r.url())});p.setDefaultTimeout(120000);
 await p.addInitScript(S=>{localStorage.setItem('bussim.settings.v1',JSON.stringify(S));let n=7331;Math.random=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296)},settings);
 const url=pathToFileURL(resolve(html));url.search='debug';await p.goto(url.href,{timeout:120000});
 await p.waitForFunction(()=>__bussim?.city&&document.querySelector('.mm-quick')&&!document.querySelector('#loading'));console.log('menu');
 const line=await p.evaluate(()=>{const {city}=__bussim,n=city.nodes[2426];return city.lines.map(l=>({id:l.id,name:l.name,d:Math.min(...l.stops.map(s=>Math.hypot(city.stops[s].x-n.x,city.stops[s].z-n.z)))})).sort((a,b)=>a.d-b.d)[0]});
 console.log(line);
 await p.evaluate(()=>{const A=__bussim;A.garage.stop();window.saveRender=A.renderer.render;A.renderer.render=()=>{};const fn=A.renderer.setAnimationLoop.bind(A.renderer);A.renderer.setAnimationLoop=f=>{if(!f)fn(null);else window.liveLoop=f}});
 await p.locator('.mm-item').filter({hasText:'出车运营'}).tap();await p.locator('.dp-search').fill(line.name);await p.locator('.ln-row[data-id="'+line.id+'"]').tap();
 await p.getByRole('button',{name:'线路起点',exact:true}).tap();await p.getByRole('button',{name:'发车',exact:true}).tap();
 await p.waitForFunction(()=>__bussim.game?.phys&&!document.querySelector('#loading'));console.log('driving');
 const scene=await p.evaluate(()=>{
   const A=__bussim,g=A.game,c=g.city,n=c.nodes[2426],edge=c.edges[12730],dir=edge.b===2426?1:-1;
   const loc=c.laneCenter(edge,dir,edge.lanes-1,c.usableLength(edge)-35);
   // Diagnostic positioning on the actual drivable approach, actual game world/mesh.
   g.phys.reset(loc.x,loc.z,loc.h||Math.atan2(edge.dir.x*dir,edge.dir.z*dir),loc.y||0,0);g.trackRoute(loc.x,loc.z,true);
   const sg=g.signals,info=sg.nodes.get(2426),turn=info.overlap;
   // Position at the beginning of the unmodified main green, no synthetic signal state.
   sg.time=(turn.group==='A'?2:info.gA+info.Y+info.R+2)-info.offset+info.cycle;
   g.clock.getDelta=()=>1/60;for(let i=0;i<40;i++)g.frame();
   A.renderer.render=window.saveRender;g.frame();
   const s=g.world.sigs.find(s=>s.node===2426&&s.edge===12730);
   return {site:n.id,roads:n.edges.map(e=>c.edges[e].name),line:g.line.name,traffic:[g.traffic.cars.length,g.traffic.bikes.length,g.traffic.buses.length,g.traffic.peds.length],railNetwork:!!g.traffic.trams,s,signal:sg.rawState(2426,12730,'right'),hud:g.signalAhead(c.nearestLane(g.phys.x,g.phys.z,g.phys.y||0),edge),bank:sg.arrowBank(2426,12730),drawn:g.world._directionSignals?.visible.map(h=>({node:h.node,edge:h.edge,turn:h.turn,color:h.color,remain:h.remain,x:h.x,z:h.z}))??g.world._turnPanels.filter(x=>x.visible).map(x=>({key:x.userData.key,pos:x.position.toArray()}))};
 });console.log('game rendered',JSON.stringify(scene).slice(0,1000));
 assert.equal(scene.signal.color,'green');assert.equal(scene.bank,'right-main');
 await p.screenshot({path:out+'/driver-arrow.png',timeout:30000});
 // Close-up of the actual in-world signal placed by World, not a mock-up.
 const detail=await p.evaluate(()=>{
  const g=__bussim.game,A=__bussim,s=g.world.sigs.find(s=>s.node===2426&&s.edge===12730);
  g.camera.position.set(s.head.x+Math.sin(s.h)*5,5.55,s.head.z+Math.cos(s.h)*5);g.camera.lookAt(s.head.x,5.38,s.head.z);g.camera.updateMatrixWorld();
  A.renderer.render(g.scene,g.camera);
  return {camera:g.camera.position.toArray(),head:s.head,arrow:g.world._directionSignals?.visible.map(h=>({node:h.node,edge:h.edge,turn:h.turn,color:h.color,remain:h.remain}))??g.world._turnPanels.filter(q=>q.visible).map(q=>q.userData.key)};
 });await p.screenshot({path:out+'/actual-signal-closeup.png',timeout:30000});
 writeFileSync(out+'/actual.json',JSON.stringify({settings,scene,detail,errors,net,method:'实际单文件离线菜单发车；诊断定位至2426合法车道，原相位时间选择后推进物理，真实WebGL截图；近照移动真实游戏相机。非FPS或自由驾驶完整测试。'},null,2));
 console.log('PASS');
}finally{await br.close()}
