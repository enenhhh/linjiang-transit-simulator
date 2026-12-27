// 临江 R10。道路上用电池行驶的仿古游览巴士，不是轨道车，也没有无轨电车的集电杆。
// 尺寸以游戏内站台、转弯与驾驶视点为准，不套用实车厂牌或参数。
import * as THREE from 'three';

export const HERITAGE_BUS = {
  key: 'r10', name: '复古铛铛车', desc: '单层纯电观光车 · 弧顶木窗、黄铜吊环，车尾按铃下车',
  displays: { lcd: false, led: true, scrolling: true }, heritage: true,
  length: 10.5, width: 2.5, height: 3.35, wheelbase: 5, frontOverhang: 2.45, doorW: 1.08,
  // 车尾 1.13 m 为右后门中心，双扇门向车内打开，门口保留独立的下车前室。
  doorAt: [4.30, -4.12], rearVestibule: true,
  mass: 11000, maxPassengers: 61, seats: 29, doors: 2,
  maxPower: 226, maxPowerKW: 226, maxDriveForce: 30200, turnRadius: 9.8, steerRate: .535,
  wheelRadius: .46, maxSpeed: 60/3.6, battery: 296, drive: 'evR',
  style: { face: 'heritage', band: 'pillar', roof: 'dome', scheme: 'solid' },
};

export function heritageFinishes({colorMat,mat}) {
  const finish = (color, fill, metalness=.07) => {
    const material = colorMat(color,{roughness: .48, metalness});
    material.userData.heritageFill = fill;
    return material;
  };
  return {
    wood: finish(0x5f3322,.69), panel: finish(0x924e2d,.72), floor: finish(0x774632,.46),
    ceiling: finish(0xc48e58,.5), brass: finish(0xe2ae60,.48,.44), bronze: finish(0x875627,.62,.37),
    leather: finish(0x42271c,.66), seat: finish(0x854028,.58), seatAlt: finish(0x316154,.58),
    enamel: finish(0xffc772,.52), plate: finish(0x51b96d,.4),
    warm: mat('heritageLamp',()=>new THREE.MeshBasicMaterial({color:0xffedb4,toneMapped:false})),
  };
}

// 圆角平面逐层内收成圆弧车顶，四角也随弧线收口，避免直接在平顶上叠一块盒子。
function domeGeometry(hw, hz) {
  const pts = [], facets = [], step=5, ring = 4*(step+1);
  for (const [inset,height] of [[0,0],[.012,.058],[.041,.112],[.095,.162],[.18,.20],[.32,.228],[.57,.25]]) {
    const r = .202 - Math.min(.121,inset*.45);
    for (let k=0; k<4; k++) {
      const x = (k===0 || k===3 ? 1 : -1) * (hw-inset-r);
      const z = (k<2 ? 1 : -1) * (hz-inset-r);
      for (let j=0;j<=step;j++) {
        const a = (k+j/step)*Math.PI/2;
        pts.push(x+r*Math.cos(a), height, z+r*Math.sin(a));
      }
    }
  }
  const n=pts.length/3;
  for (let i=0; i<n-ring; ++i) {
    const j = (i+1)%ring === 0 ? i+1-ring : i+1;
    facets.push(i, i+ring,j, j, i+ring,j+ring);
  }
  pts.push(0,.25,0);
  for(let i=0; i<ring; ++i) facets.push(n,n-ring+(i+1)%ring,n-ring+i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array((n+1)*2),2));
  g.setIndex(facets); g.computeVertexNormals();
  return g;
}

// 单张通用烫金铭牌；不烘入线路名，从车池借给另一条游线时不可能串线。
function makerPlate() {
  const c=document.createElement('canvas');c.width=768;c.height=144;
  const x=c.getContext('2d');
  x.fillStyle='#432618';x.fillRect(0,0,768,144);
  for(const p of [5,12]) {
    x.strokeStyle='#eac489';x.lineWidth=p===5?3:1;
    x.strokeRect(p,p,768-2*p,144-2*p);
  }
  x.fillStyle='#ffe3a3';x.textAlign='center';x.textBaseline='middle';
  x.font='bold 69px "Songti SC","Noto Serif CJK SC","SimSun",serif';
  x.fillText('临 江 铛 铛 车',384,57,456);
  x.font='bold 24px Georgia,serif';x.fillText('L I N J I A N G    •    H E R I T A G E',384,111,465);
  for(const cx of [78,690]) {
    x.strokeStyle='#f3ce8b';x.lineWidth=3;
    for(let j=0;j<6;j++) {
      const a=Math.PI/3*j;
      x.beginPath();x.arc(cx+16*Math.cos(a),72+16*Math.sin(a),12,0,2*Math.PI);x.stroke();
    }
    x.beginPath();x.arc(cx,72,39,0,2*Math.PI);x.stroke();
  }
  const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({map, roughness:.57, metalness:.1});
}

