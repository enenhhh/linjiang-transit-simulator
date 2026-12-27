import assert from 'node:assert/strict'
import {buildCity} from '../../src/city.js'
import {Traffic} from '../../src/traffic.js'
import {SignalSystem} from '../../src/signals.js'
import {register} from 'node:module'
register('data:text/javascript,' + encodeURIComponent("export function load(url,ctx,next){return url.endsWith('.css') ? {format:'module',source:'',shortCircuit:true} : next(url,ctx)}"))
const {ExploreGame}=await import('../../src/explore.js')
const c=buildCity(), sig=new SignalSystem(c)
const settings={timeScale:4,timeMode:'fixed',maxBuses:36,maxBikes:0,maxCars:0,maxPeds:0,passengerRate:0,driverSeed:18}
const t=new Traffic(null,c,sig,settings), o=t._ops
o.clock.step(.1,10,4,true)
const g=Object.assign(Object.create(ExploreGame.prototype),{city:c,traffic:t,state:{name:'onFoot'},hud:{toast(){}},time:20,tod:10})
const first=c.lines[0], loop=c.lines.find(l=>l.loop&&l.stopsBack?.length)
function call(line,idx,rev=false) {
 const id=(rev?line.stopsBack:line.stops)[idx], stop=c.stops[id]
 const pl=t.player={x:stop.x,z:stop.z,y:stop.y||0,h:0,len:.6,wid:.6,ped:true,speed:0}
 g.busWait={stopId:id,lines:new Set([line.id])}
 g.callBus()
 const b=t.buses.find(b=>b.called)
 assert.ok(b,line.name+' '+id+' '+g.busWait.notice.text)
 assert.equal(b.rev,rev)
 assert.equal(b.calledStopId,id)
 assert.equal(b.inService,true)
 assert.equal(t._opsLive.get(b.fleetId),b)
 assert.equal(g.stopEta(id).find(e=>e.lineId===line.id).bus,b)
 g.callBus()
 assert.equal(t._opsExtras.size,1)
 // 其余计划照常保留，测试期间关闭周围随机车辆以隔离信号、进站与开门。
 settings.maxBuses=0
 let sec=0
 while(sec<140 && !(b.curStop===id&&b.doorT===1)){
   sig.update(.1)
   t.update(.1,{player:pl,timeOfDay:10,weather:'clear',grip:1})
   sec+=.1
 }
 console.log(line.name,rev,idx,stop.name,Math.round(sec*10)/10,b.state,b.curStop,b.doorT)
 assert.equal(b.curStop,id)
 assert.equal(b.doorT,1)
 t._removeBus(b)
 t._opsExtras.clear()
 settings.maxBuses=36
}
call(first,5)
call(first,0)
call(first,3,true)
if(loop)call(loop,2)
const id=first.stops[5]
assert.equal(t.callBus(first.id,id,110,1,true),null)
assert.equal(t.callBus(first.id,first.stops.at(-1),110,10,true),null)
assert.equal(t.callBus(first.id,id,420,10).queued,true)
console.log('OK')
