// Trace the actual offline build at phone-landscape sizes. Baseline comparison
// accepts the original 1702 build; no device FPS claims are made here.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const baseline=process.argv.includes('--baseline');
const field=process.argv.includes('--ordinary')?{type:'e12',line:0}: {type:'t12',line:4};
const diff=process.argv.includes('--hard')?'hard':process.argv.includes('--easy')?'easy':'normal';
const output=process.env.EVIDENCE_DIR;
const W=[[640,360],[740,360],[844,390]];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--js-flags=--expose-gc','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try{
 const p=await browser.newPage({viewport:{width:740,height:360},hasTouch:true,isMobile:true,offline:true});
 const errors=[],net=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error('PAGE:',e.message)});
 p.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url())});
 p.setDefaultTimeout(120000);
 await p.addInitScript(({type,line,diff})=>{let x=13584969;Math.random=()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/2**32};
 localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'low',resolution:.65,viewScale:.56,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false,trafficDensity:.1,passengerRate:0,difficulty:diff,lineId:line,busByLine:{[line]:type},controlMode:'touch'}));},{...field,diff});
 const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
 const log={bundle:createHash('sha256').update(readFileSync(url)).digest('hex'),...field,diff};
 url.search='debug';await p.goto(url.href);await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
 await p.evaluate(()=>{const b=__bussim;b.garage.stop();Object.assign(b.settings,{maxCars:0,maxBikes:0,maxBuses:0,maxPeds:0});const r=b.renderer,o=r.setAnimationLoop.bind(r);r.setAnimationLoop=fn=>{if(!fn)o(null)};window.drawCab=r.render.bind(r);r.render=()=>{};window.gc?.();});
 await p.locator('.mm-quick-btns .primary').tap();
 await p.waitForFunction(()=>__bussim.game?.clock&&document.querySelector('#hud')&&!document.querySelector('#loading'));
 await p.evaluate(()=>{const g=__bussim.game;
  window.advance=(sec)=>{for(let t=0;t<sec-1e-7;t+=.05)g.update(.05)};
  window.stageBoard=()=>{const b=g._trolleyBoards[0];g.phys.reset(b.x,b.z,b.h,b.y,0);g.phys.edgeHint=null;g.trackRoute(b.x,b.z,true);advance(.05)};
  window.paint=()=>{g.hud(g.input.state,g.lane,g.city.edges[g.lane.edge]);g.rig.update(.06,g.phys,g.mesh,g.phys.steerAngle);window.drawCab(g.scene,g.camera)};
  window.readCab=()=>({line:g.line.name,type:g.typeKey,gear:g.input.state.gear,park:g.input.state.handbrake,power:g.driverPower.phase,poles:g.trolley?.mode,brake:g.input.touch.brake,throttle:g.input.touch.throttle,
     speed:g.phys.speed,force:g.phys.driveForce,door:g.doorT[0],wheel:g.input.touch.wheelAngle,tray:g.ui.r.cabPanel.open,hasTrolley:!g.ui.r.trolleyPanel.hidden});
  advance(.3);});
 const adv=t=>p.evaluate(t=>advance(t),t);
 const state=()=>p.evaluate(()=>readCab());
 const layout=()=>p.evaluate(()=>{
   const ids=['cabPanel','cabState','cabPower','cabStart','cabGuide','trolleyPanel','trolleyStatus','trolleyPoles','thb','pthr','pbrake','wheel','moreBtn'];
   const selectors=Object.fromEntries(ids.map(id=>[id,'[data-r='+id+']']));
   Object.assign(selectors,{cabStrip:'.cab-strip',nextStop:'.next-stop',turn:'[data-r=turn]',toasts:'.toasts',routeGear:'[data-a=gear][data-p=D]',summaryHint:'[data-r=cabHint]',poleCue:'[data-r=cabFeed]',moreTray:'.more-tray',speed:'.speed-hud',indicators:'.tbtns.indicators'});
   return Object.fromEntries(Object.entries(selectors).map(([k,s])=>{const el=document.querySelector(s);if(!el||!el.checkVisibility({visibilityProperty:true,opacityProperty:true}))return[k,null];const r=el.getBoundingClientRect(), {x,y,width:w,height:h}=r;
     const checks=[[.5,.5],[.1,.1],[.9,.1],[.1,.9],[.9,.9]].map(([a,b])=>el.contains(document.elementFromPoint(x+w*a,y+h*b)));
     return[k,{x,y,w,h,checks,text:el.textContent.trim().slice(0,90)}];}));
 });
 const shot=async(name,key)=>{
   if(output){
     await p.evaluate(async()=>{await new Promise(requestAnimationFrame);paint();await new Promise(requestAnimationFrame);paint();});
     await p.screenshot({path:output+'/'+name+'.png',timeout:120000});
   }
   log[key]=await layout();
 };
 log.initial=await state(); console.error('Cab',JSON.stringify(log.initial)); assert.equal(log.initial.type,field.type);
 for(const [width,height] of W){await p.setViewportSize({width,height});await shot('start-'+width,'start'+width)}
 if(!baseline){
   const cab=p.locator('[data-r=cabPanel]'), tap=r=>p.locator('[data-r='+r+']').tap();
   const button=(selector)=>p.locator(selector).tap();
   const hit=(entry, key, width, height, safe, size=0)=>{
     assert(entry?.w>=size && entry.h>=size,JSON.stringify({key,width,height,entry}));
     assert(entry.x>=safe.l && entry.y>=safe.t && entry.x+entry.w<=width-safe.r+.1 && entry.y+entry.h<=height-safe.b+.1,JSON.stringify({key,width,height,safe,entry}));
     assert(entry.checks[key==='wheel'?0:1]&&(key==='wheel'||entry.checks.every(Boolean)),JSON.stringify({key,width,height,safe,entry}));
   };
   const verify=(m,w,h,safe,drawer)=>{
     for(const k of ['cabState','pthr','pbrake','thb','routeGear','moreBtn','wheel'])hit(m[k],k,w,h,safe,k==='cabState'?44:0);
     assert.equal(!!m.cabPower,drawer); assert.equal(!!m.cabStart,drawer);
     if(drawer)for(const k of ['cabPower','cabStart'])hit(m[k],k,w,h,safe,44);
     if(field.type==='t12')hit(m.trolleyPoles,'trolleyPoles',w,h,safe,44);
     else assert.equal(m.trolleyPoles,null);
   };
   assert(!log.initial.tray,JSON.stringify(log.initial));
   const normal={l:0,r:0,t:0,b:0}, inset={l:34,r:34,t:7,b:18};
   for(const [width,height] of W){
     console.error('Checking folded and expanded',width,height);
     await p.setViewportSize({width,height});
     verify(await layout(),width,height,normal,false);
     await tap('cabState');
     await shot('open-'+width,'open'+width);verify(log['open'+width],width,height,normal,true);
     await tap('cabState');
   }
   for(const [width,height] of [[568,320],...W]){
     await p.setViewportSize({width,height});
     await p.evaluate(({l,r,t,b})=>{for(const [k,v] of Object.entries({sal:l,sar:r,sat:t,sab:b}))document.documentElement.style.setProperty('--'+k,v+'px');},inset);
     verify(await layout(),width,height,inset,false);
     await tap('cabState');
     log['notch'+width]=await layout(); verify(log['notch'+width],width,height,inset,true);
     await tap('cabState');
     await p.evaluate(()=>{for(const k of ['sal','sar','sat','sab'])document.documentElement.style.removeProperty('--'+k);});
   }
   await p.setViewportSize({width:740,height:360});
   const cdp=await p.context().newCDPSession(p);
   const box=r=>p.locator('[data-r='+r+']').boundingBox();
   const touch=async(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
   const wheel=await box('wheel'), throttle=await box('pthr'), brake=await box('pbrake');
   const at=(r,x,y,id=0)=>({x:r.x+r.width*x,y:r.y+r.height*y,id});
   const hold=async(kind)=>{const right=kind==='brake'?brake:throttle;
     await touch('touchStart',at(wheel,.18,.7,1),at(right,.5,.3,2));
     await touch('touchMove',at(wheel,.15,.24,1),at(right,.5,.3,2));
     await adv(kind==='throttle'?1.65:1.05); const res=await state(); await touch('touchEnd'); await adv(.2); return res;
   };
   if(diff==='easy'){
     assert.equal(log.initial.power,'ready');assert.equal(log.initial.gear,'D');assert(!log.initial.park);
   }else{
     assert.equal(log.initial.power,'off');assert.equal(log.initial.gear,'N');assert(log.initial.park);
     log.cold=await hold('throttle');assert(log.cold.throttle>.5);assert(Math.abs(log.cold.wheel)>20);
     assert.equal(log.cold.force,0);
     await tap('cabState'); await tap('cabStart');assert.equal((await state()).power,'off');
     assert.match(await p.locator('.toasts').innerText(),/低压/);
     await tap('cabPower');assert.equal((await state()).power,'aux');assert((await state()).tray);
     await tap('cabStart');assert.equal((await state()).power,'check');assert((await state()).tray);
     await adv(2.2);assert.equal((await state()).power,'ready');
     await button('.gear-sel [data-p=D]');assert.equal((await state()).gear,'D');
     await tap('thb'); await adv(.1);assert(!(await state()).tray);
   }
   await tap('cabState');assert((await state()).tray); // can recall while READY
   log.drive=await hold('throttle');assert(log.drive.speed>.5);assert(Math.abs(log.drive.wheel)>20);assert(log.drive.throttle>.5);
   await adv(.3);assert(!(await state()).tray); 
   log.braking=await hold('brake');assert(log.braking.brake>.5);assert(log.braking.speed<log.drive.speed);
   await adv(.1);assert.equal((await state()).brake,0);
   await tap('cabState');assert((await state()).tray);
   await p.locator('.minimap-shell').tap();assert(!await cab.isVisible());assert((await state()).tray===false);
   await button('[data-m=close]');assert(await cab.isVisible());
   await tap('cabState');await tap('moreBtn');assert(!(await state()).tray);
   await tap('moreBtn');
   if(field.type==='t12'){
     await p.evaluate(()=>stageBoard()); await adv(diff==='easy'?3:.2);
     if(diff!=='easy'){
       assert.equal((await state()).poles,'down');
       await tap('trolleyPoles');assert.equal((await state()).poles,'raising');
       await adv(2.3);
     }
     log.wired=await state(); assert.equal(log.wired.poles,'wired');
     await shot('wired-740','wiredHUD');assert.match(log.wiredHUD.poleCue.text,/线网供电/);
     await tap('trolleyPoles');assert.equal((await state()).poles,'lowering');
     await adv(2.4);log.lowered=await state();assert.equal(log.lowered.poles,'down');
     assert.match((await layout()).poleCue.text,/车载电池|可升杆/);
   }
   await button('.dock [data-a=camera]');
   await adv(.1);assert(await cab.isVisible());
   assert.deepEqual(errors,[]);assert.deepEqual(net,[]);
 }
 log.errors=errors; log.httpRequests=net;
 if(output)writeFileSync(output+'/measure.json',JSON.stringify(log,null,2));
 console.log(JSON.stringify(log));
}finally{await browser.close();}
