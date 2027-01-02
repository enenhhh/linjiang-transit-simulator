// Real offline Community7 driving menu, authentic HUD and 1299 world render.
// The bus and an existing actual T1 train are positioned diagnostically at
// the witnessed road. No alternate controller, fake light, or HUD text.
import {chromium} from 'playwright';import{writeFileSync,mkdirSync}from'node:fs';import{resolve}from'node:path';import{pathToFileURL}from'node:url';import assert from'node:assert/strict';
const out=process.argv[2]||'../actual-entry';mkdirSync(out,{recursive:true});
const settings={rev:12,quality:'medium',resolution:1,viewScale:.75,shadowQuality:'auto',shadows:false,reflections:'static',mobileBoost:true,dynamicResolution:false,fpsLimit:0,timeMode:'fixed',timeOfDay:8,timeScale:4,eventDay:'workday',weather:'clear',maxBuses:36,trafficDensity:1,passengerRate:1,difficulty:'easy',driverSeed:7331,showFps:true,controlMode:'touch',volMaster:.65,voiceAnnounce:true};
const br=await chromium.launch({executablePath:'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']});
try{
 const p=await br.newPage({viewport:{width:1200,height:600},isMobile:true,hasTouch:true,deviceScaleFactor:1,locale:'zh-CN',timezoneId:'Asia/Shanghai',offline:true});
 const errors=[],net=[];p.on('pageerror',e=>{errors.push(e.message);console.log('page-error',e.message)});p.on('request',r=>{if(/^https?:|^wss?:/.test(r.url()))net.push(r.url())});p.setDefaultTimeout(120000);
 await p.addInitScript(S=>{localStorage.setItem('bussim.settings.v1',JSON.stringify(S));let n=7331;Math.random=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296)},settings);
 const url=pathToFileURL(resolve('dist_single/index.html'));url.search='debug';await p.goto(url.href,{timeout:120000});
 await p.waitForFunction(()=>__bussim?.city&&document.querySelector('.mm-quick')&&!document.querySelector('#loading'));
 const line=await p.evaluate(()=>{const l=__bussim.city.lines.find(l=>l.name==='社区7');return {id:l.id,name:l.name};});console.log('menu',line);
 await p.evaluate(()=>{const A=__bussim;A.garage.stop();window.saveRender=A.renderer.render;A.renderer.render=()=>{};const fn=A.renderer.setAnimationLoop.bind(A.renderer);A.renderer.setAnimationLoop=f=>{if(!f)fn(null);else window.liveLoop=f};});
 await p.locator('.mm-item').filter({hasText:'出车运营'}).tap();await p.locator('.dp-search').fill(line.name);await p.locator('.ln-row[data-id="'+line.id+'"]').tap();
 await p.getByRole('button',{name:'线路起点',exact:true}).tap();await p.getByRole('button',{name:'发车',exact:true}).tap();
 await p.waitForFunction(()=>__bussim.game?.phys&&!document.querySelector('#loading'));console.log('driving');
 const before=await p.evaluate(()=>{
  const A=__bussim,g=A.game,c=g.city,sg=g.signals,n=c.nodes[1299],e=c.edges[11242],net=g.traffic.trams;
  const loc=c.laneCenter(e,1,0,c.usableLength(e)-35);
  A.renderer.render=()=>{};g.phys.reset(loc.x,loc.z,loc.h||Math.atan2(e.dir.x,e.dir.z),loc.y||0,0);g.trackRoute(loc.x,loc.z,true);g.world.prime({x:loc.x,y:loc.y||0,z:loc.z},420,true);g.clock.getDelta=()=>1/60;
  for(let i=0;i<36;i++)g.frame();
  const inf=sg.nodes.get(1299);sg.time=inf.gA+inf.Y+inf.R+8-inf.offset+inf.cycle;net.locks.delete(1299);sg._railRoad?.delete(1299);
  const gate=c.tram.gates.find(x=>x.node===1299);let t=net.live.find(x=>x.dir===1&&x.phase==='run');if(!t)throw Error('no existing running train');
  const st=c.tram.stops.findIndex(x=>x.s>gate.s);
  Object.assign(t,{s:gate.s-120,v:8,a:0,phase:'run',stopped:-1,i:st,door:0,cross:false,auto:true,staticTime:0,obs:{block:Infinity},waitClear:0});t._railRoadWaitNodes?.clear();t.scanIn=0;
  const ctx={block:Infinity};net.reserve(t,ctx);window.testRailTrain=t;
  return {line:g.line.name,node:n.id,edge:e.id,train:t.id,rail:!!net,claim:net.locks.get(1299)?.claims.has(t),state:sg.rawState(1299,e.id,'straight'),hdr:g.signalAhead(c.nearestLane(g.phys.x,g.phys.z,g.phys.y||0),e)};
 });
 console.log('before',before);
 assert(before.rail&&before.node===1299);
 const locked=await p.evaluate(()=>{
  const A=__bussim,g=A.game,c=g.city,sg=g.signals,e=c.edges[11242],net=g.traffic.trams;
  // Advance the actual session clock and traffic (not a synthetic controller).
  // A request no longer grants an immediate override: wait for an ACTUAL
  // authorization, conflict-specific clearance and the real held-red state.
  let lockedAt=null;
  for(let i=0;i<7200;i++){
    g.frame();
    const st=sg.rawState(1299,11242,'straight');
    if(net.locks.has(1299)&&st.tram&&st.color==='red'&&st.countdownKnown===false){lockedAt=i;break;}
  }
  if(lockedAt===null)throw Error('No real 1299 conflicting red during 120s replay');
  A.renderer.render=window.saveRender;g.frame();
  const raw=sg.rawState(1299,11242,'straight'),hdr=g.signalAhead(c.nearestLane(g.phys.x,g.phys.z,g.phys.y||0),e);
  const timer=g.world.sigs.find(s=>s.node===1299&&s.edge===11242),hud=document.querySelector('[data-r="sigt"]');
  return {raw,hdr,actualHUD:hud?.textContent,timer:{color:timer.timerColor,remain:timer.timerRemain},train:{id:window.testRailTrain.id,progress:window.testRailTrain.s-c.tram.gates.find(x=>x.node===1299).s,v:window.testRailTrain.v},active:net.locks.has(1299),errors:[]};
 });
 console.log('locked',locked);
 assert(locked.active&&locked.raw.tram&&locked.raw.color==='red'&&locked.hdr.tramWaiting);
 assert.match(locked.actualHUD,/等待电车/);assert.equal(locked.timer.remain,null);
 await p.screenshot({path:out+'/1299-driver-wait.png',timeout:30000});
 assert.equal(errors.length,0);assert.equal(net.length,0);
 writeFileSync(out+'/actual.json',JSON.stringify({before,locked,errors,net},null,2));console.log('PASS actual Community7 HUD')
}finally{await br.close();}
