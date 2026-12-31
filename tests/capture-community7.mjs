import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const [html='dist_single/index.html',out='dist/screens']=process.argv.slice(2);
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',
 args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({offline:true,viewport:{width:1366,height:768},locale:'zh-CN',deviceScaleFactor:1});
 const errors=[];
 p.setDefaultTimeout(900000);
 p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
 const url=process.env.FILE_URL?pathToFileURL(resolve(html))+'?debug':'http://localhost/index.html?debug';
 if(!process.env.FILE_URL)await p.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:fs.readFileSync(html)}));
 p.on('request',r=>{if(r.url()!==url&&/^https?:/.test(r.url()))errors.push(r.url())});
 p.on('console',m=>{if(m.type()==='error'||m.text().startsWith('loading '))console.log(m.text().slice(0,320))});
 await p.addInitScript(()=>{
   let x=7331;Math.random=()=>((x=Math.imul(1664525,x)+1013904223>>>0)/4294967296);
   localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'high',viewScale:1,resolution:1,shadows:true,shadowQuality:'auto',reflections:'auto',timeOfDay:12,timeMode:'fixed',clouds:true,trafficDensity:1,passengerRate:1,volMaster:0,voiceAnnounce:false,weather:'clear',driverSeed:7331}));
 });
 await p.goto(url,{waitUntil:'domcontentloaded'});
 console.log(await p.title());
 await p.waitForFunction(()=>window.__bussim?.city);
 console.log('city loaded',await p.locator('body').innerText().then(s=>s.slice(0,220)));
 await p.waitForFunction(()=>!document.querySelector('#loading')&&document.querySelector('.mm-quick'));
 await p.evaluate(()=>{
  const a=__bussim;a.garage.stop();
  const set=a.renderer.setAnimationLoop.bind(a.renderer);a.renderer.setAnimationLoop=fn=>{if(!fn)set(null)};
 });
 await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).click();
 await p.locator('.ride-line-open').click();await p.locator('.ride-line-query').fill('社区7');
 const line=await p.evaluate(()=>{const l=__bussim.city.lines.find(x=>x.name==='社区7');return{id:l.id,second:l.stops[1]};});
 await p.locator('.ride-line-option[data-line-id="'+line.id+'"]').click();
 await p.getByLabel('上车站点',{exact:true}).selectOption(String(line.second));
 await p.getByRole('button',{name:'开始乘坐'}).click();
 console.log('ride requested');
 await p.waitForFunction(()=>__bussim.explore?.rideBus && !document.querySelector('#loading'));
 console.log('ride ready');
 const info=await p.evaluate(()=>{
   const g=__bussim.explore,city=g.city,c=Object.assign(Object.create(city),{busDepots:[],depots:[]});
   const seed=7331,sg=new g.signals.constructor(c,seed);
   const T=new g.traffic.constructor(g.scene,c,sg,{...g.settings,driverSeed:seed,maxCars:0,maxBuses:0,maxPeds:0,maxBikes:0,passengerRate:0,trafficDensity:1,busPriority:false,timeScale:1});
   const b=T.addRideBus(41,'normal','b8',false,{pace:5,lane:5,horn:5});
   const L=b.geo.lines.find(q=>q.node===1292),nd=c.nodes[L.node],e=c.edges[L.edge],U=c.usableLength(e);
   const ctx={timeOfDay:12,weather:'clear',grip:1,player:{x:nd.x+16,z:nd.z+13,y:0,noHash:true,ped:true,len:.4,wid:.4,speed:0,h:0}};
   Object.assign(b,{s:L.s-5.5,v:0,pi:0,acc:0,stopIdx:1,skipChance:0});
   T._placeBus(b);
   const out=c.edges[3881];
   for(let i=0;i<4;i++){
     const lane=e.lanes-1;
     const a={id:9001+i,e,dir:L.dirIn,lane,lanePos:lane,s:U-2-i*3.2,mode:'lane',route:[{edge:3881,dirSign:out.a===1292?1:-1}],lc:null,
       type:'bike',kind:'ebike',bike:true,busOK:true,pers:'normal',P:{s0:1.2,T:1,a:1.5,b:2,v0:1,jUp:2,jDn:2.5},reckless:false,slot:0,slotT:0,slotCd:999,
       vBike:6.5,v:0,len:1.8,wid:.6,latExtra:e.laneWidth/2+e.bikeW/2,
       roll:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:1e9,prevColor:null,decision:null,mesh:T._mesh('ebike')};
     T._decide(a);T._place(a);T.bikes.push(a);
   }
   const road=c.edges[L.edgeOut],dir=-L.dirOut,lane=road.lanes-1,s=c.usableLength(road)-3.5;
   T.extraObstacles.push({id:8900,type:'car',kind:'car',mode:'lane',e:road,dir,lane,s,len:4.65,wid:1.88,v:0,...c.laneCenter(road,dir,lane,s)});
   g.traffic=T;g.rideBus=b;
   Object.assign(window,{T,b,sg,ctx,L,g,frameN:0,startX:b.x,startZ:b.z,H:b.h});
   return [b.id,b.typeKey,T.bikes[0].decision.tt,b.x,b.z];
 });
 console.log(info);
 await p.locator('.xp-ui [data-a=pause]').evaluate(el=>el.click());
 await p.locator('.xp-pause .ai-inspector-open').evaluate(el=>el.click());
 await p.locator('#ai-driving-inspector').waitFor();
 await p.locator('[data-i=vehicle]').selectOption(String(info[0]));
 await p.locator('#ai-driving-inspector [data-i=run]').evaluate(el=>el.click());
 for(const second of [4,12,19]){
   console.log('snapshot',await p.evaluate(t=>{
     while(frameN<t*20){sg.update(.05);T.update(.05,ctx);window.frameN++;}
     const r=__bussim.renderer,cam=g.camera;
     const sn=Math.sin(H),cs=Math.cos(H);
     const x=(b.x+startX)*.5,z=(b.z+startZ)*.5;
     cam.position.set(x-15*sn+8*cs,14,z-15*cs-8*sn);
     cam.lookAt(x+5*sn+6*cs,0,z+5*cs-6*sn);
     cam.updateMatrixWorld();
     r.render(g.scene,cam);r.getContext().finish();
     return [t,b.v,b.s-L.s,T._driverWatch?.latest?.reason,T.bikes.length,r.info.render.calls];
   },second));
   await p.waitForTimeout(500);
   await p.screenshot({path:out+'/c7-'+second+'.png'});
 }
 console.log('page errors or remote loads',errors);assert.deepEqual(errors,[]);
} finally{await browser.close()}
