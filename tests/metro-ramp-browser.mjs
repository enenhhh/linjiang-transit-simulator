// CHROMIUM_PATH=... BUSSIM_HTML=... RAMP_SHOTS=... node tests/metro-ramp-browser.mjs [--baseline]
// 离线手机横屏：从登录页进入目标站后，沿真实出生点的横断面推摇杆，不设置玩家坐标。
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
const base = process.argv.includes('--baseline'), shots=process.env.RAMP_SHOTS;
try {
  const page=await browser.newPage({offline:true,hasTouch:true,isMobile:true,viewport:{width:960,height:434}});
  if(shots) await mkdir(shots,{recursive:true});
  const errors=[];
  page.setDefaultTimeout(150000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url())) errors.push(r.url())});
  await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,quality:'low',resolution:1,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false,
    timeMode:'fixed',timeOfDay:8
  })));
  const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
  await page.goto(url.href+'?debug');
  await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
  const sid=await page.evaluate(()=>{const b=window.__bussim;b.garage.stop();return b.city.metro.stations.find(s=>s.name==='科教园').id});
  await page.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();
  for(const sel of ['.ride-kind [data-kind=metro]','.rm-lines [data-line-id="10"]','.rm-dirs [data-dir="1"]'])await page.locator(sel).tap();
  await page.locator('.rm-station').selectOption(String(sid));
  await page.locator('.ride-setup-actions .primary').tap();
  await page.waitForFunction(()=>window.__bussim?.explore?.metroHook?.cur?.level==='platform');
  const start=await page.evaluate(async()=>{
    const b=window.__bussim,g=b.explore,m=g.metroHook,p=g.player,P=m.sw.per[10], F=P.F;
    b.renderer.setAnimationLoop(null);
    await document.fonts.ready;
    Object.assign(g.xcam,{yaw:F.h,pitch:-.18,dist:3.5,_blendT:1});
    window.sampleRamp = steps=>{
      const dt=1/30;
      for(let i=0;i<steps;i++) {
        g.time+=dt;
        g.input.poll(dt);
        g.state.update(dt,false);
        g.state.updateCamera(dt);
        if(m.cur!==P.platCell || Math.abs(p.y-P.yP)>.00001) throw Error('意外离开站台面');
      }
      g.metroView.update(dt,g.camera,g.tod,true);
      g._updateHud(.12);g.hud.drawMap(0,g._mapOpt(g.location()));
      b.renderer.render(g.scene,g.camera);
      return {station:m.S.name,track:m._platformCtx(),...F.L(p.x,p.z),y:p.y,velocity:p.v,view:m.view,
        ticket:m.ticket?.sid,joy:g.input.joy.active,avatar:g.avatar.visible};
    };
    return window.sampleRamp(10);
  });
  console.log('start',start);assert.equal(start.station,'科教园'); assert.equal(start.track.lineId,10);assert.equal(start.ticket,sid);
  const shot=async(name)=>{if(shots)await page.screenshot({path:shots+'/'+name+'.png'})};
  const step=n=>page.evaluate(n=>window.sampleRamp(n),n);
  const cdp=await page.context().newCDPSession(page);
  const joy=async side=>{
    const box=await page.locator('.xp-joy').boundingBox();
    assert(box,'摇杆不可见');
    await cdp.send('Input.dispatchTouchEvent',{type:side?'touchStart':'touchEnd',touchPoints:side?[{x:box.x+box.width*(.5+.42*side),y:box.y+box.height*.5}]:[]});
  };
  await joy(-1);
  const mid=await step(49);
  console.log('mid',mid);await shot(base?'before':'center');
  assert(mid.joy);
  if(base){assert(mid.v>3.1);console.log('1605: blocked as expected');}
  else {
    const out=await step(26);
    console.log('out',out);await shot('opposite');
    assert(Math.abs(mid.v)<1.4&&mid.velocity>=4.99);
    assert(out.v< -3.8&&out.ticket===sid&&out.track.track==='-');
    await joy(0);await step(18);
    await page.keyboard.press('v');
    await page.evaluate(()=>{const g=window.__bussim.explore;g.xcam.yaw=g.metroHook.sw.per[10].F.h-Math.PI/2});
    await step(12);
    await page.keyboard.down('w');
    const back=await step(40);
    console.log('return',back);await shot('first');
    const back2=await step(29); console.log('return side',back2);
    await page.keyboard.up('w');
    assert.equal(back.view,'first');assert(back2.v>3.5&&back2.ticket===sid&&back2.track.track==='+');
  }
  assert.deepEqual(errors,[]);console.log('offline touch PASS');
} finally {await browser.close()}
