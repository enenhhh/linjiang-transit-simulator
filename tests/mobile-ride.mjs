import assert from 'node:assert/strict'
import {open} from './batch1/browse.mjs'
const legacy=process.env.LEGACY==='1',oldMobile=process.env.LEGACY==='3'
const {p,shot,evaluate:E,wait,record,log,close}=await open(legacy?'ride-original':oldMobile?'ride-2003':'front-ride',{width:844,height:390,touch:true,settings:{timeMode:'fixed',timeOfDay:8,quality:"medium",resolution:1,viewScale:.75,shadows:false,shadowQuality:"off",reflections:"static",clouds:true,showFps:true}})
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
 p.setDefaultTimeout(15000)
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
 const camera=p.locator('.xp-tr-btns [data-a=camera]')
 if(!legacy)await camera.tap()
 const front=await E(()=>{
  const B=__bussim,g=B.explore,b=g.rideBus,cam=g.camera,T=g.traffic
  const fn=T._render;let updates=0;T._render=function(...a){updates++;return fn.apply(this,a)}
  const sky=g.world.sky,sw=sky.set;let skyUpdates=0
  sky.set=function(...a){skyUpdates++;return sw.apply(this,a)}
  g.clock.getDelta=()=>1/30;g.frame();T._render=fn;sky.set=sw
  g._updateHud(.1)
  const orig=HTMLCanvasElement.prototype.getContext;window.extraGL=new Set()
  HTMLCanvasElement.prototype.getContext=function(...a){
    const ret=orig.apply(this,a);if(ret && a[0]==='webgl2'&&this!==B.renderer.domElement)extraGL.add(ret);return ret
  }
  return {on:g.state.frontView,fov:cam.fov,ahead:(cam.position.x-b.x)*Math.sin(b.h)+(cam.position.z-b.z)*Math.cos(b.h)-b.len*.5,msaa:B.renderer.getContext().getContextAttributes().antialias,updates,ticks:g.simClock.lastSteps,skyUpdates,reflection:[g.scene.environment?.image?.width,g.scene.environment?.image?.height]}
 })
 record('front',front);await shot('front')
 assert.equal(front.ticks,2)
 if(!legacy){
   assert(front.on&&front.fov===76&&front.ahead>.1&&!front.msaa)
   assert.equal(front.updates,1);assert.equal(front.skyUpdates,1)
   assert.deepEqual(front.reflection,[384,512])
 }else{
   assert.equal(front.updates,2);assert.equal(front.skyUpdates,2)
   assert.deepEqual(front.reflection,[768,1024])
 }
 await p.locator('.xp-ui [data-a=pause]').tap()
 if(oldMobile)await E(()=>localStorage.setItem('lj.inspector.spatial','on'))
 await E(()=>{
   const draw=CanvasRenderingContext2D.prototype.drawImage
   window.routeCopies=0
   CanvasRenderingContext2D.prototype.drawImage=function(...a){
     if(this.canvas.dataset.i==='route'&&a[0] instanceof HTMLCanvasElement)routeCopies++
     return draw.apply(this,a)
   }
 })
 await p.locator('.xp-pause .ai-inspector-open').tap()
 const panel=p.locator('#ai-driving-inspector');await panel.waitFor()
 await panel.locator('[data-i=run]').tap()
 const watch=await E(()=>{
  const g=__bussim.explore
  for(let i=0;i<40;i++)g.update(1/60,true)
  const w=g.traffic._driverWatch
  return {paused:g.paused,watching:w?.vehicle===g.rideBus,sample:!!w?.latest}
 })
 record('watch',watch)
 const spatial=panel.locator('[data-i=spatial]')
 assert(watch.watching&&watch.sample)
 await p.waitForFunction(()=>extraGL.size===1,null,{timeout:15000})
 await p.waitForFunction(()=>document.querySelector('[data-i=spatial]').textContent==='3D',null,{timeout:15000})
 const data=await E(()=>{
   const gl=[...extraGL][0],n=document.querySelector('[data-i=route]')
   return {viewport:[gl.drawingBufferWidth,gl.drawingBufferHeight],route:[n.width,n.height],aa:gl.getContextAttributes().antialias,
     panel:document.querySelector('[data-i=spatial]').textContent,attached:gl.canvas.isConnected,visible:!gl.canvas.hidden,routeCopies}
 })
 record('spatial',data)
 assert.equal(await spatial.getAttribute('aria-pressed'),'true')
 if(!legacy&&!oldMobile){
   assert(data.attached&&data.visible&&data.aa)
   assert.equal(data.routeCopies,0);assert.deepEqual(data.viewport,data.route)
 }
 const frames=[]
 for(let i=0;i<9;i++){
   const s=await E(()=>{
     const B=__bussim,g=B.explore,r=B.renderer,gl=r.getContext(),pix=new Uint8Array(4)
     r.info.autoReset=false;r.info.reset()
     const t=performance.now();g.frame();const u=performance.now()
     gl.readPixels(15,15,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pix)
     return {calls:r.info.render.calls,tri:r.info.render.triangles,submit:u-t,sync:performance.now()-t,err:gl.getError(),
       bus:[g.rideBus.id,g.rideBus.x,g.rideBus.z],camera:g.camera.position.toArray(),
       blocks:[...g.world.chunks.values()].filter(x=>x._cityBox).length,mode:document.querySelector('[data-i=spatial]').textContent}
   })
   assert.equal(s.err,0);assert.equal(s.mode,'3D')
   if(i>=3)frames.push(s)
 }
 record('frames',frames)
 await shot('spatial')
 if(!legacy&&!oldMobile){
   await spatial.tap();assert.equal(await spatial.getAttribute('aria-pressed'),'false')
   assert(await E(()=>document.querySelector('.driving-world').hidden))
   await shot('flat')
   await spatial.tap()
   assert.equal(await spatial.getAttribute('aria-pressed'),'true')
   await panel.locator('[data-i=zin]').tap()
   await panel.locator('[data-i=expand]').tap()
   await p.waitForFunction(()=>{const g=[...extraGL][0],c=document.querySelector('[data-i=route]');return g.drawingBufferWidth===c.width&&c.width>800},null,{timeout:8000})
   await shot('large')
   const overlay=await E(()=>({copies:routeCopies,same:extraGL.size===1,live:![...extraGL][0].canvas.hidden}))
   assert.deepEqual(overlay,{copies:0,same:true,live:true});record('overlay',overlay)
   await panel.locator('[data-i=expand]').tap()
 }
 await panel.locator('[data-i=close]').tap()
 assert.equal(await E(()=>document.querySelectorAll('.driving-world').length),0)
 if(!legacy)await camera.tap()
 const cabin=await E(()=>{const g=__bussim.explore;g._updateHud(.1);return [g.state.frontView,g.camera.fov,!!g.traffic._driverWatch]})
 record('cabin',cabin);if(!legacy)assert.deepEqual(cabin,[false,68,false])
 await p.locator('.xp-actions button').filter({hasText:'铃'}).tap({timeout:90000})
 const bell=await E(()=>{const g=__bussim.explore;g.update(.08);g._updateHud(.1);return g.passengers.player.bellFor})
 record('bell',bell);assert(bell!=null)
 await shot('requested')
 if(!legacy){
   const env=await E(()=>{
     const g=__bussim.explore,sky=g.world.sky,r=g.renderer,s=g.scene,rt=sky.envRT
     sky.updateEnv(r,s,122,120,128,'refresh')
     const reuse=rt===sky.envRT
     sky.updateEnv(r,s,3,0,0,'off')
     const disposed=s.environment===null&&!sky.envRT&&!sky._cube
     sky.updateEnv(r,s,3,120,128,'on')
     return {reuse,disposed,back:!!s.environment,err:r.getContext().getError()}
   })
   record('reflections',env);assert.deepEqual(env,{reuse:true,disposed:true,back:true,err:0})
 }
 assert.deepEqual(log.pageErrors,[]);assert.deepEqual(log.external,[])
}finally{await close()}
