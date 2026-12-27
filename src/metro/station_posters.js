// 临江本地橱窗。画稿按 2:1 设计，都是离线 Canvas，不加载网络广告，不依赖外链图片。
// 车厢会频繁重绘 LED；插画另存一份小画布，站内只复制进既有标识图集，绝不按广告位新建纹理。
import { FONT, col, frameOf, fbox } from './render_util.js';

export const CAMPAIGNS = ['星光天地', '临江文旅', '临江城市博物馆', '临江书房', '橙夏汽水', '临江大剧院'];
const hero = {
  国贸: 0, 万象城: 0, 东环: 0, 市民中心: 0,
  机场: 1, 空港新城: 1, 机场航站楼: 1, 高铁站: 1, 西江: 1, 滨江南: 1, 南门: 1,
  鼓楼: 2, 西门: 2, 东门: 2, 北门: 2, 科技大桥: 2,
  科教园: 3, 学府桥: 3, 理工大学: 3, 北城: 3, 锦江里: 3,
  欢乐谷: 4, 奥体中心: 4, 中央公园: 4, 大剧院: 5,
};
const sheets = new Map();
const nightInk = '#20204e', cream = '#fff5d9', brass = '#ffcf89', jade = '#164a41';

function paint(g, k) {
  const pi = Math.PI;
  const box = (x,y,w,h,c) => { g.fillStyle = c; g.fillRect(x,y,w,h); };
  function oval(x,y,rx,ry,c,tilt=0) {
    g.fillStyle = c; g.beginPath(); g.ellipse(x,y,rx,ry,tilt,0,2*pi); g.fill();
  }
  function shape(c, path, width=0) {
    g.beginPath(); path();
    if (width) { g.strokeStyle = c; g.lineWidth = width; g.stroke(); }
    else { g.fillStyle = c; g.fill(); }
  }
  function poly(c, a) {
    shape(c, () => { g.moveTo(a[0],a[1]); for (let i=2; i<a.length; i+=2) g.lineTo(a[i],a[i+1]); });
  }
  function grad(x,y,X,Y,...colors) {
    const p = g.createLinearGradient(x,y,X,Y);
    colors.forEach((c,i) => p.addColorStop(i/(colors.length-1), c)); return p;
  }
  const word = (t,x,y,size,c,w=700,face=FONT) => {
    g.fillStyle = c; g.font = w+' '+size+'px '+face; g.fillText(t,x,y);
  };
  const rule = (x,y,X,Y,c,w) => shape(c, () => { g.moveTo(x,y); g.lineTo(X,Y); }, w);
  const spark = (x,y,r,c) => shape(c, () => {
    g.moveTo(x,y-r); g.quadraticCurveTo(x+r*.12,y-r*.10,x+r*.78,y);
    g.quadraticCurveTo(x+r*.1,y+r*.12,x,y+r); g.quadraticCurveTo(x-r*.1,y+r*.1,x-r*.78,y);
    g.quadraticCurveTo(x-r*.12,y-r*.10,x,y-r);
  });
  g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  if (k === 0) {
    // 星空蓝紫、杏金色四角星和流星，与星光天地公交全车广告同一季设计。
    box(0,0,800,400,grad(160,120,770,360,'#181640','#453581','#a5699a'));
    const gold = grad(30,120,405,235,'#fff5e8','#ffdfa8','#fcb374');
    for (let j=0;j<42;j++) {
      const x=(j*147+67)%790, y=(j*j*43+27)%250;
      if (x>435 || y<70) oval(x,y,1.7,1.7,'#fff5ccae');
    }
    for (const [x,y,r] of [[573,62,13],[515,108,7],[645,117,38],[752,76,8],[467,184,9]]) {
      spark(x,y,r,cream);
      if (r>12) poly(grad(x,y,x+119,y-48,brass,'#f4befe00'),[x,y,x+157,y-70,x+63,y-21]);
    }
    oval(644,116,9,9,'#fff0db');
    shape('#c096bd',()=>g.ellipse(672,325,224,171,0,pi,2*pi),2);
    for(let j=0;j<18;j++) {
      const x=345+j*28, y=232+(j*43)%89;
      box(x,y,27,400-y,'#57407c');
      for(let v=0;v<4;v++) box(x+5,y+7+v*10,9,3,'#fece9666');
    }
    for(const [x,y,w] of [[386,303,54],[450,277,44],[484,235,39],[532,197,51],[602,258,50],[670,214,68],[742,190,53]]) {
      poly(nightInk,[x,y,x+w,y-15,x+w,400,x,400]); rule(x,y,x+w,y-15,brass,3);
      for(let i=0;i<5;i++) box(x+9+i*6,y+7,2,335-y,'#a487cb');
    }
    for (let j=0;j<3;j++) shape([nightInk,'#633f89',nightInk][j],()=>{
      g.moveTo(0,400);g.bezierCurveTo(450,322+j*20,566,399,800,228+j*38);g.lineTo(800,400);
    });
    for (let j=0;j<3;j++) shape([brass,'#dc7bae',cream][j],()=>{
      g.moveTo(190,400); g.bezierCurveTo(470,324+j*55,690,315+j*22,800,209+j*39);
    },j===1?8:3);
    spark(69,54,25,brass); spark(88,42,10,cream);
    word('S T A R L I G H T',111,63,22,cream,600,'Arial');
    word('星光天地',41,200,94,gold,900);
    word('点 亮 临 江 之 夜',50,268,38,cream,500);
    word('夜 游    /    市 集    /    露 天 乐 队',52,340,21,'#ffd8af',500);
  } else if (k === 1) {
    box(0,0,800,400,grad(40,0,540,360,'#f3efd6','#fff5d9','#efcf9b'));
    oval(605,141,91,91,'#e96438');
    for(const [i,c] of ['#9db9a2','#609c93','#2c716f'].entries()) {
      shape(c,()=>{
        g.moveTo(0,342);g.lineTo(0,266+i*20);
        for (let j=1;j<19;j++) {
          const x=j*48, y=268+i*22-Math.max(0,x-288)*.22-((61*j+27*i)%101)*(x<355?.12:.97);
          g.quadraticCurveTo(x-14,y-8,x,y);
        }
        g.lineTo(850,350);
      });
    }
    box(0,293,800,107,grad(0,293,0,400,'#c3ded0','#62abab'));
    for(let i=0;i<34;i++) box((i*113)%770,298+(i*37)%102,(i*29)%95+19,2,'#fff5d488');
    // 文峰塔按游戏场景的七层八角飞檐绘制。
    const dark='#174e4a';
    poly(dark,[428,268,555,228,674,245,800,204,800,293,398,293]);
    for(let j=0;j<7;j++) {
      const y=244-j*21, w=39-3*j;
      box(541-w*.59,y-15,w*1.18,20,dark);
      box(539,y-11,4,9,'#ffcea0');
      shape(dark,()=>{g.moveTo(541-w,y-16);g.quadraticCurveTo(541-w*.5,y-15,541,y-30);g.quadraticCurveTo(541+w*.5,y-15,541+w,y-16);g.quadraticCurveTo(541,y+2,541-w,y-16);});
    }
    box(539,72,4,25,dark); oval(541,74,5,5,brass);
    for(const [x,y,t] of [[374,77,16],[419,49,11],[448,76,7]]) shape(dark,()=>{ g.moveTo(x-t,y);g.quadraticCurveTo(x-t*.3,y,x,y+t*.45);g.quadraticCurveTo(x+t*.25,y-t*.45,x+t,y-t*.6); },3);
    poly(dark,[266,346,397,346,374,356,284,356]);
    shape(dark,()=>g.arc(330,345,30,pi,2*pi));box(315,330,27,12,'#cf8251');
    rule(383,355,409,319,dark,3); oval(388,322,5,5,dark);
    poly(dark,[386,324,391,327,393,346,378,347]);rule(390,329,398,335,dark,3);
    word('临 江 文 旅',47,61,28,dark);
    word('沿江去吹风',41,166,69,dark,900);
    word('江畔漫游   ·   南门城楼与文峰塔',47,220,23,dark,500);
    rule(49,237,187,237,'#c34d34',4);
  } else if (k === 2) {
    box(0,0,800,400,grad(0,0,720,360,'#133a3a','#0a2625','#1a5144'));
    const edge = '#d8b577';
    for (let j=0;j<8;j++) shape('#adc5994a',()=>g.arc(594,212,143+j*13,0,2*pi),1.8);
    oval(590,347,139,23,'#0d2422'); oval(590,341,77,12,'#ead4ab');
    // 青瓷瓶，左右曲线、口沿、釉面高光与足圈分层。
    shape(grad(460,180,720,180,'#517968','#b0d4b5','#e0e5c3','#91c6ad','#31685e','#0f453c'),()=>{
      g.moveTo(545,48);g.bezierCurveTo(578,146,486,124,479,209);g.quadraticCurveTo(472,278,525,320);
      g.lineTo(524,339);g.quadraticCurveTo(590,350,656,339);g.lineTo(655,320);
      g.quadraticCurveTo(710,274,701,208);g.bezierCurveTo(694,130,603,141,635,48);g.closePath();
    });
    oval(590,48,46,10,'#d6e6c6');oval(590,47,38,6,'#396456');
    oval(523,213,18,43,'#faffdf68',.34);
    for (let i=0;i<4;i++) shape('#588b7888',()=>{g.moveTo(532,323-i*5);g.quadraticCurveTo(590,331-i*5,649,323-i*5);},2);
    for(let i=0;i<3;i++) shape('#ffffdb75',()=>{g.moveTo(510,156+i*5);g.quadraticCurveTo(590,176+i*5,668,156+i*5);},2);
    word('临江城市博物馆',44,66,29,edge);
    rule(44,94,376,94,edge,2);
    word('一  瓶',42,188,80,cream,600);
    word('江南色',41,278,83,cream,600);
    box(316,220,57,57,'#b5412b');word('展',326,262,37,cream);
    word('馆藏青瓷特别展',46,345,26,edge,500);
  } else if (k === 3) {
    box(0,0,800,400,'#f4e8ce'); const ink='#273a39', rust='#b9502f';
    oval(604,190,167,167,'#eab179');
    for(let i=0;i<4;i++) {
      g.save(); g.translate(585+[14,-12,19,-1][i],351-i*42);g.rotate([.02,-.04,.04,-.03][i]);
      box(-160,-25,320,49,[rust,ink,'#c38331','#236558'][i]);
      box(-121,-18,268,35,cream);
      for(let j=0;j<4;j++) box(-105+j*3,-10+j*6,225,1.7,'#d9bc87');
      g.restore();
    }
    g.save();g.translate(603,145);
    oval(14,21,109,45,ink);oval(-54,-5,47,44,ink);
    poly(ink,[-99,-13,-98,-62,-63,-37,-28,-62,-10,-6]);
    for(const x of [-73,-40]) shape(cream,()=>g.arc(x,0,9,0,pi),3);
    poly('#f9bc94',[-62,9,-53,9,-58,15]);
    shape(ink,()=>{g.moveTo(74,33);g.bezierCurveTo(145,43,166,-40,118,-44);g.quadraticCurveTo(88,-47,98,-14);},22);
    g.restore();word('临 江 书 房',52,68,28,rust);
    word('翻过一页',46,168,76,ink,900);word('又是晴天',46,250,76,ink,900);
    rule(50,286,126,286,rust,5);word('二手书交换日   /   带本书来吧',49,342,24,ink,500);
  } else if (k === 4) {
    box(0,0,800,400,grad(40,80,720,380,'#f9c655','#f58f23','#e15123'));
    const green = '#113f32';
    for (const [x,y,r] of [[635,22,109],[736,350,123],[429,333,88]]) {
      oval(x,y,r,r,'#fff2ad'); oval(x,y,r-8,r-8,'#fa982a');
      for(let j=0;j<10;j++) rule(x,y,x+(r-11)*Math.cos(j*pi/5),y+(r-11)*Math.sin(j*pi/5),'#fff5ba',4);
      oval(x,y,9,9,cream);
    }
    g.save();g.translate(583,201);g.rotate(.20);
    box(-83,-141,166,278,grad(-83,0,83,0,green,'#2e7353','#154538','#082d26'));
    oval(0,137,83,15,'#b5aa85'); oval(0,133,83,15,green);
    oval(0,-141,83,16,cream); oval(0,-141,78,12,'#c5c2a7');oval(0,-142,22,6,'#6c7667');
    oval(0,34,62,62,'#f8a72b');poly(cream,[7,-82,-34,32,4,25,-21,100,39,0,-3,2]);
    word('橙 夏',-55,-53,39,cream,900);g.restore();
    for(let j=0;j<19;j++) oval(406+(j*159)%387,27+(j*71)%348,3+j%5,3+j%5,'#fff9cebb');
    word('橙夏汽水',42,144,88,green,900);word('一口，夏天！',46,234,61,green,900);
    word('鲜橙风味  /  冰镇更爽',50,307,26,green,600);
    rule(50,333,214,333,green,4);
  } else {
    box(0,0,800,400,grad(68,95,798,337,'#6a1932','#b82d38','#df714c'));
    for(let j=0;j<6;j++) shape('#f4c08f99',()=>{g.moveTo(102,425+j*8);g.bezierCurveTo(521,257+j*8,481,12+j*8,835,15+j*8);},2);
    g.save(); g.translate(591,227);g.rotate(.42);
    const ink='#41172a';
    for(const d of [-1,1]) {
      g.save();g.scale(d,1);
      shape(ink,()=>{g.moveTo(0,-110);g.bezierCurveTo(91,-118,95,-65,65,-45);g.quadraticCurveTo(30,-17,80,2);g.bezierCurveTo(150,39,110,152,0,137);});
      shape(brass,()=>{g.moveTo(38,-42);g.bezierCurveTo(71,-51,25,27,63,8);},6);
      for(const y of [-231,-216]) box(9,y,23,9,ink);
      g.restore();
    }
    box(-12,-255,24,287,ink);box(-28,9,56,10,brass);
    for(let j=0;j<4;j++) rule(-8+j*5,-211,-11+j*7,104,cream,1.5);
    g.restore();
    word('临 江 大 剧 院',45,64,26,brass);word('弦上',42,161,84,cream,700);word('临江夜',42,251,85,cream,700);
    word('江畔室内乐季',47,329,29,brass,500);
  }
}
export function drawAd(g, w, h, id) {
  const key = Math.abs(id | 0) % CAMPAIGNS.length;
  if (!sheets.has(key)) {
    const c = document.createElement('canvas'); c.width = 480; c.height = 240;
    const ctx = c.getContext('2d'); ctx.save(); ctx.scale(c.width / 800, c.height / 400); paint(ctx, key); ctx.restore();
    sheets.set(key, c);
    if (document.fonts?.status === 'loading') document.fonts.ready.then(() => sheets.delete(key));
  }
  g.drawImage(sheets.get(key), 0, 0, w, h);
}

