import fs from 'node:fs';import {createHash} from 'node:crypto';import {chromium} from 'playwright';
import assert from 'node:assert/strict';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const [raw='dist_single/index.html',o='inspector-browser']=process.argv.slice(2),file=resolve(raw),out=resolve(o);fs.mkdirSync(out,{recursive:true});
const result={html:createHash('sha256').update(fs.readFileSync(file)).digest('hex'),viewport:[844,390],pageErrors:[],remote:[],transport:'offline file://',pass:false};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--disable-gpu-compositing']});
try{
 const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,offline:true,deviceScaleFactor:1,acceptDownloads:true});p.setDefaultTimeout(200000);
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
 const habit=p.getByLabel('司机个性',{exact:true});
 result.choices=await habit.locator('option').allTextContents();
 assert.equal(result.choices.length,7);
 for(const k of ['smooth','regular','timely','learner','direct','veteran']) {
   await habit.selectOption(k);assert.equal(await habit.inputValue(),k);
 }
 for(const [label,val] of [['加速 / 刹车',10],['变道意愿',6],['鸣笛意愿',1]])await p.getByLabel(label,{exact:true}).selectOption(String(val));
 await habit.scrollIntoViewIfNeeded();await p.screenshot({path:out+'/config.png',timeout:45000});
 await p.getByRole('button',{name:'开始乘坐'}).tap();
 await p.waitForFunction(()=>__bussim.explore?.rideBus && !document.querySelector('#loading'));
 console.log("gameLoaded",line);
 await p.locator('.xp-ui [data-a=pause]').tap();await p.locator('.xp-pause .ai-inspector-open').tap();
 await p.locator('#ai-driving-inspector').waitFor();await p.locator('[data-i=filter]').fill('社区3');const id=await p.evaluate(()=>String(__bussim.explore.rideBus.id));await p.locator('[data-i=vehicle]').selectOption(id);await p.locator('#ai-driving-inspector [data-i=run]').tap();

 result.run=await p.evaluate(()=>{
  const g=__bussim.explore,b=g.rideBus,t=g.traffic;
  for(let i=0;i<360;i++)g.update(1/60,true);
  return {t:t.time,eff:b.efficiency,habit:b.habit,style:b.driverStyle,speed:b.v,watch:t._driverWatch.latest?.driver?.habit};
 });
 assert.deepEqual(result.run.style,{pace:10,lane:6,horn:1});
 assert.equal(result.run.eff,'extreme');
 assert.equal(result.run.habit,'veteran');
 assert.equal(result.run.watch,'veteran');
 assert(result.run.speed>0);
 assert.equal(result.pageErrors.length+result.remote.length,0);
 result.pass=true;
}finally{fs.writeFileSync(out+'/browser.json',JSON.stringify(result,null,2));console.log(result);await browser.close()}
