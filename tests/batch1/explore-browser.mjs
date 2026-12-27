// 城市漫游。在末班后指定起终点，使用实际运营时钟和手机 UI 的规划函数。
// 手柄和长按快进的夹具分别替代外围硬件、正在运行的列车，保留原动作分发与运行逻辑。
import {open} from './browse.mjs'
const {p,record,close,evaluate:E,shot,wait}=await open('explore',{width:1120,height:630,settings:{timeOfDay:22+59/60,timeScale:4,timeMode:'auto',weather:'clear'}})
const click=s=>E(s=>document.querySelector(s).click(),s)
const key=k=>p.keyboard.press(k)
try{
 await E(()=>[...document.querySelectorAll('.mm-item')].find(el=>el.textContent.includes('城市漫游')).click())
 await wait(()=>__bussim.explore && !document.querySelector('#loading'))
 const state=()=>E(()=>{const b=__bussim,g=b.explore,s=b.settings;return {mode:g.mode,phone:g.phone?.isOpen,help:g.hud.helpOpen,paused:g.paused,pausePanel:g.hud.paused,settingsOpen:!!b.ui.layers.settings,scale:g.timeScale,sScale:s.timeScale,auto:g.timeAuto,sMode:s.timeMode,tod:g.tod,sTod:s.timeOfDay,weather:g.weather,sWeather:s.weather,clock:g.traffic.busServiceNow,time:g.time,car:g.car?.type,active:document.activeElement?.tagName}})
 record('start',await state())
 await E(()=>__bussim.explore.phone.openTab('nav'))
 await wait(()=>getComputedStyle(__bussim.explore.phone._navResultEl).visibility==='visible')
 record('lastDeparture',await E(()=>{
   const g=__bussim.explore;g.update(.025)
   const ph=g.phone,c=g.city,l=c.lines[0],from=c.stops[l.stops[0]],to=c.stops[l.stops.at(-1)]
   ph._chooseOrigin({...from,stopId:from.id});ph._chooseDest(to.id);ph._planTransit(ph._resolveDest())
   const tt=ph._timetable(l,false),plans=ph._plans.map(p=>({tag:p.tag,lines:p.busLines,first:p.legs.find(q=>q.type==='bus'),fastest:p.fastest,seconds:p.time}))
   return {from:from.name,to:to.name,trafficClock:g.traffic.busServiceNow,phoneClock:ph._busNow(),hour:ph._hour(),hasOps:!!ph._ops,tableLast:tt.last,next:tt.next,hint:ph._scheduleHint(tt),plans,visibleText:ph._navResultEl.innerText}
 }))
 await key('g');record('pressGInPhone',await state())
 await key('Escape')
 await key('Escape');record('pause',await state());await click('.xp-pause [data-a=settings]');record('settingsOpen',await state())
 await key('Escape');record('escapeSettings',await state())
 await E(()=>__bussim.explore.frame());record('escapeFrame',await state())
 await click('.xp-pause [data-a=resume]')
 record('padPause',await E(()=>{
 const m=__bussim.explore,pad={connected:true,axes:[0,0,0,0],buttons:Array.from({length:16},()=>({value:0,pressed:false}))}
 Object.defineProperty(navigator,'getGamepads',{value:()=>[pad],configurable:true})
 const save=m.renderer.render;m.renderer.render=()=>{}
 try{return [false,true,false,true,false].map(down=>{pad.buttons[9].pressed=down;pad.buttons[9].value=Number(down);m.frame();return {start:down,paused:m.paused,showPause:m.hud.paused,prev:m.input._padPrev.start}})}
 finally{m.renderer.render=save}
 }))
}finally{await close()}
