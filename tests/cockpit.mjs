import {open} from './batch1/browse.mjs'
import assert from 'node:assert/strict'
const old=process.argv.includes('--before')
const {p,close,wait,shot,record,evaluate:E,resize,log}=await open(old?'before':'after',{width:568,height:320,sticky:true,touch:true,settings:{timeMode:'fixed',timeOfDay:8}})
const tap=s=>p.locator(s).first().tap()
async function frame(w,h,safe=false){
 await resize(w,h)
 await E(async safe=>{
 for(const [k,v] of Object.entries({sal:34,sar:34,sat:7,sab:18}))document.documentElement.style.setProperty('--'+k,(safe?v:0)+'px')
 let b=__bussim,g=b.game;g.resize();g.rig.update(.06,g.phys,g.mesh,g.phys.steerAngle);g.hud(g.input.state,g.lane,g.city.edges[g.lane.edge]);await new Promise(requestAnimationFrame);b.renderer.render(g.scene,g.camera)
 },safe)
 await p.waitForTimeout(240)
}
async function measure(name){
 const result=await E(()=>{
 const items=document.querySelectorAll('#hud .touch button,#hud .pedal,#hud .wheel,#hud .speed-hud,#hud .cab-strip,#hud .next-stop,#hud [data-a=pause],#minimap-wrap')
 const rects={},miss=[]
 for(const t of items){
 const r=t.getBoundingClientRect();if(!r.width||getComputedStyle(t).visibility==='hidden')continue
 const key=t.dataset.p||t.dataset.a||t.dataset.r||t.className
 rects[key]=[r.x,r.y,r.width,r.height].map(Math.round)
 if(t.matches('button,.pedal,summary,[data-a=pause]')&&!t.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))miss.push(key)
 }
 return {rects,miss,cam:__bussim.game.rig.mode}
 })
 record(name,result);return result
}
try{
 await tap('.mm-quick-btns .primary')
 await wait(()=>__bussim.game?.clock&&!document.querySelector('#loading'))
 await E(()=>__bussim.game.update(.05))
 for(const [w,h,safe] of [[568,320],[640,360],[844,390,true],[568,320,true]]){
 await frame(w,h,safe);const name=w+(safe?'-safe':'-normal'); const check=await measure(name);if(!old)assert.deepEqual(check.miss,[]);await shot(name)
 }
 // EDIT
 if(!old){
 const more='[data-r=moreBtn]', layout='[data-layout=edit]'
 const select=async n=>{await tap('[data-do='+n+']');await p.waitForTimeout(170)}
 const enter=async()=>{
 await tap(more);await p.waitForTimeout(180);await tap(layout)
 await p.locator('.cp-editor[open]').waitFor({timeout:3000})
 assert(await E(()=>__bussim.game.paused))
 }
 // STATION
 await frame(640,360)
 const stable=await measure('moving-layout')
 const stop=await E(()=>{
 const b=__bussim,g=b.game,P=g.phys,pt=g.pointAt(g.geo.stopAt[0].s)
 P.reset(pt.x,pt.z,pt.h,pt.y,pt.pitch);P.edgeHint=null;g.trackRoute(P.x,P.z,true);g.update(.05)
 return g.dockOk
 })
 assert(stop)
 await frame(640,360);await shot('stop-ready')
 await tap('[data-r=tdoor0]')
 await E(()=>{for(let i=0;i<35;i++)__bussim.game.update(.04)})
 await frame(640,360);await shot('stop-open')
 const stopped=await measure('doors-open')
 for(const k of ['wheel','frontDoor','rearDoor','R','N','D','camera','pbrake','pthr'])assert.deepEqual(stopped.rects[k],stable.rects[k])
 record('door',await E(()=>({dock:__bussim.game.dockOk,open:__bussim.game.doorOpen[0]})))
 assert(await E(()=>__bussim.game.doorOpen[0]))
 await tap('[data-r=tdoor0]')
 await frame(568,320,true)
 await enter();await shot('edit-568')
 await select('left');await select('plus')
 const c=await p.context().newCDPSession(p)
 const pad=p.locator('[data-grip=aux]')
 const {x,y,width,height}=await pad.boundingBox()
 const point=(dx,dy)=>({x:x+width/2+dx,y:y+height/2+dy})
 for(const [type,touchPoints] of [['touchStart',[point(0,0)]],['touchMove',[point(10,-13)]],['touchEnd',[]]])
  await c.send('Input.dispatchTouchEvent',{type,touchPoints})
 await p.waitForTimeout(100);await shot('edit-left')
 await select('save')
 await p.waitForTimeout(450);record("afterSave",await E(()=>[__bussim.game.paused,__bussim.settings.cockpit,document.querySelector(".cp-editor small")?.textContent]))
 const stored=await E(()=>JSON.parse(localStorage.getItem('bussim.settings.v1')).cockpit)
 record('stored',stored)
 assert(stored.left&&stored.wheel.size===105&&stored.aux.y<0)
 assert(!await E(()=>__bussim.game.paused))
 for(const [w,h,s] of [[568,320,true],[640,360,false],[844,390,true]]){
  await frame(w,h,s)
  const a=await measure('left'+w)
  assert(a.rects.wheel[0]>a.rects.pthr[0]);assert.deepEqual(a.miss,[])
  await shot('left'+w)
 }
 await enter();await select('reset');await select('cancel')
 assert(await E(()=>__bussim.game.paused&&__bussim.settings.cockpit.left))
 await tap('.pause-screen [data-a=resume]')
 await enter();await select('reset');await select('save')
 assert(!await E(()=>__bussim.settings.cockpit.left))
 await frame(568,320,true)
 await E(()=>{window.traces=[];document.addEventListener('pointerdown',e=>{let b=e.target.closest('[data-a],[data-r]');traces.push([b?.dataset.p||b?.dataset.a||b?.dataset.r,e.isTrusted])},true)})
 for(const key of ['frontDoor','rearDoor','lights','rearCam','rearCam','indicatorL','indicatorR','hazard','handbrake','R','N','D','camera','horn','pbrake','pthr']){
 const sel=key.length===1?'[data-p='+key+']':key.startsWith('p')?'[data-r='+key+']':'.touch [data-a='+key+']'
 await tap(sel);assert.deepEqual(await E(()=>traces.at(-1)),[key,true])
 }
 record('trusted',await E(()=>traces))
 await tap(more);await p.waitForTimeout(180);await shot('tray')
 assert.deepEqual((await measure('tray')).miss,[])
 await tap('.more-tray [data-a=highBeam]')
 await tap('#hud [data-a=pause]');assert(await E(()=>__bussim.game.paused))
 await tap('.pause-screen [data-a=resume]')
 assert(!await E(()=>__bussim.game.paused))
 assert.deepEqual(log.pageErrors,[]);assert.deepEqual(log.external,[])
 console.log('PASS')
 }
}finally{await close()}
