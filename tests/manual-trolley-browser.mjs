import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
  const page=await browser.newPage({viewport:{width:740,height:360},hasTouch:true,isMobile:true});
  page.setDefaultTimeout(120000);
  const errors=[], net=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url());});
  await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,quality:'low',resolution:.5,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false,
  })));
  await page.goto(new URL('../dist_single/index.html?debug',import.meta.url).href);
  await page.waitForFunction(()=>window.__bussim?.city && document.querySelector('.mm-quick'));
  await page.evaluate(async()=>{
    const b=window.__bussim;
    await b.start({lineId:b.city.lines.find(l=>l.trolley).id,busType:'t12',weather:'clear',timeOfDay:11}); 
    b.renderer.setAnimationLoop(null);
    const g=b.game;
    if (!g.trolley) throw Error('no trolley');
    g._testBoard=g._trolleyBoards[0];
    g.updateTrolley(.02,g.mesh.userData); 
    g.ui.updateTrolleyPanel(g.trolley.mode,g._trolleyStatus,true,true);
    g._testStep=(seconds)=>{for(let i=0;i<seconds*25;i++)g.updateTrolley(.04,g.mesh.userData);
      g.ui.updateTrolleyPanel(g.trolley.mode,g._trolleyStatus,true,true);};
  });
  if(await page.locator('[data-r=cabCompactState]').isVisible())await page.locator('[data-r=cabState]').tap();
  await page.locator('[data-r=cabPower]').tap(); // Normal preset: actuator needs low-voltage power.
  const state=()=>page.evaluate(()=>window.__bussim.game.trolley.mode);
  const button=page.locator('[data-r=trolleyPoles]');
  await button.waitFor({state:'visible'});
  assert.equal(await state(),'down');
  await page.evaluate(()=>window.__bussim.game.phys.speed=2);
  await button.tap();
  assert.equal(await state(),'down','moving prevents lift');
  await page.evaluate(()=>{
    const g=window.__bussim.game,p=g._testBoard;
    g.phys.reset(p.x,p.z,p.h,p.y,0); g.routeS=p.s;
    g._testStep(.52);
  });
  assert.match(await page.locator('[data-r=trolleyStatus]').textContent(),/已对准/);
  await button.tap();
  assert.equal(await state(),'raising');
  await page.evaluate(()=>window.__bussim.game._testStep(1.92));
  assert.equal(await state(),'wired');
  assert.match(await button.innerText(),/^收杆(?:\s|$)/);
  const bounds=await button.boundingBox();
  assert(bounds.x>0 && bounds.y>0 && bounds.x+bounds.width<740 && bounds.y+bounds.height<360);
  await page.keyboard.press('u');
  await page.evaluate(()=>window.__bussim.game._testStep(1.28));
  assert.equal(await state(),'down','keyboard lowers poles');
  await page.evaluate(()=>window.__bussim.game._testStep(1.92));
  assert.equal(await state(),'down','waiting under board does not automatically reattach');
  if(process.env.TROLLEY_SCREENSHOT){
    await page.evaluate(()=>{
      const b=window.__bussim,g=b.game;
      g.rig.mode='chase'; g._testStep(.16);
      g.update(.04);g.rig.update(.04,g.phys,g.mesh,g.phys.steerAngle);
      b.renderer.render(g.scene,g.camera);
    });
    await page.screenshot({path:process.env.TROLLEY_SCREENSHOT});
  }
  assert.deepEqual(net,[]);
  assert.deepEqual(errors,[]);
  console.log('Offline mobile, real HUD tap and U key: lift, wire supply, lower and no automatic reattachment');
}finally{await browser.close();}
