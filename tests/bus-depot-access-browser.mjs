// npm run build:single && CHROMIUM_PATH=/tmp/chromium node tests/bus-depot-access-browser.mjs
// Real city in the shipped offline menu. Replay at the west depot with a car
// controlled by the actual road driver, not a stationary obstacle.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const url=process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html',import.meta.url);
url.search='debug';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
  const p=await browser.newPage({viewport:{width:930,height:540},offline:true});
  p.setDefaultTimeout(180000);
  const errors=[], requests=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url());});
  await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    quality:'low',resolution:.55,shadows:false,reflections:'off',clouds:false,volMaster:0,
    timeMode:'fixed',timeOfDay:10,rev:11
  })));
  await p.goto(url.href,{timeout:120000});
  await p.waitForSelector('.mm-quick');
  await p.locator('.mm-item').filter({hasText:'城市漫游'}).click();
  await p.waitForFunction(()=>window.__bussim?.explore?.traffic?._ops&&!document.querySelector('#loading'));
  const result=await p.evaluate(()=>{
    const app=window.__bussim,t=app.explore.traffic, city=app.city;
    app.renderer.setAnimationLoop(null);
    // Control initial traffic positions for reproducibility, then run the
    // same Traffic.update as normal city wander.
    t._render=()=>{};
    Object.assign(t.settings,{maxCars:0,maxBuses:0,maxBikes:0,maxPeds:0});
    for(const b of [...t.buses]) t._removeBus(b);
    t.cars.length=t.bikes.length=t.peds.length=0;
    const depot=city.busDepots.find(d=>d.id==='west'),g=depot.gate,e=city.edges[g.edge];
    const plan=t._ops.plans.find(l=>l.depot===depot && l.start.edge!==g.edge);
    const vehicle=plan.assignment.find(v=>v?.depot===depot);
    const trip=t._ops.trip(plan,0,plan.assignment.findIndex(v=>v===vehicle),false);
    const out=t._addBus(plan.line,plan.rev,0,0,vehicle.typeKey,'auto',null,vehicle);
    const bay=depot.bays[t._ops.bayFor(trip)] || depot.storage;
    t._opsYard(out,trip,bay);
    const dt=.05,x=g.x-20*Math.cos(g.h)+15*Math.sin(g.h),z=g.z+20*Math.sin(g.h)+15*Math.cos(g.h);
    const frame=()=>t.update(dt,{timeOfDay:10,player:{x,z,h:g.h,ped:true,noHash:true}});
    const lane=(s)=>city.laneCenter(e,g.dirSign,e.lanes-1,s);
    const approach={...lane(g.s-48),v:14,speed:14,len:4.7,wid:1.82,kind:'car'};
    const target=out._yard.access.stop;
    t.extraObstacles=[approach];
    for(let i=0;i<2000 && out._yard && out._yard.s<target-.06;i++) frame();
    const held=!!out._yard&&!out._yard.committed&&out._yard.s>=target-.07;
    if(!held) return {depot:depot.name,held,yard:out._yard?.s,target};
    // Advancing car uses the actual lane behavior and obstacle queries.
    t.extraObstacles=[];
    t._rebuildHash(null);
    t._pickEdgeNear=()=>({e,dir:g.dirSign,s:g.s-39});
    const spawnedCar=t._spawnCar(g.x,g.z,0,80);
    if(!spawnedCar) return {held,spawnedCar};
    const car=t.cars.at(-1);
    Object.assign(car,{v:13,acc:0,len:4.7,wid:1.82,kind:'sedan', lane:e.lanes-1,lanePos:e.lanes-1,
      lcCd:10000, s:g.s-39}); t._place(car);
    let carFirst=false,seconds=0;
    for (let i=0;i<1100;i++){
      if (out._yard?.committed && !seconds) {
        const roadDist=(car.x-g.x)*Math.sin(g.h)+(car.z-g.z)*Math.cos(g.h);
        carFirst=roadDist>car.len/2; seconds=i*dt;
      }
      frame();
      if(!out._yard)break;
    }
    return {depot:depot.name,bus:out.fleetId,held,carFirst,seconds,phase:out.opsPhase,cleared:!out._yard};
  });
  console.log(result);
  assert(result.held && result.carFirst && result.cleared,JSON.stringify(result));
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
} finally{ await browser.close(); }
