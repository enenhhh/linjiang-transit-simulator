// 车贴印刷版：2048×256 版式，新增街头广告按半尺寸栅格化。市区所有同款车共用贴图和材质。
// 司机侧有足够大的连续画布，车门侧分成独立短版：汉字不跨门缝，不直接镜像另一侧。
// 一节车的两侧、车顶边、车尾共用一个网格；此网格放在近景外饰组，不烘进远景。
import * as THREE from 'three';
import { busWrap } from './bus_liveries.js';
import { drawCityWrap } from './bus_wrap_city.js';

const materials = new Map(), shapes = new Map();
const W = 2048, H = 256;
const plates = {
  hero: [0,0,896,160], short: [896,0,448,160],
  art: [1344,0,384,160], tail: [1728,0,320,160],
  ribbon: [0,168,1792,88], front: [1792,168,256,88],
};
const palette = {
  river: ['#fff3cb','#0a504f','#17847a','#68c5ae','#ff6941'],
  star:  ['#251962','#ffdf9a','#6842bd','#b986fb','#ff72ad'],
  soda:  ['#ff701d','#fffbe6','#ff9e17','#ffdc59','#064a42'],
  books: ['#fff0c6','#1a4267','#28588e','#7ccee0','#f66945'],
  tram:  ['#a12828','#ffefbf','#761e22','#eba348','#fcdd83'],
  aero:  ['#16418e','#f2fcff','#1966b0','#49c2e1','#ffbd3d'],
};
const messages = {
  river:['山水临江','LINJIANG  •  临江文旅','江畔慢游'],
  star:['星光天地','STAR PLAZA  /  点亮临江之夜','星光天地'],
  soda:['橙夏汽水','ORANGE SODA  /  一口清爽','橙夏汽水'],
  books:['临江书房','CITY LIBRARY  /  让阅读上车','临江书房'],
  tram:['临江电车','LINJIANG  /  电车记忆','电车记忆'],
  aero:['临江航空','LINJIANG AIR  /  云上见','临江航空'],
};

