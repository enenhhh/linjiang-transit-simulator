// Run after building the exact offline release. Uses real station geometry and the same interact action as E/touch.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
  const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(180000);
  const issues=[], remote=[];
  p.on('pageerror',e=>issues.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url())});
  await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,quality:'low',resolution:.5,shadows:false,reflections:'off',clouds:false
  })));
  const uri=process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html',import.meta.url);
  uri.search='debug';
  await p.goto(uri.href);
  await p.waitForFunction(()=>window.__bussim?.city && document.querySelector('.mm-quick'));
  const result=await p.evaluate(async ()=>{
    const b=window.__bussim; b.garage.stop(); b.ui.closeMenu();
    await b.startExplore(); b.renderer.setAnimationLoop(null);
    const g=b.explore, stop=g.city.metro.stations.find(s=>s.name==='南门');
    if (!g.enterMetroStation(stop.id,0)) throw Error('Failed to enter 南门');
    const m=g.metroHook;
    const lift=m.sw.lifts.find(e=>e.spec.purpose==='platform' && e.spec.lineId===2);
    if (!lift) throw Error('No platform lift');
    m.ticket={sid:stop.id,time:0,tod:g.tod};
    const q=lift.F.P(2.1,0), starting=lift.spec.from.y, target=lift.spec.to.y;
    Object.assign(g.player,{x:q[0],z:q[1],y:starting,v:0});
    const sample=m.sw.stand(q[0],q[1],starting,null) || m.sw.sample(q[0],q[1],starting,null);
    if (!sample) throw Error('The calling area is not walkable');
    m.cur=sample.cell;
    const tick=()=>m.update(g,.05,false);
    const until=(f,label,lim=1200)=>{
      for(let n=0;n<lim;n++){tick();if(f())return n;}
      throw Error(label+': '+JSON.stringify({phase:lift.phase,y:g.player.y,kind:m.cur?.kind}));
    };
    const act=()=>m.action(g,'interact');
    act();
    until(()=>lift.phase==='open','door did not open');
    act();
    until(()=>!m.lifts.walk && m.cur.kind==='lift' && Math.hypot(g.player.x-lift.spec.from.x,g.player.z-lift.spec.from.z)<.35,'failed to board');
    act();
    until(()=>lift.phase==='moving','car did not depart');
    const sampleY=[];
    until(()=>{sampleY.push(g.player.y);return lift.phase==='open'&&Math.abs(g.player.y-target)<.25;},'car did not reach target');
    act();
    until(()=>!m.lifts.walk && m.cur.kind!=='lift' && Math.abs(g.player.y-target)<.25,'failed to exit');
    return {starting,target,sampleY,level:m.cur.level,balance:m.balance,inside:m.space};
  });
  assert(Math.abs(result.starting-result.target)>2);
  assert.equal(result.inside,'station');
  assert.equal(result.balance,100);
  const continuous=result.sampleY.slice(1).map((y,i)=>Math.abs(y-result.sampleY[i]));
  assert(result.sampleY.length>=20 && continuous.some(d=>d>.015) && Math.max(...continuous)<.30);
  assert.deepEqual(issues,[]);
  assert.deepEqual(remote,[]);
  console.log('Nanmen lift: real offline mobile scene, smooth floor traversal, opens at both stops, leaves cabin without fare mutation',JSON.stringify({starting:result.starting,target:result.target,frames:result.sampleY.length,level:result.level}));
} finally {await browser.close();}
