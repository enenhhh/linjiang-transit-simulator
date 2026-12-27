// Passenger-facing route strip. Geometry, timetable and door control stay independent.
import { FONT, pinyin } from './render_util.js';
import { metroDisplayStop } from './public_info.js';

export const LCD_DOOR = [646, 14, 172, 42];
export const LCD_OTHER = [132, 532, 172, 42];
export const lcdConsistSide = (side, aEnd) => {
  if (side !== 'left' && side !== 'right') return null;
  return aEnd ? side : side === 'left' ? 'right' : 'left';
};

const PAPER = '#f5f9fc', INK = '#172d3c', SUB = '#435a6b';
const PAST = '#8d9fac', PAST_INK = '#506473';
const contrastBadge = color => {
  const channels = color.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
  if (!channels) return '#fff';
  const [r,g,b] = channels.slice(1).map(c => {
    const n = parseInt(c,16) / 255;
    return n < .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4;
  });
  return .2126*r + .7152*g + .0722*b > .30 ? '#102536' : '#fff';
};

const text = (g, value, x, y, siz, color, max, align='left', weight=600) => {
  g.font = `${weight} ${siz}px ${FONT}`;
  g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle';
  g.fillText(value, x, y, max);
};
const rect = (g,x,y,w,h,r,fill) => {
  g.beginPath(); g.roundRect(x,y,w,h,r); g.fillStyle=fill; g.fill();
};

function badge(g, at, side, st) {
  const [x,y,w,h] = at;
  const known = !!st.consistSide && !(st.phase === 'at' && st.doorMotion === 'closed'), here = known && st.consistSide === side;
  const c = here ? '#087558' : '#3f5670';
  g.fillStyle=PAPER; g.fillRect(x,y,w,h);
  rect(g,x+1,y+1,w-2,h-2,8,here?'#dcefe7':'#e7eef4');
  g.strokeStyle=c; g.lineWidth=1.7;
  for (const i of [0,1]) {
    g.beginPath(); g.roundRect(x+11+i*11,y+10,10,22,2); g.stroke();
    rect(g,x+13+i*11,y+13,6,8,1,c);
  }
  const status = st.doorMotion;
  const title = !known ? '车门关闭' : status==='closing' ? (here?'本侧关门':'对侧关门') : here ? '本侧开门' : '对侧开门';
  const en = !known ? 'Doors closed' : status==='closing' ? (here?'Closing this side':'Closing opposite side') : here ? 'Doors open this side' : 'Doors open opposite side';
  text(g,title,x+42,y+13,18,c,w-49,'left',800);
  text(g,en,x+42,y+29,10,c,w-49);
}

// Long-line screens keep the full corridor in view. Each stop owns a column;
// fixed atlas coordinates for the two physical door sides must not move.
const LONG_LINE = 16;
const stopTitle = name => metroDisplayStop(name, { short:true });
const stopSubtitle = name => stopTitle(name) === name ? pinyin(name) : pinyin(name) + ' · Linjiang West Railway Station';
const skips = (st, station) => st.express && st.fastStops && !st.fastStops.has(station.id);

