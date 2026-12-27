import assert from 'node:assert/strict'
import {open} from './batch1/browse.mjs'
const {p,shot,evaluate:E,wait,record,log,close}=await open('ride',{width:844,height:390,touch:true,settings:{timeMode:'fixed',timeOfDay:8}})
try{
 await E(()=>Object.assign(__bussim.settings,{maxBuses:12,maxCars:5,maxPeds:5}))
 await p.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap()
 await p.locator('.ride-line-open').tap()
 await p.locator('.ride-line-query').fill('102路')
 const l=await E(()=>{const l=__bussim.city.lines.find(l=>l.name==='102路');return [l.id,l.stops[0]]})
 await p.locator('[data-line-id="'+l[0]+'"].ride-line-option').tap()
 await p.getByLabel('上车站点',{exact:true}).selectOption(String(l[1]))
 await p.getByRole('button',{name:'开始乘坐'}).tap()
 await wait(()=>__bussim.explore?.rideBus&&!document.querySelector('#loading'))
 await p.setViewportSize({width:568,height:320})
 const station=await E(()=>{
 const g=__bussim.explore,b=g.rideBus
 for(let i=0;i<1200;i++){
  g.update(.08)
  if(b.state==='dwell'&&b.doorT>=1){
   if(g.state.near?.bus===b){delete g.input.move;break}
   const a=b.doorWorldPos(0),dx=a.x-g.player.x,dz=a.z-g.player.z,d=Math.hypot(dx,dz),h=g.xcam.yaw
   if(d>3)g.input.move=()=>({x:(dz*Math.sin(h)-dx*Math.cos(h))/d,y:(dx*Math.sin(h)+dz*Math.cos(h))/d,mag:.7})
   else delete g.input.move
  }
 }
 g._updateHud(.1);__bussim.renderer.render(g.scene,g.camera)
 return [g.state.near?.bus===b,b.state,b.doorT,g.hud.$.actions.innerText]
 })
 record('station',station);assert(station[0])
 await shot('board')
 await p.locator('.xp-actions [data-a=interact]').tap({timeout:90000})
 const ride=await E(()=>{
 const g=__bussim.explore
 for(let i=0;i<650;i++){g.update(.08);if(g.mode==='busPassenger'&&g.rideBus.state==='drive'&&g.hud.$.actions.innerText.includes('铃'))break}
 g._updateHud(.1);__bussim.renderer.render(g.scene,g.camera)
 return [g.mode,g.rideBus.state,g.hud.$.actions.innerText]
 })
 record('riding',ride);assert.equal(ride[0],'busPassenger')
 await shot('bell')
 await p.locator('.xp-actions button').filter({hasText:'铃'}).tap({timeout:90000})
 const bell=await E(()=>{const g=__bussim.explore;g.update(.08);g._updateHud(.1);return g.passengers.player.bellFor})
 record('bell',bell);assert(bell!=null)
 await shot('requested');assert.deepEqual(log.pageErrors,[]);assert.deepEqual(log.external,[])
}finally{await close()}
