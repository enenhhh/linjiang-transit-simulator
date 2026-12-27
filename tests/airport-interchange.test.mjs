// node tests/airport-interchange.test.mjs
// 物流南路改变 4 号线洞口。地铁和道路不应相互穿过，也不应因此生成与中环东匝道冲突的转向。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { getTurnExits } from '../src/lane_rules.js';

const city = buildCity(), { edges, nodes, metro, interchanges } = city;
const airport = interchanges.find(i => i.id === 'airport-ring');
assert.equal(airport.movements.length, 1, '空港应保留既有部分互通');
const { fromEdge, toEdge, ramps } = airport.movements[0];
const source = edges[fromEdge], target = edges[toEdge], chain = ramps.map(id => edges[id]);
const entry = nodes[chain[0].a], exit = nodes[chain.at(-1).b];
assert.deepEqual([source.motorway, target.motorway], ['S20', 'S2']);
assert(entry.x > airport.x && entry.z < airport.z && exit.x > airport.x && exit.z > airport.z);
assert.deepEqual(chain[0].allowedInEdges, [source.id]);
assert.deepEqual(chain.at(-1).allowedOutEdges, [target.id]);
assert.equal(chain.length, 25);
assert.deepEqual(airport.ramps, ramps);
const moveDir = (edge, from) => edge.a === from ? 1 : -1;
for (const [i,e] of chain.entries()) {
  assert(e.closed && e.ramp && e.oneway === 1 && !e.stub && city.canTraverse(e,1) && !city.canTraverse(e,-1));
  const prev = chain[i-1] || source, next = chain[i+1] || target;
  assert(prev.a === e.a || prev.b === e.a);
  assert(next.a === e.b || next.b === e.b);
  const turns = getTurnExits(city,prev,-moveDir(prev,e.a));
  assert(turns.some(t=>t.edge===e && t.dirSign===1));
  assert.deepEqual(getTurnExits(city,e,1).map(t=>[t.edge.id,t.dirSign]), [[next.id,moveDir(next,e.b)]]);
}
for (const id of entry.edges) if (id!==source.id && id!==chain[0].id)
  assert(!city.canTurn(entry,id,chain[0]),'不能从另一幅主线直接进入匝道');
assert.equal(city.roadClearanceAudit.unresolved, 0);
assert(city.roadClearanceAudit.minGap >= 6);

// 每段用有限宽矩形扫掠：路面另留 0.7 m 护栏，地铁按两侧各 6.9 m 取轨道包络。
// 相交矩形裁剪成凸多边形。段内标高线性；若高差变号则穿插，否则最小高差在顶点。
// 这里算的是表面标高差，不等于扣除桥梁厚度的净高。
function band(a,b,w) {
  const length = Math.hypot(b.x-a.x,b.z-a.z), dx = (b.x-a.x)/length, dz = (b.z-a.z)/length;
  const along = p => (p.x-a.x)*dx + (p.z-a.z)*dz;
  const lat = p => (p.z-a.z)*dx - (p.x-a.x)*dz;
  const offset = (p,v) => ({x:p.x-v*dz,z:p.z+v*dx});
  return {
    loX:Math.min(a.x,b.x)-w, hiX:Math.max(a.x,b.x)+w, loZ:Math.min(a.z,b.z)-w, hiZ:Math.max(a.z,b.z)+w,
    poly:[offset(a,-w),offset(a,w),offset(b,w),offset(b,-w)],
    bounds:[along,p=>length-along(p),p=>w+lat(p),p=>w-lat(p)],
    y:p=>(a.y??0)+along(p)*((b.y??0)-(a.y??0))/length,
  };
}
function clip(points,bound) {
  const result=[];
  let a=points.at(-1), u=bound(a);
  for(const b of points) {
    const v=bound(b);
    if ((u>=0)!==(v>=0)) {
      const t=u/(u-v);
      result.push({x:a.x+t*(b.x-a.x),z:a.z+t*(b.z-a.z)});
    }
    if (v>=0) result.push(b);
    a=b;u=v;
  }
  return result;
}
function gap(a,b) {
  if (a.hiX<b.loX || b.hiX<a.loX || a.hiZ<b.loZ || b.hiZ<a.loZ) return Infinity;
  let poly=a.poly;
  for (const bound of b.bounds) {
    poly=clip(poly,bound);
    if (!poly.length) return Infinity;
  }
  const dy=poly.map(p=>a.y(p)-b.y(p)), min=Math.min(...dy),max=Math.max(...dy);
  return min*max<=0 ? 0 : Math.min(Math.abs(min),Math.abs(max));
}
const rail = metro.lines.find(l=>l.id===4), track=rail.track;
assert(rail.stations.some(q=>metro.stations[q.station].name==='物流南路'));
const roads=edges.filter(e=>!e.removed).map(e=>({
  e,shape:band(nodes[e.a],nodes[e.b],city.edgeHalfWidth(e)+(e.gradeSep ? .7 : 0)),
})).filter(({shape:s})=>s.hiX>5400 && s.hiZ>3400); // 东港至机场
let railMin=Infinity, railPairs=0, rampMin=Infinity, rampPairs=0;
for (let i=1;i<track.length;i++) {
  const a=track[i-1], b=track[i];
  if (Math.max(a.y,b.y)<-9) continue;
  const railShape=band(a,b,6.9);
  for (const {e,shape} of roads) {
    const d=gap(railShape,shape);
    if (!Number.isFinite(d)) continue;
    railMin=Math.min(railMin,d);railPairs++;
    assert(d>=7.5,`4号线 ${a.s}m 与 ${e.name} 高差 ${d}m`);
  }
}
const length=chain.reduce((n,e)=>n+e.length,0);
let arc=0;
for (const e of chain) {
  const own=band(nodes[e.a],nodes[e.b],city.edgeHalfWidth(e)+.7);
  for (const {e:f,shape} of roads) {
    if (ramps.includes(f.id)) continue;
    const d=gap(own,shape);
    if (!Number.isFinite(d)) continue;
    // 只豁免确实在同一主线分、合流鼻端的共面区段；其他枢纽的匝道一律核查。
    if (!f.ramp && ((f.motorway===source.motorway && arc<130) ||
      (f.motorway===target.motorway && length-arc-e.length<130))) {
      assert(d<.8,'分合流处应与主线共面'); continue;
    }
    rampMin=Math.min(rampMin,d);rampPairs++;
    assert(d>=6,`空港匝道 ${e.id} 与 ${f.id} 高差 ${d}m`);
  }
  arc+=e.length;
}
assert(railPairs>0 && rampPairs>0);
console.log('空港枢纽：1 个既有转向，无新增逆向或掉头；4 号线/道路相交段对', railPairs,
  '最小高差',railMin.toFixed(2)+'m；匝道非合流相交段对',rampPairs,'最小高差',rampMin.toFixed(2)+'m。');
