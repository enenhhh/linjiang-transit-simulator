// 公交业务受控复现，区分直接按键、真实菜单与摆位夹具。运行方式见 README。
import {open} from './browse.mjs'
const {p,record,close,evaluate:E,wait}=await open('bus',{width:1024,height:576,settings:{lineId:0,timeOfDay:8,timeScale:4,timeMode:'auto',autoHold:false}})
const click=s=>p.locator(s).first().evaluate(el=>el.click())
const key=k=>p.keyboard.press(k)
try{
 await click('.mm-quick-btns .primary')
 await wait(()=>__bussim.game && !document.querySelector('#loading'))
 const state=()=>E(()=>{const b=__bussim,g=b.game,I=g.input;return {line:g.line.name,stop:g.city.stops[g.geo.stopAt[g.stopIdx]?.stopId]?.name,transfer:!!g.transfer,duty:!!g.duty,type:g.type.id,paused:g.paused,pausePanel:!!b.ui.layers.pause,settings:!!b.ui.layers.settings,gear:I.state.gear,handbrake:I.state.handbrake,horn:I.state.horn,hornKeys:I._hornKeys,cam:g.rig.mode,power:g.driverPower.phase}})
 record('start',await state())
 await p.keyboard.down('h');await E(()=>window.dispatchEvent(new Event('blur')));await p.keyboard.up('h')
 record('blur',await state());await key('h');record('hornAgain',await state())
 await E(()=>{const i=__bussim.game.input;i._hornKeys=0;i.trigger('horn',false)})
 await key('Escape');record('paused',await state());await key('f');await key('c');record('pauseAfterFC',await state());await key('f')
 await click('.pause-screen [data-a=settings]');record('settings',await state());await key('Escape')
 record('escapeSettings',await state())
 if(await p.locator('.set-head .primary').count())await click('.set-head .primary')
 if((await state()).paused)await click('.pause-screen [data-a=resume]')
 record('docking',await E(()=>{
   const g=__bussim.game,P=g.phys,sa=g.geo.stopAt[0],st=g.city.stops[sa.stopId],pt=g.pointAt(sa.s)
   const results=[]
   for(const [gap,reverse] of [[0,false],[-4,false],[0,true],[3,false],[6,false],[10,false]]){
    P.reset(pt.x-Math.cos(pt.h)*gap,pt.z+Math.sin(pt.h)*gap,pt.h+(reverse?Math.PI:0),pt.y,pt.pitch)
    P.edgeHint=null;g.trackRoute(P.x,P.z,true);g.update(.05)
    const ln=g.lane
    results.push({stop:st.name,gap,reverse,speed:P.speed,at:g.stopIdx,sameSide:ln.edge===st.edge&&ln.dirSign===st.dirSign,onRoad:ln.onRoad,heading:P.h,expectedHeading:pt.h,lateral:ln.lateral,routeDist:g._turnOffset,stopDelta:g.stopDelta(sa),dockOk:g.dockOk})
   }
   g.toggleDoor(0)
   return {results,door:g.doorOpen[0],docked:g.docked,stopId:sa.stopId}
 }))
 record('pedestrianGreen',await E(()=>{
   const g=__bussim.game,P=g.phys,c=g.city
   g.doorOpen.fill(false);g.doorT.fill(0);g.docked=null
   for(const [id,node] of g.signals.nodes)for(const edge of node.groups.keys()){
    const e=c.edges[edge],d=e.b===id?1:-1,walk=g.signals.pedState(id,edge)
    if(e.gradeSep||e.oneway||c.usableLength(e)<60||!walk?.walk||walk.displayRemain<2||c.nodes[id].y>0)continue
    const pt=c.laneCenter(e,d,e.lanes-1,c.usableLength(e)-P.length/2-1.4)
    if(Math.abs(pt.y)>.05)continue
    P.reset(pt.x,pt.z,pt.h,pt.y,pt.pitch);P.edgeHint=null;P.speed=6;g.input.state.handbrake=false
    const z=P.length/2+.1
    const ped={x:P.x+Math.sin(P.h)*z,z:P.z+Math.cos(P.h)*z,h:P.h+Math.PI/2,len:.5,wid:.5,y:P.y,kind:'ped',node:id,e,mode:'cross',v:1}
    g.traffic.extraObstacles=[ped];g.traffic._rebuildHash(null)
    const text=()=>document.querySelector('.toasts')?.textContent
    const before={score:g.scoring.score,toasts:text(),rule:g.signals.getState(id,edge),walk}
    g.update(.016)
    const hit=P.lastCollision
    return {id,edge,before,after:{score:g.scoring.score,violations:g.scoring.violationList(),toasts:text(),rule:g.signals.getState(id,edge),walk:g.signals.pedState(id,edge),kind:hit?.kind,strength:hit?.strength,pedRef:hit?.obb?.ref===ped}}
   }
   throw new Error('无符合条件的信号路口')
 }))
 record('emptySession',await E(()=>{
  const g=__bussim.game;g.togglePause()
  const q=document.querySelector('.pause-screen [data-a=quit]');q.click();q.click()
  return document.querySelector('.result')?.innerText
 }))
 record('roundDuration',await E(()=>{__bussim.ui.showResult({duration:59.8});return document.querySelector('.result')?.innerText}))
}finally{await close()}
