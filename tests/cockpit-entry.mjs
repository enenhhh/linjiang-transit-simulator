// No debug API and no renderer interception. Use a fresh browser context.
import {chromium} from 'playwright'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage','--disable-accelerated-2d-canvas','--disable-gpu-compositing']})
try{
 const p=await browser.newPage({offline:true,isMobile:true,hasTouch:true,viewport:{width:640,height:360}})
 const errors=[];p.setDefaultTimeout(180000)
 p.on('pageerror',e=>errors.push(String(e)))
 p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
 await p.addInitScript(()=>{if(location.protocol==='file:'&&!localStorage.getItem('bussim.settings.v1'))localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'low',resolution:.5,viewScale:.5,trafficDensity:0,shadows:false,reflections:'off',clouds:false,voiceAnnounce:false}))})
 const tap=s=>p.locator(s).first().tap()
 const go=async()=>{
  await p.goto(pathToFileURL(process.env.OFFLINE_FILE||'dist_single/index.html').href)
  await p.waitForFunction(()=>!document.querySelector('#loading')&&document.querySelector('.mm-quick'))
  console.log(p.url(),await p.title())
  assert.equal(await p.evaluate(()=>typeof window.__bussim),'undefined')
  await tap('.mm-quick-btns .primary')
  await p.waitForFunction(()=>!document.querySelector('#loading')&&document.querySelector('#hud.custom-cab'))
  const x=await p.locator('[data-r=pthr]').boundingBox()
  console.log('throttle',x)
  return x.x
 }
 assert(await go()>320)
 await tap('[data-r=moreBtn]');await tap('[data-layout=edit]')
 await tap('[data-do=left]');await tap('[data-do=save]')
 await p.locator('.cp-editor').waitFor({state:'detached'})
 console.log('saved',await p.evaluate(()=>JSON.parse(localStorage.getItem('bussim.settings.v1')).cockpit))
 await p.goto('about:blank')
 assert(await go()<320)
 await tap('#hud [data-a=pause]');await tap('.pause-screen [data-a=resume]')
 assert.deepEqual(errors,[]);console.log('PASS normal file entry, left preset, restart and pause/resume')
}finally{await browser.close()}
