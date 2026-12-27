// 以 file:// 打开单文件，离线手机触控或桌面鼠标键盘真实进菜单选新线路，出车后驱动物理系统。
// BUSSIM_HTML=... CHROMIUM_PATH=... BUSSIM_SHOTS=... node tests/transit-expansion-browser.mjs [--night | --north | --south] [--keyboard] [--return]
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import { firstNorth, firstSouth, serviceCount, expectedDirections, additions, baseCount } from './coverage-fixture.mjs';
const night=process.argv.includes('--night'), keyboard=process.argv.includes('--keyboard');
const reverse=process.argv.includes('--return');
const line=process.argv.includes('--north') ? firstNorth : process.argv.includes('--south') ? firstSouth : null;
const test=line ? {name:line,hour:8,id:baseCount+additions.findIndex(d=>d.name===line)} : night ? {name:'N9',hour:21,id:154} : {name:'社区33',hour:8,id:152};
const f=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
f.search='debug';
const shots=process.env.BUSSIM_SHOTS;
if(shots) await mkdir(shots,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try{
  const page=await browser.newPage({viewport:keyboard?{width:1280,height:720}:{width:916,height:442},hasTouch:!keyboard,isMobile:!keyboard,offline:true,deviceScaleFactor:keyboard?1:1.2});
  const errors=[],remote=[];
  const choose=target=>keyboard?target.click():target.tap();
  page.setDefaultTimeout(165000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url());});
  page.on('console',m=>{if(m.type()==='error'||/^\[metro\]/.test(m.text()))errors.push(m.text());});
  await page.addInitScript(hour=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,difficulty:'easy',quality:'low',resolution:.8,shadows:false,reflections:'off',clouds:false,
    timeMode:'fixed',timeOfDay:hour,weather:'clear',voiceAnnounce:false,
  })),test.hour);
  const shot=async id=>{if(shots)await page.screenshot({path:shots+'/'+test.name+'-'+id+'.png',animations:'disabled'});};
  const t0=Date.now();
  await page.goto(f.href,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('.mm-item');
  const menuMs=Date.now()-t0;
  await page.waitForFunction(()=>window.__bussim?.city&&!!document.querySelector('.mm-quick'));
  const readyMs=Date.now()-t0;
  await page.evaluate(async()=>{window.__bussim.garage.stop();await document.fonts.ready;});
  const menu=await page.locator('.mm-foot').textContent();
  assert(menu.startsWith(serviceCount+'公交线路'));assert.match(menu,/9地铁线路/);
  console.log({menu,menuMs,readyMs});
  await choose(page.locator('.mm-item').filter({hasText:'出车运营'}));
  await page.locator('.dp-search').fill(test.name);
  const row=page.locator('.ln-row[data-id="'+test.id+'"]');
  await choose(row);
  if (reverse) await choose(page.locator('.dp-dir-btn').nth(1));
  assert.deepEqual(await page.evaluate(()=>[window.__bussim.ui.cfg.lineId,!!window.__bussim.ui.cfg.rev]),[test.id,reverse]);
  const go=page.locator('.dp-sheet .gbtn.primary.big');
  const service=await page.locator('.sh-service').textContent();
  assert.match(service,/当前计划间隔/);
  assert(await go.evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight+1&&r.right<=innerWidth+1;}));
  await shot('选择线路');
  const launch=Date.now();
  await choose(go);
  await page.waitForFunction(()=>window.__bussim?.game?.traffic&&!!document.querySelector('#hud')&&!document.querySelector('#loading'));
  const playMs=Date.now()-launch;
  const brake=await page.evaluate(()=>{
    const b=window.__bussim;
    b.renderer.setAnimationLoop(null);
    return b.game.input.state.handbrake;
  });
  if(brake) {
    if(keyboard) await page.keyboard.press('f');
    else await page.locator('#hud [data-a=handbrake]').tap();
  }
  // 实际触控油门或按住 W，手动推进固定帧数，不直接篡改输入/车辆状态。
  let cdp;
  if(keyboard) await page.keyboard.down('w');
  else {
    const box=await page.locator('#hud .pedal.throttle').boundingBox();
    assert(box && box.width>0 && box.height>0);
    cdp=await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width*.5,y:box.y+box.height*.28}]});
  }
  const drive=await page.evaluate(()=>{
    const b=window.__bussim,g=b.game;
    b.renderer.setAnimationLoop(null);
    const i=g.input,p=g.phys,x=p.x,z=p.z;
    const inputSource=i.state.source;
    for(let t=0;t<105;t++)g.update(1/30);

    const speed=p.speed,dist=Math.hypot(p.x-x,p.z-z);
    g.rig.update(.033,p,g.mesh,p.steerAngle);
    b.renderer.render(g.scene,g.camera);
    return {inputSource,rev:g.rev,name:g.line.name,id:g.line.id,hour:g.tod,fleet:g.typeKey,stops:g.geo.stopAt.length,
      speed,dist,metro:g.metroOps?.trains.length,visible:g.metroView?.maxViews,
      headways:[7,8,9].map(id=>g.metroOps?.headway(id,g.tod)),cap:g.metroOps?.maxTrains,
      busPlans:g.traffic._busPlan.length,local:g.traffic.buses.length,offline:!navigator.onLine,
      phone:document.body.classList.contains('touch-on')};
  });
  if(keyboard) await page.keyboard.up('w');
  else await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  console.log(JSON.stringify({menuMs,readyMs,playMs,drive,errors,remote}));
  await shot('实际发车');
  assert.deepEqual([drive.id,drive.name,drive.hour],[test.id,test.name,test.hour]);
  assert.equal(drive.rev,reverse);
  assert.equal(drive.phone,!keyboard);
  assert.equal(drive.inputSource,keyboard?'keyboard':'touch');
  assert(drive.offline&&drive.speed>1&&drive.dist>1&&drive.stops>2);
  assert.equal(drive.busPlans,expectedDirections);
  assert(drive.local<=36&&drive.metro<=drive.cap&&drive.metro>40);
  assert.deepEqual(drive.headways,Array(3).fill(night?480:300));
  assert.deepEqual(errors,[]); assert.deepEqual(remote,[]);
} finally {await browser.close();}