// 每站只用原方案的四个图集格，轮换每个画稿。三线大站也保留 2048² 的设备上限。
export function posterSet(atlas, S) {
  const primary = hero[S.name] ?? (S.id * 5 + S.lines[0]) % CAMPAIGNS.length;
  const ids = [0, 3, 1, 5].map(n => (n + primary) % CAMPAIGNS.length);
  if (S.kind === 'elevated') ids.length = 2;
  return ids.map(key => ({ key, uv: atlas.add(384, 192, (g, w, h) => drawAd(g, w, h, key)) }));
}

const frameSteel = col('#5b6269'), blackEdge = col('#17212b'), trim = col('#bec6c8');
const matte = [.72, .72, .72];
function lightbox(B, info, F, floor, lineId, zone, slot, w, exit) {
  const a = info.posters[slot % info.posters.length];
  const half = .5 * w, y0 = floor + 1.53 - w / 4, y1 = y0 + w / 2;
  // 背盒、金属压边、内侧深色封条，最外面离墙 7.5 cm；画面亮度低于导航灯箱。
  const border = (d, padding, cl) => fbox(B.misc, F, 0, d, -half-padding, half+padding, y0-padding, y1+padding, cl, 0, 2);
  border(.050, .066, frameSteel); border(.062, .050, trim); border(.070, .031, blackEdge);
  const [l, b, r, t] = a.uv;
  const p = (d, height) => F.W(.075, -d, height);
  info.adPanels.push({ zone, lineId, key: a.key, vertex: B.sign.nv, w, exit, position: p(0, (y0+y1)/2), facing: F.F });
  B.sign.quad(p(-half, y0), p(half, y0), p(half, y1), p(-half, y1), matte, F.F, 1, [[l,b],[r,b],[r,t],[l,t]]);
}

