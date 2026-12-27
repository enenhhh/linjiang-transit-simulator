// Full network: visible entrance lettering matches real labels and line colors.
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { buildMetroGeometry } from '../src/city_metro_geo.js';
import { getMetroLayout } from '../src/metro/layout.js';
import { entranceIdentity } from '../src/metro/entrance_sign.js';

const city = buildCity(), { metro } = city;
const layout = getMetroLayout(city);
const t = buildMetroGeometry(city), variants = new Set();
const boards = [...t.values()].flatMap(tile => tile.entrances);
const expected = metro.stations.flatMap(st => st.entrances.map((e,i) =>
  entranceIdentity(st,e,metro.lines,layout.stationLayout(st.id).entrances[i]?.closed || e.closed)));
const key = ({name,exit}) => name+':'+exit;
assert.equal(boards.length,expected.length);
const byId = new Map(boards.map(b => [key(b),b]));
assert.equal(byId.size,boards.length);
for (const p of expected) {
  const q = byId.get(key(p)); assert.ok(q,key(p));
  assert.deepEqual(q.links,p.links,key(p));
  assert(!q.links.some(b => !metro.lines.some(l => l.id===b.id && l.color===b.color)),key(p));
  assert.equal(q.closed,p.closed);
  assert.ok(q.w>=4&&q.hh>=1&&q.y>2.2,key(p));
  assert(Number.isFinite(q.x+q.z+q.h));
  variants.add(p.variant);
}
assert(boards.some(q=>q.tower));
assert(variants.has('hub')&&variants.has('heritage')&&variants.has('interchange')&&variants.has('local'));
assert.deepEqual(byId.get('西江:C')?.links.map(b=>b.id),[5,6,10]);
console.log('street metro: '+boards.length+' correct entrance signs, '+variants.size+' pavilion types, '+t.size+' static tiles');

const {busEntranceGuide}=await import('../src/metro/bus_entrance_guide.js');
const guides=city.stops.map(s=>busEntranceGuide(city,s)).filter(Boolean);
assert(guides.length>150);
assert(new Set(guides.map(g=>g.name)).size>85);
const westA=busEntranceGuide(city,city.stops[1636]), westB=busEntranceGuide(city,city.stops[1637]);
assert(westA&&westB);
assert.equal(westA.name,'西江');
assert.equal(westB.name,'西江');
assert.notEqual(westA.label,westB.label,'对向公交站使用各自的地铁入口');
assert(guides.every(g=>g.dist<421&&g.dist>0&&Number.isFinite(g.next.x+g.next.z)));
console.log('bus platform guidance: '+guides.length+' directions, 西江 opposite platforms '+westA.label+'/'+westB.label);
const {entranceSignMesh}=await import('../src/metro/entrance_sign.js');
const actions=[];
const ctx=new Proxy({}, {get:(_,key)=>(...args)=>actions.push([key,...args])});
globalThis.document={createElement:()=>({getContext:()=>ctx,width:0,height:0})};
const item=boards.find(x=>x.name==='西江'&&x.exit==='C');
const sign=entranceSignMesh([item]);
assert.equal(sign.material.map,null,'atlas must not allocate before visible render');
sign.onBeforeRender();
assert(sign.material.map.isCanvasTexture);
assert(actions.some(a=>a[0]==='fillText' && a[1]==='西江'));
for(const i of ['5','6','10'])assert(actions.some(a=>a[0]==='fillText' && a[1]===i));
assert.equal(sign.geometry.attributes.position.count,6);
sign.material.dispose();
assert.equal(sign.material.map,null,'release atlas ownership when tile is removed');
sign.geometry.dispose();