function longHeader(g, st, at, activeName, color) {
  const arriving = st.phase === 'approach' || st.notice === 'approach';
  const label = at ? (st.terminal ? '终点站' : '本站') : arriving ? '即将到站' : '下一站';
  const en = at ? (st.terminal ? 'Terminus' : 'This station') : arriving ? 'Arriving' : 'Next station';
  const ink = contrastBadge(color);
  const service = st.express ? '快车' : '普车';
  const mixed = !!st.fastStops || st.express;
  rect(g,13,16,35,35,8,'#173b55');
  text(g,'临',30.5,33,22,'#fff',29,'center',850);
  text(g,'临江地铁',55,26,19,INK,84,'left',800);
  text(g,'LINJIANG METRO',55,46,9,SUB,84);
  rect(g,147,12,104,43,5,color);
  if (mixed) {
    text(g,st.lineId+'号线',174,25,15,ink,52,'center',850);
    text(g,'LINE '+st.lineId,174,43,10,ink,50,'center');
    g.fillStyle=ink; g.fillRect(202,20,1,27);
    text(g,service,226,25,16,ink,44,'center',850);
    text(g,st.express?'EXPRESS':'LOCAL',226,43,9,ink,42,'center',700);
  } else {
    text(g,String(st.lineId),174,33,30,ink,40,'center',850);
    text(g,'号线',218,25,17,ink,48,'center',800);
    text(g,'LINE '+st.lineId,218,43,10,ink,48,'center');
  }
  // Solid line-colour band keeps the upcoming stop legible at carriage distance.
  g.fillStyle=color; g.fillRect(0,62,1024,3);
  g.beginPath(); g.moveTo(261,0); g.lineTo(639,0); g.lineTo(629,63); g.lineTo(271,63); g.closePath(); g.fill();
  text(g,label,325,24,20,ink,91,'center',800);
  text(g,en,325,47,12,ink,91,'center');
  g.fillStyle=ink; g.fillRect(380,15,1,35);
  text(g,stopTitle(activeName),504,23,29,ink,234,'center',850);
  text(g,stopSubtitle(activeName),504,49,12,ink,234,'center',550);
  g.fillStyle='#bfced8'; g.fillRect(828,14,1,41);
  text(g,at&&st.terminal?'终点站':'开往',843,25,15,SUB,48,'left',700);
  text(g,st.dest||'',898,24,20,INK,117,'left',850);
  text(g,(at&&st.terminal?'Terminus: ':'To: ')+pinyin(st.dest||''),843,46,12,SUB,171);
}

// Real track position is not linear in a diagram with equally spaced nodes.
// Interpolate in the current interval (including bypassed stations), in either
// direction; without chainages use the two *served* stops, never i-1 on its own.
export function lcdRoutePosition(st, i, at) {
  if (at || i <= 0) return i;
  const list=st.stations, prog=Math.max(0,Math.min(1,st.prog||0));
  let from=i-1;
  while (from>0 && skips(st,list[from])) from--;
  if (i===from+1 || !Number.isFinite(st.trainS)) return from+(i-from)*prog;
  for (let j=from; j<i; j++) {
    const a=list[j].s, b=list[j+1].s, f=(st.trainS-a)/(b-a);
    if (Number.isFinite(f) && f<=1) return j+Math.max(0,f);
  }
  return i;
}

function dot(g, x, y, r, fill, outline, width) {
  g.beginPath(); g.arc(x,y,r,0,Math.PI*2);
  g.fillStyle=fill; g.fill();
  if (outline) { g.lineWidth=width; g.strokeStyle=outline; g.stroke(); }
}
function crossedStop(g,x,y) {
  dot(g,x,y,5.5,PAPER,'#647986',1.7);
  g.beginPath(); g.moveTo(x-4,y+4); g.lineTo(x+4,y-4); g.stroke();
}

