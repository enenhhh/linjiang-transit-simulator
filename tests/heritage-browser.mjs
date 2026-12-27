// npm run build:single && CHROMIUM_PATH=... HERITAGE_SHOTS=... node tests/heritage-browser.mjs
// 实际离线触控出车并截取真实车身与内饰。只移动拍摄相机，不改模型、材质或场景。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir,writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const out=process.env.HERITAGE_SHOTS;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
try{
  const p=await browser.newPage({viewport:{width:916,height:442},deviceScaleFactor:1.4,isMobile:true,hasTouch:true,offline:true});
  p.setDefaultTimeout(180000);
  const errors=[],remote=[];
  p.on('pageerror',e=>{console.error(e);errors.push(e.message);});
  p.on('console',m=>{if(m.type()==='error'||m.text().startsWith('[garage]'))errors.push(m.text());});
  p.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url());});
  await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,difficulty:'easy',quality:'medium',resolution:1,shadows:true,reflections:'off',clouds:false,
    timeMode:'fixed',timeOfDay:10,weather:'clear',voiceAnnounce:false,
  })));
  const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
  url.search='debug';await p.goto(url.href);
  await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
  await p.locator('.mm-item').filter({hasText:'出车运营'}).tap();
  const cfg=()=>p.evaluate(()=>window.__bussim.ui.cfg.busType);
  const tapType=async label=>p.locator('.sh-fleet button').filter({hasText:label}).tap();
  const choose=async(label,expected)=>{
    await p.locator('.dp-search').fill(label);
    await p.locator('.ln-row').filter({hasText:label}).first().tap();
    assert.equal(await cfg(),expected);
    const offerings=await p.locator('.sh-fleet').innerText();
    assert.match(offerings,/复古铛铛车/);assert.match(offerings,/双层观光/);
    await tapType('双层观光');assert.equal(await cfg(),'d11');
    await tapType('复古铛铛车');assert.equal(await cfg(),'r10');
    await p.waitForFunction(()=>window.__bussim.garage.bus?.userData.typeKey==='r10');
  };
  await choose('游2','d11');
  await choose('游1','r10');
  if(out) await p.screenshot({path:out+'/dispatch.png'});
  const paint=await p.evaluate(()=>window.__bussim.garage.bus.userData.wrapId);
  await p.locator('.dp-sheet .gbtn.primary.big').tap();
  await p.waitForFunction(()=>window.__bussim.game?.traffic&&!document.querySelector('#loading'));
  const status=await p.evaluate(async width=>{
    const b=window.__bussim,g=b.game,r=b.renderer;
    r.setAnimationLoop(null);
    await document.fonts.ready;
    for(let j=0;j<4;j++)g.update(1/30);
    const bus=g.mesh,ud=bus.userData;
    bus.updateMatrixWorld(true);
    const cam=g.camera;
    r.setPixelRatio(1);r.setSize(width,width*9/16,false);
    cam.aspect=16/9;cam.clearViewOffset();cam.near=.045;
    window.coachShot=([pos,look,fov])=>{
      const point=a=>bus.localToWorld(new b.THREE.Vector3(...a));
      cam.position.copy(point(pos));cam.lookAt(point(look));cam.fov=fov;cam.updateProjectionMatrix();cam.updateMatrixWorld();
      r.render(g.scene,cam);
      return r.domElement.toDataURL('image/png').split(',')[1];
    };
    return {line:g.line.name, key:g.typeKey,model:ud.type.name,doors:ud.doorLocal.length,seats:ud.seats.length,
      drive:ud.type.drive,poles:ud.hasPoles,wrapId:ud.wrapId,lamps:ud.lamps.interior[0].userData.pendantCount,offline:!navigator.onLine};
  },Number(process.env.SHOT_WIDTH||1440));
  console.log(status);
  assert.equal(status.line,'游1');assert.equal(status.key,'r10');assert.equal(status.drive,'evR');assert.equal(status.wrapId,paint);
  assert(!status.poles&&status.offline&&status.doors===2&&status.lamps>=5);
  if(out) {
    const shot=async(name,spec)=>{const bytes=await p.evaluate(s=>window.coachShot(s),spec);await writeFile(out+'/'+name+'.png',Buffer.from(bytes,'base64'));};
    const frames={
      front:[[8.7,2.18,9.9],[0,1.53,1.48],34],
      side:[[11.7,2.1,6.1],[0,1.59,.62],31.8],
      road:[[-10.4,1.8,8.4],[0,1.6,1.13],34],
      face:[[.56,1.3,9.3],[0,1.67,4.4],47],
      cabin:[[.03,2.075,-3.55],[-.019,1.97,2.02],78],
      back:[[.05,1.99,2.82],[.0,1.91,-4.2],77],
    };
    for(const [name,spec]of Object.entries(frames))await shot(name,spec);
    await p.evaluate(()=>{const g=window.__bussim.game;g.updateLights({...g.input.state,lightMode:'on'},g.input.state);});
    await shot('saloon',[[.03,2.08,-3.37],[0,1.91,2.3],72]);
    await shot('saloon-wide',[[-.105,2.18,-4.115],[0,2.01,1.4],75]);
    await shot('saloon-back',[[.04,2.055,2.646],[0,1.98,-3.66],75]);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
  console.log('PASS offline touchscreen 游1/游2 mixed bus menu → real route, model and cabin');
}finally{await browser.close();}