export function buildHeritageCoach({ ext,int,R,M,paint,geo,mat,box,cyl,lamps,doorGaps,wheelGaps,seatList,subtract,
  roofY,winY0,winY1,wsTop,wsBot,signY,zF,zR,zs,ze,hw,W,L,cY,railY,drvZ,lim2,mergeStatic }) {
  const roof=new THREE.Mesh(geo('r10dome',()=>domeGeometry(hw+.062,zF+.053)),R.enamel);
  roof.position.y=roofY;roof.castShadow=true;ext.add(roof);
  const hoop=(group,m,x,y,z,r,wire,orientation=0)=>{
    const torus=new THREE.Mesh(geo('r10:'+r+':'+wire,()=>new THREE.TorusGeometry(r,wire,5,16)),m);
    torus.position.set(x,y,z);torus.rotation.x=orientation;group.add(torus);return torus;
  };
  // 拱顶下檐、窗框、气窗、裙板收边，保留真实门洞和轮口。
  const plate=mat('r10Maker',makerPlate);
  for (const s of [-1,1]) {
    const x=s*hw, gaps=s<0?doorGaps:[];
    box(ext,R.brass,.077,.045,L-.06,x,roofY-.034,0);
    box(ext,R.wood,.062,.052,L-.08,x,winY1+.02,0);
    for(const [a,b] of subtract(zs,ze,gaps)) {
      const center=(a+b)/2, n=Math.max(1,Math.round((b-a)/.89));
      box(ext,R.wood,.083,.061,b-a,x-s*.019,winY1-.345,center);
      for(const y of [winY1-.373,winY0+.026]) box(ext,R.brass,.039,.015,b-a,x+s*.011,y,center);
      for(let i=0;i<=n;i++) {
        const z=a+(b-a)*i/n;
        box(ext,R.brass,.012,winY1-winY0,.017,x+s*.02,(winY0+winY1)/2,z);
        box(int,R.wood,.06,winY1-winY0,.082,x-s*.061,(winY0+winY1)/2,z);
      }
      box(int,R.wood,.11,.065,b-a,x-s*.073,winY0,center);
      box(int,R.brass,.035,.03,b-a,x-s*.126,winY0+.041,center);
      for(const y of [.683,1.01]) box(int,R.wood,.03,.034,b-a,x-s*.093,y,center);
      for(const y of [winY0-.053,winY0-.091]) box(ext,R.brass,.02,.013,b-a,x+s*.015,y,center);
    }
    for(const [a,b] of subtract(zs,ze,[...gaps,...wheelGaps])) {
      box(ext,R.brass,.02,.028,b-a,x+s*.011,.375,(a+b)/2);
      box(ext,R.bronze,.017,.021,b-a,x+s*.011,.422,(a+b)/2);
    }
    // 轮室单独封底：车内开灯时不能透出木墙，裙板则按实际轮径切圆拱，轮胎仍能转向。
    for(const [a,b] of wheelGaps) {
      const hz=(b-a)/2, wr=HERITAGE_BUS.wheelRadius;
      box(ext,M.black,.006,.72,b-a,x-s*.049,.68,(a+b)/2);
      const arch=geo('r10Arch',()=>{
        const q=new THREE.Shape(), radius=wr+.062;
        q.moveTo(-hz,.32);q.lineTo(-hz,1.042);q.lineTo(hz,1.042);
        q.lineTo(hz,.32);q.lineTo(radius,.32);q.lineTo(radius,wr);
        q.absarc(0,wr,radius,0,Math.PI,false);q.lineTo(-radius,.32);q.closePath();
        return new THREE.ShapeGeometry(q,9);
      });
      const fender=new THREE.Mesh(arch,paint);fender.rotation.y=s*Math.PI/2;
      fender.position.set(x+s*.007,0,(a+b)/2);ext.add(fender);
    }
    if(s>0) for(let i=0;i<11;i++) box(ext,R.wood,.019,.17,.024,x+s*.012,.668,zR+.605+i*.058);
    const m=new THREE.Mesh(geo('r10maker',()=>new THREE.PlaneGeometry(1.81,.339)),plate);
    m.rotation.y=s*Math.PI/2;m.position.set(s*(hw+.022),.734,s>0 ? .19 : .22);
    m.userData.noLOD=true;ext.add(m);
    // 雕花柱头连到车厢顶部，保持走道上方净空。
    for(let z=zR+1;z<drvZ-.7;z+=1.55) {
      if (gaps.some(([a,b])=>z>a-.12&&z<b+.12)) continue;
      box(int,R.wood,.087,.40,.076,s*(hw-.104),cY-.251,z);
      box(int,R.wood,.056,.418,.065,s*(hw-.24),cY-.222,z).rotation.z=s*.789;
    }
  }
  // 前围：黄铜分段风挡与滚动路牌；大圆灯上方是同铭牌的六瓣花。
  for (const y of [wsBot,wsTop]) box(ext,R.brass,W-.032,.055,.047,0,y,zF+.023);
  for(const x of [-hw+.055, -.424,.424,hw-.055]) box(ext,R.brass,.057,wsTop-wsBot,.057,x,(wsBot+wsTop)/2,zF+.019);
  for(const y of [signY-.155, signY+.155]) box(ext,R.brass,W*.758,.027,.035,0,y,zF+.023);
  for(const s of [-1,1]) {
    box(ext,R.brass,.027,.337,.035,s*W*.379,signY,zF+.023);
    cyl(ext,R.enamel,.04,.018,s*(hw-.153),signY,zF+.021,'z');
  }
  box(ext,R.brass,W-.04,.027,.033,0,.409,zF+.038);
  box(ext,R.brass,W-.04,.025,.033,0,1.045,zF+.015);
  cyl(ext,R.wood,.169,.109,0,.779,zF+.056,'z');
  cyl(ext,R.brass,.145,.069,0,.779,zF+.107,'z');
  lamps.head.push(cyl(ext,M.headOff,.113,.048,0,.779,zF+.141,'z'));
  cyl(ext,paint,.125,.03,0,1.052,zF+.044,'z');
  for(let j=0;j<6;j++) {
    const a=Math.PI*j/3;
    hoop(ext,R.brass,.055*Math.cos(a),1.052+.055*Math.sin(a),zF+.064,.039,.009);
  }
  cyl(ext,R.brass,.021,.022,0,1.052,zF+.069,'z');
  // 后围保留牌照、刹车提示和转向灯，门面色与侧窗一致。
  for (const y of [.45,1.49,roofY-.13]) box(ext,R.brass,W-.05,.027,.024,0,y,zR-.024);
  for (let k=0;k<7;k++) box(ext,R.wood,1.18,.024,.025,0,.837+k*.062,zR-.013);
  // 吊环为深色皮带加铜包边。内灯使用同一个批次，无额外动态光源。
  for (const x of [-.5,.5]) {
    for(let z=zR+1.5;z<drvZ-.9;z+=.42) box(int,R.brass,.036,.04,.022,x,railY-.045,z);
    for(let z=zR+1.2;z<drvZ-.6;z+=1.55) cyl(int,R.brass,.015,cY-railY,x,(railY+cY)/2,z);
  }
  // 椅背木框、靠背横条和扶手均静态合批，座位坐标继续交给游戏的乘客系统。
  for (const {x,y,z} of seatList) {
    box(int,R.panel,.443,.066,.105,x,y+1.05,z-.238);
    box(int,R.brass,.365,.018,.021,x,y+1.042,z-.296);
    for(const side of [-1,1]) box(int,R.wood,.025,.548,.08,x+side*.207,y+.786,z-.212).rotation.x=-.12;
    for(let k=0;k<4;k++) box(int,R.panel,.38,.052,.023,x,y+.583+.107*k,z-.228-k*.013);
  }
  for (const s of [1,-1]) {
    for(const x of [.255,.687,.984]) box(int,R.wood,.035,.03,L-.24,x*s,cY-.079,0);
    box(int,R.brass,.011,.034,L-.24,s*.688,cY-.082,0);
  }
  const shades = new THREE.Group();
  for (let z=zR+.75;z<zF-.25;z+=1.51) {
    box(int,R.wood,W-.16,.049,.06,0,cY-.102,z);
    cyl(int,R.bronze,.081,.105,0,cY-.164,z);
    cyl(int,R.wood,.194,.041,0,cY-.221,z);
    cyl(shades,M.ceilOff,.165,.12,0,cY-.304,z);
    hoop(int,R.brass,0,cY-.36,z,.17,.017,Math.PI/2);
    for(const x of [-.166,.166]) box(int,R.bronze,.014,.13,.024,x,cY-.295,z);
  }
  // 吊灯同步亮灭；七个灯罩只留一个网格，换灯光状态只改一个材质。
  const pendantCount=shades.children.length;
  mergeStatic(shades, new Set());
  const batch=shades.children[0];
  batch.userData.warmOn=R.warm;batch.userData.pendantCount=pendantCount;
  int.add(batch);lamps.interior.push(batch);
  // 原先的LED在中间吊灯中穿过，移到司机隔屏上沿，司机和乘客都不被遮挡。
  lim2.scale.set(1.12,.149,1);
  lim2.position.set(0,cY-.446,drvZ-.753);
  box(int,R.wood,1.21,.244,.077,0,cY-.446,drvZ-.707);
  for(const x of [-.467,.467]) cyl(int,R.brass,.019,.39,x,cY-.231,drvZ-.7);
}
