// Mobile control path on the packaged app. Optional nearby screenshots from the real game mesh.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
  const p=await browser.newPage({viewport:{width:1000,height:570},isMobile:true,hasTouch:true,offline:true});
  p.setDefaultTimeout(100000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,quality:'medium',resolution:.67,viewScale:.5,shadows:false,reflections:'static',clouds:false,
    timeMode:'fixed',timeOfDay:11,weather:'clear',voiceAnnounce:false,passengerRate:0,controlMode:'touch'
  })));
  const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
  url.search='debug';await p.goto(url.href);
  await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
  const key=process.env.BUS_DOOR_MODEL || 'e12';
  await p.evaluate(busType=>{
    const app=window.__bussim;
    app.ui.closeMenu();
    return app.start({lineId:app.city.lines[0].id,busType,difficulty:'normal',timeMode:'fixed',timeOfDay:11,weather:'clear'});
  },key);
  await p.waitForSelector('#hud');
  await p.evaluate(()=>window.__bussim.renderer.setAnimationLoop(null));
  const sample=()=>p.evaluate(()=>{
    const {game:g,THREE}=window.__bussim;
    for(let i=0;i<48;i++)g.update(1/30);
    const ud=g.mesh.userData;
    return {key:g.typeKey,modes:ud.doors.map(d=>d.mode),leaves:ud.doors.map(d=>d.leaves.length),
      frontGuide:ud.doors[0].leaves.every(l=>(l.pivot.position.z-l.base.z)*l.s>l.lw*.8),
      rearIn:ud.doors[1].leaves.every(l=>l.pivot.parent.worldToLocal(l.pivot.children[0].getWorldPosition(new THREE.Vector3())).x>l.base.x+l.lw*.38),progress:ud.doors.map((_,i)=>ud.getDoor(i)),
      inward:ud.doors[0].leaves.every(l=>l.pivot.parent.worldToLocal(l.pivot.children[0].getWorldPosition(new THREE.Vector3())).x>l.base.x+l.lw*.38),
      slide:ud.doors[1].leaves.every(l=>l.pivot.position.x<l.base.x-.10&&Math.abs(l.pivot.position.z-l.base.z)>.5)};
  });
  assert.deepEqual((await sample()).progress,[0,0]);
  const front=p.locator('[data-r=tdoor0]'), rear=p.locator('[data-r=tdoor1]');
  await front.tap();
  const a=await sample();
  const isShort=key==='b8';
  assert.deepEqual(a,{key,modes:['swing-in',isShort?'swing-in':'plug-slide'],leaves:isShort?[1,2]:[2,2],frontGuide:true,rearIn:false,progress:[1,0],inward:true,slide:false});
  await rear.tap();
  const b=await sample();
  assert.deepEqual(b,{...a,progress:[1,1],slide:!isShort,rearIn:isShort});
  if(process.env.BUS_DOOR_SHOTS){
    const out=process.env.BUS_DOOR_SHOTS;await mkdir(out,{recursive:true});
    for(const [name,index,eye,target,fov] of [
      ['front-in',0,[-2.65,1.81,1.32],[-.73,1.55,.01],57],
      ['rear-slide',1,[-3.35,1.74,1.3],[-1.13,1.51,.02],54],
    ]){
      const base64=await p.evaluate(([i,eye,target,fov])=>{
        const {game:g,renderer:r,THREE}=window.__bussim;
        const localZ=g.mesh.userData.doorLocal[i].z;
        const point=([x,y,z])=>g.mesh.localToWorld(new THREE.Vector3(x,y,z+localZ));
        const c=new THREE.PerspectiveCamera(fov,1320/820,.045,600);
        c.position.copy(point(eye));c.lookAt(point(target));
        r.setPixelRatio(1);r.setSize(1320,820,false);r.render(g.scene,c);
        return r.domElement.toDataURL().split(',')[1];
      },[index,eye,target,fov]);
      await writeFile(out+'/'+name+'.png',Buffer.from(base64,'base64'));
    }
  }
  await front.tap();await rear.tap();
  assert.deepEqual((await sample()).progress,[0,0]);
  assert.deepEqual(errors,[]);
  console.log('PASS mobile tap: '+key+' both doors open with the correct motion and leaf count, then close independently.');
} finally {await browser.close();}