export function trackPoster(B, info, F, u, v, floor, lineId, k) {
  const [x,z] = F.P(u,v);
  lightbox(B, info, frameOf(x,z,F.h + Math.sign(v)*Math.PI/2), floor, lineId, 'track', (k>>1) + (v>0?2:0), 3.6);
}

const apart = (items, x, z, min) => items.every(p => p.zone === 'track' || Math.hypot(p.position[0]-x, p.position[2]-z) > min);
function suitable(info, I, x, z, h, y) {
  const F = frameOf(x,z,h);
  if (!apart(info.networkBoards, x,z,4.6) || !apart(info.adPanels,x,z,9)) return false;
  if (info.gates.some(p => {
    const [gx,gz] = p.F.P(p.u,p.v);
    return Math.hypot(gx-x,gz-z) < 4;
  })) return false;
  // 交叠站厅还要逐段检查乘客侧，不能有竖井或闸机切进画面。
  for (const offset of [0,-1.6,1.6,-.8,.8]) {
    const [px,pz] = F.P(1.32, offset);
    const c = I.walk.stand(px,pz,y)?.cell;
    if (c?.level !== 'concourse' || c.kind === 'stairs' || c.kind === 'esc') return false;
  }
  return true;
}

// 只使用连续墙面，每段扣掉门洞、空间并集和线网图后留出余白。每一条线的每侧大厅最多一块。
export function hallPoster(B, info, I, f, direction, length, at, inward, walls, galleries) {
  const h = Math.atan2(...inward), slot = direction ? 1 : 0;
  const center = length/2;
  const goal = galleries.length ? galleries[0] + 8.6 : center;
  const xs = [];
  for (const [a,b] of walls) {
    const lo = Math.max(a + 3.5, center - f.paid + 8.4), hi = Math.min(b - 3.5, center + f.paid - 8.4);
    if (hi < lo) continue;
    xs.push(Math.max(lo,Math.min(hi,goal)));
    for (let p=lo;p<hi;p+=2) xs.push(p);
  }
  for (const d of xs.sort((a,b)=>Math.abs(a-goal)-Math.abs(b-goal))) {
    if (galleries.some(q=>Math.abs(d-q)<7.8)) continue;
    const [x,z] = at(d);
    if (!suitable(info,I,x,z,h,f.y0)) continue;
    const n = I.lines.indexOf(f.lid);
    lightbox(B, info, frameOf(x,z,h), f.y0, f.lid, 'hall', (n*2+slot)%4, 3.6);
    break;
  }
}

