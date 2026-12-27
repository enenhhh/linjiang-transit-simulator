// Offline production HTML, real menu/taps/keyboard, fixed simulation time; not a real phone benchmark.
// BUSSIM_HTML can point to the historical bundle for --baseline. One context per invocation.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import { writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const baseline=process.argv.includes('--baseline'), diff=process.argv.find(a=>['easy','normal','hard'].includes(a))||'normal';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--js-flags=--expose-gc','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
 const p=await browser.newPage({viewport:{width:740,height:360},hasTouch:true,isMobile:true,offline:true}), errors=[],net=[],log={diff,baseline};
 p.on('pageerror',e=>{errors.push(e.message);console.error('PAGE:',e.message)});p.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url())}); p.setDefaultTimeout(180000);
 await p.addInitScript(diff=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'low',resolution:.5,viewScale:.5,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false,trafficDensity:.1,passengerRate:0,difficulty:diff,lineId:4,busByLine:{4:'t12'},controlMode:'touch'})),diff);
 const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
 log.bundleSHA256=createHash('sha256').update(readFileSync(url)).digest('hex'); url.search='debug'; await p.goto(url.href);await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
 await p.evaluate(()=>{const b=__bussim; b.garage.stop();Object.assign(b.settings,{maxCars:0,maxBikes:0,maxBuses:0,maxPeds:0});const r=b.renderer,o=r.setAnimationLoop.bind(r);r.setAnimationLoop=fn=>{if(!fn)o(null)}; window.drawCab=r.render.bind(r);r.render=()=>{};window.gc?.();});
 await p.locator('.mm-quick-btns .primary').tap();
 await p.waitForFunction(()=>__bussim.game?.clock && document.querySelector('#hud')&&!document.querySelector('#loading'));
 await p.evaluate(()=>{const g=__bussim.game;window.advance=(sec)=>{for(let t=0;t<sec-1e-7;t+=.05)g.update(.05)};
   window.board=()=>{const b=g._trolleyBoards[0];g.phys.reset(b.x,b.z,b.h,b.y,0);g.phys.edgeHint=null;g.trackRoute(b.x,b.z,true);advance(.05)};
   window.state=()=>({line:g.line.name,type:g.typeKey,diff:g.difficulty,gear:g.input.state.gear,park:g.input.state.handbrake,power:g.driverPower?.phase??null,poles:g.trolley.mode,
    speed:g.phys.speed,force:g.phys.driveForce,boards:g._trolleyBoards.length,bat:g.energy.soc,aux:g.energy.auxKW,
    hint:document.querySelector('[data-r=cabGuide]')?.textContent,wire:document.querySelector('[data-r=trolleyStatus]')?.textContent});
   advance(.3);});
 const state=()=>p.evaluate(()=>state()),advance=t=>p.evaluate(t=>advance(t),t),tap=r=>p.locator('[data-r='+r+']').tap();
 log.initial=await state();assert.equal(log.initial.diff,diff);assert.equal(log.initial.type,'t12');assert.equal(log.initial.line,'5路');
 console.error('Cab active:',JSON.stringify(log.initial));
 const cdp=await p.context().newCDPSession(p), pedal=async(t)=>{
   const box=await p.locator('[data-r=pthr]').boundingBox(); await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width*.5,y:box.y+box.height*.18}]});
   await advance(t); const result=await state(); await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await advance(.4);return result;
 };
 if(baseline||diff==='easy') {assert.equal(log.initial.gear,'D');assert.equal(log.initial.park,false);log.firstPedal=await pedal(.9);assert(log.firstPedal.speed>.2);}
 else {
   assert.equal(log.initial.power,'off');assert.equal(log.initial.gear,'N');assert(log.initial.park);assert.equal(log.initial.aux,0);
   log.coldPedal=await pedal(.9);assert(Math.abs(log.coldPedal.speed)<.02);assert.equal(log.coldPedal.force,0);
   await p.locator('[data-a=gear][data-p=D]').tap();assert.equal((await state()).gear,'N');
   if(await p.locator('[data-r=cabCompactState]').isVisible())await tap('cabState');
   await tap('cabStart');assert.equal((await state()).power,'off');assert.match(await p.locator('[data-r=toasts]').innerText(),/低压/);
   assert.equal(!!log.initial.hint,diff==='normal');
   const bounds=async(k)=>p.locator('[data-r='+k+']').evaluate(el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height,el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.outerHTML.slice(0,150)];});
   log.buttons={};for(const w of [640,740,844]){
    await p.setViewportSize({width:w,height:w===844?390:360});log.buttons[w]={};
    for(const k of ['cabPower','cabStart','trolleyPoles','thb','pthr']){const [x,y,a,b,hit,top]=await bounds(k);log.buttons[w][k]=[x,y,a,b,hit];assert(x>=0&&y>=0&&x+a<=w+.1&&hit,JSON.stringify({w,k,x,y,a,b,hit,top}));}
   }
   console.error('Touch targets verified:',Object.keys(log.buttons));
   await tap('cabPower');assert.equal((await state()).power,'aux');
   await tap('cabStart');assert.equal((await state()).power,'check');
   if(process.env.CAB_SHOT){await p.evaluate(()=>{const b=__bussim,g=b.game;g.hud(g.input.state,g.lane,g.city.edges[g.lane.edge]);g.rig.update(.04,g.phys,g.mesh,g.phys.steerAngle);window.gc?.();window.drawCab(g.scene,g.camera);});await p.screenshot({path:process.env.CAB_SHOT});}
   await advance(1.4);assert.equal((await state()).power,'check');
   await advance(.2);assert.equal((await state()).power,'ready');await p.locator('[data-a=gear][data-p=D]').tap();assert.equal((await state()).gear,'D');
   log.parkedPedal=await pedal(.7);assert(Math.abs(log.parkedPedal.speed)<.02);await tap('thb');
   log.readyPedal=await pedal(.9);assert(log.readyPedal.speed>.2);
 }
 await p.evaluate(()=>board());await advance(3.0);
 if(diff==='easy'&&!baseline){assert.equal((await state()).poles,'wired');}
 else {assert.equal((await state()).poles,'down');await tap('trolleyPoles');await advance(1.95);assert.equal((await state()).poles,'wired');}
 log.wired=await state();await p.keyboard.press('u');await advance(3.0);log.lowered=await state();assert.equal(log.lowered.poles,'down');
 if(!baseline && diff==='hard') assert(!/对准|可升杆|前方|标线/.test(log.lowered.wire));
 assert.deepEqual(errors,[]);assert.deepEqual(net,[]);log.errors=errors;log.httpRequests=net;
 console.log(JSON.stringify(log));if(process.env.REPORT_PATH)writeFileSync(process.env.REPORT_PATH,JSON.stringify(log,null,2));
}finally{await browser.close();}
