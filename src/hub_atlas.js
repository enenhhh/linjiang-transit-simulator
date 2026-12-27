// A single, resident-at-one-site sheet. All text, floor joints, light pools,
// ceiling battens and the local landscape mural are drawn once, never per frame.
import * as THREE from 'three';
export const ATLAS_W=1536, ATLAS_H=1024;
const uv=(x,y,w,h)=>[(x+1)/ATLAS_W,1-(y+h-1)/ATLAS_H,(x+w-1)/ATLAS_W,1-(y+1)/ATLAS_H];
export const UV={
  floor:uv(1024,0,512,512), ceiling:uv(1024,512,512,256),
  glass:uv(1024,768,256,240), shade:uv(1280,768,126,240), pane:uv(1408,768,128,240),
  board:uv(0,512,704,250), kiosk:uv(704,512,160,250), poster:uv(864,512,160,250),
  mural:uv(0,768,1024,240),
};
for(let i=0;i<16;i++)UV[i]=uv((i%2)*512,Math.floor(i/2)*64,512,64);
const blue='#123963', teal='#007d78', ink='#0c243b', white='#f6fbff', amber='#ffcd66';
const font='"Noto Sans CJK SC","Microsoft YaHei",sans-serif';
export function* makeHubAtlas(h) {
  const cv=document.createElement('canvas');
  cv.width=ATLAS_W;cv.height=ATLAS_H;
  const c=cv.getContext('2d'), air=h.air;
  const fill=(x,y,w,d,v)=>{ c.fillStyle=v;c.fillRect(x,y,w,d); };
  function print(v,x,y,size,color=white,align='left',width=500,weight=600) {
    c.font=weight+' '+size+'px '+font;c.fillStyle=color;c.textAlign=align;c.textBaseline='middle';
    c.fillText(v,x,y,width);
  }
  function grad(x,y,w,d,a,b) {
    const f=c.createLinearGradient(x,y,x,y+d); f.addColorStop(0,a);f.addColorStop(1,b);fill(x,y,w,d,f);
  }
  fill(0,0,ATLAS_W,ATLAS_H,white);
  const texts=[
    air?'出发    Departures    ↑':'换乘服务    Transfers    ↑',
    air?'到达    Arrivals    ↑':'安检入口    Security    ↑',
    air?'↑  出口    公交 / 地铁    Exit':'↑  南广场    公交 / 地铁    Exit',
    '旅客问讯    Information',
    air?'行李查询    Baggage':'换乘咨询    Transfers',
    air?'←  值机    Check-in    A / B':'←  自助服务    Self-service',
    air?'接机等候    Arrivals  →':'进站安检    Security  →',
    air?'安检区    Security   ·   止步':'候车区    Waiting area   ·   止步',
    'A    国内出发    Check-in','B    国内出发    Check-in',
    air?'临 江 机 场     T1':'临 江 高 铁 站',
    air?'4 号线 B 口    10 号线 B / C 口':'地铁  2 / 4  号线     E 口',
    '出口    Exit    ↑', '公共交通    Public transport',
    air?'到达出口    Arrivals':'检票口    Ticket gates',
    air?'手推车    Trolleys':'候车座席    Seating',
  ];
  for(const [i,v] of texts.entries()) {
    const x=i%2*512,y=Math.floor(i/2)*64, bg=[2,12].includes(i)?'#08634e':i===7?ink:air&&[1,4,6,14].includes(i)?teal:blue;
    fill(x,y,512,64,bg);fill(x+4,y+4,7,56,i===7?'#ff865c':amber);
    print(v,x+261,y+31,i===10?40:36,i===7?amber:white,'center',472);
    if(i===7)yield;
  }
  yield;
  c.save();c.translate(0,512);
  fill(0,0,704,250,ink);fill(0,0,704,55,blue);fill(12,11,6,33,amber);
  print('地面交通指南',34,27,29);print('GROUND TRANSPORT',684,28,19,amber,'right');
  const lines=h.hub.busLines, buses=lines.join('   ');
  const info=air?[['地铁 4 号线','机场站     B 口'],['地铁 10 号线','机场航站楼站     B / C 口'],['机场公交',buses],['换乘提示','两座地铁站之间请经地面步道']]:
   [['地铁 2 号线','高铁站   E 口'],['地铁 4 号线','高铁站   E 口'],['南广场公交',lines.slice(0,5).join('   ')],['更多线路',lines.slice(5).join('   ')]];
  info.forEach(([a,b],i)=>{
    const y=58+47*i; fill(3,y,698,45,i%2?'#10293d':'#1a354c');
    print(a,22,y+21,24,i<2?'#92e7e7':amber);
    print(b,243,y+21,23,white,'left',445,500);
  });
  fill(704,0,160,250,'#def1f5');fill(704,0,160,42,teal);
  print('城市交通',784,22,22,white,'center');
  for(let j=0;j<3;j++){
    fill(714,53+j*54,140,45,[blue,teal,'#445b73'][j]);
    print(['公交线路','地铁换乘','出口信息'][j],784,75+j*54,20,white,'center');
  }
  print('旅客服务',784,230,16,blue,'center');
  grad(864,0,160,250,'#07386b','#18a497');
  print(air?'T1':'南',944,80,86,white,'center');
  print(air?'临江机场':'临江高铁站',944,153,23,white,'center');
  print('LINJIANG',944,184,17,amber,'center');
  fill(888,212,112,4,amber);c.restore();
  yield;
  // Riverscape, layered mountains and a cable-stayed bridge.
  c.save();c.translate(0,768);c.beginPath();c.rect(0,0,1024,240);c.clip();
  grad(0,0,1024,240,air?'#7bbebe':'#89aecb','#f8e5b9');
  c.fillStyle='#ffe0a1';c.beginPath();c.arc(777,74,48,0,Math.PI*2);c.fill();
  for(let i=0;i<3;i++){
    c.beginPath();c.moveTo(-1,240);
    for(let x=-1;x<=1026;x+=7) c.lineTo(x,87+i*34+Math.sin(x*.016+i*4)*23+Math.cos(x*.052+i*2)*10+Math.sin(x*.13)*3);
    c.lineTo(1026,240);c.fillStyle=['#88aeba','#5a8698','#315b76'][i];c.fill();
  }
  for(let k=0;k<20;k++){const ht=24+(k*47)%85;fill(35+k*19,190-ht,16,ht,'#284b63')}
  fill(0,183,1024,59,'#3b7d94');
  for(let i=1;i<76;i++)fill((i*229)%1024,186+(i*17)%53,12+(i*9)%64,1,'#8cbec4');
  fill(0,159,1024,6,'#e7dcca');
  for(const x of [550,723]) {
    fill(x-4,42,8,163,'#e6e7d6');
    for(let i=-6;i<=6;i++){c.beginPath();c.moveTo(x,42);c.lineTo(x+i*14,160);c.strokeStyle='#eae4cf';c.lineWidth=1.5;c.stroke()}
  }
  print('临 江',32,37,37,white);print('LINJIANG',35,72,16,white);c.restore();
  yield;
  c.save();c.translate(1024,0);
  // Pale terrazzo, with shallow joints, shadowed edges and broad reflected light.
  fill(0,0,512,512,'#8196a4');
  for(let i=0;i<4;i++)for(let j=0;j<4;j++){
    const x=i*128,y=j*128,even=(i+j)%2;
    grad(x+1,y+1,126,126,air?(even?'#bdbeb7':'#c4c5bd'):(even?'#adbcc3':'#b4c1c8'),air?'#a4adb0':'#97aeb7');
    fill(x+1,y+1,126,1,'#ffffff9a');fill(x+1,y+1,1,126,'#ffffff5c');
  }
  // Soft pools are baked into the material, not additional light objects.
  for(const x of [86,426])for(const y of [134,390]){
    const b=c.createRadialGradient(x,y,0,x,y,153);
    b.addColorStop(0,air?'#ffefd67b':'#e3f7ff70');b.addColorStop(1,'#fffde900');fill(0,0,512,512,b);
  }
  for(let i=0;i<2300;i++) fill((i*223.37)%512,(i*i*17.31)%512,1.5,1.5,i%3?'#ffffff27':'#24364512');
  for(const x of [56,456]){
    const g=c.createLinearGradient(x-48,0,x+48,0);g.addColorStop(0,'#fffeea00');g.addColorStop(.5,'#fffeea50');g.addColorStop(1,'#fffeea00');fill(x-48,0,96,512,g);
  }
  fill(0,512,512,256,air?'#755c44':'#637786');
  for(let i=0;i<24;i++){
    const x=512*i/24;
    fill(x,512,17,256,air?'#c59c72':'#c7d1d3');fill(x,512,3,256,air?'#ecd3b6':'#ebf1f3');
  }
  for(let j=0;j<24;j++){
    const x=j*512/24;
    fill(x+14.6,512,3,256,'#1c253337');
    if(air)for(let k=0;k<7;k++)fill(x+2+(j*7+k*5)%13,512+((j+k*51)%66),.68,133+(17*k+j)%41,'#60331845');
  }
  for(const x of [64,441]){
    const b=c.createLinearGradient(x-52,0,x+52,0);
    b.addColorStop(0,'#fffdde00');b.addColorStop(.5,'#fff6cea2');b.addColorStop(1,'#fffdde00');
    fill(x-52,512,104,256,b);fill(x-6,512,20,256,'#fffce379');fill(x,512,8,256,'#fffce3');
  }
  for(let j=0;j<=4;j++){fill(0,512+j*63.5,512,1,'#14222d6b');fill(0,513+j*63.5,512,1,'#f2efe580')}
  c.clearRect(0,768,256,240);grad(0,768,256,240,'#71cfe340','#6aabc622');
  fill(0,912,256,11,air?teal:blue);fill(0,924,256,3,'#f2ffffcc');fill(0,768,3,240,'#e6ffffb3');
  print('◀    自动门    ▶',128,917,9,white,'center');
  c.save();c.translate(256,768);c.scale(.53,1);
  const g=c.createRadialGradient(119,120,12,119,120,119);
  g.addColorStop(0,'#415562');g.addColorStop(.45,'#738994');g.addColorStop(1,air?'#afb5b4':'#a9b9c1');
  fill(0,0,240,240,g);c.restore();
  grad(384,768,128,240,'#b7d7e0','#576975');
  grad(384,858,128,150,'#637e90','#a4b4bd');
  for(let j=0;j<7;j++){const t=32+(j*43)%66;fill(384+j*19,1008-t,16,t,'#10314332')}
  c.save();c.translate(384,768);c.beginPath();c.rect(0,0,128,240);c.clip();
  for(const x of [32,84,105]){
    c.beginPath();c.moveTo(x-140,240);c.lineTo(x+6,0);c.lineTo(x+28,0);c.lineTo(x-118,240);
    c.fillStyle='#effeff1c';c.fill();
  }
  fill(0,0,128,3,'#d8edf4');fill(0,6,2,234,'#a1c3cc');fill(124,0,4,240,'#254453');
  fill(0,2,128,9,'#14335149');c.restore();
  c.restore();fill(0,1008,1536,16,'#ffffff');
  const map=new THREE.CanvasTexture(cv);map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=2;map.name='lj-hub-atlas';
  return map;
}