function longStrip(g, st, at, i, color, w) {
  const list=st.stations, rail=101, left=32, step=(w-2*left)/(list.length-1);
  const X=j=>left+step*j, location=lcdRoutePosition(st,i,at), trainX=X(location);
  const nameSize=Math.min(21,step*.47), latinSize=Math.min(11,step*.24);
  const column=Math.min(step-4,42);
  // Highlight the next *served* stop, not whichever platform the train is passing.
  rect(g,X(i)-column/2,107,column,118,6,color);
  g.lineCap='round';
  g.fillStyle=color; g.fillRect(left,rail-3,w-2*left,6);
  g.fillStyle=PAST; g.fillRect(left,rail-3,trainX-left,6);
  const arrow=(x,y) => {
    g.beginPath(); g.moveTo(x-2.5,y-3); g.lineTo(x+1.5,y); g.lineTo(x-2.5,y+3);
    g.strokeStyle=PAPER; g.lineWidth=1.9; g.stroke();
  };
  let served=0;
  list.forEach((q,j) => {
    const x=X(j), active=j===i, past=j<location, skip=skips(st,q);
    const line=past?PAST:color;
    const ink=active?contrastBadge(color):skip?'#657986':past?PAST_INK:INK;
    if (j>location+.5) arrow(x-step/2,rail);
    if (skip) {
      crossedStop(g,x,rail);
    } else {
      served++;
      const transfers=q.xfer||[], count=transfers.length;
      if (count) {
        const bw=Math.min(26,(step-4-2*(count-1))/count);
        g.fillStyle=line; g.fillRect(x-1,86,2,10);
        transfers.forEach((l,k)=>{
          const xferX=x+(k-(count-1)/2)*(bw+2), bg=past?'#d4dee5':l.color;
          rect(g,xferX-bw/2,70,bw,17,3,bg);
          text(g,String(l.id),xferX,78,13,past?PAST_INK:contrastBadge(bg),bw-2,'center',850);
        });
      }
      if (active) {
        dot(g,x,rail,10,color,PAPER,2);
        dot(g,x,rail,5,contrastBadge(color));
      } else {
        dot(g,x,rail,count?7.3:6,past?PAST:PAPER,line,2.4);
        if (count) dot(g,x,rail,3,past?PAPER:line);
      }
    }
    // Keep Chinese glyphs upright and rotate only the romanization.
    const chars=[...q.name], size=Math.min(nameSize,108/chars.length);
    const glyphX=x-latinSize*.61;
    for (let n=0;n<chars.length;n++) {
      text(g,chars[n],glyphX,114+(n+.5)*size,size-1,ink,size,'center',active?850:skip?450:700);
    }
    g.save(); g.translate(x+size/2,114); g.rotate(Math.PI/2);
    text(g,pinyin(q.name),0,0,latinSize,active?ink:past||skip?PAST_INK:SUB,106,'left',active?700:500);
    g.restore();
  });
  if (!at && i>0) {
    // The vehicle arrow stays clear of the interchange dots and next-stop column.
    g.beginPath(); g.moveTo(trainX+7,rail); g.lineTo(trainX-5,rail-6); g.lineTo(trainX-5,rail+6); g.closePath();
    g.strokeStyle=PAPER; g.lineWidth=2.5; g.stroke(); g.fillStyle=INK; g.fill();
  }
  g.fillStyle='#e1ebf1'; g.fillRect(0,230,w,26);
  dot(g,21,243,4.8,PAST);
  text(g,'已过站',33,243,13,SUB,56);
  dot(g,100,243,5,PAPER,color,2.2);
  text(g,'停靠站',112,243,13,SUB,60);
  dot(g,180,243,6,PAPER,color,2); dot(g,180,243,2.5,color);
  text(g,'换乘站',193,243,13,SUB,64);
  if (st.express) {
    crossedStop(g,260,243); text(g,'快车不停靠',273,243,13,SUB,95);
    text(g,'大站快车 · 全线停靠 '+served+' 站',505,243,14,INK,266,'center',800);
  } else {
    text(g,'全线 '+list.length+' 站 · 站站停靠',505,243,14,INK,266,'center',750);
  }
  text(g,at&&st.terminal?'终点站，请携带随身物品下车':'运行方向  Direction of travel  →',1007,243,13,SUB,322,'right',700);
}

