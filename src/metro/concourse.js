import {metroPlan} from '../indoor_flow.js';
import {IndoorPeople} from '../indoor_people.js';

// Keep only the hall the player is approaching. Train, surface and platform
// scenes never own a station-wide duplicate population. Plans are reused when
// turning at an interchange, without retaining the station's render resources.
const cache=new WeakMap();
function planned(sw,lid){
  let map=cache.get(sw);
  if(!map)cache.set(sw,map=new Map());
  if(!map.has(lid))map.set(lid,metroPlan(sw,lid));
  return map.get(lid);
}
export function updateConcourse(view,walk,pos,dt,dark=0){
  let batch=view.concourse,chosen=null,best=Infinity,rec;
  if(walk&&pos){
    rec=view.stations.get(walk.sid);
    if(rec?.g.visible)for(const lid of walk.lids){
      const c=walk.per[lid].concCell;
      if(pos.y<c.y-2.7||pos.y>c.y+4.6)continue;
      const a=c.F.L(pos.x,pos.z);
      const du=Math.max(c.u0-a.u,0,a.u-c.u1),dv=Math.max(c.v0-a.v,0,a.v-c.v1);
      const cost=du*du+dv*dv+.22*a.v*a.v-(batch?.plan.lid===lid?10:0);
      if(cost<best&&du+dv<(batch?27:21)){best=cost;chosen=lid}
    }
  }
  if(batch&&(batch.station!==rec||batch.plan.lid!==chosen)){
    for(const q of batch.plan.gates){
      const gate=batch.station.gates[q.idx];
      if(gate)gate.flowOpen=false;
    }
    batch.dispose();view.concourse=batch=null;
    if(view.world)view.world.metroPeople=null;
  }
  if(chosen==null)return;
  if(!batch){
    const p=planned(walk,chosen);
    batch=view.concourse=new IndoorPeople(view.root,p,true);
    batch.station=rec;
    if(view.world)view.world.metroPeople=batch;
  }
  batch.advance(dt,pos.x-batch.plan.x,pos.z-batch.plan.z,dark,rec);
}
