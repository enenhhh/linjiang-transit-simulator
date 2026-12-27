// 布局扫描的交叉验证。调用 Chromium 的触屏输入，用实际 pointerdown 的目标判断命中。
import {open} from './browse.mjs'
const {p,record,close,evaluate:E,shot,wait,resize}=await open('touch-hit',{width:740,height:360,touch:true,settings:{lineId:4,busByLine:{4:'t12'}}})
const prep=async(w,h,safe)=>{
 await resize(w,h)
 await E(async safe=>{for(const [k,v] of Object.entries({sal:34,sar:34,sat:7,sab:18}))document.documentElement.style.setProperty('--'+k,(safe?v:0)+'px')
 const b=__bussim,g=b.game;g.resize();g.rig.update(.06,g.phys,g.mesh,g.phys.steerAngle);g.hud(g.input.state,g.lane,g.city.edges[g.lane.edge]);await new Promise(requestAnimationFrame);b.renderer.render(g.scene,g.camera)},safe)
}
const tap=async (s,x=.5,y=.5)=>{
 const r=await p.locator(s).first().boundingBox()
 await p.touchscreen.tap(r.x+x*r.width,r.y+y*r.height)
 return await E(()=>{const b=__bussim,g=b.game;return {latest:window.hitlog.at(-1),mode:g.rig.mode,lights:g.input.state.lights,indicator:g.input.state.indicator,open:g.ui.layers.hud.classList.contains('more-open'),paused:g.paused}})
}
try{
 await p.locator('.mm-quick-btns .primary').first().tap()
 await wait(()=>__bussim.game?.clock&&!document.querySelector('#loading'))
 await E(()=>{const g=__bussim.game;g.update(.05)
 window.hitlog=[]
 document.addEventListener('pointerdown',e=>{const el=e.target.closest('[data-a],[data-r]')||e.target
 hitlog.push({target:el.dataset.a||el.dataset.r||el.className,xy:[e.clientX,e.clientY],pointer:e.pointerType,trusted:e.isTrusted})},true)})
 for(const [width,height] of [[480,270],[568,320],[640,360],[740,360],[844,390]]){
  await prep(width,height,width!==480)
  record('cab'+width,await E(()=>{
    const panel=document.querySelector('[data-r=cabPanel]')
    panel.open=true
    const box=s=>document.querySelector(s).getBoundingClientRect()
    const a=box('.next-stop'),b=box('.cab-drawer')
    const hit=['cabPower','cabStart'].map(k=>{
      const el=document.querySelector('[data-r='+k+']'),r=el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
    })
    panel.open=false
    const hud=__bussim.game.ui.layers.hud
    hud.classList.add('more-open')
    const misses=[]
    for(const sel of ['.touch [data-a=indicatorR]','.dock [data-a=camera]','[data-r=moreBtn]','.more-tray .btn']){
      for(const el of hud.querySelectorAll(sel)){
        const r=el.getBoundingClientRect()
        for(const [u,v] of [[.5,.5],[.2,.2],[.8,.2],[.2,.8],[.8,.8]]){
          const at=document.elementFromPoint(r.x+r.width*u,r.y+r.height*v)
          if(!el.contains(at))misses.push([sel,u,v,at?.className])
        }
      }
    }
    hud.classList.remove('more-open')
    return {misses,overlap:a.right>b.left&&a.left<b.right&&a.bottom>b.top&&a.top<b.bottom,hit,rect:[b.x,b.y,b.width,b.height],stop:[a.x,a.y,a.width,a.height]}
  }))
 }
 await prep(568,320,true)
 record('568more',await tap('[data-r=moreBtn]'));await shot('568-safe-more')
 record('568right',await tap('.touch [data-a=indicatorR]'))
 if(await E(()=>__bussim.game.ui.layers.hud.classList.contains('more-open')))await tap('[data-r=moreBtn]')
 record('568rightControl',await tap('.touch [data-a=indicatorR]'))
 await prep(480,270,false)
 record('480camera',await tap('.touch [data-a=camera]'))
 record('480more',await tap('[data-r=moreBtn]'))
 await prep(844,390,false)
 const pedal=await p.locator('[data-r=pthr]').boundingBox(),cdp=await p.context().newCDPSession(p)
 const point={x:pedal.x+pedal.width*.5,y:pedal.y+pedal.height*.2,id:1}
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
 record('pedalBefore',await E(()=>__bussim.game.input.touch.throttle))
 record('pedalBlur',await E(()=>{window.dispatchEvent(new Event('blur'));return __bussim.game.input.touch.throttle}))
 record('pedalPause',await E(()=>{__bussim.game.togglePause();return __bussim.game.input.touch.throttle}))
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 record('pedalReleased',await E(()=>__bussim.game.input.touch.throttle))
 record('events',await E(()=>window.hitlog))
}finally{await close()}
