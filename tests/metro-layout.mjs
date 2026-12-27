import {chromium} from 'playwright'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage','--disable-gpu-compositing']})
const page=await browser.newPage({offline:true,hasTouch:true})
const errors=[]
page.on('pageerror',e=>errors.push(String(e)))
page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
try{
 await page.goto(pathToFileURL(process.argv[2]||'dist_single/index.html').href+'?debug')
 await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'),null,{timeout:240000})
 console.log(await page.title(),page.url())
 await page.evaluate(()=>{
 const b=__bussim;b.garage.stop();Object.assign(b.settings,{controlMode:'keyboard',quality:'low',resolution:.5,shadows:false,passengerRate:0,trafficDensity:0})
 ;[...document.querySelectorAll('.mm-item')].find(e=>e.textContent.includes('驾驶地铁')).click()
 document.querySelector('.metro-setup .ride-setup-actions button').click()
 })
 await page.waitForFunction(()=>window.__bussim.metro&&!document.querySelector('#loading'),null,{timeout:300000})
 for(const [w,h,touch,pad] of [[1280,720,false,0],[1024,600,false,0],[1024,576,false,0],[640,360,true,0],[568,320,true,14],[480,270,true,14],[844,390,true,20]]){
 await page.setViewportSize({width:w,height:h})
 const issues=await page.evaluate(([touch,pad])=>{
 const m=__bussim.metro
 if(touch&&!m.touch){__bussim.settings.controlMode='touch';document.body.classList.add('touch-on');m.onSettingsChanged('controlMode','touch')}
 document.body.classList.toggle('touch-on',touch)
 for(const k of ['sal','sar','sat','sab'])document.documentElement.style.setProperty('--'+k,(k==='sat'||k==='sab'?pad/2:pad)+'px')
 const nodes=[...document.querySelectorAll('.md-info,.md-top,.md-check,.md-station,.md-dmi,.md-lever,.md-tstep,.md-touch,.md-tslider')].filter(e=>e.offsetWidth)
 const fail=[]
 for(const [i,a] of nodes.entries()){
 const r=a.getBoundingClientRect()
 if(r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1)fail.push(a.className+' bounds')
 for(const b of nodes.slice(i+1)){
 const s=b.getBoundingClientRect()
 const x=Math.min(s.right,r.right)-Math.max(s.left,r.left),y=Math.min(s.bottom,r.bottom)-Math.max(s.top,r.top)
 if(x>1&&y>1)fail.push([a.className,b.className,Math.round(x),Math.round(y)])
 }}
 for(const e of document.querySelectorAll('.md-hud button'))if(e.offsetWidth){const r=e.getBoundingClientRect();if(!e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))fail.push('miss '+e.innerText)}
 return {nodes:nodes.map(n=>n.className),fail}
 },[touch,pad])
 console.log(w,h,JSON.stringify(issues))
 if(issues.fail.length||!issues.nodes.some(x=>x.includes(touch?'md-touch':'md-lever')))process.exitCode=1
 }
 console.log('errors',errors);assert.deepEqual(errors,[])
}finally{await browser.close()}
