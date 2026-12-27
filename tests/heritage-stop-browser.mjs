// npm run build:single && CHROMIUM_PATH=/path/to/chromium BELL_SHOTS=/tmp/r10 node tests/heritage-stop-browser.mjs
// 用真实选车菜单、站台上车、乘客请求和 AI 停站。将空驶路段缩短，不跳过开关门、登车、按铃或下车。
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const folder=process.env.BELL_SHOTS;
if (folder) await mkdir(folder,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
  const p=await browser.newPage({viewport:{width:944,height:500},deviceScaleFactor:1.5,isMobile:true,hasTouch:true,offline:true});
  const errors=[];
  p.on('pageerror',e=>{console.error(e);errors.push(e.message);});
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
  p.setDefaultTimeout(150000);
  await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,quality:'medium',resolution:.66,viewScale:.5,shadows:false,reflections:'static',clouds:false,
    timeMode:'fixed',timeOfDay:11,weather:'clear',voiceAnnounce:false,passengerRate:0,controlMode:'touch'
  })));
  const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
  url.search='debug';await p.goto(url.href);
  const screen=async name=>{if(folder)await p.screenshot({path:folder+'/'+name+'.png',animations:'disabled'});};
  await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
  const routes=await p.evaluate(()=>{window.__bussim.garage.stop();return window.__bussim.city.lines.filter(l=>l.type==='tourist').map(l=>[l.name,l.id]);});
  await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();
  for(const [name,id]of routes.sort().reverse()){
    await p.locator('.ride-line-open').tap();
    await p.locator(`.ride-line-option[data-line-id="${id}"]`).tap();
    await p.locator('.ride-fleet button').filter({hasText:'双层观光'}).tap();
    await p.locator('.ride-fleet button').filter({hasText:'复古铛铛车'}).tap();
    console.log(name,await p.locator('.ride-fleet button.on').innerText());
  }
  await screen('rider-choice');
  await p.locator('.ride-setup-actions .primary').tap();
  await p.waitForFunction(()=>window.__bussim.explore?.rideBus&&!document.querySelector('#loading'));
  const prep=await p.evaluate(()=>{
    const app=window.__bussim,G=app.explore,T=G.traffic,b=G.rideBus,P=G.passengers,r=app.renderer,c=G.camera;
    r.setAnimationLoop(null);
    const ctx={passengers:P,weather:'clear',timeOfDay:11,grip:1};
    window.testTrip={G,b,T,P,r,c,ctx};
    const s=b.geo.stopAt[b.stopIdx];
    Object.assign(b,{s:s.s-3,v:0,acc:0,pi:0,_skipChecked:s.stopId,_skip:true});
    T._placeBus(b);
    const door=b.doorWorldPos(0);
    Object.assign(G.player,door);
    T._paxSys=P;T._dt=.05;
    for(let i=0;i<40;i++)T._updateBus(b,.05,ctx);
    T._render(b,false,ctx);
    G.state._scan();G._updateHud(.12);
    const ud=b.mesh.userData;
    return {state:b.state,type:b.typeKey,door:b.doorT,near:G.state.near.bus===b,
      local:b.doorLocalZ,nearDoor:ud.doorLocal.map(v=>v.z),model:ud.stopBell?.mount?.name,cmd:G.state.prompts().map(p=>p.text)};
  });
  console.log(prep);
  assert.equal(prep.type,'r10');assert.equal(prep.door,1);assert(prep.near);
  assert.deepEqual(prep.local,[4.3,-4.12]);assert.deepEqual(prep.nearDoor,prep.local);
  await p.locator('.xp-actions [data-a=interact]').tap();
  const board=await p.evaluate(()=>{
    const {G,b,T,P,r,c,ctx}=window.testTrip;
    const x=G.state;
    for(let i=0;i<100&&x.phase==='board';i++)x.update(.05,false);
    for(let i=0;i<170&&b.state!=='drive';i++)T._updateBus(b,.05,ctx);
    const next=b.geo.stopAt[b.stopIdx];
    Object.assign(b,{s:next.s-72,pi:0,v:7,acc:0,_skipChecked:next.stopId,_skip:true});
    T._placeBus(b);T._render(b,false,ctx);
    G.world.setCameraTarget(new window.__bussim.THREE.Vector3(b.x,b.y,b.z));
    G.world.update(.1,{timeOfDay:11,weather:'clear',signals:G.signals});
    x._prevH=b.h;
    const events=window.testTrip.events={bell:[],sound:[]};
    P._onEvent=e=>{if(e.byPlayer)events.bell.push(e.stopId);};
    const bell=G.audio.playBell.bind(G.audio);G.audio.playBell=h=>{events.sound.push(h);bell(h);};
    const update=window.testTrip.update=()=>{
      x.updateCamera(.15);G._updateHud(.25);c.updateMatrixWorld();b.mesh.updateMatrixWorld(true);r.render(G.scene,c);
    };
    const shot=window.testTrip.snap=spec=>{
      if(spec){
        const [pos,look,fov]=spec;
        const point=a=>b.mesh.localToWorld(new window.__bussim.THREE.Vector3(...a));
        c.position.copy(point(pos));c.lookAt(point(look));c.fov=fov;c.updateProjectionMatrix();c.updateMatrixWorld();
      }
      r.render(G.scene,c);return r.domElement.toDataURL().split(',')[1];
    };
    r.setPixelRatio(1);r.setSize(1510,800,false);c.aspect=1510/800;c.near=.045;
    return {phase:x.phase,registered:P.player.bus===b,moving:b.state,next:next.stopId,label:G.city.stops[next.stopId].name,door:b.doorT};
  });
  console.log(board);assert(board.registered&&board.phase==='ride'&&board.moving==='drive'&&board.door===0);
  const capture=async(name,spec)=>{
    if(!folder)return;
    const bytes=await p.evaluate(s=>window.testTrip.snap(s),spec);
    await writeFile(folder+'/'+name+'.png',Buffer.from(bytes,'base64'));
  };
  await p.keyboard.down('w');
  const walk=await p.evaluate(()=>{
    const {G,b,P,c,r,update}=window.testTrip,s=G.state;
    let steps=0;
    while(s.interior.z>-4.17 && steps++<200)s.update(.05,false);
    for(let j=0;j<6;j++)s.updateCamera(.1);
    update();
    const point=b.mesh.userData.stopBell.cap.getWorldPosition(new window.__bussim.THREE.Vector3()).project(c);
    const rect=r.domElement.getBoundingClientRect();
    const x=rect.left+(point.x+1)*rect.width/2,y=rect.top+(1-point.y)*rect.height/2;
    return {x,y,tag:document.elementFromPoint(x,y)?.tagName,steps,I:s.interior,near:s._nearBell(),eye:s.eyeY,pr:s.prompts(),actual:P.player.bellFor};
  });
  await p.keyboard.up('w');
  console.log(walk);assert(walk.near&&walk.actual==null&&walk.steps<200);
  assert.match(await p.locator('.xp-actions [data-a=interact]').innerText(),/按下车铃/);
  await screen('walk-to-bell');await capture('bell');
  await p.mouse.move(walk.x,walk.y);await p.mouse.down();await p.mouse.move(walk.x+46,walk.y+11);await p.mouse.move(walk.x,walk.y);await p.mouse.up();
  assert.equal(await p.evaluate(()=>window.testTrip.P.player.bellFor),null,'drag must not ring');
  const unlit=await p.evaluate(()=>window.testTrip.b.mesh.userData.stopBell.cap.material.uuid);
  await p.touchscreen.tap(walk.x,walk.y);
  const applied=()=>p.evaluate(()=>{
    const {G,b,P,events}=window.testTrip;return {server:P.bellStopOf(b),player:P.player.bellFor,skip:b._skip,door:b.doorT,state:b.state,events};
  });
  const pressed=await applied();console.log(pressed);
  assert.equal(pressed.player,board.next);assert.equal(pressed.server,board.next);
  assert(!pressed.skip&&pressed.door===0&&pressed.state==='drive');
  await p.touchscreen.tap(walk.x,walk.y);await p.keyboard.press('b');
  assert.deepEqual((await applied()).events,{bell:[board.next],sound:[true]});
  await p.evaluate(()=>{const {b,update}=window.testTrip;b.mesh.userData.stopBell.update(true,.05);update();});
  const pressedHUD=await p.evaluate(()=>{
    const G=window.testTrip.G;
    return {hud:document.querySelector('.xp-ui').textContent,
      sub:G.hud.$.sub.textContent,prompts:G.hud.$.prompt.textContent,
      toasts:G.hud.$.toasts.textContent,capMaterial:window.testTrip.b.mesh.userData.stopBell.cap.material.uuid};
  });
  assert.equal((pressedHUD.hud.match(/已按铃/g)||[]).length,1);
  assert.match(pressedHUD.sub,/已按铃/);
  assert.doesNotMatch(pressedHUD.prompts+pressedHUD.toasts,/已按铃/);
  assert.doesNotMatch(pressedHUD.prompts,/坐下/,'the touch button already names the seat action');
  assert.notEqual(pressedHUD.capMaterial,unlit,'the physical button still lights');
  await screen('recorded');await capture('recorded-bell');
  const stop=await p.evaluate(()=>{
    const {G,T,P,b,ctx,update}=window.testTrip;
    const nx=b.geo.stopAt[b.stopIdx];
    Object.assign(b,{s:nx.s-3.5,v:.17,acc:0,pi:0});T._placeBus(b);
    for(let i=0;i<60&&b.doorT<1;i++)T._updateBus(b,.05,ctx);
    T._render(b,false,ctx);G.state.update(.05,false);update();
    return {stop:b.curStop,door:b.doorT,mesh:b.mesh.userData.getDoor(1),v:b.v,canLeave:P.busDwellDone(b),text:G.state.prompts()[0]?.text};
  });
  console.log(stop);
  assert.equal(stop.stop,board.next);assert.equal(stop.door,1);assert.equal(stop.mesh,1);
  assert(!stop.canLeave&&stop.v===0);assert.match(stop.text,/后门/);
  await capture('rear-exit',[[-.04,1.66,-3.57],[-1.22,1.48,-4.3],82]);
  await capture('vehicle',[[-11.1,1.92,6.9],[0,1.66,.9],31]);
  await capture('rear-open',[[-5.3,1.59,-5.71],[-1,1.54,-3.78],46]);
  await p.locator('.xp-actions [data-a=interact]').tap();
  const exit=await p.evaluate(()=>{
    const {G,P,b}=window.testTrip;
    const s=G.state,d=P.player.alighting?.door,door=b.doorWorldPos(1);
    const dist=Math.hypot(door.x-s.alightFrom.x,door.z-s.alightFrom.z);
    for(let j=0;j<26&&G.state===s;j++)s.update(.05,false);
    return {d,dist,onFoot:G.mode,detached:!P.player.bus&&!P.player.hold&&!P.player.alighting&&!G.input.onSceneTap,
      atExit:Math.hypot(door.x-G.player.x,door.z-G.player.z),pending:P.player.bellFor};
  });
  console.log(exit);assert(exit.d===1&&exit.dist<.001&&exit.detached&&exit.onFoot==='onFoot'&&exit.atExit>1&&exit.pending==null);
  assert.deepEqual(errors,[]);console.log('PASS mobile: select R10 → board front → walk aisle → touch actual bell → requested stop → alight through rear');
} finally { await browser.close(); }
