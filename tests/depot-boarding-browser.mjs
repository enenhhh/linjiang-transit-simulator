import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
 const p=await b.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,offline:true});
 p.setDefaultTimeout(150000);
 const errors=[], calls=[];
 p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))calls.push(r.url());});
 const url=pathToFileURL(resolve(process.argv[2]||'dist_single/index.html'));url.search='debug';
 await p.goto(url.href);
 await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-spawn-entry'));
 await p.evaluate(()=> {
   const a=__bussim;
   Object.assign(a.settings,{quality:'low',resolution:.65,shadows:false,reflections:'off',clouds:false,timeOfDay:8,timeMode:'fixed',maxCars:0,maxBikes:0,maxPeds:0,maxBuses:0});
   const set=a.renderer.setAnimationLoop.bind(a.renderer);
   a.renderer.setAnimationLoop=fn=>{if(fn)window.stoppedLoop=fn;else set(null);};
 });
 await p.getByRole('button',{name:'地图选点'}).tap();
 await p.getByRole('button',{name:/西城公交场站/}).tap();
 await p.waitForFunction(()=>document.querySelector('.sp-status').textContent.includes('场站候车区'));
 await p.getByRole('button',{name:'从这里出发'}).tap();
 await p.waitForFunction(()=>__bussim.explore?.state?.name==='onFoot'&&!document.querySelector('#loading')&&window.stoppedLoop);
 const init=await p.evaluate(()=>{
  const g=__bussim.explore,t=g.traffic,o=t._ops,d=g.city.busDepots.find(x=>x.id==='west');
  const baseDist=Math.hypot(d.boarding.wait.x-g.player.x,d.boarding.wait.z-g.player.z);
  // Reproduce a real scheduled departure in a quiet yard. Only set the
  // timetable start and thin unrelated traffic; use its assigned bus/path.
  let trip=null;
  for(const q of o.plans) {
   if(q.line.name!=='1路'||!q.sites.includes(d))continue;
   for(let i=0;i<q.table.length;i++){
    const p=o.trip(q,0,i);
    if(p?.depot===d&&!p.hasPrior&&o.bayFor(p)>=0) {trip=p;break;}
   }
   if(trip)break;
  }
  if(!trip)throw Error('no scheduled trip');
  const v=trip.vehicle;
  const bus=t._addBus(trip.plan.line,trip.plan.rev,0,0,v.typeKey,'auto',trip.driverStyle,v);
  if(!t._opsYard(bus,trip,d.bays[o.bayFor(trip)])||!bus._yard.boardS)throw Error('not a boarding path');
  o.clock.value=trip.rollout;
  const ctx={player:g.state.playerObstacle(),depotBoarding:true,passengers:g.passengers,grip:1,timeOfDay:8};
  window.advanceDepot=(test,limit=5000)=>{
    let i=0;
    for(;i<limit&&!test(bus);i++){
      const dt=.05; g.time+=dt;
      t.time+=dt;o.clock.value+=dt*o.scale;t.signals.update(dt);t.roadControl.advance(dt);
      ctx.player=g.state.playerObstacle();
      t._opsAdvance(bus,dt,ctx);
      g.passengers.update(dt,{player:g.location(),timeOfDay:8,buses:[bus]});
      if(g.state.name==='busPassenger')g.state.update(dt,false);
    }
    if(i===limit)throw Error('timeout '+JSON.stringify([bus.opsPhase,bus.state,bus.s,bus._yard?.s, bus.depotBoarding?.t,bus.v]));
    return i;
  };
  window.depotTrialBus=bus;
  advanceDepot(b=>b.depotBoarding&&b.doorT>=1);
  g.state._scan();
  g._hudT=0;g._updateHUD?.(.05);
  return {baseDist,display:t._busDisplay(bus),prompt:g.state.prompts().map(x=>x.text),id:bus.fleetId};
 });
 console.log(init);assert(init.baseDist<.1);assert.equal(init.display.origin,'场站上车');assert(init.prompt.some(x=>x.includes('场站上车 · 1路')));
 await p.keyboard.press('KeyE');
 const ride=await p.evaluate(()=>{
  const g=__bussim.explore,t=g.traffic,b=window.depotTrialBus;
  if(g.state.name!=='busPassenger') throw Error('E did not begin the actual boarding animation');
  advanceDepot(()=>g.passengers.player.bus===b,120);
  const person=g.passengers.player.pax;
  advanceDepot(x=>x.opsPhase==='deadhead-out');
  const sign=t._busDisplay(b);
  const inRoad=g.passengers.player.bus===b&&b.passengers.includes(person)&&!b.inService&&b.doorT===0;
  advanceDepot(x=>x.opsPhase==='service');
  return {inRoad,sign,service:b.inService, same:g.passengers.player.pax===person&&g.passengers.player.bus===b,
      terminal:g.city.stops[b.curStop].name, id:b.fleetId};
 });
 console.log(ride);assert(ride.inRoad&&ride.service&&ride.same);assert.equal(init.id,ride.id);
 assert.equal(ride.sign.origin,'非运营');assert.match(ride.sign.destination,/^\d\d:\d\d开$/);
 assert.deepEqual(errors,[]);assert.deepEqual(calls,[]);
}finally{await b.close();}
