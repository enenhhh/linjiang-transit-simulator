// R10 后舱：铜铃和按钮都在车厢坐标内。这里只表现按下与亮灯，停站状态只由 PassengerSystem 维护。
import * as THREE from 'three';

const memo = (w,h,paint) => {
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const g=c.getContext('2d');
  g.textAlign='center';g.textBaseline='middle';
  paint(g,w,h);
  const map=new THREE.CanvasTexture(c);
  map.colorSpace=THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, toneMapped:false });
};

function face(lit) {
  return memo(384,436,(g,w,h)=>{
    g.fillStyle=lit?'#143b32':'#3a1f18';g.fillRect(0,0,w,h);
    for (const a of [7,15]) {
      g.lineWidth=a===7?4:1;g.strokeStyle='#eab566';
      g.strokeRect(a,a,w-2*a,h-2*a);
    }
    g.fillStyle=lit?'#ffe484':'#ffe7aa';
    g.font='bold 76px "Noto Serif CJK SC","SimSun",serif';
    g.fillText('下车铃',192,81);
    g.font='bold 33px "Noto Sans CJK SC",sans-serif';
    g.fillText(lit?'下一站停车':'按一次 · 下站停',192,152);
    g.lineWidth=2;g.strokeStyle='#be8d54';g.beginPath();g.moveTo(59,191);g.lineTo(325,191);g.stroke();
    for (const x of [31,w-31]) for (const y of [31,h-31]) {
      g.fillStyle='#c99a55';g.beginPath();g.arc(x,y,6,0,2*Math.PI);g.fill();
    }
  });
}

function pushCap(lit) {
  return memo(192,192,g=>{
    g.fillStyle=lit?'#ffd964':'#bd2d1e';g.fillRect(0,0,192,192);
    g.strokeStyle=lit?'#633b13':'#fff4d5';
    g.lineWidth=5;g.beginPath();g.arc(96,96,85,0,Math.PI*2);g.stroke();
    g.lineWidth=11;g.lineCap='round';g.lineJoin='round';g.beginPath();
    if(lit) { g.moveTo(49,99);g.lineTo(82,131);g.lineTo(144,62); }
    else {
      g.moveTo(50,120);g.lineTo(63,101);g.lineTo(63,84);
      g.bezierCurveTo(63,38,129,38,129,84);g.lineTo(129,101);g.lineTo(142,120);g.closePath();
      g.moveTo(96,41);g.lineTo(96,48);g.moveTo(86,135);g.quadraticCurveTo(96,147,106,135);
    }
    g.stroke();
  });
}

// 站在过道内能正面看到，末排双人座在另一侧，不妨碍手伸向按钮。
export function buildStopBell({int,R,mat,geo,box,cyl,mergeStatic,hw,zR,rear}) {
  const mount = new THREE.Group();
  mount.name='R10 · 后门下车铃';
  mount.position.set(-.34,1.59,zR+.126);
  int.add(mount);
  const brass=mat('r10BellBrass',()=>new THREE.MeshStandardMaterial({
    color:0xffc774,metalness:.37,roughness:.32,emissive:0x713606,emissiveIntensity:.52
  }));
  const wood=R.wood;
  box(mount,wood,.373,.765,.056,0,.085,0);
  for(const s of [-1,1]) {
    box(mount,brass,.014,.758,.018,s*.174,.085,.034);
    box(mount,brass,.354,.014,.018,0,.085+s*.373,.034);
  }
  const front=mat('r10BellFace',()=>face(false)), recorded=mat('r10BellOn',()=>face(true));
  const board = new THREE.Mesh(geo('r10BellPlate',()=>new THREE.PlaneGeometry(.324,.368)),front);
  board.position.set(0,-.074,.03);
  mount.add(board);
  const buttonY=-.154;
  cyl(mount,brass,.09,.031,0,buttonY,.046,'z');
  cyl(mount,wood,.078,.026,0,buttonY,.056,'z');
  const unlit=mat('r10BellIdle',()=>pushCap(false)), lit=mat('r10BellLit',()=>pushCap(true));
  const push=new THREE.Group();
  push.position.set(0,buttonY,.086);
  mount.add(push);
  const cap = new THREE.Mesh(geo('r10BellCap',()=>new THREE.CircleGeometry(.068,24)),unlit);
  cap.position.z=.013;push.add(cap);
  cyl(push,brass,.069,.037,0,0,-.006,'z');
  // 车尾铜钟与摇摆铃锤。两声关门铃与乘客按的一记长铃使用不同音色。
  const shell = new THREE.Mesh(geo('r10BellShell',()=>new THREE.LatheGeometry(
    [[.001,.082],[.055,.08],[.083,.058],[.092,.006],[.103,-.039],[.127,-.063],[.127,-.076],[.112,-.075],[.081,-.012],[.001,.046]]
      .map(p=>new THREE.Vector2(...p)),20)),brass);
  shell.position.set(0,.286,.151);mount.add(shell);
  box(mount,wood,.13,.055,.17,0,.408,.094);
  cyl(mount,brass,.026,.067,0,.374,.15);
  const clapper=new THREE.Group();clapper.position.copy(shell.position);mount.add(clapper);
  cyl(clapper,brass,.009,.098,0,-.046,0);
  const knob = new THREE.Mesh(geo('r10Clapper',()=>new THREE.SphereGeometry(.032,12,8)),brass);
  knob.position.y=-.103;clapper.add(knob);
  mergeStatic(clapper,new Set());mergeStatic(mount,new Set([board]));
  // 双侧滑动的门叶没有任何贴在门洞里的静态构件。出口牌悬在门楣内侧。
  const exit=new THREE.Mesh(geo('r10Exit',()=>new THREE.PlaneGeometry(.78,.143)),mat('r10Exit',()=>memo(624,114,(g,w,h)=>{
    g.fillStyle='#143b32';g.fillRect(0,0,w,h);g.strokeStyle='#ffdb8a';g.lineWidth=4;g.strokeRect(5,5,w-10,h-10);
    g.font='bold 67px "Noto Sans CJK SC",sans-serif';g.fillStyle='#ffefca';g.fillText('下车门   EXIT  ↓',312,59);
  })));
  exit.position.set(-hw+.102,2.867,rear);exit.rotation.y=Math.PI/2;int.add(exit);
  // 黄铜踏边与低地板齐平，不突出门槛。
  box(int,brass,.038,.006,.975,-hw+.146,.389,rear);
  const ray=new THREE.Raycaster();
  const reach=(x,z)=> Math.hypot(x-mount.position.x,z-mount.position.z-.1) <= 1.3;
  let shown=false, age=0;
  return {
    mount, cap, reach,
    hit(camera,nx,ny) {
      camera.updateMatrixWorld();mount.updateWorldMatrix(true,true);
      ray.setFromCamera({x:nx,y:ny},camera);
      return ray.intersectObject(mount,true).some(i=>i.distance<=1.62);
    },
    update(pressed,dt) {
      if (pressed!==shown) {
        shown=pressed;age=0;
        board.material=pressed?recorded:front;
        cap.material=pressed?lit:unlit;
      }
      if (age>.95) return;
      age+=dt;
      const f=pressed?Math.exp(-4.4*age):0;
      clapper.rotation.z=age>.95?0:.85*Math.sin(age*30)*f;
      push.position.z=pressed ? .061+.012*Math.min(1,age/.18):.086;
    }
  };
}
