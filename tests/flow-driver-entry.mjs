// The user-facing driver menu, an actual road berth, front/rear controls, and HUD carrier count.
// A controlled 3-person OD cohort is added at the origin to isolate the door interlock.
import assert from 'node:assert/strict'; import {chromium} from 'playwright';import{pathToFileURL}from'node:url';import{resolve}from'node:path';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--use-angle=swiftshader']});
try{
const p=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true,offline:true});p.setDefaultTimeout(150000);
const errs=[],net=[];p.on('pageerror',e=>errs.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url());});
const url=pathToFileURL(resolve(process.argv[2]||'dist_single/index.html'));url.search='debug';await p.goto(url.href);
await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
await p.evaluate(()=>{const a=__bussim;Object.assign(a.settings,{quality:'low',resolution:.65,shadows:false,clouds:false,reflections:'off',passengerRate:0,maxCars:0,maxBikes:0,maxBuses:0,maxPeds:0,timeOfDay:8,timeMode:'fixed',timeScale:1});
 const r=a.renderer,set=r.setAnimationLoop.bind(r);r.setAnimationLoop=f=>{if(f)window.holdLoop=f;else set(null);};});
await p.getByText('出车运营',{exact:true}).tap();await p.locator('.dp-search').fill('102路');await p.locator('.ln-row').filter({hasText:/^102路/}).first().tap();
await p.locator('.dp-dir-btn').first().tap();await p.getByRole('button',{name:'线路起点',exact:true}).tap();
await p.getByRole('button',{name:'发车',exact:true}).tap();await p.waitForFunction(()=>__bussim.game?.clock&&document.querySelector('#hud')&&!document.querySelector('#loading'));
const rs=await p.evaluate(async()=>{
 const g=__bussim.game,s=g.passengers,b=g.bus,seq=g.line.stops;
 const step=(n)=>{for(let i=0;i<n;i++)g.update(.08);};
 step(1);const f=s.flow,stop='bus:'+seq[0],to='bus:'+seq.at(-1),service='bus:'+g.line.id+':1';
 const where=g.pointAt(g.geo.stopAt[0].s);g.phys.reset(where.x,where.z,where.h,where.y,where.pitch);g.phys.edgeHint=null;g.trackRoute(where.x,where.z,true);step(2);
 if(!g.dockOk)throw Error('not at a real berth');
 const before=s._waitFor(b,seq[0]);f.add({from:stop,to,count:3,departSec:f.now,purpose:'fixture',profile:{maxWaitSec:9000,maxWalkM:0}});f._flush();
 for(let i=0;i<120;i++){step(1);await new Promise(ok=>setTimeout(ok,12));if(s._waitFor(b,seq[0])>=3+before)break;}
 const queued=s._waitFor(b,seq[0]);if(queued<3+before)throw Error('controlled routed cohort not ready '+JSON.stringify(f.snapshot().planner));
 g.toggleDoor(1);step(35);const rearOnly=b.passengers.length;
 g.toggleDoor(0);for(let i=0;i<600&&b.passengers.length<3;i++)step(1);
 const onboard=b.passengers.length,hud=s.onboardStats(b);return {mode:g.line.name,stop:g.city.stops[seq[0]].name,queued,rearOnly,onboard,seated:hud.seated,standing:hud.standing,carried:g.carried,worker:!!f.worker,remaining:s._waitFor(b,seq[0]),manifestMatches:b.passengers.every(r=>r.dest===seq.at(-1)),logical:f.live.bus};
});
assert.equal(rs.mode,'102路');assert.equal(rs.rearOnly,0);assert.equal(rs.carried,3);assert.equal(rs.onboard,3);assert.equal(rs.remaining,0);assert.equal(rs.logical,3);assert(rs.manifestMatches);assert.deepEqual(errs,[]);assert.deepEqual(net,[]);console.log(JSON.stringify({...rs,pageErrors:errs,external:net}));
}finally{await browser.close();}
