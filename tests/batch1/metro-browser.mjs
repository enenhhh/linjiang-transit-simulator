import {open} from './browse.mjs'
const {browser,p,record,close,evaluate:E,shot,resize,wait}=await open('metro')
const click=s=>E(s=>document.querySelector(s).click(),s)
const byText=(s,t)=>E(([s,t])=>[...document.querySelectorAll(s)].find(el=>el.textContent.includes(t)).click(),[s,t])
try{
 const opts=await E(()=>{
   const text=(s,t)=>[...document.querySelectorAll(s)].find(el=>el.textContent.includes(t)).click()
   text('.mm-item','驾驶地铁')
   const line=n=>document.querySelectorAll('.metro-lines button')[n-1].click()
   const info=()=>{let area=[...document.querySelectorAll('.opt-group')].find(g=>g.querySelector('h3')?.textContent==='停站模式');return {tag:area.querySelector('.on')?.textContent,description:area.querySelector('.seg-desc').textContent,n:document.querySelectorAll('.metro-setup select option').length,stats:document.querySelector('.metro-stats')?.innerText}}
   line(10);text('.opt-group .seg button','大站快车');const a=info()
   line(1);line(10);const b=info()
   return [a,b]
 })
 record('fast',opts[0]);record('reselected',opts[1])
 if(process.env.REVIEW_SCREENSHOTS==='1')await shot('reselected')
 await E(()=>document.querySelector('.metro-setup .ride-setup-actions button').click())
 await wait(()=>__bussim.metro && !document.querySelector('#loading'))
 const state=()=>E(()=>{const m=__bussim.metro;return {id:m.line.id,express:m.train.express,stops:m.train.path.stops.length,paused:m.paused,menu:!!__bussim.ui.layers.pause,help:m.hud.help.classList.contains('on'),touch:!!document.querySelector('.md-touch'),setting:__bussim.settings.controlMode,body:document.body.className,time:m.simT,horn:m.session.horn}})
 record('metro-initial',await state())
 for(const k of ['Escape','F1','h']){
  await p.keyboard.down(k);record(k+'-down',await state())
  await p.keyboard.up(k);record(k+'-up',await state())
  if(k!=='h')await p.keyboard.press(k)
 }
 await byText('.md-btn','暂停');record('clickPause',await state())
 await click('.pause-screen [data-a=settings]');await click('[data-t="操控"]')
 await click('.set-seg [data-v="touch"]');await click('.set-head .primary')
 record('touch-while-paused',await state());await click('.pause-screen [data-a=resume]')
 record('touch-after-resume',await state())
 await byText('.md-btn','暂停')
 await click('.pause-screen [data-a=settings]');await click('[data-t="操控"]')
 await click('.set-seg [data-v="keyboard"]')
 await click('[data-bind="metro:doorL"]');await p.keyboard.press('j');await click('.set-head .primary')
 record('pauseKeys',await E(()=>document.querySelector('.pause-help').textContent))
 await click('.pause-screen [data-a=resume]')
 await byText('.md-btn','帮助')
 record('help-keys',await E(()=>({keys:__bussim.settings.keyBinds,help:__bussim.metro.hud.help.textContent.trim().slice(0,1300)})))
 record('ready',await E(()=>__bussim.metro.hud.toasts.innerText))
 const acts=await E(()=>{const m=__bussim.metro, orig=m.input.onAction;m.input.onAction=(a,v)=>{(window.__acts??=[]).push([a,v.down]);orig(a,v)};return m.train.express})
 await p.keyboard.press('j');await p.keyboard.press('q')
 record('actualJQ',await E(()=>window.__acts))
 await shot('help')
 await click('.md-help [data-x]')
 record('padPause',await E(()=>{
 const m=__bussim.metro,pad={connected:true,axes:[0,0,0,0],buttons:Array.from({length:16},()=>({value:0,pressed:false}))}
 Object.defineProperty(navigator,'getGamepads',{value:()=>[pad],configurable:true})
 const save=m.renderer.render;m.renderer.render=()=>{}
 try{return [false,true,false,true,false].map(down=>{pad.buttons[9].pressed=down;m.frame();return {start:down,paused:m.paused,showPause:!!__bussim.ui.layers.pause,prev:m.input._padPrev[9]}})}
 finally{m.renderer.render=save}
 }))
}finally{await close()}
