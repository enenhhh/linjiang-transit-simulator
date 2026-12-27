import {buildCity} from '../src/city.js';
import {CityFlow} from '../src/flow_system.js';
import {BusDepotOperations} from '../src/bus_depot_ops.js';
import {BUS_TYPES,busTypeForLine,busFleetForLine} from '../src/vehicles.js';
const c=buildCity(20261029);
const f=new CityFlow(c,{sync:true,seed:102,startDate:'2026-12-22'});
f.bindBusOps(new BusDepotOperations(c,c.busDepots,{BUS_TYPES,busTypeForLine,busFleetForLine},4));f.advanceTo(5*3600);
for(let h=6;h<=12;h++){f.advanceTo(h*3600-.01);let s=f.snapshot(),l=s.live;console.log(h,l.generated,l.completed,l.abandoned,l.waiting,l.bus,l.metro,JSON.stringify(Array.from({length:13},(_,i)=>s.lines.find(a=>a.id==='metro:'+(i+1)).boardings)),JSON.stringify(s.abandonReasons));if(l.generated!==l.completed+l.walking+l.planning+l.abandoned+l.waiting+l.bus+l.metro)throw Error('imbalance')}
