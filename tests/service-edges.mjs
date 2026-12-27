import {buildCity} from '../src/city.js'
import {Traffic} from '../src/traffic.js'
import {SignalSystem} from '../src/signals.js'
import {register} from 'node:module'
import {CityFlow} from '../src/flow_system.js'
import {FlowBusPassengers} from '../src/flow_bus_passengers.js'
import {MetroRide} from '../src/explore/metro_ride.js'
import {intersectsRailSite} from '../src/rail_hubs.js'
import {saveSettings} from '../src/settings.js'
import {Input} from '../src/input.js'
register('data:text/javascript,' + encodeURIComponent("export function load(url,ctx,next){return url.endsWith('.css') ? {format:'module',source:'',shortCircuit:true} : next(url,ctx)}"))
const {ExploreGame}=await import('../src/explore.js')
function verify(name,result,proof){ console.log(result?'PASS':'FAIL',name,JSON.stringify(proof)); if(!result)process.exitCode=1 }
const pad={connected:true,axes:[0,0,0,0],buttons:Array.from({length:16},()=>({value:0,pressed:false}))}
Object.defineProperty(navigator,'getGamepads',{value:()=>[pad],configurable:true})
const actions=[],input=Object.assign(Object.create(Input.prototype),{state:{},padLook:{x:0,y:0},_padPrev:{},trigger:a=>actions.push(a)})
for(const i of [12,13,14]){for(const key of [8,i])pad.buttons[key].pressed=true;input.pollPad();for(const key of [8,i])pad.buttons[key].pressed=false;input.pollPad()}
verify('G01',actions.join()==='cabPower,cabStart,trolleyPoles',actions)
globalThis.localStorage={setItem(){throw new Error('unavailable')}}
const saved=saveSettings('weather');verify('G03',saved?.ok===false,saved)
for(const key of ['KeyT','KeyJ']){
 const G={settings:{keyBinds:{'explore:time':'KeyJ'}},input:{held:k=>k===key}}
 const ride=Object.assign(Object.create(MetroRide.prototype),{G,space:'train',train:{state:'run',path:{stops:[]}},ann:{},lifts:{context:()=>null}})
 ride._skipTick(.1);verify('B21 '+key,(G.metroTimeScale>1)===(key==='KeyJ'),G.metroTimeScale)
}
const c=buildCity(),sig=new SignalSystem(c),l=c.lines[0],id=l.stops[5],stop=c.stops[id]
const west=c.railHubs.find(h=>h.id==='lj-west')
const hits=c.compounds.filter(p=>intersectsRailSite(p,west.site))
verify('B28',!hits.length,hits.map(({x,z,w,d,rot})=>({x,z,w,d,rot})))
const settings={timeScale:4,timeMode:'fixed',maxBuses:36,maxBikes:0,maxCars:0,maxPeds:0,passengerRate:0}
const t=new Traffic(null,c,sig,settings),o=t._ops
o.clock.step(0,10,4,true)
const p=t.player={x:stop.x,z:stop.z,y:stop.y||0,h:0,len:.6,wid:.6,ped:true,speed:0}
const g=Object.assign(Object.create(ExploreGame.prototype),{city:c,traffic:t,state:{name:'onFoot'},hud:{toast(){}},time:20,tod:10,busWait:{stopId:id,lines:new Set([l.id])}})
const msg=()=>g.busWait.notice.text, table=[...o.getTable(l.id,false)]
const reserve=o.reserveFor;o.reserveFor=()=>null
g.callBus();verify('no spare',!t._opsExtras.size&&/暂无/.test(msg()),msg());o.reserveFor=reserve
g.callBus();const b=t.buses.find(b=>b.called)
verify('first',!!b,msg())
g.time+=131;g.callBus();verify('repeat after 131s',t._opsExtras.size===1&&/途中/.test(msg()),msg())
b.called=false;g.callBus();verify('existing normal',t._opsExtras.size===1&&/已有来车/.test(msg()),msg())
b.called=true;g.tod=1;g.callBus();verify('fixed light existing',/途中/.test(msg()),msg())
g.tod=10; o.clock.value=23*3600+5;g.callBus();verify('existing after closing',/途中/.test(msg()),msg())
t._removeBus(b);t._opsExtras.clear();g.callBus();verify('closed',/不运营/.test(msg())&&!t._opsExtras.size,msg())
verify('table preserved',table.join()===o.getTable(l.id,false).join(),table.length)
const f=new CityFlow({}, {sync:true}),adapter=Object.assign(Object.create(FlowBusPassengers.prototype),{settings,flow:f,rateInitialized:true,boundOps:o})
Object.assign(f,{now:o.now,target:o.now,nextDemand:999999,day:0})
t.buses.length=0
for(const [scale,tod] of [[1,8],[2,7],[60,8],[4,1]]){
 settings.timeScale=scale;t._dispT=3;const a=o.now;t._opsDispatch(1,p,tod);adapter.syncOperations(t,1,tod)
 verify('clock '+scale,f.now===o.now&&o.now-a===Math.min(scale,4)&&f.opts.timeScale===o.scale,[o.now,f.now,o.scale,f.opts.timeScale])
}