function noticeBody(g, st, at, activeName, info) {
  const terminal = st.terminal && st.notice === 'approach';
  const zh = at ? (terminal ? '终点站' : '本站') : st.notice==='depart' ? '下一站' : terminal ? '即将到达终点站' : '即将到站';
  const en = at ? (terminal ? 'TERMINUS' : 'THIS STATION') : st.notice==='depart' ? 'NEXT STATION' : terminal ? 'APPROACHING TERMINUS' : 'APPROACHING';
  rect(g,15,80,994,153,10,'#102e43');
  rect(g,26,94,7,124,3,st.color||'#168cd0');
  text(g,zh,53,102,18,'#d8eaf2',420,'left',800);
  text(g,en,53,124,11,'#bbd2df',420);
  text(g,stopTitle(activeName),52,163,49,'#fff',548,'left',850);
  text(g,stopSubtitle(activeName),54,204,17,'#c8e0eb',540);
  g.fillStyle='#4a6474'; g.fillRect(625,97,1,116);
  const lines = info?.xfer || [], guide=st.guide;
  if (lines.length) {
    text(g,'可换乘',650,109,22,'#fff',325,'left',820);
    text(g,'TRANSFER',650,133,12,'#bad4df',325);
    const box=Math.min(100,(330-(lines.length-1)*7)/lines.length);
    for (let i=0;i<lines.length;i++) {
      const l=lines[i], x=650+i*(box+7), c=l.color||'#555';
      rect(g,x,151,box,49,6,c);
      text(g,l.id+' 号线',x+box/2,171,21,contrastBadge(c),box-9,'center',850);
      text(g,'LINE '+l.id,x+box/2,188,10,contrastBadge(c),box-8,'center',650);
    }
    // The station guide used for PA supplies the actual open exit. An exit
    // plaque is deliberately distinct from a numbered in-gate line badge.
    if (lines.length<=2 && guide?.hub==='临江西站' && guide.exit) {
      const x=650+lines.length*(box+7);
      rect(g,x,151,112,49,6,'#ffdd7a');
      text(g,guide.hub,x+56,166,17,INK,102,'center',800);
      text(g,guide.exit+'  /  Exit '+guide.exit.replace('口',''),x+56,187,14,INK,100,'center',750);
    }
  } else if (guide?.airport && guide.outside) {
    // Airport stations share a plaza, not a paid area. Never imply an
    // in-gate interchange or guess that the terminal entrance is the link.
    const {label,line}=guide.outside;
    text(g,label+'出站换乘 '+line+' 号线',650,119,24,'#ffdd7a',325,'left',830);
    text(g,'换乘需重新进站',650,156,19,'#fff',325,'left',720);
    text(g,'Exit '+label.replace('口','')+' · Re-enter for Line '+line,650,187,15,'#bad4df',325);
  } else {
    text(g,terminal?'请携带随身物品下车':'请站稳扶好',650,141,22,'#fff',325,'left',800);
    text(g,terminal?'Please alight with your belongings':'Please hold the handrail',650,175,13,'#bad4df',325);
  }
  text(g,terminal?'终点站，请全体乘客下车  /  All passengers please alight':'下车请注意站台间隙  /  Please mind the gap',1006,247,10,SUB,510,'right');
}