// 长通道一条出口只配一幅；转角、洞口、被站厅裁窄的墙段和正对面重复广告都不放。
export function passagePoster(B, info, I, f, a, b, length, inward, walls, inside) {
  if (info.adPanels.some(p => p.exit === f.exit)) return;
  const h = Math.atan2(...inward);
  for (const [p,q] of walls) {
    if (q-p < 12) continue;
    const t = (p+q)*.5/length, x = a[0]+(b[0]-a[0])*t, z = a[1]+(b[1]-a[1])*t;
    const F = frameOf(x,z,h);
    if (![0,-1.65,1.65].every(v => inside(f.poly,...F.P(3.5,v)))) continue;
    if (!suitable(info,I,x,z,h,f.y0)) continue;
    lightbox(B, info, F, f.y0, f.route, 'passage', 2 + (f.exit.charCodeAt(0)%2), 3, f.exit);
    break;
  }
}

// 高架车站广告只落在既有幕墙框之间，不穿过玻璃立柱或门洞。
export function skyPoster(B, info, I, F, floor, lid, cc, side, gaps) {
  for (const u of [-14, 14, -18, 18, -10, 10]) {
    if (gaps.some(([p,q]) => u+2 > p && u-2 < q)) continue;
    const [x,z] = F.P(u, side*(cc.v1-.09)), h = F.h + side*Math.PI/2;
    if (suitable(info,I,x,z,h,floor)) {
      // 两条背轨固定到相距 4m 的实心窗框，而不是把灯箱悬在玻璃前。
      const window = frameOf(x,z,h);
      for (const y of [floor+1.05, floor+2.01]) fbox(B.misc,window,-.082,0,-2.015,2.015,y-.041,y+.041,frameSteel);
      lightbox(B,info,window,floor,lid,'hall',side>0?0:1,3.2);
      break;
    }
  }
}
