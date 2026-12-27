// node tests/station-posters.test.mjs — 按实际过站、候车位置检查广告立面与导向标牌净空。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { getMetroLayout } from '../src/metro/layout.js';
import { stationWalk } from '../src/metro/walk.js';
import { CAMPAIGNS } from '../src/metro/station_posters.js';
import { buildElevatedStation, buildUndergroundStation } from '../src/metro/render_station.js';

const city = buildCity(), LA = getMetroLayout(city);
const prior = globalThis.document;
const ctx = new Proxy({ measureText: t => ({ width: t.length * 23 }) }, { get: (t, k) => t[k] ?? (() => ctx) });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
const buckets = { track: 0, hall: 0, passage: 0 }, campaigns = new Set(), bad = [];
let maxH = 0, attempts = 0, doors = 0, markers = 0;
try {
  for (const S of city.metro.stations) {
    const st = LA.stationLayout(S.id), walk = stationWalk(LA, S.id, city);
    const build = S.kind === 'elevated' ? buildElevatedStation : buildUndergroundStation;
    const { B, info, atlas, per } = build(LA, st);
    maxH = Math.max(maxH, atlas.H);
    const { adPanels:p, networkBoards } = info;
    for (const side of info.psd) for (const d of side.leaves) {
      doors++;
      // 两个候车点和中间的下客点必须都落在站台，不把地贴放在楼梯或井口。
      for (const [i,a] of [-.87,0,.87].entries()) {
        if (!(d.queue & (1<<i))) continue;
        markers++;
        const x=d.x+a*d.t[0]-1.38*d.n[0], z=d.z+a*d.t[2]-1.38*d.n[2];
        const c=walk.sample(x,z,d.y)?.cell;
        if(c?.level!=='platform' || c.lineId!==side.lineId) bad.push([S.name,side.lineId,d.idx,a,c?.level]);
      }
    }
    for (const id of S.lines) {
      const here = p.filter(a => a.lineId === id);
      assert(here.filter(a => a.zone==='hall').length > 0, S.name+' missed concourse '+id);
      if (S.kind !== 'elevated') {
        const track = here.filter(a => a.zone==='track');
        assert.equal(track.length, 6);
        assert.equal(new Set(track.map(a => a.key)).size,4);
      }
    }
    const gate = info.gates.map(g=>g.F.P(g.u,g.v)), entries = new Set();
    for (const panel of p) {
      const { zone, key, lineId, w, position:[x,y,z], facing:[nx,,nz], vertex } = panel;
      const tag = [S.name,lineId,zone,CAMPAIGNS[key],panel.exit].join('/');
      const at = (d,a=0) => [x+nx*d+nz*a,z+nz*d-nx*a];
      buckets[zone]++; campaigns.add(key);
      const { n, u, p:pos } = B.sign;
      for (let j=vertex;j<vertex+6;j++) {
        assert(n[j*3]*nx+n[j*3+2]*nz>.999, tag);
        const right = (pos[j*3]-x)*nz-(pos[j*3+2]-z)*nx;
        const tile = info.posters.find(q=>q.key===key).uv;
        const expected = right>0 ? tile[2] : tile[0];
        assert(Math.abs(u[j*2]-expected)<.0001, tag+' mirror');
        assert(u[j*2+1]>=0 && u[j*2+1]<=1,tag+' uv');
      }
      if (zone === 'track') continue;
      if (panel.exit) {
        assert(!entries.has(panel.exit)); entries.add(panel.exit);
        assert(st.entrances.some(e=>!e.closed&&e.label===panel.exit));
      }
      assert(gate.every(([a,b])=>Math.hypot(x-a,z-b)>3.95),tag+' gate');
      for (const m of networkBoards.filter(b=>b.level==='concourse')) {
        const [mx,,mz] = m.position;
        assert(Math.hypot(mx-x,mz-z)>4.59,tag+' map');
      }
      const floor = per[lineId].yC;
      for (const a of [-w*.44,0,w*.44]) {
        const canStand = [1.25, 1.7, .9, 2.15].some(d => {
          const c = walk.stand(...at(d,a),floor)?.cell;
          return c?.level === 'concourse' && !['stairs','esc'].includes(c.kind);
        });
        if (!canStand) bad.push([tag,'facing',a]);
        attempts++;
      }
      for (const m of info.wayfinding) {
        const dx = m.x-x, dz=m.z-z, r=dx*nz-dz*nx, depth=dx*nx+dz*nz;
        if (Math.abs(depth)>m.w/2+.2 || Math.abs(r)>w*.5+m.w*.5+.3) continue;
        for(let i=-4;i<=4;i++) {
          const t=i*m.w/8;
          const facing=depth+t*(-Math.cos(m.h)*nx+Math.sin(m.h)*nz);
          const tangent=r-t*(Math.cos(m.h)*nz+Math.sin(m.h)*nx);
          if(Math.abs(facing)<.18 && Math.abs(tangent)<w*.5+.15) bad.push([tag,'sign',m.kind]);
        }
      }
    }
    for (const m of Object.values(B)) m.free();
    atlas.tex.dispose();
  }
} finally { globalThis.document=prior; }
console.log({stations:LA.stations.length,buckets,attempts,doors,markers,maxH,issues:bad.length,examples:bad.slice(0,10)});
assert(markers > doors * 2.94);
assert.equal(campaigns.size,CAMPAIGNS.length);
assert.deepEqual(bad,[]);
assert(maxH<=2048);