export function drawRouteLCD(g, frame, st) {
  const [x,y,w,h] = frame;
  const list = st.stations || [], color = st.color || '#168cd0';
  const activeName = (st.phase === 'open' || st.phase === 'at' ? st.here : st.next) || st.dest || '';
  const i = Math.max(0,list.findIndex(s => st.focusId != null ? s.id === st.focusId : s.name === activeName));
  const at = st.phase === 'open' || st.phase === 'at';
  g.save(); g.translate(x,y); g.beginPath(); g.rect(0,0,w,h); g.clip();
  g.fillStyle=PAPER; g.fillRect(0,0,w,h);
  g.fillStyle=color; g.fillRect(0,0,w,4);
  g.fillStyle='#c7d5df'; g.fillRect(14,69,w-28,1);
  if (list.length>=LONG_LINE || (st.express && list.length>1)) {
    longHeader(g,st,at,activeName,color);
    badge(g,LCD_DOOR,'left',st);
    if (st.notice) noticeBody(g,st,at,activeName,list[i]);
    else longStrip(g,st,at,i,color,w);
    g.restore();
    badge(g,LCD_OTHER,'right',st);
    return;
  }
  // Local identity, journey direction and status; inspired by door-top PIS, not copied branding.
  rect(g,15,18,37,32,6,'#173b55');
  text(g,'临',33.5,34,19,'#fff',28,'center',800);
  text(g,'临江地铁',59,26,21,INK,93,'left',800);
  text(g,'LINJIANG METRO',59,46,9,SUB,94);
  rect(g,157,17,94,35,6,color);
  const plate=contrastBadge(color);
  text(g,String(st.lineId),178,35,23,plate,29,'center',850);
  text(g,'号线',199,28,15,plate,43,'left',800);
  text(g,'LINE '+st.lineId,199,44,9,plate,43);
  g.fillStyle='#d0dce4'; g.fillRect(263,15,1,40);
  text(g,at?'本站':(st.phase==='approach'||st.notice==='approach')?'即将到站':'下一站',278,26,16,INK,94,'left',800);
  text(g,at?'This station':(st.phase==='approach'||st.notice==='approach')?'Arriving':'Next station',278,46,10,SUB,94);
  text(g,stopTitle(activeName),378,24,25,INK,252,'left',850);
  text(g,stopSubtitle(activeName),378,48,13,SUB,252);
  g.fillStyle='#d0dce4'; g.fillRect(832,15,1,40);
  text(g,(at&&st.terminal?'终到：':'开往：')+(st.dest||''),846,25,17,INK,165,'left',800);
  text(g,(at&&st.terminal?'Terminus: ':'To: ')+pinyin(st.dest||''),846,46,10,SUB,165);
  badge(g,LCD_DOOR,'left',st);

  if (st.notice) {
    noticeBody(g,st,at,activeName,list[i]);
    g.restore();
    badge(g,LCD_OTHER,'right',st);
    return;
  }
  if (list.length) {
    // Full route remains in running order (including after turnback). Rows alternate to make room for long names.
    const mapLeft=39, mapRight=w-39, step=(mapRight-mapLeft)/Math.max(list.length-1,1);
    const X=j=>list.length===1?w/2:mapLeft+j*step, rail=157;
    const trainX=at||!i?X(i):X(i-1)+Math.max(0,Math.min(st.prog||0,1))*step;
    g.lineWidth=4; g.lineCap='round';
    for (let j=1;j<list.length;j++) {
      g.strokeStyle=j<=i?PAST:color; g.beginPath(); g.moveTo(X(j-1),rail); g.lineTo(j===i?trainX:X(j),rail); g.stroke();
      if (j===i&&trainX<X(j)) { g.strokeStyle=color; g.beginPath(); g.moveTo(trainX,rail); g.lineTo(X(j),rail); g.stroke(); }
      if (j>i&&step>30) {
        const q=(X(j-1)+X(j))/2; g.strokeStyle=PAPER; g.lineWidth=1.7;
        g.beginPath(); g.moveTo(q-2,rail-3); g.lineTo(q+2,rail); g.lineTo(q-2,rail+3); g.stroke(); g.lineWidth=4;
      }
    }
    list.forEach((q,j) => {
      const active=j===i, past=j<i, top=j%2===0, px=X(j);
      const line=past?PAST:color, ink=active?INK:past?PAST_INK:INK;
      g.beginPath(); g.arc(px,rail,active?9:q.xfer?.length?6.5:5,0,Math.PI*2);
      g.fillStyle=active?color:PAPER; g.fill(); g.lineWidth=active?2.7:2;
      g.strokeStyle=active?INK:line; g.stroke();
      if (active) { g.beginPath(); g.arc(px,rail,2.7,0,Math.PI*2); g.fillStyle=contrastBadge(color); g.fill(); }
      const nameW=Math.min(123,step*1.77), limited=Math.min(w-nameW/2-5,Math.max(nameW/2+5,px));
      text(g,q.name,limited,top?106:205,active?21:17,ink,nameW,'center',active?850:650);
      text(g,pinyin(q.name),limited,top?126:225,11,past?PAST_INK:SUB,nameW,'center',550);
      const badges=q.xfer||[], bw=Math.min(26,(step-4)/Math.max(badges.length,1)-2);
      for (let k=0;k<badges.length;k++) {
        const l=badges[k], xx=px+(k-(badges.length-1)/2)*(bw+2), yy=top?174:127;
        const bg=past?'#d4dee5':l.color;
        rect(g,xx-bw/2,yy,bw,15,3,bg);
        text(g,String(l.id),xx,yy+7.5,11,past?PAST_INK:contrastBadge(l.color),bw-3,'center',850);
      }
    });
    if (i>0&&!at) {
      g.fillStyle=INK; g.beginPath(); g.moveTo(trainX+6,rail); g.lineTo(trainX-5,rail-6); g.lineTo(trainX-5,rail+6); g.closePath();
      g.strokeStyle=PAPER; g.lineWidth=2; g.stroke(); g.fill();
    }
  }
  g.fillStyle='#c7d5df'; g.fillRect(14,239,w-28,1);
  text(g,'●  已过站   ·   彩色编号为换乘线路',18,248,10,SUB,380);
  text(g,at&&st.terminal?'终点站，请携带随身物品下车  /  Please alight here':'运行方向  →  Direction of travel',1006,248,10,SUB,420,'right');
  g.restore();
  badge(g,LCD_OTHER,'right',st);
}
