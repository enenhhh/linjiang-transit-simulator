// 在解压的 bussim 根目录、已 npm ci 和 npm run build:single 后运行。
// 只在离线浏览器中合成入口请求。保留打包结果、WebGL 画面和真实 DOM 事件。
import {pathToFileURL} from 'node:url'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
const req=createRequire(path.resolve('package.json'))
const {chromium}=req('playwright')
export async function open(name,{touch=false,width=1280,height=720,settings={},sticky=false,offline=true,debug=true,managed=true}={}){
 const out=path.join(process.env.RESULTS_DIR||'review-results',name)
 fs.mkdirSync(out,{recursive:true})
 const executablePath=process.env.CHROMIUM_PATH||undefined
 const browser=await chromium.launch({executablePath,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage','--disable-accelerated-2d-canvas','--disable-gpu-compositing']})
 const p=await browser.newPage({offline,viewport:{width,height},isMobile:touch,hasTouch:touch,deviceScaleFactor:1})
 const base=process.env.OFFLINE_FILE?pathToFileURL(process.env.OFFLINE_FILE).href:'http://127.0.0.1:4173/index.html', url=base+(debug?'?debug':'')
 const buf=fs.readFileSync(process.env.OFFLINE_FILE||'dist_single/index.html')
 const log={name,browser:browser.version(),url,sha256:createHash('sha256').update(buf).digest('hex'),pageErrors:[],external:[],results:{}}
 const record=(key,x)=>{console.log(key,JSON.stringify(x).slice(0,950));log.results[key]=x;save()}
 const save=()=>fs.writeFileSync(out+'/measure.json',JSON.stringify(log,null,2)+'\n')
 const close=async()=>{save();await browser.close()}
 const evaluate=(f,a)=>p.evaluate(f,a)
 const shot=async(k)=>{await p.screenshot({path:out+'/'+k+'.png',timeout:90000,animations:'disabled'})}
 const click=selector=>p.locator(selector).first().click({timeout:90000})
 const byText=(selector,t)=>p.locator(selector).filter({hasText:t}).first().click({timeout:90000})
 const resize=(width,height)=>p.setViewportSize({width,height})
 const wait=async f=>p.waitForFunction(f,null,{timeout:450000})
 p.on('pageerror',e=>{log.pageErrors.push(String(e));console.log('PAGE ERROR',String(e))})
 p.on('request',r=>{if(/^https?:/.test(r.url())&&r.url()!==url) log.external.push(r.url())})
 p.on('console',m=>{if(m.type()==='error')console.log('Console',m.text().slice(0,250))})
 p.setDefaultTimeout(200000)
 if(!process.env.OFFLINE_FILE)await p.route(url,r=>r.fulfill({body:buf,contentType:'text/html; charset=utf-8'}))
 log.settings={rev:11,quality:'low',resolution:.5,viewScale:.65,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false,trafficDensity:.1,passengerRate:0,difficulty:'normal',lineId:0,controlMode:touch?'touch':'keyboard',weather:'clear',...settings}
 await p.addInitScript(({s,sticky})=>{let n=13584969;Math.random=()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/2**32}
 if(!sticky||!localStorage.getItem('bussim.settings.v1'))localStorage.setItem('bussim.settings.v1',JSON.stringify(s))},{s:log.settings,sticky})
 try{
 await p.goto(url)
 await wait(()=>!document.querySelector('#loading')&&document.querySelector('.mm-quick'))
 if(debug){
  await wait(()=>window.__bussim?.city)
  record('boot',await evaluate(()=>{let b=window.__bussim,c=b.city;return {title:document.title,lines:c.lines.length,stops:c.stops.length,loops:c.lines.filter(l=>l.loop).length,metro:c.metro.lines.length,stations:c.metro.stations.length,nodes:c.nodes.length,roads:c.edges.length,devicePixelRatio,boot:b.bootT}}))
  if(managed) await evaluate(()=>{let b=__bussim,r=b.renderer;b.garage.stop();const set=r.setAnimationLoop.bind(r);r.setAnimationLoop=f=>{if(!f)set(null)};Object.assign(b.settings,{maxCars:0,maxBikes:0,maxBuses:0,maxPeds:0})})
 }
 }catch(e){await shot('error');await close();throw e}
 return {out,browser,p,log,record,save,close,evaluate,shot,click,byText,resize,wait}
}
