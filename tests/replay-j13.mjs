import fs from 'node:fs';import {createHash} from 'node:crypto';import {chromium} from 'playwright';
import assert from 'node:assert/strict';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const [raw='dist_single/index.html',o='inspector-browser']=process.argv.slice(2),file=resolve(raw),out=resolve(o);fs.mkdirSync(out,{recursive:true});
const result={html:createHash('sha256').update(fs.readFileSync(file)).digest('hex'),viewport:[844,390],pageErrors:[],remote:[],transport:'offline file://',pass:false};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--disable-gpu-compositing']});
try{
 const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,offline:true,deviceScaleFactor:1,acceptDownloads:true});p.setDefaultTimeout(100000);
 p.on('request',r=>{if(/^https?:/.test(r.url()))result.remote.push(r.url());});p.on('pageerror',e=>{console.log(e.stack);result.pageErrors.push(e.message)});
 await p.addInitScript(()=>{let x=365102;Math.random=()=>((x=(Math.imul(1664525,x)+1013904223)>>>0)/4294967296);localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'medium',resolution:.75,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false,timeOfDay:8,timeMode:'fixed',timeScale:4,driverSeed:365102,controlMode:'touch'}))});
 await p.addInitScript(()=>{
   window.__scopeProbe={route:0,trend:0};
   const fill=CanvasRenderingContext2D.prototype.fillRect;

   CanvasRenderingContext2D.prototype.fillRect=function(...args){
      const key=this.canvas.dataset.i;
      if((key==='route'||key==='trend')&&args[0]===0&&args[1]===0&&args[2]===this.canvas.width&&args[3]===this.canvas.height){
        window.__scopeProbe[key]++;
      }
      return fill.apply(this,args);
   };

 });
 await p.goto(pathToFileURL(file)+'?debug');await p.waitForFunction(()=>window.__bussim?.city&&!document.querySelector('#loading')&&document.querySelector('.mm-quick'));
 await p.evaluate(()=>{const a=__bussim;a.garage.stop();a.settings.driverSeed=365102;Object.assign(a.settings,{trafficDensity:1,maxBuses:36,passengerRate:1});
   const set=a.renderer.setAnimationLoop.bind(a.renderer);a.renderer.setAnimationLoop=fn=>{if(!fn)set(null)};
 });
 await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();await p.locator('.ride-line-open').tap();await p.locator('.ride-line-query').fill('102路');
 const line=await p.evaluate(()=>{const l=__bussim.city.lines.find(x=>x.name==='102路');return{id:l.id,first:l.stops[0]};});
 await p.locator('.ride-line-option[data-line-id="'+line.id+'"]').tap();await p.getByLabel('上车站点',{exact:true}).selectOption(String(line.first));await p.locator('.ride-driver-details summary').tap();
 for(const [label,val] of [['加速 / 刹车',8],['变道意愿',5],['鸣笛意愿',6]])await p.getByLabel(label,{exact:true}).selectOption(String(val));
 await p.getByRole('button',{name:'开始乘坐'}).tap();
 await p.waitForFunction(()=>__bussim.explore?.rideBus && !document.querySelector('#loading'));
 console.log("gameLoaded",line);
 await p.locator('.xp-ui [data-a=pause]').tap();await p.locator('.xp-pause .ai-inspector-open').tap();
 await p.locator('#ai-driving-inspector').waitFor();await p.locator('[data-i=filter]').fill('102');const id=await p.evaluate(()=>String(__bussim.explore.rideBus.id));await p.locator('[data-i=vehicle]').selectOption(id);await p.locator('#ai-driving-inspector [data-i=run]').tap();
 result.init=await p.evaluate(()=>{const g=__bussim.explore,t=g.traffic,b=g.rideBus;return {id:b.id,style:b.driverStyle,eff:b.efficiency,model:b.typeKey,time:t.time,driverSeed:t.driverSeed,spawnSeed:t.spawnSeed,reverse:b.rev,origin:g.city.stops[b.geo.stopAt[0].stopId].name,destination:g.city.stops[b.geo.stopAt.at(-1).stopId].name,lines:b.geo.lines.filter(L=>L.s<700).map(L=>({s:L.s,end:L.sExit,turn:L.tt,node:L.node,in:L.edge,out:L.edgeOut})),geometry:b.geo.pts.map((p,i)=>[b.geo.cum[i],p.x,p.z]).filter(a=>a[0]<735),viewport:[innerWidth,innerHeight],settings:Object.fromEntries(['quality','trafficDensity','maxCars','maxBuses','maxPeds','maxBikes','timeOfDay','weather','timeMode','timeScale'].map(k=>[k,__bussim.settings[k]]))}});
 console.log(JSON.stringify(result.init).slice(0,1700));fs.writeFileSync(out+"/initial.json",JSON.stringify(result.init));
 let dest,trace=[];
 for(let batch=0;batch<44;batch++){
 let block=await p.evaluate(()=>{const g=__bussim.explore,t=g.traffic,b=g.rideBus,w=t._driverWatch,r=[];
 for(let j=0;j<180;j++){
  if(g.mode==='onFoot'&&b.state==='dwell'&&b.doorT>=1&&g.state.near?.bus===b)g.action('interact');
  const snap=b.s>294&&b.s<395;
  const probes=[];
  const original=t.probe;
  if(snap)t.probe=function(...args){
   const a=original.apply(this,args);
   if(args[0]===b)probes.push([args[1],args[2],args[3],args[4],args[6],args[7],a.obj?.ref?.id,a.gap,a.v]);
   return a;
  };
  g.update(1/60,true);
  if(snap) t.probe=original;
  const info=snap?{probes,len:b.len,wid:b.wid,y:b.y,yaw:b._yawOff,lane:b.laneOffset,step:b.laneStep,panic:b.panic,py:b._pyT,
   ped:t.peds.filter(p=>p.id==='p539'||Math.hypot(p.x-b.x,p.z-b.z)<24).map(p=>({id:p.id,x:p.x,z:p.z,y:p.y,h:p.h,v:p.v,mode:p.mode,node:p.node,e:p.e?.id,off:p.off,cw:p.cw,cs:p.cs})),
   near:[...t.cars,...t.bikes,...t.buses].filter(o=>o!==b&&Math.hypot(o.x-b.x,o.z-b.z)<35).map(o=>[o.id,o.x,o.z,o.h,o.v,o.len,o.wid,o.y]),
   path:Array.from({length:22},(_,i)=>{const a=t._busXZ(b,b.s+i,true);return [a.x,a.z,a.h]})}:undefined;
  const q=w.latest||{},m=b._humanDrive||{},front=q.origin,red=b._nl&&g.signals?.rawState?.(b._nl.node,b._nl.edge)?.color;
  r.push({info,t:t.time,s:b.s,v:b.v,a:b.acc,x:b.x,z:b.z,h:b.h,edge:b.roadEdge,st:b.state,mode:g.mode,cap:m.capReason||null,desired:m.targetSpeed||q.desired,reason:q.reason,obsT:q.time,driverParams:q.driver,localCap:q.cap,capwhy:q.capReason,leader:front,light:q.light,line:q.line,conflict:q.conflict,risk:q.risk,events:(q.events||[]).map(e=>e.type||e.label||e),load:b.passengers.length,signalWait:b._waitingSignal||false,redRuns:t.stats.redRuns,join:b._jc?.L?.node,curveD:b._jc?.L?.sExit-b.s,wait:b._lcWait||false,steer:b.steer||0,driver:q.driver?.style,ds:m.command,limits:q.limits,signalColor:red,posted:q.posted,applied:q.applied,conflictId:q.conflict?.id,peakBrake:q.peakBrake});
 }return r;});
 trace.push(...block);
 if(batch%6===0||batch===37){console.log("progress",batch,block.at(-1).t,block.at(-1).s,block.at(-1).mode,block.at(-1).v);fs.writeFileSync(out+'/telemetry.json',JSON.stringify(trace));}
 if(block.at(-1).s>490&&block.at(-1).mode==='busPassenger')break;
 }
 fs.writeFileSync(out+'/telemetry.json',JSON.stringify(trace));
 result.final=await p.evaluate(()=>{const a=__bussim,g=a.explore,t=g.traffic,b=g.rideBus;a.renderer.render(g.scene,g.camera);return {s:b.s,t:t.time,redRuns:t.stats.redRuns,mode:g.mode,direction:b.rev,boarded:g.passengers.player?.bus===b,scopeSnapshot:t._driverWatch.latest?.driver?.style}});
 await p.screenshot({path:out+'/offline.png',timeout:45000});
 result.pass=result.final.boarded&&trace.some(q=>q.s>340)&&result.pageErrors.length===0;console.log('result',result.final,result.pass);assert(result.pass&&result.remote.length===0);
 }finally{fs.writeFileSync(out+'/browser.json',JSON.stringify(result,null,2));await browser.close();}