function drawSheet(id, c) {
  const skin = busWrap(id);
  const [paper, ink, deep, light, pop] = palette[id] || [skin.color];
  const [name, sub, small] = messages[id] || [];
  const cream='#fff9df', night='#122945';
  const rect = (x,y,w,h,col) => { c.fillStyle=col; c.fillRect(x,y,w,h); };
  const dot = (x,y,r,col) => { c.beginPath(); c.arc(x,y,r,0,Math.PI*2); c.fillStyle=col; c.fill(); };
  function path(col, points, stroke=0) {
    c.beginPath(); c.moveTo(points[0],points[1]);
    for(let i=2;i<points.length;i+=2)c.lineTo(points[i],points[i+1]);
    if(stroke){c.strokeStyle=col; c.lineWidth=stroke;c.stroke();}else{c.fillStyle=col;c.fill();}
  }
  function wave(col, y, waveHeight, phase, w) {
    c.beginPath();c.moveTo(-2,y);
    for(let i=-1;i<Math.ceil(w/200)+1;i++) {
      const x=i*200+phase;
      c.bezierCurveTo(x+50,y-waveHeight,x+100,y+waveHeight,x+200,y);
    }
    c.lineTo(w+200,200);c.lineTo(-200,200);c.fillStyle=col;c.fill();
  }
  function title(text, x, y, pixels, color, width, serif=false) {
    c.fillStyle=color; c.textAlign='center'; c.textBaseline='middle';
    c.font='900 '+pixels+'px '+(serif?'"Kaiti SC","STKaiti","KaiTi","Noto Serif CJK SC",serif':'"Noto Sans CJK SC","Microsoft YaHei",sans-serif');
    c.fillText(text,x,y,width);
  }
  const pose = (x,y,k,draw) => { c.save();c.translate(x,y);c.scale(k,k);draw();c.restore(); };
  function star(x,y,k,col) {
    path(col,[x-k,y,x-k*.21,y-k*.19,x,y-k*1.25,x+k*.21,y-k*.19,x+k,y,x+k*.21,y+k*.19,x,y+k*1.25,x-k*.21,y+k*.19]);
  }
  const buildings = (w,y,k,col,lamp) => {
    for(let i=0;i<Math.ceil(w/30/k);i++) {
      const x=i*30*k, h=(20+((i*43+18)%63))*k;
      rect(x,y-h,28*k,h,col);
      if(i%5===2)rect(x+9*k,y-h-13*k,9*k,14*k,col);
      if(i%4===0)rect(x+16*k,y-h-24*k,2*k,25*k,col);
      for(let j=1;j<Math.floor(h/(10*k));j++)
        for(let q=1;q<4;q++)if((j*7+q*13+i)%6<2)rect(x+q*6*k,y-h+j*10*k,3*k,5*k,lamp);
    }
  };
  function bridge() {
    rect(-117,7,246,6,ink);
    for(const x of [-43,51]) {
      rect(x-3,-57,6,102,ink);
      for(let i=1;i<=6;i++)for(const s of [-1,1])path(ink,[x,-54+i*4,x+s*i*7,7],1.6);
    }
  }
  function tower() {
    const dark='#0a4949'; rect(-29,13,58,19,dark);
    for(let i=0;i<3;i++){
      const s=1-i*.155,y=19-i*24;
      rect(-25*s,y-19,50*s,22,dark);
      for(let j=-1;j<=1;j++)rect(j*13*s-2,y-13,5,9,'#ffd888');
      path(dark,[-43*s,y-20,-25*s,y-22,0,y-37,25*s,y-22,43*s,y-20,34*s,y-14,-34*s,y-14]);
      path('#d89344',[-40*s,y-20,-23*s,y-23,0,y-37,23*s,y-23,40*s,y-20],2);
    }
    rect(-1.5,-77,3,19,dark);dot(0,-78,3,dark);
  }
  function orange() {
    dot(0,0,62,'#f35613');dot(0,0,58,'#ffbc23');dot(0,0,52,'#fff3bc');dot(0,0,47,'#ff890e');
    for(let i=0;i<9;i++){
      const a=i*Math.PI*2/9;
      path('#ffe8a9',[0,0,Math.cos(a)*49,Math.sin(a)*49],3);
    }
    dot(0,0,6,'#ffedb2');
    path(pop,[-6,-51,5,-72,41,-79,26,-56,4,-51]);
  }
  function can() {
    c.rotate(.16);rect(-29,-56,58,115,'#214a42');rect(-27,-58,54,112,cream);
    rect(-24,-55,48,106,'#ffb316');rect(-28,-4,56,25,'#ff701d');
    rect(-26,-61,52,5,'#dfe6df');rect(-26,53,52,6,'#e4eae2');rect(-22,-53,3,101,'#fff4b9');
    title('橙',0,-18,32,pop,40);title('汽水',0,8,18,cream,50);pose(5,37,.21,orange);
  }
  function stack() {
    for (const [i,col] of [pop,deep,light,ink].entries()) {
      const x=(i%2?-44:-57), y=44-i*19;
      rect(x,y,104,18,col);rect(x+13,y+3,90,11,cream);
      rect(x+20,y+7,68,2,'#eac898');
    }
  }
  function cat() {
    dot(1,36,30,ink);rect(-29,3,60,36,ink);
    path(ink,[-34,2,-36,-48,-13,-33,10,-33,31,-52,35,5]);
    dot(0,-8,35,ink);
    for(const x of [-15,15]){dot(x,-12,7,cream);dot(x+2,-12,4,night);}
    path(pop,[-5,-5,5,-5,0,1]);rect(-29,11,58,6,pop);
    c.beginPath();c.arc(37,23,25,-.95,2.6);c.strokeStyle=ink;c.lineWidth=11;c.stroke();
    dot(51,2,6,ink);
  }
  function tram() {
    const dark='#692028';
    path(cream,[-56,-33,-2,-60,119,-60],3);path(cream,[-15,-34,38,-60],3);
    rect(-110,-31,220,82,dark);rect(-108,-33,216,65,'#fff0b8');rect(-108,11,216,25,'#d94a30');
    rect(-101,-39,197,8,deep);rect(-103,26,206,4,cream);
    for(let i=0;i<10;i++)rect(-103+i*21,-26,17,29,'#366774');
    rect(-65,-27,21,61,dark);rect(59,-27,21,61,dark);
    for(const x of [-81,81]){dot(x,45,15,night);dot(x,45,7,cream);}
    rect(-111,33,221,5,dark);dot(102,20,4,cream);
  }
  function jet() {
    c.rotate(-.25);
    path('#d8eef4',[-99,-2,-118,-43,-97,-42,-72,-12,-28,-12,-80,-64,-53,-64,26,-12,95,-11,109,-4,119,1,101,7,25,9,-56,61,-78,61,-28,10,-80,10]);
    path(cream,[-96,-6,92,-11,103,-7,40,2,-74,5]);
    path(pop,[-96,-5,-117,-43,-97,-42,-70,-9]);
    for(let i=0;i<13;i++)dot(-50+i*10,-4,2.25,deep);
    path(night,[85,-9,97,-9,107,-5,94,-5]);
  }

  for(const [role,[x,y,w,h]] of Object.entries(plates)) {
    c.save(); c.translate(x,y); c.beginPath();c.rect(0,0,w,h);c.clip();
    const ribbon=role==='ribbon',hero=role==='hero',art=role==='art',tail=role==='tail';
    rect(0,0,w,h,paper);
    if (role==='front') {
      // 车头专留运营单位标识。用同色系江桥徽记，避免同一条广告连印两遍。
      const ground = busWrap(id).color;
      rect(0,0,w,h,ground);
      dot(47,44,31,cream);dot(47,44,27,ground);
      path(cream,[21,50,74,50],3.5);
      for(const a of [36,58]) {
        rect(a-2,27,4,32,cream);
        for(const side of [-1,1])path(cream,[a,30,a+side*11,50],2);
      }
      path(cream,[29,57,46,60,63,57],2);
      title('临江公交',160,36,34,cream,150);
      title('LINJIANG TRANSIT',160,65,13,cream,137);
      c.restore();continue;
    }
    if (skin.service) {
      drawCityWrap(c, skin, role, w, h, {rect, dot, path, wave, title, pose, star});
    } else if(id==='river') {
      const scale=ribbon ? .48 : 1;
      c.save();c.scale(scale,scale);const end=w/scale;
      if(hero||art||ribbon)dot(hero?100:art?293:end-60,46,42,pop);
      for(let i=0;i<end;i+=247) {
        path('#b1debb',[i,148,i,100,i+50,70,i+87,85,i+164,39,i+201,74,i+247,44,i+247,155]);
        path(light,[i,145,i,106,i+58,68,i+157,107,i+205,81,i+247,111,i+247,149]);
      }
      wave(deep,124,55,37,end);wave(ink,148,30,0,end);
      if(hero||art||ribbon) {
        pose(hero?115:91,101,.97,tower);pose(end-104,104,.98,bridge);
        if(ribbon)for(let i=451;i<end-250;i+=550)pose(i,95,.95,tower);
        for(const [xx,yy] of [[174,40],[203,31],[189,55]])path(ink,[xx-9,yy-4,xx,yy+1,xx+10,yy-4],2.6);
      }
      c.restore();
      if(hero) {
        c.fillStyle=paper;c.beginPath();c.ellipse(450,67,282,77,0,0,Math.PI*2);c.fill();
        title(name,438,65,94,ink,415,true);rect(663,38,28,58,pop);title('临',677,53,23,cream,25);title('江',677,80,23,cream,25);
        title(sub,446,121,20,deep,364);
      } else if(!ribbon&&!art){
        rect(17,30,w-34,78,paper);title(tail?'临江文旅':small,w/2,70,tail?56:68,ink,w-58,true);
      }
    } else if(id==='star') {
      const g=c.createLinearGradient(0,0,w,h);g.addColorStop(0,'#232173');g.addColorStop(.55,'#5033a7');g.addColorStop(1,'#992c92');rect(0,0,w,h,g);
      for(let i=0;i<w/17;i++) {
        const xx=(i*119+12)%w,yy=(i*107+11)%h;
        if(i%5===0)star(xx,yy,5,light);else dot(xx,yy,1+i%2,light);
      }
      buildings(w,h,ribbon ? .63 : .51,paper,'#ffbf64');
      for(let i=0;i<3;i++){
        c.beginPath();c.moveTo(-20,h-6-i*5);c.quadraticCurveTo(w*.7,h+20-i*5,w+47,3-i*7);c.lineWidth=[5,3,2][i];c.strokeStyle=[pop,ink,light][i];c.stroke();
      }
      if(art||hero||ribbon) {
        for(const xx of ribbon?[88,541,872,1180,1490,1730]:[93,w-84]) {
          star(xx,h*.44,h*.36,ink);star(xx+58,h*.29,h*.12,cream);star(xx-53,h*.62,h*.11,pop);
        }
      }
      if(hero){title(name,w*.5,62,93,cream,436);title(sub,w*.5,123,21,ink,338);}
      else if(!art&&!ribbon){title(small,w*.5,68,tail?61:74,cream,w-58);star(20,37,10,ink);star(w-24,77,14,ink);}
    } else if(id==='soda') {
      for(let i=0;i<20;i++) {
        const a=i*Math.PI/10;path(deep,[w/2,h, w/2+Math.cos(a)*w,h+Math.sin(a)*w,w/2+Math.cos(a+.16)*w,h+Math.sin(a+.16)*w]);
      }
      wave(light,h*.77,h*.53,6,w);
      for(let i=0;i<w/22;i++) {const xx=(i*57+15)%w, yy=(i*79+11)%h;dot(xx,yy,i%6+2,cream);dot(xx,yy,i%6,deep);}
      if(art||hero||ribbon) {
        if(ribbon)for(let xx=66;xx<w;xx+=245)pose(xx,55,.64,orange);
        else {pose(69,95,1.02,orange);pose(w-124,105,.85,orange);pose(w-67,76,1.14,can);}
      }
      if(!ribbon&&!art) {
        const size=hero?93:tail?60:74,xx=hero?w*.48:w*.5;
        c.save();c.translate(xx,0);c.transform(1,-.035,-.09,1,6,0);
        title(name,4,73,size,pop,w-44);title(name,0,66,size,ink,w-44);
        if(hero){rect(-148,114,296,32,pop);title(sub,0,130,20,cream,280);}
        c.restore();
      }
    } else if(id==='books') {
      rect(0,h-16,w,16,ink);rect(0,h-21,w,5,pop);
      if(ribbon) {
        for(let i=0,x=0;x<w;i++){
          const bw=10+(i*7)%32,bh=30+(i*11)%37;
          rect(x,h-18-bh,bw-2,bh,[pop,ink,light,deep][i%4]);rect(x+2,h-26,bw-6,3,cream);x+=bw;
        }
      }else if(art||hero){
        pose(104,73,1.08,cat);pose(w-102,70,1.1,stack);
        for(const xx of [28,w-34,174])star(xx,25,10,pop);
      }
      if(hero){title(name,w*.5,60,87,ink,432,true);title(sub,w*.5,117,22,deep,375);}
      else if(!art&&!ribbon){title(name,w/2,74,tail?58:77,ink,w-40,true);}
    } else if(id==='tram') {
      rect(0,0,w,h,deep);rect(0,6,w,h-12,paper);rect(0,10,w,5,ink);rect(0,h-15,w,5,ink);
      if(hero||art||ribbon) {
        if(ribbon){
          for(let i=0;i<12;i++) {
            rect(i*180+22,30,96,26,ink);
            path(ink,[i*180+154,20,i*180+175,44,i*180+154,67,i*180+133,44]);
          }
        } else {
          pose(hero?w-129:w*.5,80,hero ? .94 : 1.07,tram);
          if(hero){dot(102,80,57,ink);dot(102,80,50,paper);dot(102,80,46,ink);
            path(paper,[106,39,69,90,101,86,94,121,133,68,102,73]);}
        }
      }
      if(hero){title(name,w*.47,65,82,ink,377,true);title(sub,w*.47,122,19,light,342);}
      else if(!art&&!ribbon)title(small,w/2,79,tail?58:74,ink,w-46,true);
    } else if(id==='aero') {
      const g=c.createLinearGradient(0,0,w*.67,0);g.addColorStop(0,'#163375');g.addColorStop(1,'#0076c6');rect(0,0,w,h,g);
      for(let i=0;i<3;i++)path([deep,light,cream][i],[0,h-25+i*16,w*.55,h-41+i*12,w,0+i*23,w,h,0,h]);
      if(hero||art||ribbon) {
        dot(w-(ribbon?299:110),h*.45,h*.33,pop);
        pose(w-(ribbon?300:128),h*.44,ribbon ? .62 : 1.02,jet);
        if(hero)for(let i=0;i<4;i++)path(cream,[6,46+i*15,112-i*15,46+i*15,91-i*15,57+i*15,6,57+i*15]);
      }
      if(hero){title(name,w*.43,59,87,ink,414);title(sub,w*.43,114,21,cream,346);}
      else if(!art&&!ribbon)title(name,w*.5,64,tail?58:73,ink,w-43);
    }
    c.restore();
  }
}

