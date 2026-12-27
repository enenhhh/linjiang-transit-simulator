import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { CONSIST } from '../src/metro/train.js';
import { drawRouteLCD, lcdConsistSide, lcdRoutePosition, LCD_DOOR, LCD_OTHER } from '../src/metro/render_lcd.js';
import { CAN, EMIT, trainGeos } from '../src/metro/render_train.js';
import { PY, pinyin } from '../src/metro/render_util.js';
import { AIRPORT_FAST_NAMES } from '../src/metro/airport10.js';
import { metroDisplayStop } from '../src/metro/public_info.js';
import { metroGuide } from '../src/metro/destination_pa.js';
const {lines,stations} = JSON.parse(fs.readFileSync(new URL('../docs/metro.json',import.meta.url)));
for (const st of stations) for (const c of st.name) assert.ok(PY[c], '未录入站名拼音 '+st.name+' / '+c);
assert.deepEqual([true,false].flatMap(a=>['left','right',null].map(d=>lcdConsistSide(d,a))),['left','right',null,'right','left',null]);
const paints = [], fills = [], ctx = new Proxy({}, { get(o,k) {
  if (k==='fillText') return (s,x,y,w) => paints.push({s,x,y,w,c:o.fillStyle});
  if (k==='arc') return (x,y,r) => { assert.ok([x,y,r].every(Number.isFinite)); fills.push([x,y,r]); };
  return o[k] ?? (()=>{});
}});
let tested=0;
for (const l of lines) for (const dir of [1,-1]) {
  const list=l.stations.map(ref=>{
    const q=stations[ref.station];
    return {id:q.id,name:q.name,s:ref.s,xfer:q.lines.filter(id=>id!==l.id).map(id=>({id,color:lines.find(x=>x.id===id).color}))};
  });
  if(dir<0)list.reverse();
  const fastStops=l.id===10?new Set(list.filter(q=>AIRPORT_FAST_NAMES.includes(q.name)).map(q=>q.id)):null;
  const long=[3,7,9,10].includes(l.id);
  for (const express of fastStops?[false,true]:[false]) {
    const served=list.filter(q=>!express||fastStops.has(q.id));
    for (const phase of ['run','approach','open','at']) for (const q of served) {
      paints.length=fills.length=0;
      const doorMotion=phase==='at'?'closed':'open';
      const st={lineId:l.id,color:l.color,dest:list.at(-1).name,here:q.name,next:q.name,phase,express,fastStops,
        focusId:q.id,prog:.4,consistSide:'left',doorMotion,terminal:q===list.at(-1),stations:list};
      drawRouteLCD(ctx,CAN.lcd,st);
      const title=metroDisplayStop(q.name,{short:true});
      if(long) {
        assert.ok(paints.some(t=>t.s===title&&t.x===504&&t.y===23));
        assert.equal(fills.filter(([,y,r])=>y===101&&r===10).length,1,'一个高亮站');
        const columns=new Map();
        for(const t of paints.filter(t=>t.y>=114&&t.y<225)) {
          assert.ok(t.x>t.w/2&&t.x+t.w/2<1024&&t.y+t.w/2<226);
          columns.set(t.x,(columns.get(t.x)||'')+t.s);
        }
        assert.deepEqual([...columns.values()],list.map(q=>q.name),'竖排每一列仍为正确站名，方向一致');
        assert.deepEqual(paints.filter(t=>t.x===0&&t.y===0).map(t=>t.s),list.map(q=>pinyin(q.name)));
        assert.deepEqual(paints.filter(t=>t.y===78).map(t=>t.s),served.flatMap(q=>q.xfer.map(l=>String(l.id))),'不停靠站不标可换乘');
        assert.equal(fills.filter(([,y,r])=>y===101&&r===5.5).length,list.length-served.length,'快车越站用专有图形');
        if (fastStops) assert.ok(paints.some(t=>t.s===(express?'快车':'普车')));
        if (express) assert.ok(paints.some(t=>t.s==='大站快车 · 全线停靠 6 站'));
      } else {
        assert.deepEqual(paints.filter(t=>t.y===106||t.y===205).map(t=>t.s),list.map(x=>x.name));
        assert.equal(paints.find(t=>t.x===378&&t.y===24).s,title);
        assert.equal(fills.filter(([,y,r])=>y===157&&r===9).length,1);
      }
      assert.equal(paints.filter(t=>t.s==='车门关闭').length,phase==='at'?2:0);
      if (phase!=='at') assert.deepEqual(paints.filter(t=>/^[本对]侧开门$/.test(t.s)).map(t=>t.s),['本侧开门','对侧开门']);
      tested++;
    }
    if (!express) continue;
    for (let k=1;k<served.length;k++) {
      const from=list.indexOf(served[k-1]), to=list.indexOf(served[k]), st={stations:list,express,fastStops,prog:.5};
      assert.equal(lcdRoutePosition(st,to,false),(from+to)/2,'区间进度应跨过所有不停靠的小站');
      assert.equal(lcdRoutePosition(st,to,true),to);
      for (let j=from;j<to;j++) {
        st.trainS=list[j].s*.7+list[j+1].s*.3;
        assert.ok(Math.abs(lcdRoutePosition(st,to,false)-j-.3)<1e-6,'按实际里程在两相邻站间插值');
      }
    }
  }
}
// Exit hints must come from the same live, verified guide as the audio.
// Deliberately close each linked exit: no stale fallback or in-gate transfer.
const west={id:0,name:'西江',lines:[5,6,10],entrances:[{label:'C口'}]};
const air={id:1,name:'机场',lines:[4],entrances:[{label:'B口'}],streetTransfer:{label:'B口',line:10,to:'机场航站楼'}};
const term={id:2,name:'机场航站楼',lines:[10],entrances:[{label:'B口'},{label:'C口'}],streetTransfer:{label:'B口',line:4,to:'机场'}};
const city={metro:{stations:[west,air,term]},transferHubs:[{sid:0,name:'临江西站',exit:'C口'},
  {id:'airport-terminal',sid:1,metroServices:[{station:1,exit:'B口'},{station:2,exit:'C口'}]}]};
