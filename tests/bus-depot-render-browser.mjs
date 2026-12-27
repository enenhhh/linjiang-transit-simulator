// Full shipped web entry point, with an isolated fixed garage roster fixture. The actual schedule is tested separately.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const artifacts=new URL('./artifacts/depot/',import.meta.url);
mkdirSync(artifacts,{recursive:true});
const url=new URL('../dist_single/index.html?debug',import.meta.url);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
try {
  const page=await browser.newPage({viewport:{width:1100,height:650}});
  page.setDefaultTimeout(180000);
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
  await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    quality:'medium',resolution:.87,reflections:'off',shadows:false,clouds:false,volMaster:0,timeOfDay:10,rev:11,
  })));
  await page.goto(url.href);
  await page.waitForSelector('.mm-quick');
  await page.locator('.mm-item').filter({hasText:'城市漫游'}).click();
  await page.waitForFunction(()=>window.__bussim?.explore?.world?.busDepots&&!document.querySelector('#loading'));
  const data=await page.evaluate(()=>{
    const b=window.__bussim, e=b.explore, city=b.city, d=city.busDepots.find(q=>q.id==='west');
    const wx=(u,v)=>d.x+u*Math.cos(d.h)+v*Math.sin(d.h),wz=(u,v)=>d.z-u*Math.sin(d.h)+v*Math.cos(d.h);
    const moving={id:'agent-shift-1',x:wx(29,d.roomZ+1),z:wz(29,d.roomZ+1),h:d.h,seed:11,moving:true};
    const rows=d.bays.map((bay,i)=>({fleetId:String(2200+i),bayIndex:bay.index,typeKey:['b12','t12','e10','d11','b18','b8','e12'][i%7],
      wrapId:['dental','tram','star','plain','river','plain','soda'][i%7], color:['#5a94bb','#166552','#81353c'][i%3]}));
    const adapter={buses:[],getDepotSnapshot(id){return id===d.id?{buses:rows,drivers:[moving]}:{buses:[],drivers:[]};}};
    e.world.setDepotTraffic(adapter);
    const target=new b.THREE.Vector3(wx(32,-49),.065,wz(32,-49));
    Object.assign(e.player,{x:target.x,y:target.y,z:target.z,h:d.h,v:0});
    e.world.prime(target,150,true);
    e._metroDbg={pos:new b.THREE.Vector3(wx(56,-72),15.5,wz(56,-72)),look:new b.THREE.Vector3(wx(3,-34),2.8,wz(3,-34))};
    window.depotTest={b,e,d,moving,adapter,target,rows,wx,wz};
    return {name:d.name,n:d.bays.length};
  });
  assert.ok(data.n>=70);
  await page.waitForFunction(()=>window.depotTest.e.world.busDepots.stats.full>=2);
  const start=await page.evaluate(()=>{
    const {e,moving}=window.depotTest,v=e.world.busDepots;const x=v.peds.find(s=>s.id)?.group.position.x;
    moving.x+=3; moving.z+=2;return {x,stats:{...v.stats}};
  });
  assert.equal(start.stats.instanced+start.stats.full,data.n);
  assert.ok(start.stats.full<=9); assert.equal(start.stats.drivers,1);
  await page.waitForFunction(x=>Math.abs(window.depotTest.e.world.busDepots.peds.find(s=>s.id)?.group.position.x-x)>1,start.x);
  await page.screenshot({path:artifacts.pathname+'yard-render.png',timeout:60000});
  await page.evaluate(()=>{
    const {b,e,wx,wz}=window.depotTest;
    e._metroDbg={pos:new b.THREE.Vector3(wx(-1,-38),3.7,wz(-1,-38)),look:new b.THREE.Vector3(wx(12,-51),2.1,wz(12,-51))};
  });
  await page.waitForFunction(()=>window.depotTest.e.camera.position.y===3.7);
  await page.screenshot({path:artifacts.pathname+'bus-row-render.png',timeout:60000});
  const lit=await page.evaluate(()=>{
    const {e,adapter}=window.depotTest,v=e.world.busDepots, parked=v.large.find(s=>s.used), m=parked.group.userData,id=parked.id;
    m.setDriver(true);m.setFleetId(id);m.setDisplay({off:true});m.setRearStatus('left',true);
    let count=0;parked.group.traverse(o=>{if(o.name==='busDriver')count+=o.count;});
    adapter.buses.push({fleetId:id});
    return {driverCount:count,id,shownId:m.fleetId,stats:{...v.stats}};
  });
  assert.equal(lit.driverCount,1);assert.equal(lit.id,lit.shownId);
  await page.waitForFunction(n=>{const s=window.depotTest.e.world.busDepots.stats;return s.full+s.instanced===n-1;},data.n);
  await page.evaluate(()=>{
    const {e,target}=window.depotTest;
    e._metroDbg=null; e.player.x=target.x+850;e.player.z=target.z+850;
  });
  await page.waitForFunction(()=>!window.depotTest.e.world.busDepots.stats.staticYards);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({depot:data.name,parked:data.n,distanceLOD:start.stats,duplicateSuppressed:true}));
} finally { await browser.close(); }
