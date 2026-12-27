// 验证缓存边缘、视距变化、道路绘制顺序；结果按原版每类全图扫描核算。
import assert from 'node:assert/strict';
import {Minimap} from '../src/minimap.js';
const order=['branch','secondary','arterial','expressway','highway'];
const nodes=Array.from({length:700},(_,i)=>({x:(i*73)%6200-3000,z:i*317%7400-4000}));
const edges=nodes.slice(1).map((_,i)=>({a:i,b:i+1,cls:order[i%5]}));
const m=new Minimap({nodes,edges});
function within(s,x,z,r){
  return !(Math.min(Math.abs(s.ax-x),Math.abs(s.bx-x))>r ||
    Math.min(Math.abs(s.az-z),Math.abs(s.bz-z))>r);
}
const positions=[[0,0,950],[480,480,950],[479,479,950],[478,478,951],[-200,-100,1100]];
for(let i=0;i<180;i++) positions.push([1400*Math.sin(.05*i),2350*Math.cos(.04*i),750+i%27*15]);
for(const [x,z,r] of positions) {
  const near=m._roadsNear(x,z,r);
  for(const cls of order) {
    assert.deepEqual(near.get(cls).filter(s=>within(s,x,z,r)),
      m.segs.filter(s=>s.cls===cls&&within(s,x,z,r)));
    assert.deepEqual(m.roads.get(cls),m.segs.filter(s=>s.cls===cls));
  }
}
console.log('minimap: road class, order & bounds matched at '+positions.length+' centers');