const display=s=>{
  const lineId=s.lines.at(-1),xfer=s.lines.filter(id=>id!==lineId).map(id=>({id,color:lines[id-1].color}));
  paints.length=0;
  drawRouteLCD(ctx,CAN.lcd,{lineId,next:s.name,phase:'approach',notice:'approach',dest:s.name,
    focusId:s.id,guide:metroGuide(city,s),stations:[{...s,xfer}]});
  return paints.map(t=>t.s);
};
assert.ok(display(west).includes('C口  /  Exit C'));
west.entrances[0].closed=true;
assert.ok(!display(west).includes('C口  /  Exit C'));
for(const [a,b] of [[air,term],[term,air]]) {
  const tags=display(a);
  assert.ok(tags.includes('B口出站换乘 '+b.lines[0]+' 号线')&&tags.includes('换乘需重新进站')&&!tags.includes('可换乘'));
  for(const gate of [a.entrances[0],b.entrances[0]]) {
    gate.closed=true;
    assert.ok(!display(a).some(t=>t.includes('出站换乘')));
    gate.closed=false;
  }
}
const {int,intRear}=trainGeos(lines[5].color).Tc;
assert.equal(int.attributes.position,intRear.attributes.position);
const uv = int.attributes.uv, rear = intRear.attributes.uv, pos = int.attributes.position, e = int.attributes.emit;
const vFirst=1-(CAN.lcd[1]+LCD_DOOR[1]+LCD_DOOR[3])/CAN.H, vOther=1-(LCD_OTHER[1]+LCD_OTHER[3])/CAN.H;
const layout = new Set();
for (let i=0;i<e.count;i++) {
  if (e.getX(i)!==EMIT.lcdSide) {assert.equal(uv.getX(i),rear.getX(i));assert.equal(uv.getY(i),rear.getY(i));continue;}
  const first=uv.getY(i)>.4, rearFirst=rear.getY(i)>.4;
  assert.equal(first,pos.getX(i)>0);
  assert.notEqual(first,rearFirst);
  const exp=first?vFirst:vOther, rev=first?vOther:vFirst;
  assert.ok(Math.min(Math.abs(uv.getY(i)-exp),Math.abs(uv.getY(i)-exp-LCD_DOOR[3]/CAN.H))<1e-6);
  assert.ok(Math.min(Math.abs(rear.getY(i)-rev),Math.abs(rear.getY(i)-rev-LCD_DOOR[3]/CAN.H))<1e-6);
  layout.add(first);
}
assert.equal(layout.size,2);
// The original continuous handrail crossed the line of sight to the door-top LCD.
// Sample all eight doors in each car geometry at the actual first-person eye height.
const geos=trainGeos(lines.at(-1).color);
const mat=new MeshBasicMaterial({side:DoubleSide});
for (const car of CONSIST.cars.slice(0,3)) {
  const geometry=geos[car.type].int, mesh=new Mesh(geometry,mat);
  for (const offset of car.doors) for (const side of [-1,1]) {
    const z=car.center-offset;
    for (const u of [.12,.45,.72,.92]) for (const v of [.1,.2,.28,.38,.65,.92]) for (const inside of [false,true]) {
      // Look across the aisle without aiming through the centre vertical grab pole.
      const eye=new Vector3(inside?0:side*.61,CONSIST.floor+1.62,z+(inside?side*Math.sign(u-.5)*.27:0));
      const target=new Vector3(side*(.93+.37*v),3.09-.12*v,z+side*.76*(2*u-1));
      const first=new Raycaster(eye,target.clone().sub(eye).normalize()).intersectObject(mesh,false)[0];
      const emit=first&&geometry.attributes.emit.getX(first.face.a);
      assert.ok(emit===EMIT.display || emit===EMIT.lcdSide,car.type+' 站立视点 LCD 被遮挡 '+[offset,side,u,v,emit]);
    }
  }
}
mat.dispose();
console.log(`Metro LCD: ${tested} full-line screen states, all station pinyin, forward/reverse and rear cab door cues OK`);