function sharedMaterial(id) {
  if (materials.has(id)) return materials.get(id);
  // 每个新图集只有 0.5 MiB 的像素；不预建，第一次显示近处车辆时才需要画。
  const scale = busWrap(id).service ? .5 : 1;
  const canvas=document.createElement('canvas'); canvas.width=W*scale;canvas.height=H*scale;
  const c = canvas.getContext('2d');
  c.scale(scale,scale); drawSheet(id,c);
  const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=4;tex.userData.shared=true;
  const mat=new THREE.MeshStandardMaterial({map:tex,roughness:.54,metalness:.04,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  mat.userData.shared=true;mat.userData.wrapId=id;materials.set(id,mat);
  return mat;
}

// Vent, wheel and door apertures come directly from the vehicle, not a stretched generic silhouette.
// Positive uv.x follows screen-right when looking at each side from outside.
function sharedShape({key, compact, hw, roofY, decks2, part, zR, zF, rAx, fAx, sides}) {
  if (shapes.has(key)) return shapes.get(key);
  const positions=[],normals=[],uv=[],indices=[];
  function quad(side, a, b, low, high, panel, from=0,to=1) {
    if (b-a<.035 || high-low<.025) return;
    const [x,y,w,h]=plates[panel],k=positions.length/3;
    for (const [i,j] of [[0,0],[1,0],[1,1],[0,1]]) {
      const u=(i?to:from), yy=j?high:low;
      if (side) {
        const z=(side===1 ? !i:i)?b:a;
        positions.push(side*(hw+.014),yy,z);normals.push(side,0,0);
      } else {
        positions.push(i?a:b,yy,zR-.006);normals.push(0,0,-1);
      }
      uv.push((x+3+u*(w-6))/W,1-(y+3+(1-j)*(h-6))/H);
    }
    indices.push(k,k+1,k+2,k,k+2,k+3);
  }
  for (const {side,skirt,upper} of sides) {
    for(const [a,b] of skirt) {
      const mid=(a+b)/2, width=b-a;
      if(width<.46) continue; // narrow slivers between door and wheel retain base paint
      let panel='art';
      if(mid>rAx && mid<fAx) panel = width>3.12?'hero':width>1.24?'short':'art';
      // Use a short edition on the bus-stop side of the rear quarter, to avoid printing a word across a door.
      if(mid<rAx && side<0 && width>=1.54)panel='short';
      if(side<0 && mid>rAx && mid<(fAx+rAx)/2)panel='art';
      if(part==='rear' && mid>rAx && side<0)panel='art';
      if(mid>fAx && width>1.38)panel='front';
      quad(side,a+.012,b-.012,compact ? .51:.33,compact ? .99:1.088,panel);
    }
    for (const [a,b] of upper) {
      const start=side>0?(zF-b):(a-zR),end=start+b-a;
      const length=zF-zR;
      // The top frieze is an uninterrupted drawing clipped by door frames, not repeated text.
      quad(side,a+.008,b-.008,decks2?2.224:roofY-.209,decks2?2.787:roofY-.035,
        'ribbon',start/length,end/length);
    }
  }
  if(part!=='front')quad(0,-hw+.227,hw-.227,compact ? .594:.756,compact?1.28:1.785,'tail');
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geom.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  geom.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geom.setIndex(indices);geom.computeBoundingSphere();geom.userData.shared=true;
  shapes.set(key,geom);return geom;
}

export function wrapLayer(exterior,layout) {
  let mesh=null;
  return wrapId=>{
    const id=busWrap(wrapId).id;
    if(id==='plain') {
      if(mesh) mesh.visible=false;
      return;
    }
    if(!mesh) {
      mesh=new THREE.Mesh(sharedShape(layout),sharedMaterial(id));mesh.name='busWrap';
      mesh.userData.noLOD=true;exterior.add(mesh);
    } else { mesh.material=sharedMaterial(id);mesh.visible=true; }
  };
}
