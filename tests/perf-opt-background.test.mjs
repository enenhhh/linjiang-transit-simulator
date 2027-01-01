// No city build, worker, WebGL, wall-clock waits or performance thresholds.
import assert from 'node:assert/strict';
import {MetroOps} from '../src/metro/ops.js';
import {CBTC} from '../src/metro/signal.js';
import {FlowBusPassengers} from '../src/flow_bus_passengers.js';

{
  const train = (id, x, d) => {
    const nextStop = {d};
    return {id, acc:0, d:0, v:0, state:'run', stopIdx:0, nextStop,
      path:{stops:[nextStop], occupancy:()=>[], positionAt(_,out){out.x=x;out.z=0;}}};
  };
  const initial = [train(1,2500,60), train(2,2501,60), train(3,2501,60), train(4,2501,59)];
  const seen = [];
  const ops = Object.assign(Object.create(MetroOps.prototype), {
    trains:initial, time:0, frame:0, hour:8, _open:true, flow:{now:0}, stats:{updateMs:0,maxUpdateMs:0},
    _dispatch(){}, _updateTrain(t){
      seen.push(t.id);
      if (t.id===1) {
        this.trains.push(train(5,0,1));
        this.trains=this.trains.filter(q=>q!==t);
      }
    }
  });
  ops.update(1/60, {clockOwner:false, focus:{x:0,z:0}});
  assert.deepEqual(seen,[1,3,4]); // radius edge, phased update, and final 60m approach
  assert.equal(initial[1].acc,1/60);
  assert.equal(initial[4].acc,0);
}
{
  const ops=Object.assign(Object.create(MetroOps.prototype),{_maDistances:new WeakMap()});
  const piece={d0:0,d1:800,s0:0,s1:800,dirS:1};
  const path={length:800,zones:[],byElement:new Map([['track',[piece]]]),distOf:(_,s)=>s};
  const lead={dir:1,v:11,occ:[{elem:'track',sMin:200,sMax:300}]};
  const t={dir:1,v:8,path,d:100,state:'run',ln:{trains:[lead]}};
  assert.equal(ops._computeMA(t),200-CBTC.protection);
  lead.v=4;
  assert.equal(ops._computeMA(t),200-CBTC.protection);
  assert.equal(t.maV,4);
  lead.occ=[{elem:'track',sMin:250,sMax:350}];
  assert.equal(ops._computeMA(t),250-CBTC.protection);
  t.path={...path,distOf:(_,s)=>s+10};
  assert.equal(ops._computeMA(t),260-CBTC.protection);
}
{
  const st={id:0,h:0,x:0,z:2,brt:true};
  const riders=[], door={doors:true,stop:0,lineId:7,entering:{},feed:[{}]};
  let count=2;
  const view=Object.assign(Object.create(FlowBusPassengers.prototype),{
    _nextLocation(){},near:[st],waiting:[riders],drawPool:[],_zones:[{zones:[{lines:[7],along:1}]}],
    _stopY:[3],buses:new Map([[1,door]]),flow:{waiting:()=>count,waitingByLine:()=>count}
  });
  view._platforms(st);
  assert.deepEqual(riders.map(r=>[r.id,r.x,r.y,r.z]),[['bq:0:7:0',.95,3.2,3],['bq:0:7:1',.95-.55,3.2,3]]);
  assert.deepEqual([door.entering.sourceId,door.feed[0].sourceId],riders.map(r=>r.id));
  count=0;view._platforms(st);
  assert.equal(riders.length,0);assert.equal(view.drawPool.length,2);
  assert.equal(door.entering.sourceId,undefined);assert.equal(door.feed[0].sourceId,undefined);
}
