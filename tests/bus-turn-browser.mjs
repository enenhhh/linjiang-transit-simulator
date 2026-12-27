// After npm run build:single, CHROMIUM_PATH=/path/to/chromium node tests/bus-turn-browser.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
const b = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist'] });
try {
  const p = await b.newPage({viewport:{width:740,height:320},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(150000);
  const errors=[],requests=[];
  p.on('pageerror',e=>errors.push(e.message)); p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url());});
  const u=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
  u.search='debug'; await p.goto(u.href);
  await p.waitForFunction(()=>window.__bussim?.city && !!document.querySelector('.mm-quick'));
  await p.evaluate(()=>Object.assign(window.__bussim.settings,{quality:'low',resolution:.65,shadows:false,reflections:'off',clouds:false}));
  await p.locator('.mm-duty-entry').tap(); await p.locator('[data-duty="community-am"]').tap();
  await p.waitForFunction(()=>window.__bussim?.game?.duty && !document.querySelector('#loading'));
  const left=await p.evaluate(()=>{
    const b=window.__bussim, g=b.game; b.renderer.setAnimationLoop(null);
    g.input.trigger('cabPower');g.input.trigger('cabStart');
    for(let i=0;i<60;i++)g.update(.05);
    if(!g.driverPower.ready)throw Error('cab not ready');
    g.input.shift('D');g.input.trigger('handbrake',false);
    window.turnTrial=s=>{
      const pt=g.pointAt(s);
      g.stopIdx=1; g.routeS=s; g.routeIdx=g.idxAt(s); g.docked=null;
      g.phys.reset(pt.x,pt.z,pt.h,pt.y,pt.pitch); g.phys.speed=7;
      g.trackRoute(pt.x,pt.z);
      g.lane=g.city.nearestLane(pt.x,pt.z,pt.y); g.lastLane=null;
      g.dashT=0; g.update(.01); g.rig._init=false;
      g.rig.update(.05,g.phys,g.mesh,g.phys.steerAngle);
      g.updateMirror(.2); b.renderer.render(g.scene,g.camera);
      const r=g.ui.r, rect=e=>e.getBoundingClientRect(), box=rect(r.turn);
      return { label:r.turnt.textContent, road:r.turnroad.textContent, dist:r.turnd.textContent, near:r.turn.classList.contains('near'),
        fits:r.turnroad.scrollWidth<=r.turnroad.clientWidth+1 && box.width>0 && box.right<innerWidth && box.y>=rect(r.nsname).bottom };
    };
    return window.turnTrial(340);
  });
  console.log('Community 7 live HUD:',left);
  assert(left.near && left.fits && left.label==='左转' && left.road==='浣花东路' && left.dist==='50米');
  if (process.env.TURN_PNG) await p.screenshot({path:process.env.TURN_PNG});
  const right=await p.evaluate(()=>window.turnTrial(435));
  console.log('Next turn:',right);
  assert(right.near && right.fits && right.label==='右转' && right.road==='新华路');
  const hidden=await p.evaluate(()=>{
    const g=window.__bussim.game; g.phys.speed=0; g.input.shift('R'); g.hud(g.input.state,g.lane,g.city.edges[g.lane.edge]);
    return getComputedStyle(g.ui.r.turn).display;
  });
  assert.equal(hidden,'none'); assert.deepEqual(errors,[]); assert.deepEqual(requests,[]);
  console.log('Offline HUD, adjacent left/right, reversing, and mobile layout OK');
} finally {await b.close();}
