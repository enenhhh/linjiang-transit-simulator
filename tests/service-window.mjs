import { buildCity } from '../src/city.js'
import { busTimetable } from '../src/bus_service.js'
import { BusServiceClock } from '../src/bus_depot_ops.js'
import { planTrips, BusPlanner } from '../src/transit_plan.js'
import { CityFlow } from '../src/flow_system.js'
import { settings,mergeStored } from '../src/settings.js'
import { register } from 'node:module'
register('data:text/javascript,' + encodeURIComponent("export function load(url,ctx,next){return url.endsWith('.css') ? {format:'module',source:'',shortCircuit:true} : next(url,ctx)}"))
const {ExploreGame}=await import('../src/explore.js')
function check(name,ok,detail){console.log(ok?'PASS':'FAIL',name,JSON.stringify(detail));if(!ok)process.exitCode=1}
for(const scale of [4,60]){
 const c=new BusServiceClock();c.step(0,8,scale,false)
 for(const h of [7,10,10+scale/3600]){
 const a=c.value; c.step(1,h,scale,false);check('B13/B24 '+scale,Math.abs(c.value-a-4)<1e-6,[a,c.value])
 }
}
const c=new BusServiceClock();c.step(0,23+3599/3600,4,false);c.step(1,0,1,false)
check('midnight',c.value===86400,c.value)
const g=Object.assign(Object.create(ExploreGame.prototype),{tod:8,timeAuto:true,timeScale:4,weather:'clear',settings:{},audio:{playRain(){}}})
for(const [k,v] of Object.entries({weather:'rain',timeScale:2,timeOfDay:7,timeMode:'fixed'})) g.onSettingsChanged(k,v)
check('B22',g.weather==='rain'&&g.timeScale===2&&g.tod===7&&!g.timeAuto,g)
const f=new CityFlow({}, {sync:true});Object.assign(f,{now:86399,day:0,target:86399,nextDemand:86411})
f.daily.boardings=1;f.advanceTo(86410);check('B26',f.day===1&&f.daily.boardings===0,[f.day,f.daily.boardings])
mergeStored({rev:11,timeScale:120,passengerRate:-1,metro:{atoEfficiency:42},timeOfDay:28})
check('R03',settings.timeScale<=60&&settings.passengerRate>=0&&settings.metro.atoEfficiency<=5&&settings.timeOfDay<24,[settings.timeScale,settings.passengerRate,settings.metro.atoEfficiency,settings.timeOfDay])
const city=buildCity(),line=city.lines.find(l=>l.name==='1路'),ids=line.stops,st=i=>city.stops[ids.at(i)],last=busTimetable(line).at(-1)
function plans(now,from=0,buses=[],hour=now/3600){
 const p=planTrips(city,{from:st(from),dest:{...st(-1),stopId:ids.at(-1)},hour,busNow:now,buses,timeScale:4,max:12})
 const direct=p.flatMap(x=>x.legs).filter(l=>l.type==='bus'&&l.lineId===line.id&&l.fromStopId===ids[from])
 console.log('plans',now,from,p.map(x=>x.busLines.map(i=>city.lines[i].name)),direct.map(l=>[l.wait,l.waitSource]))
 return {direct,night:p.some(x=>x.busLines.some(i=>city.lines[i].name.startsWith('N1')))}
}
check('B11 before',plans(last-60).direct.length>0,last)
const after=plans(22*3600+59*60);check('B11 after',!after.direct.length&&after.night,last)
check('B14 fixed',!plans(86399,0,[],22).direct.length)
check('B11 mid',plans(last+10,1).direct.length>0)
const live={lineId:line.id,rev:false,s:0,v:0,stopIdx:0,state:'dwell',curStop:ids[0],inService:true}
check('B11 late live',plans(last+300,0,[live]).direct.some(l=>l.wait===0))
let wraps=0,total=0
const bp=new BusPlanner(city)
for(const l of city.lines.filter(l=>l.loop))for(const dir of bp.dirsOf(l)){
 for(const a of dir.stopIds.slice(-3))for(const b of dir.stopIds.slice(1,4)){
 if(dir.index.get(a)<=dir.index.get(b))continue
 total++; if(bp.rideInfo(dir,a,b))wraps++
 }
}
check('B12',wraps===0&&total>0,{wraps,total})


// 原始班表不动。在每个始发站验证方向末班边界，包括分时线路和次日夜班。
let directions=0,bad=0,split=0,night=0
bp.timeScale=4;bp.buses=[]
for(const l of city.lines)for(const dir of bp.dirsOf(l)){
 const table=busTimetable(l,dir.rev)
 if(!table.length)continue
 directions++
 const origin=dir.stopIds[0]
 bp.now=table.at(-1)-1
 if(!bp.boarding(dir,origin,0))bad++
 bp.now=table.at(-1)+1
 if(bp.boarding(dir,origin,0))bad++
 if(table.at(-1)>=86400){
  bp.now=table.at(-1)-86400-1
  if(!bp.boarding(dir,origin,0))bad++
  night++
 }
 const gap=table.findIndex((x,i)=>i&&x-table[i-1]>7200)
 if(gap>0){bp.now=table[gap-1]+1;if(bp.boarding(dir,origin,0))bad++;split++}
}
check('B11 network',directions===410&&!bad&&night&&split,{directions,bad,night,split})
bp.now=last-59
const d=bp.dirsOf(line)[0]
check('missed by walking/transfer',bp.boarding(d,ids[0],14)&&!bp.boarding(d,ids[0],15))
const loop=city.lines.find(l=>l.loop),ring=bp.dirsOf(loop)[0]
check('return to ring terminal',bp.rideInfo(ring,loop.stops.at(-1),loop.stops[0])?.stops===1)
