import {chromium} from 'playwright';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [html,out,mode='full']=process.argv.slice(2);mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--enable-precise-memory-info','--autoplay-policy=no-user-gesture-required']});
try{
 const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,deviceScaleFactor:1,locale:'zh-CN',timezoneId:'Asia/Shanghai',offline:true});
 const errors=[],network=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^(https?|wss?):/.test(r.url()))network.push(r.url())});
 p.setDefaultTimeout(180000);
 await p.addInitScript(()=>{window.__menuProbe={tasks:[],interaction:[],raf:[],renders:[]};const P=window.__menuProbe;
  try{new PerformanceObserver(list=>{for(const e of list.getEntries())P.tasks.push([e.startTime,e.duration]);}).observe({type:'longtask',buffered:true});}catch{}
  let prior;const raf=t=>{if(prior!=null)P.raf.push([t,t-prior]);prior=t;requestAnimationFrame(raf)};requestAnimationFrame(raf);
  window.addEventListener('pointerdown',e=>{if(document.querySelector('.mm-home'))P.interaction.push({at:performance.now(),target:e.target.textContent?.slice(0,30)});},{capture:true,passive:true});
  if(window.WebGL2RenderingContext){const gl=WebGL2RenderingContext.prototype,orig=gl.drawElements;gl.drawElements=function(...args){if(document.querySelector('.mm-home'))P.renders.push(performance.now());return orig.apply(this,args)};}
 });
 await p.goto(pathToFileURL(resolve(html)).href,{waitUntil:'domcontentloaded'});
 // No debug query, no gameplay clock or storage injection. Skip author/game cards with actual click.
 for(let i=0;i<2;i++){const b=p.locator('#lj-intro');if(await b.count())try{await b.click({timeout:1800});}catch{}}
 try{await p.waitForFunction(()=>!document.querySelector('#lj-intro')&&document.querySelector('#loading')&&[...document.querySelectorAll('.lj-scenes img')].every(i=>i.complete&&i.naturalWidth));await p.screenshot({path:out+'/loading.png',timeout:15000});}catch(e){console.log('initial loading capture:',e.message)}
 await p.waitForFunction(()=>document.querySelector('.mm-home')&&!document.querySelector('#loading'));
 const menuStart=await p.evaluate(()=>performance.now());console.log('menu',menuStart);
 const imgs=await p.evaluate(()=>[...document.images].map(i=>({complete:i.complete,w:i.naturalWidth,h:i.naturalHeight})));
 await p.screenshot({path:out+'/menu.png'});
 if(mode==='short'){writeFileSync(out+'/result.json',JSON.stringify({menuStart,imgs,errors,network}));} else {
 const first=await p.evaluate(()=>performance.now());
 // Compare fixed observation interval before first tap, then actual normal user settings and close.
 await p.waitForTimeout(6000);
 const end=await p.evaluate(()=>performance.now());
 const b=p.locator('.mm-item').filter({hasText:'设置'});const tapStart=Date.now();await b.tap();await p.waitForSelector('.mm-set');const settingsTap=Date.now()-tapStart;
 const settingsEndpoint=await p.evaluate(()=>performance.now());
 await p.screenshot({path:out+'/settings.png'});
 const probe=await p.evaluate(()=>window.__menuProbe);
 const stats=a=>{const s=a.slice().sort((a,b)=>a-b);return{n:s.length,mean:s.reduce((x,y)=>x+y,0)/(s.length||1),max:s.at(-1),p95:s[Math.ceil(s.length*.95)-1]}};
 const interval=[first,end],raf=probe.raf.filter(x=>x[0]>first&&x[0]<=end).map(x=>x[1]),tasks=probe.tasks.filter(x=>x[0]>=first&&x[0]<end).map(x=>x[1]),renders=probe.renders.filter(x=>x>=first&&x<end);
 const result={sha256:createHash('sha256').update(readFileSync(html)).digest('hex'),menuStart,imgs,interval,raf:stats(raf),tasks:stats(tasks),drawCalls:renders.length,settingsTap,settingsEndpoint,probe,errors,network};
 writeFileSync(out+'/result.json',JSON.stringify(result));console.log(JSON.stringify({...result,probe:undefined}));assert.deepEqual(errors,[]);assert.deepEqual(network,[]);}
}finally{await browser.close()}
