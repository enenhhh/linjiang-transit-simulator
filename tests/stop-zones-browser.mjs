// Game entry, mobile controls and the actual streaming renderer; camera repositioned for clear views.
// ZONE_SHOTS=/path CHROMIUM_PATH=/path/chromium node tests/stop-zones-browser.mjs
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const out=process.env.ZONE_SHOTS;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist','--no-sandbox']});
try {
  const p=await browser.newPage({viewport:{width:914,height:445},isMobile:true,hasTouch:true,offline:true});
  p.setDefaultTimeout(220000);
  const errors=[],remote=[];
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  p.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url());});
  await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,quality:'medium',resolution:.84,shadows:false,reflections:'off',clouds:true,
    timeMode:'fixed',timeOfDay:11.5,weather:'clear',controlMode:'touch',passengerRate:0,volMaster:0,
  })));
  const url=process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html',import.meta.url);
  url.search='debug';await p.goto(url.href);
  await p.locator('.mm-item').filter({hasText:'城市漫游'}).tap();
  await p.waitForFunction(()=>window.__bussim?.explore?.world?.arrivalBoardAtlases&&!document.querySelector('#loading'));
  await p.evaluate(()=>{
    const b=window.__bussim,e=b.explore;
    b.renderer.setAnimationLoop(null);
    window.goToStop=(id)=>{
      const st=b.city.stops[id];
      const point=(a,r,y)=>new b.THREE.Vector3(st.x+Math.sin(st.h)*a-Math.cos(st.h)*r,y,st.z+Math.cos(st.h)*a+Math.sin(st.h)*r);
      window.point=point;
      const pos=point(0,-.35,.23);
      Object.assign(e.player,{x:pos.x,y:pos.y,z:pos.z,h:st.h+Math.PI/2,v:0});
      e.world.prime(pos,340,true);
      e.state.zoneTab=null;e.setBusWait(null);
      e.state._scan();
      e._metroDbg={pos:point(1,-19,4.1),look:point(0,0,1.62)};
      e.update(.05); e._updateHud(.12);
      b.renderer.render(e.scene,e.camera);
      if(e.world.target.distanceTo(pos)>1)throw new Error('Camera target did not stream the selected stop');
      return {stop:st.name,layout:e.passengers._zones[id].zones.map(z=>z.lines.map(id=>b.city.lines[id].name)),hud:e.state.near.stop?.stop.id};
    };
  });
  const go=async id=>{
    const info=await p.evaluate(id=>window.goToStop(id),id);
    console.log(info);assert.equal(info.hud,id);return info;
  };
  const shot=async(name,pos,look,fov=38,n=0)=>{
    if(!out)return;
    const data=await p.evaluate(({pos,look,fov,n})=>{
      const b=window.__bussim,e=b.explore,st=e.state.near.stop.stop,px=e.passengers;
      const q=px.waiting[st.id];q.length=0;
      // Drive actual waiting/queue movement from synthetic peak demand, not static crowd meshes.
      for(let i=0;i<n;i++) {
        const person=px._newPax(st.id,8,false);if(person)px._queueAtPlatform(person);
      }
      if(n)for(let i=0;i<90;i++)px.update(.1,{timeOfDay:8,player:e.player});
      e.avatar.visible=false;
      const renderer=b.renderer, size=renderer.getSize(new b.THREE.Vector2()), r=renderer.getPixelRatio();
      const cam=e.camera.clone();cam.aspect=16/9;cam.fov=fov;cam.position.copy(window.point(...pos));
      cam.lookAt(window.point(...look));cam.updateProjectionMatrix();
      renderer.setPixelRatio(1);renderer.setSize(1600,900,false);
      renderer.render(e.scene,cam);const raw=renderer.domElement.toDataURL('image/png');
      renderer.setPixelRatio(r);renderer.setSize(size.x,size.y,false);
      e.avatar.visible=true;renderer.render(e.scene,e.camera);
      return raw.split(',')[1];
    },{pos,look,fov,n});
    await writeFile(out+'/'+name+'.png',Buffer.from(data,'base64'));
  };
  const east=await go(45);
  assert.deepEqual(east.layout.map(row=>row.length),[5,5]);
  const labels=()=>p.locator('.xp-stop-card .row b').allTextContents();
  for(let k=0;k<2;k++){
    await p.locator('.xp-zone-tabs button').nth(k).tap();
    assert.deepEqual(await labels(),east.layout[k]);
  }
  await p.locator('.xp-stop-card [data-a="waitLine"]').first().tap();
  const waiting=await p.evaluate(()=>{const b=window.__bussim,e=b.explore;e._updateHud(.12);return [...(e.busWait?.lines || [])].map(id=>b.city.lines[id].name);});
  assert.deepEqual(waiting,[east.layout[1][0]]);
  if(out)await p.screenshot({path:out+'/zone-touch.png'});
  await shot('terminal',[0,-19.2,3.6],[0,.1,1.66],45,17);
  await shot('terminal-a',[5,-8.1,2.46],[7.7,.2,1.8],38,10);
  await shot('terminal-board',[4.4,-2.4,1.9],[5.46,.97,1.58],43);
  const regular=await go(230);
  assert.deepEqual(regular.layout.map(row=>row.length),[5,4]);
  await shot('ordinary',[-14,-13,3.2],[-2,0,1.54],48,14);
  await shot('ordinary-board',[10.15,-4.7,1.7],[6.4,1.05,1.65],43);
  const triple=await go(1713);
  for(let k=0;k<3;k++){
    await p.locator('.xp-zone-tabs button').nth(k).tap();
    assert.deepEqual(await labels(),triple.layout[k]);
  }
  await shot('triple',[-3,-20,3.7],[.1,0,1.72],42.8,20);
  const drop=await go(47);
  assert.equal(await p.locator('.xp-stop-card [data-a="waitLine"]').count(),0);
  assert.match(await p.locator('.xp-stop-card').innerText(),/只下客/);
  await shot('brt-drop',[0,-16,2.37],[0,0,1.95],43);
  const turnedAway=await p.evaluate(()=>{const e=window.__bussim.explore;e.setBusWait(47,null);return !e.busWait&&!e.passengers.player.wait;});
  assert.ok(turnedAway);assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
  console.log('Terminal 5+5, ordinary 5+4, crowded 4+4+4; inbound blocked; touch selection:',waiting);
}finally{await browser.close();}
