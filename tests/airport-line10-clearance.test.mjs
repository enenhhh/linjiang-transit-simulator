// 10 号线西江进站约 11 km/h 时的穿模回归；也覆盖另一端领车、其他车站及开门行程。
import assert from 'node:assert/strict';
import { Vector3, Euler } from 'three';
import { buildCity } from '../src/city.js';
import { MetroOps } from '../src/metro/ops.js';
import { PLAT } from '../src/metro/layout.js';
import { CONSIST } from '../src/metro/train.js';
import { MetroAnnouncer } from '../src/metro/announce.js';
import { K, isUndergroundSection, prepLine } from '../src/metro/render_track.js';

const city = buildCity(), op = new MetroOps(city,{timeOfDay:8,trains:false}), ln = op.lines.get(10);
assert(isUndergroundSection(K.FOUR));
const sections = prepLine(op.layout,ln.LL);
assert(sections.runs.every(r => isUndergroundSection(r.kind)), '地下越行段不能被误判为地面');
assert.equal(sections.runs.filter(r => r.kind === K.FOUR).length,5);
const speech = [], pa = new MetroAnnouncer({enabled:true, say:s => speech.push(s)});
const name = s => city.metro.stations[s.stationId].name;
let samples = 0, worst = {gap:Infinity}, xijiang = Infinity;
for (const dir of [1,-1]) for (const express of [false,true]) {
  const path = (express ? ln.fastRef : ln.ref)[dir].path;
  if (dir === 1) {
    const j = path.stops.findIndex(s => name(s) === '西环路');
    assert(j >= 0);
    const service = {express,next:name(path.stops[j+1])}, target = name(path.stops.at(-1));
    const badge = express ? '大站快车' : '普通车';
    pa.arriving(target,service);
    assert(speech.at(-1).includes(badge));
    pa.platformDoors(target,service);
    assert(speech.at(-1).includes(badge));
    assert(speech.at(-1).includes(express ? '下一站，西江' : '下一站，晨光南'));
    pa.depart({lineId:10,express,dest:target,next:service.next,side:'left',transfers:[]});
    assert(speech.at(-1).includes(badge));
  }
  for (const stop of path.stops) for (const aEnd of [false,true]) {
    const p = stop.platform, track = ln.LL.tracks[stop.track], orientation = dir * (aEnd ? 1 : -1);
    // sx 在车体坐标，wx/wz 在轨道坐标。不能把反向运行当成镜像贴图。
    const sx = -p.side * orientation;
    for (const delta of [-107,-82,-64,-42,-25,-12,-9.5,-7,-3,0,4,12,35,65,91,110]) {
      const t = {d:stop.d+delta,path,aEnd};
      for (const c of CONSIST.cars) {
        const pose = op.carPose(t,c.idx), rotation = new Euler(-pose.pitch,pose.heading,pose.roll,'YXZ');
        const origin = new Vector3(pose.x,pose.y,pose.z);
        // 先塞出再滑开：外框取 1.399 m，留出压条厚度。屏蔽门固定立柱以截面对角线保守包围。
        const motions = delta === 0 ? [[0,.655],[.076,.655],[.076,1.31]] : [[0,.655]];
        for (const fromA of c.doors) for (const [plug,half] of motions) for (const side of [-1,1]) {
          const dz = side * half, d = t.d-(aEnd?fromA:CONSIST.length-fromA)+(aEnd?dz:-dz);
          const u = track.dAtS(path.pointAt(d).s);
          if (u < p.dLo-.1 || u > p.dHi+.1) continue;
          const q = track.pointAtD(u), wx = -p.side*Math.cos(q.h), wz = p.side*Math.sin(q.h);
          for (const y of [1.1,2.95]) {
            const v = new Vector3(sx*(1.399+plug),y,c.center-fromA+dz).applyEuler(rotation).add(origin);
            const gap = PLAT.edge-.09/Math.sqrt(2)-((v.x-q.x)*wx+(v.z-q.z)*wz);
            assert(Number.isFinite(gap));
            samples++;
            if (gap<worst.gap) worst = {gap,station:name(stop),dir,express,aEnd,car:c.idx,delta,plug};
            if (name(stop)==='西江' && delta===-9.5) xijiang = Math.min(xijiang,gap);
          }
        }
      }
    }
  }
}
assert(samples>60000 && Number.isFinite(xijiang));
assert(worst.gap>.005,JSON.stringify(worst));
console.log({samples,worst,xijiang,pa:speech.length});
