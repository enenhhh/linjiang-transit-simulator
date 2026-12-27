// 地面出入口实体标牌：沿用站点与出入口数据，每个常驻瓦片合并一张图集。
import * as THREE from 'three';
import { GeoBuilder } from '../city_geo.js';
import { FONT, FONT_NUM, fontReady } from './render_util.js';

export function entranceIdentity(st, e, lines, closed = false) {
  const match = new Map(lines.map(l => [l.id, l.color]));
  const links = [...new Set(st.lines)].sort((a, b) => a - b)
    .map(id => ({ id, color: match.get(id) || '#146079' }));
  const rail = !!e.railName || /^(高铁站|西江|机场航站楼|临江北站|临江西站|临江站|铁路东站)$/.test(st.name);
  const heritage = /^(老城|南门|西门|东门|古城|钟楼|明城墙|博物馆|文庙|历史街区)$/.test(st.name);
  return {
    name: st.name, exit: String(e.label || '').replace(/口$/, ''),
    links, closed: !!closed, tower: !!e.stair,
    variant: rail ? 'hub' : heritage ? 'heritage' : links.length > 1 ? 'interchange' : 'local',
  };
}

const CELL_W = 352, CELL_H = 88;
const bgOf = s => s.variant === 'heritage' ? '#30332f' : '#102b3c';
function badgeInk(hex) {
  // 深色数字用在浅色线路徽标上；线路色本身不变。
  const n = parseInt(hex.replace('#', ''), 16);
  const y = ((n >> 16) & 255) * .2126 + ((n >> 8) & 255) * .7152 + (n & 255) * .0722;
  return y > 150 ? '#112534' : '#ffffff';
}
function draw(g, s, x, y) {
  g.save(); g.translate(x,y);
  if(s.bus) { drawBus(g,s); g.restore(); return; }
  g.fillStyle = bgOf(s); g.fillRect(0,0,CELL_W,CELL_H);
  const strip = (CELL_W - 14) / Math.max(1,s.links.length);
  s.links.forEach((l,i) => { g.fillStyle = l.color; g.fillRect(i * strip,0,strip+.5,6); });
  g.fillStyle = '#e7f5fa'; g.fillRect(0,6,64,82);
  g.fillStyle='#17384d'; g.textAlign='center'; g.textBaseline='middle';
  g.font = `800 34px ${FONT_NUM}`; g.fillText(s.exit,32,37,56);
  g.font = `700 16px ${FONT}`; g.fillText(s.closed ? '停用' : '出入口',32,66,57);
  g.textAlign='left';
  g.fillStyle='#f3f9fb'; g.font = `800 36px ${FONT}`; g.fillText(s.name,77,33,262);
  g.fillStyle='#98b7c6'; g.font = `600 13px ${FONT}`; g.fillText('临江地铁',78,70,101);
  g.textAlign='center';
  const span=Math.min(52, 152/Math.max(1,s.links.length));
  s.links.forEach(({id,color},i) => {
    const u=338-(s.links.length-i)*span;
    g.fillStyle=color; g.fillRect(u,58,span-5,23);
    g.fillStyle=badgeInk(color); g.font=`800 16px ${FONT_NUM}`; g.fillText(String(id),u+(span-5)/2,70,span-10);
  });
  g.restore();
}

function drawBus(g,s) {
  g.fillStyle='#102b3c'; g.fillRect(0,0,CELL_W,CELL_H);
  g.fillStyle='#c7f1fb';
  g.beginPath(); g.roundRect(8,9,69,69,10); g.fill();
  g.save(); g.translate(42.5,43.5); g.rotate(s.arrow);
  g.strokeStyle='#12374b'; g.lineWidth=5; g.lineCap='round'; g.lineJoin='round';
  g.beginPath(); g.moveTo(0,19); g.lineTo(0,-20); g.moveTo(-14,-6); g.lineTo(0,-20); g.lineTo(14,-6); g.stroke(); g.restore();
  g.fillStyle='#f7fcfd'; g.textAlign='left'; g.textBaseline='middle';
  g.font=`800 34px ${FONT}`; g.fillText(s.name+'站',88,29,CELL_W-97);
  g.fillStyle='#b8d7e2'; g.font=`650 23px ${FONT}`;
  const metres=s.dist<20?Math.max(5,Math.round(s.dist/5)*5):Math.round(s.dist/10)*10;
  g.fillText(s.label+' · 步行约 '+metres+' 米',88,65,CELL_W-97);
  const ww=(CELL_W-89)/s.links.length;
  s.links.forEach((l,i)=>{g.fillStyle=l.color;g.fillRect(88+i*ww,84,ww,4);});
}

// 只创建已进入镜头的瓦片图集，离开的老瓦片按预算回收，避免把全城招牌常驻显存。
const active = new Map();
const ATLAS_PIXEL_BUDGET = 4 * 1024 * 1024;
let atlasPixels = 0;

export function entranceSignMesh(signs) {
  if (!signs?.length) return null;
  const cols=2, gutter=2, strideX=CELL_W+2*gutter, strideY=CELL_H+2*gutter;
  const width=cols*strideX, height=Math.ceil(signs.length/cols)*strideY, pixels=width*height;
  const B=new GeoBuilder(signs.length*6);
  const xy=i=>[(i%cols)*strideX+gutter,Math.floor(i/cols)*strideY+gutter];
  signs.forEach((s,i)=>{
    const [x,y]=xy(i), u0=(x+.5)/width, u1=(x+CELL_W-.5)/width;
    const v0=1-(y+CELL_H-.5)/height, v1=1-(y+.5)/height;
    B.panel(s.x,s.y,s.z,s.h,s.w,s.hh,[u0,v0,u1,v1]);
  });
  const m=new THREE.Mesh(B.build(),new THREE.MeshBasicMaterial({toneMapped:false}));
  m.name='metroEntranceSigns'; m.matrixAutoUpdate=false; m.updateMatrix();
  const disposeAtlas=()=>{
    if (!active.has(m)) return;
    active.delete(m); atlasPixels-=pixels;
    m.material.map?.dispose(); m.material.map=null;
  };
  m.material.addEventListener('dispose',disposeAtlas);
  m.onBeforeRender=()=>{
    if (m.material.map) { active.delete(m); active.set(m,disposeAtlas); return; }
    while (active.size && atlasPixels+pixels>ATLAS_PIXEL_BUDGET) active.values().next().value();
    const c=document.createElement('canvas'); c.width=width; c.height=height;
    const g=c.getContext('2d'), t=new THREE.CanvasTexture(c);
    t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4;
    const redraw=()=>{
      if (m.material.map!==t) return;
      signs.forEach((s,i)=>{
        const [x,y]=xy(i);
        // 用延伸的底色封住贴图格间，生成 mip 时不会出现白边。
        g.fillStyle=bgOf(s); g.fillRect(x-gutter,y-gutter,strideX,strideY);
        draw(g,s,x,y);
      });
      t.needsUpdate=true;
    };
    m.material.map=t; m.material.needsUpdate=true;
    atlasPixels+=pixels; active.set(m,disposeAtlas);
    redraw(); fontReady().then(redraw);
  };
  return m;
}
