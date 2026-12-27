import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import { chromium } from 'playwright';
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--js-flags=--expose-gc','--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
 const p=await b.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
 p.setDefaultTimeout(160000);
 const bad=[], reqs=[];
 p.on('pageerror',e=>bad.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url())) reqs.push(r.url());});
 await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'low',viewScale:.5,resolution:.5,shadows:false,reflections:'off',clouds:false,passengerRate:0,trafficDensity:.15,difficulty:'normal'})));
 const file=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);file.search='debug';await p.goto(file.href);
 await p.waitForFunction(()=>window.__bussim?.city && !!document.querySelector('.mm-quick'));
 await p.evaluate(saveRender=>{const b=__bussim;b.garage.stop();const r=b.renderer,o=r.setAnimationLoop.bind(r);r.setAnimationLoop=f=>{if(!f)o(null)};if(!saveRender)r.render=()=>{};window.gc?.();},!!process.env.EVIDENCE);
 await p.evaluate(()=>Object.assign(__bussim.settings,{quality:'low',resolution:.6,shadows:false,reflections:'off',clouds:false,passengerRate:0,maxCars:0,maxPeds:0,maxBuses:0,maxBikes:0}));
 const start=async(origin)=>{
   await p.getByText('出车运营',{exact:true}).tap();
   await p.locator('.dp-search').fill('1路');
   await p.locator('.ln-row').filter({hasText:/^1路/}).first().tap();
   await p.locator('.dp-dir-btn').first().tap();
   await p.getByRole('button',{name:origin,exact:true}).tap();
   assert.equal(await p.getByRole('button',{name:origin,exact:true}).getAttribute('aria-pressed'),'true');
   if(process.env.EVIDENCE && origin==='公交场站')await p.screenshot({path:process.env.EVIDENCE+'/dispatch.png'});
   await p.getByRole('button',{name:'发车',exact:true}).tap();
   await p.waitForFunction(()=>__bussim.game?.clock && !!document.querySelector('#hud') && !document.querySelector('#loading'));
   await p.evaluate(()=>{
    const g=__bussim.game;
    window.cabIdentity=g.driverPower;
    __bussim.renderer.setAnimationLoop(null);
    window.same=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
    window.at=(x)=>{
      g.phys.reset(x.x,x.z,x.h,x.y,x.pitch); g.phys.edgeHint=null;
      g.trackRoute(x.x,x.z,true); g.update(.03);
    };
    window.last=()=>{
      g.stopIdx=g.geo.stopAt.length-1;
      const a=g.geo.stopAt.at(-1), pt=g.pointAt(a.s);
      at(pt);
      if (!g.dockOk) throw Error('not docked '+JSON.stringify({pt,a,lane:g.lane,off:g.routeS-a.s}));
      g.toggleDoor(1); for(let i=0;i<43;i++)g.update(.067);
      if (!g.docked?.dwellDone) throw Error('dwell not done');
      g.toggleDoor(1); for(let i=0;i<30&&!g.paused&&!g.ended;i++)g.update(.067);
      return {x:g.phys.x,z:g.phys.z,serv:g.stopsServed};
    };
   });
   // Exercise real normal-mode cold start before testing same-bus continuation.
   await p.locator('[data-r=cabPower]').tap();await p.locator('[data-r=cabStart]').tap();
   await p.evaluate(()=>{const g=__bussim.game;for(let i=0;i<65;i++)g.update(.05);});
   assert.equal(await p.evaluate(()=>__bussim.game.driverPower.phase),'ready');
   await p.locator('[data-a=gear][data-p=D]').tap();await p.locator('[data-r=thb]').tap();
 };
 await start('公交场站');
 const dep=await p.evaluate(()=>{
  const g=__bussim.game, t=g.transfer;
  if(!t) throw Error('depot did not start');
  const initial={phase:t.kind,from:t.depot.name,name:g.line.name,pos:same(g.phys,t.bay),next:g.nextStopId(),span:t.geo.length};
  g.input.state.throttle=0; g.input.touch.throttle=.6; g.input.state.source='touch';
  for(let i=0;i<20;i++)g.update(.035);
  g.input.touch.throttle=0;
  const moved=same(g.phys,t.bay);
  at(t.target);
  return {...initial,moved,power:g.driverPower.phase,gear:g.input.state.gear,park:g.input.state.handbrake,service:!g.transfer,first:g.nextStopId(),direction:g.rev};
 });
 console.log(dep); assert.equal(dep.phase,'out'); assert.equal(dep.name,'1路'); assert.equal(dep.power,'ready');assert.equal(dep.gear,'D');assert.equal(dep.park,false);assert(dep.pos<3); assert(dep.moved>.1); assert(dep.service && dep.first!=null && !dep.direction);
 const end1=await p.evaluate(()=>last());
 const dial=p.getByRole('dialog');
 await dial.waitFor();
 assert.deepEqual(await dial.locator('button').evaluateAll(bs=>bs.map(b=>b.dataset.choice)),['continue','return','finish']);
 await p.keyboard.press('Escape');
 assert(await dial.isVisible());
 const modal=await dial.boundingBox(); assert(modal.x>=1&&modal.y>=1&&modal.x+modal.width<=844&&modal.y+modal.height<=390);
 if(process.env.EVIDENCE)await p.screenshot({path:process.env.EVIDENCE+'/terminal.png'});
 await dial.getByRole('button',{name:/继续下行/}).tap();
 const turn=await p.evaluate(({x,z,serv})=>{
   const g=__bussim.game,t=g.transfer;
   if(!t)throw Error('missing turn connector');
   const continuity=same(g.phys,{x,z}), old=g.rev, newRev=t.rev, length=t.geo.length;
   at(t.target);
   return {continuity,old,newRev,length,sameCab:g.driverPower===cabIdentity&&g.driverPower.ready&&g.input.state.gear==="D"&&!g.input.state.handbrake,now:g.rev,doors:g.doorOpen,served:g.stopsServed===serv,phase:g.transfer?.kind||null,paused:g.paused};
 },end1);
 console.log(turn); assert(turn.sameCab && turn.continuity<.01 && !turn.old && turn.newRev && turn.now && turn.served && !turn.phase && !turn.paused); assert(turn.doors.every(x=>!x));
 const end2=await p.evaluate(()=>last());
 await dial.waitFor(); assert.deepEqual(await dial.locator('button').evaluateAll(bs=>bs.map(b=>b.dataset.choice)),['return','finish']);
 await dial.getByRole('button',{name:/继续回厂/}).tap();
 const park=await p.evaluate(({x,z})=>{
  const g=__bussim.game,t=g.transfer;
  if(t?.kind!=='in') throw Error('missing yard connector');
  const continuity=same(g.phys,{x,z});
  at(t.depot.gate); const atGate=g.ended;
  at({...t.bay,h:t.bay.h+Math.PI}); const wrong=g.ended;
  at(t.bay);
  return {continuity,atGate,wrong,ended:g.ended,place:t.depot.name};
 },end2);
 console.log(park); assert(park.continuity<.01&&!park.atGate&&!park.wrong&&park.ended);
 await p.evaluate(()=>__bussim.quitToMenu());
 await start('线路起点');
 assert(await p.evaluate(()=>!__bussim.game.transfer));
 await p.evaluate(()=>last()); await dial.waitFor();
 await dial.getByRole('button',{name:/立即结束/}).tap();
 assert(await p.evaluate(()=>__bussim.game.ended&&!__bussim.game.transfer));
 assert.deepEqual(bad,[]); assert.deepEqual(reqs,[]);
 console.log('Phone-sized offline browser: two start locations; live terminal controls; no teleport on selection; parking and direct settlement.');
} finally { await b.close(); }
