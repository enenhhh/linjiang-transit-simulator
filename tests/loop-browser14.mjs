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
 await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();await p.locator('.ride-line-open').tap();await p.locator('.ride-line-query').fill('社区3');
 const line=await p.evaluate(()=>{const l=__bussim.city.lines.find(x=>x.name==='社区3');return{id:l.id,first:l.stops.at(-1)};});
 await p.locator('.ride-line-option[data-line-id="'+line.id+'"]').tap();await p.getByLabel('上车站点',{exact:true}).selectOption(String(line.first));if(await p.locator('.ride-fleet').isVisible())await p.getByRole('button',{name:'8米社区巴士',exact:true}).tap();await p.getByRole('button',{name:'极猛',exact:true}).tap();await p.locator('.ride-driver-details summary').tap();
 for(const [label,val] of [['加速 / 刹车',10],['变道意愿',6],['鸣笛意愿',1]])await p.getByLabel(label,{exact:true}).selectOption(String(val));
 await p.getByRole('button',{name:'开始乘坐'}).tap();
 await p.waitForFunction(()=>__bussim.explore?.rideBus && !document.querySelector('#loading'));
 console.log("gameLoaded",line);
 await p.locator('.xp-ui [data-a=pause]').tap();await p.locator('.xp-pause .ai-inspector-open').tap();
 await p.locator('#ai-driving-inspector').waitFor();await p.locator('[data-i=filter]').fill('社区3');const id=await p.evaluate(()=>String(__bussim.explore.rideBus.id));await p.locator('[data-i=vehicle]').selectOption(id);await p.locator('#ai-driving-inspector [data-i=run]').tap();
 result.init=await p.evaluate(()=>{const g=__bussim.explore,t=g.traffic,b=g.rideBus;return {id:b.id,style:b.driverStyle,eff:b.efficiency,model:b.typeKey,time:t.time,driverSeed:t.driverSeed,spawnSeed:t.spawnSeed,reverse:b.rev,origin:g.city.stops[b.geo.stopAt[0].stopId].name,destination:g.city.stops[b.geo.stopAt.at(-1).stopId].name,lines:b.geo.lines.filter(L=>L.s<700).map(L=>({s:L.s,end:L.sExit,turn:L.tt,node:L.node,in:L.edge,out:L.edgeOut})),geometry:b.geo.pts.map((p,i)=>[b.geo.cum[i],p.x,p.z]).filter(a=>a[0]<735),viewport:[innerWidth,innerHeight],settings:Object.fromEntries(['quality','trafficDensity','maxCars','maxBuses','maxPeds','maxBikes','timeOfDay','weather','timeMode','timeScale'].map(k=>[k,__bussim.settings[k]]))}});
 console.log(JSON.stringify(result.init).slice(0,1700));fs.writeFileSync(out+"/initial.json",JSON.stringify(result.init));
 const trace=[];let passed=false;
 for(let batch=0;batch<68;batch++){
  const block=await p.evaluate(()=>{
   const g=__bussim.explore,t=g.traffic,b=g.rideBus,r=[],D=b.geo.length;
   for(let j=0;j<180;j++){
    if(g.mode==='onFoot'&&b.state==='dwell'&&b.doorT>=1&&g.state.near?.bus===b)g.action('interact');
    const {s,x,z,h}=b;g.update(1/60,true);
    const q=t._driverWatch.latest||{};
    r.push({t:t.time,s:b.s,v:b.v,a:b.acc,x:b.x,z:b.z,h:b.h,edge:b.roadEdge,idx:b.stopIdx,state:b.state,door:b.doorT,mode:g.mode,stop:b.curStop,delta:Math.hypot(b.x-x,b.z-z),yaw:Math.abs(Math.atan2(Math.sin(b.h-h),Math.cos(b.h-h))),cross:s>D-2&&b.s<2,lead:q.origin?.id,why:q.reason,light:q.light,brake:q.peakBrake,source:q.peakSource,startSpeed:q.peakStartSpeed,deltaV:q.peakDeltaV,events:q.events,controller:q.controller});
   }return r;
  });
  trace.push(...block);passed ||= block.some(a=>a.cross);
  const end=block.at(-1);
  if(batch%5===0||passed){console.log(batch,end.t,end.s,end.v,end.mode,end.state);fs.writeFileSync(out+'/trace.json',JSON.stringify(trace));}
  if(passed&&end.s>6)break;
 }
 const arc=trace.filter(a=>a.s>3690||a.s<6),entry=arc[0],exit=arc.find(a=>a.cross);
 result.arc={entry,exit,peakStep:Math.max(...arc.map(a=>a.delta)),pin:arc.filter(a=>a.v>.5&&a.delta<.000001).length,peakYaw:Math.max(...arc.map(a=>a.yaw)),maxSpeedError:Math.max(...arc.map(a=>Math.abs(a.delta-a.v/60)))};
 fs.writeFileSync(out+'/trace.json',JSON.stringify(trace));
 result.final=await p.evaluate(()=>{const a=__bussim,g=a.explore,t=g.traffic,b=g.rideBus;a.renderer.render(g.scene,g.camera);return {s:b.s,t:t.time,redRuns:t.stats.redRuns,mode:g.mode,direction:b.rev,boarded:g.passengers.player?.bus===b,scopeSnapshot:t._driverWatch.latest?.driver?.style}});
 await p.screenshot({path:out+'/offline.png',timeout:45000});
 result.pass=result.final.boarded&&passed&&result.init.model==='b8'&&exit.edge===508&&result.arc.pin===0&&result.arc.peakStep<.25&&result.pageErrors.length===0;console.log('result',result.final,result.pass);assert(result.pass&&result.remote.length===0);
 }finally{fs.writeFileSync(out+'/browser.json',JSON.stringify(result,null,2));await browser.close();}
