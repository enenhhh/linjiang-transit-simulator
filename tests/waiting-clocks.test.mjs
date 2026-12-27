// 既有乘客的等待时间每步都须精确，不能只在靠近站台时近似补算。
// 用相同需求序列比对正常路径与直接插入普通对象的逐人路径。
import assert from 'node:assert/strict';
const ids = [0,1,2,3,4,5];
const city = {
  lines: ids.map(id => ({ id, name: (id+1)+'路', loop:true, stops:ids })),
  stops: ids.map(id => ({
    id, name:'站'+id, x:300*id, z:100*id, h:.53*id,
    lines:id%2===0 ? ids : [0], zone:id%2 ? 'park':'school',
  })),
};
const games = await Promise.all(['cached','plain'].map(async kind => {
  const {PassengerSystem} = await import('../src/passengers.js?'+kind);
  const sim = new PassengerSystem(null,city,{passengerRate:0});
  const bus = {id:'c1', lineId:0, rev:false, doorCount:2, passengers:[], capacity:3,
    x:city.stops[1].x+1.6, z:city.stops[1].z-4, h:city.stops[1].h, y:.15, len:10, wid:2.55};
  const events = [];
  function add(stop, index) {
    const pax = sim._newPax(stop, 8, false);
    const p = kind==='plain' ? {...pax.toJSON()} : pax;
    p.patience = index%5===0 ? .4 : 10+(p.seed%105)/10;
    sim._queueAtPlatform(p);
    return p;
  }
  for(const st of ids) for(let i=0;i<15;i++) add(st,i);
  return {sim,bus,events,add};
}));
const row = p => [p.id,p.state,p.dest,p.seed,p.wait,p.patience,p.x,p.y,p.z,p.h,p.moving,
  p.missed,p.leaveT,p.vx,p.vz,p.target?.id,p.bellDone];
const view = ({sim,bus,events}) => [sim.stats,sim.time,events.slice(),sim.waiting.map(q=>q.map(row)),bus.passengers.map(row)];
let cached=false, moved=false;
for(let i=0;i<410;i++){
  const dt=[.1,.1,.1,.1,.1,.033,.016,.087][i%8];
  for(const {sim,bus,events,add} of games){
    const player = i<40 || i>=200&&i<230 ? {x:-2000,z:-850} : {x:300+(i%170)*8,z:100};
    if (i===3) assert.equal(sim.waiting[1][0].wait,.1+.1+.1);
    if (i===4) assert.equal(sim.waiting[1][0].state,'wait'); // 严格大于上限才离开
    if (i===23) {const p=sim.waiting[5].at(-1); p.patience=1; p.wait=.98;}
    if (i===55) {sim.busArrive(bus,1); sim.busDoors(bus,true);}
    if (i===117) sim.busDepart(bus);
    if (i===126) {const p=add(2,19); p.state='return'; p.returnTo={x:p.x-3,z:p.z+2};}
    if (i===157) {const p=add(3,16); p.state='run'; p.runFor='other';}
    if (i===176) for(let j=0;j<7;j++) add(2,13+j);
    sim.update(dt,{timeOfDay:8,player,onEvent:e=>events.push([i,e])});
  }
  const c=games[0].sim._clocks;
  if(c.some(r=>r.people.length&&r.pure)) cached=true;
  if(c.some(r=>r.moves.length)) moved=true;
  assert.deepEqual(view(games[0]),view(games[1]),'passenger state, step '+i);
}
assert(cached && moved);
assert(games[0].sim.stats.leftAngry>0 && games[0].sim.stats.boarded>0);
console.log('waiting clocks: 410 variable steps, station changes, active walks, boarding & timeouts match');
