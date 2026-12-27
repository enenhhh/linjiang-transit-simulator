import {open} from './browse.mjs'
import assert from 'node:assert/strict'
const {p,record,close,evaluate:E,wait,log}=await open('call',{width:900,height:520,touch:true,settings:{timeOfDay:10,timeMode:'fixed',timeScale:4}})
try {
 await E(()=>[...document.querySelectorAll('.mm-item')].find(el=>el.textContent.includes('城市漫游')).click())
 await wait(()=>__bussim.explore && !document.querySelector('#loading'))
 record('start',await E(()=>{
  const g=__bussim.explore,t=g.traffic,l=g.city.lines[0],s=g.city.stops[l.stops[5]]
  g.settings.maxBuses=36;t.settings.maxBuses=36
  g.update(.025)
  Object.assign(g.player,{x:s.x,z:s.z,y:s.y||0})
  g.phone.openTab('svc')
  return {stop:s.name,near:g.nearStop(60)?.stop.name,ops:!!t._ops,scale:t._ops?.scale,first:t._opsGeometry(t._ops.byKey.get(0)).stopAt.slice(0,2).map(x=>x.s)}
 }))
 const tap=selector=>p.locator(selector).first().tap({timeout:12000})
 await tap('[data-svc=wait][data-line="0"]')
 const read=()=>E(()=>{
  const g=__bussim.explore,t=g.traffic,trip=[...t._opsExtras?.values()||[]][0],stop=g.busWait?.stopId
  const row=g.stopEta(stop).find(x=>x.lineId===0)
  return {n:t._opsExtras?.size||0,dt:trip?(trip.departure-t._ops.now)/t._ops.scale:null,live:t.buses.filter(b=>b.called).length,sec:row?.sec,label:document.querySelector('[data-svc=callBus]')?.textContent,line:document.querySelector('[data-svc=wait][data-line="0"]')?.textContent}
 })
 record('before',await read())
 await tap('[data-svc=callBus]')
 record('tapped',await read())
 await p.keyboard.press('t')
 const again=await read()
 record('repeat',again)
 assert.equal(again.live,1)
 assert.equal(again.n,1)
 assert(again.sec>=0&&again.sec<75)
 assert.deepEqual(log.pageErrors,[])
}finally{await close()}
