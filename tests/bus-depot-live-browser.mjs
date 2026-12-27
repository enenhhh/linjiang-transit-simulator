// Offline browser smoke against the actual scheduled roster; no mocked vehicles or arrivals.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out=process.env.DEPOT_SHOTS;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({ executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist'] });
try{
  const page=await browser.newPage({ viewport:{width:1100,height:660}, offline:true });
  page.setDefaultTimeout(180000);
  const errors=[],remote=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url());});
  await page.addInitScript(()=>{
    localStorage.setItem('bussim.settings.v1',JSON.stringify({quality:'medium',resolution:.82,
      shadows:false,reflections:'off',clouds:false,volMaster:0,timeMode:'fixed',timeOfDay:10,rev:11}));
  });
  await page.goto(new URL('../dist_single/index.html?debug',import.meta.url).href);
  await page.waitForSelector('.mm-quick');
  await page.locator('.mm-item').filter({hasText:'城市漫游'}).click();
  await page.waitForFunction(()=>window.__bussim?.explore?.traffic?._ops&&!document.querySelector('#loading'));
  await page.evaluate(()=>{
    const b=window.__bussim, e=b.explore, allocated=e.traffic._ops.outdoor;
    const d=[...b.city.busDepots].sort((x,y)=>(allocated.get(y.id)?.size||0)-(allocated.get(x.id)?.size||0))[0];
    const wx=(u,v)=>d.x+u*Math.cos(d.h)+v*Math.sin(d.h);
    const wz=(u,v)=>d.z-u*Math.sin(d.h)+v*Math.cos(d.h);
    const target=new b.THREE.Vector3(wx(32,-49),.065,wz(32,-49));
    Object.assign(e.player,{x:target.x,y:target.y,z:target.z,h:d.h,v:0});
    e.world.prime(target,150,true);
    e._metroDbg={pos:new b.THREE.Vector3(wx(56,-72),18,wz(56,-72)),look:new b.THREE.Vector3(wx(8,-35),2.2,wz(8,-35))};
    window.liveDepot={b,e,d,wx,wz};
  });
  await page.waitForFunction(()=>{
    const {e,d}=window.liveDepot;
    const snap=e.traffic.getDepotSnapshot(d.id);
    return snap.buses.length>5 && e.world.busDepots.stats.full+e.world.busDepots.stats.instanced>3;
  });
  const result=await page.evaluate(()=>{
    const {e,d}=window.liveDepot, snapshot=e.traffic.getDepotSnapshot(d.id);
    const observed=snapshot.buses.map(b=>b.fleetId);
    return {name:d.name,observed,parked:snapshot.buses.length,live:e.traffic.getBuses().map(b=>b.fleetId).filter(Boolean),lod:e.world.busDepots.stats};
  });
  assert.equal(new Set(result.observed).size,result.observed.length);
  assert.ok(result.observed.every(id=>String(id).length));
  assert.ok(result.live.every(id=>!result.observed.includes(id)),'same bus parked and on the road');
  if(out)await page.screenshot({path:out+'/live-depot.png',timeout:60000});
  await page.evaluate(()=>{
    const {b,e,wx,wz}=window.liveDepot;
    e._metroDbg={pos:new b.THREE.Vector3(wx(-1,-38),4,wz(-1,-38)),look:new b.THREE.Vector3(wx(12,-51),2.1,wz(12,-51))};
  });
  await page.waitForFunction(()=>window.liveDepot.e.camera.position.y===4);
  if(out)await page.screenshot({path:out+'/live-parking-row.png',timeout:60000});
  assert.deepEqual(errors,[]);
  assert.deepEqual(remote,[]);
  console.log(JSON.stringify({depot:result.name,parked:result.parked,actualVisibleTraffic:result.live.length,lod:result.lod}));
}finally{await browser.close();}
