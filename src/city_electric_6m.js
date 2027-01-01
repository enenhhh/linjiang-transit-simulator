// 6米纯电社区公交。车身坐标 +z 向前，-x 为乘客门侧，尺寸单位为米。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// 19 人含司机，乘客上限 18。整备质量取可选值之一，动力和转向是游戏标定。
const wheelbase = 4.36, rearRadius = 4.95;
export const CITY_ELECTRIC_6M = {
  key: 'city_electric_6m', name: '6米纯电社区公交',
  desc: '短前后悬、低入口，右侧双扇中门上下客，后排设抬高平台',
  length: 5.98, width: 2.08, height: 2.89, wheelbase, frontOverhang: .85, rearOverhang: .77,
  mass: 4150, ratedOccupants:19, exactEnvelope:true, speedGovernor:true, maxPassengers: 18, seats: 12, doors: 1, doorAt: [.68], doorW: 1.40,
  doorModes: ['swing-in'], platformZ: -1.91, frontTrack: 1.735, rearTrack: 1.71,
  maxPower: 100, maxPowerKW: 100, maxDriveForce: 13900, battery: 86, drive: 'evM', soundProfile: 'compact_ev_6m',
  turnRadius: Math.hypot(rearRadius, wheelbase), maxSteer: Math.atan(wheelbase / rearRadius),
  steerRate: .78, steeringSpeedScale: 106, maxBrakeDecel: 6.1, reverseMaxSpeed: 3.5,
  wheelRadius: .3835, wheelWidth: .215, maxSpeed: 69 / 3.6,
  style: { face: 'community', band: 'black', scheme: 'solid' },
};

export function compactSeats() {
  const seats = [];
  for (const z of [.63, -.09, -.81, -1.53]) seats.push({x:.707, y:.36, z});
  for (const z of [-.48, -1.08, -1.68]) seats.push({x:-.707, y:.36, z});
  for (const x of [-.69, -.23, .23, .69]) seats.push({x, y:.78, z:-2.47});
  seats.push({x:-.69, y:.78, z:1.94});
  return seats;
}

// Three r170 clone() constructs the default rounded surface, including a
// temporary non-indexed geometry, then copy() overwrites every attribute.
// Start with the zero-rounding constructor but retain both geometry IDs and
// UUID draws in order. The returned copy still owns all of its vertex data.
export function copyBusPart(src) {
  if (src.constructor !== RoundedBoxGeometry) return src.clone();
  const copy = new RoundedBoxGeometry(1, 1, 1, 0);
  new THREE.BufferGeometry(); // replaces the temporary in toNonIndexed()
  return copy.copy(src);
}

export function compactBody({ext, int, M, box, cyl, geo, colorMat, paint, lamps, axles, wrapSides, T}) {
  const cream = paint, black = colorMat(0x111923,{roughness:.28,metalness:.18}),
    silver = colorMat(0xbac5ce), dark = M.dark, sides = [-1,1];
  // 静态曲面直接参与车辆材质合批。每个型号复用原始几何。
  const round = (parent,m,w,h,d,x,y,z,r) => {
    const key = ['c6',w,h,d,r].join('/');
    const mesh = new THREE.Mesh(geo(key,()=>new RoundedBoxGeometry(w,h,d,1,r)),m);
    mesh.position.set(x,y,z); parent.add(mesh);
    return mesh;
  };
  const panel = (name, m, coords, x, z, yaw=0) => {
    const g=geo('c6/'+name,()=>new THREE.ShapeGeometry(new THREE.Shape(
      coords.map(([u,v])=>new THREE.Vector2(u,v)))));
    const o=new THREE.Mesh(g,m);
    o.position.set(x,0,z); o.rotation.y=yaw; ext.add(o);
    return o;
  };
  // 小面积装饰用双三角面片批量合并，不为每个孔生成实心盒体。
  const tile=(target,m,w,h,x,y,z,yaw,angle)=>{
    const o=new THREE.Mesh(geo('c6Tile',()=>new THREE.PlaneGeometry()),m);
    o.position.set(x,y,z);o.scale.set(w,h,1);o.rotation.set(0,yaw,angle,'YXZ');
    target.add(o);
  };
  const beam = (parent,m,a,b,t) => {
    const v=new THREE.Vector3(...a), w=new THREE.Vector3(...b);
    const o=box(parent,m,t,t,v.distanceTo(w),0,0,0);
    o.position.lerpVectors(v,w,.5); o.lookAt(w);
    return o;
  };
  const sideBox=(s,m,a,b,l,h,x=1.009,w=.06)=>box(ext,m,w,h-l,b-a,s*x,(l+h)/2,(a+b)/2);
  const trim=colorMat(0xc5ad81), ivory=M.white;
  const glass=colorMat(0x42637c,{transparent:true,opacity:.35,metalness:.16,roughness:.12,
    side:THREE.DoubleSide,depthWrite:false});
  // 中央底架、避让车轮的低地板和前后轮包。
  box(ext,dark,1.13,.17,5.62,0,.255,0);
  box(int,M.floor,1.93,.055,3.53,0,.333,-.125);
  box(int,M.floor,1.07,.435,1.024,0,.5625,-2.42);
  box(int,M.floor,1.935,.078,1.024,0,.802,-2.42);
  box(int,M.floor,.94,.2,.184,0,.45,-1.818);
  box(int,M.floorStrip,.872,.01,.038,0,.551,-1.755);
  box(int,M.floorStrip,1.85,.018,.047,0,.846,-1.94);
  box(int,M.floor,1.09,.41,1.23,0,.564,2.25);
  box(int,M.floor,1.924,.079,1.23,0,.801,2.25);
  for (const s of sides) for(const z of axles) {
    box(int,dark,.10,.55,1.04,s*.493,.50,z);
    // 轮罩内衬与轮胎留出转向间隙，遮住可透视到对侧的缝隙。
    const lining=new THREE.Mesh(geo('c6Liner',()=>new THREE.CylinderGeometry(.454,.454,.512,16,1,true,0,Math.PI)
      .rotateZ(Math.PI/2)),colorMat(0x121821,{side:THREE.DoubleSide}));
    lining.position.set(.762*s,.385,z);ext.add(lining);
    for(const dir of [-1,1]) box(ext,dark,.475,.148,.018,s*.763,.314,z+dir*.464);
    box(int,M.floor,.54,.04,1.02,s*.715,.825,z);
  }
  const [front,rear]=axles;
  // 圆弧轮拱，下缘与前后围在角部相接。侧板按门洞断开。
  const arch=z=>Array.from({length:15},(_,i)=>{
    const a=Math.PI*(1-i/14);
    return [z+.456*Math.cos(a),.385+.456*Math.sin(a)];
  });
  const [door]=T.doorAt, a=door-T.doorW/2, b=door+T.doorW/2;
  for(const s of sides){
    const wall=(id,pts,m=cream)=>{
      const verts=pts.map(([z,y])=>[-s*z,y]);
      panel(id+s,m,verts,s*1.039,0,s*Math.PI/2).castShadow=true;
      panel(id+'in'+s,M.wallIn,verts.map(([x,y])=>[-x,y]),s*.99,0,-s*Math.PI/2);
    };
    const frontArch=[[front-.456,.244],...arch(front),[front+.456,.244]];
    const rearArch=[[rear-.456,.244],...arch(rear),[rear+.456,.244]];
    wall('aft',[[-2.84,.244],...rearArch,[a,.244],[a,1.02],[-1.81,1.02],[-2.84,1.44]]);
    wall('fore',[[b,.244],...frontArch,[2.84,.244],[2.84,1.1],[2.6,1.16],
      [1.85,1.16],[1.58,1.02],[b,1.02]]);
    if(s>0) sideBox(s,cream,a,b,.244,1.02);
    const end=s<0?a:b;
    wrapSides.push({side:s,skirt:[[rear+.48,end]],upper:[]});
    sideBox(s,black,rear+.48,end,.44,.489,1.04,.005);
    // 黑色窗带的前后两端分别抬升，驾驶窗与客窗下沿不同高。
    wall('aftWindow',[[-2.84,1.44],[-1.81,1.02],[end,1.02],[end,1.09],[-1.79,1.09],
      [-1.79,1.48],[-2.84,1.48]],black);
    wall('foreWindow',[[b,1.02],[1.58,1.02],[1.85,1.16],[2.6,1.16],[2.84,1.1],[2.84,1.61],[b,1.61]],black);
    sideBox(s,black,-2.84,2.84,2.285,2.56);
    const window=(lo,hi,bottom,split)=>{
      sideBox(s,glass,lo,hi,bottom,2.288,1.013,.012);
      for(const z of [lo,hi])sideBox(s,black,z-.046,z+.046,bottom-.005,2.29);
      if(split)sideBox(s,black,lo,hi,1.454,1.5);
    };
    window(-2.78,-1.84,1.48,false);
    window(-1.76,end-.05,1.09,true);
    window(b+.05,2.78,1.61,false);
    for (const z of s>0?[-1.02,-.23,.56]:[-.91])sideBox(s,black,z-.018,z+.018,1.48,2.287);
    sideBox(s,black,2.09,2.13,1.61,2.287);
    sideBox(s,black,-2.847,-2.78,1.47,2.29);
    sideBox(s,black,2.78,2.847,1.605,2.29);
    sideBox(s,black,-1.84,-1.76,1.06,2.29);
    if(s>0)sideBox(s,black,b-.05,b+.05,1.02,2.29);
    for(const z of [front,rear]){
      const pts=arch(z);
      for(let i=1;i<pts.length;i++)
        beam(ext,silver,[s*1.038,pts[i-1][1],pts[i-1][0]],[s*1.038,pts[i][1],pts[i][0]],.018);
    }
    cyl(ext,silver,.108,.012,s*1.04,1.038,-2.53,'x');
    cyl(ext,cream,.097,.016,s*1.04,1.038,-2.53,'x');
    lamps[s>0?'turnL':'turnR'].push(box(ext,M.ambOff,.016,.055,.109,s*1.044,1.047,front));
    // 圆角立柱，挡风玻璃嵌在两柱间。
    for(const sign of sides) {
      const lo=sign>0?1.1:1.44;
      round(ext,cream,.29,lo-.234,.345,s*.894,(lo+.244)/2,sign*2.808,.09);
      round(ext,black,.169,2.574-lo,.243,s*.954,(2.56+lo)/2,sign*2.854,.077);
    }
    // 伸臂外后视镜。
    beam(ext,black,[s*.96,2.45,2.76],[s*1.21,2.485,2.91],.03);
    beam(ext,black,[s*1.21,2.485,2.91],[s*1.234,2.32,2.907],.028);
    round(ext,black,.175,.356,.126,s*1.235,2.205,2.91,.05);
    round(ext,silver,.132,.299,.022,s*1.235,2.205,2.841,.01);
  }
  // 前围和后围，曲面面罩、深色玻璃带、双灯碗和错列格栅孔。
  round(ext,cream,2.065,.864,.301,0,.672,2.822,.138).castShadow=true;
  round(ext,black,2.012,.293,.194,0,1.223,2.884,.036);
  box(ext,M.glass,1.862,.941,.018,0,1.831,2.942);
  round(ext,black,2.012,.304,.189,0,2.426,2.885,.04);
  round(ext,cream,2.065,1.209,.295,0,.844,-2.823,.135);
  round(ext,black,2.004,.201,.18,0,1.53,-2.881,.026);
  box(ext,glass,1.859,.704,.018,0,1.974,-2.94);
  round(ext,black,2.004,.267,.18,0,2.446,-2.881,.031);
  const details = new THREE.Group(); ext.add(details);
  for(let j=0;j<6;j++)for(let i=-9+j%2;i<=9;i++){
    const x=(i-.5*(j%2))*(.052+.001*j);
    const d=.016+.003*j;
    tile(details,black,d,d,x,.868-j*.052+.21*x*x,2.976,0,.785);
  }
  for(const s of sides){
    const turn=lamps[s>0?'turnL':'turnR'];
    const lampBand=[[.565,.744],[.631,.815],[.694,.853],[.946,.879],[.958,.828],[.924,.68],[.671,.655]];
    for(let j=0;j<lampBand.length;j++){
      const [x,y]=lampBand[j],[u,v]=lampBand[(j+1)%lampBand.length];
      beam(details,silver,[s*x,y,2.981],[s*u,v,2.981],.017);
    }
    panel('light'+s,dark,lampBand.map(([x,y])=>[s*x,y]),0,2.977);
    for(const x of [.683,.845]){
      cyl(ext,silver,.068,.022,s*x,.758,2.978,'z');
      lamps.head.push(cyl(ext,M.headOff,.05,.021,s*x,.758,2.987,'z'));
    }
    turn.push(box(ext,M.ambOff,.154,.027,.01,s*.774,.844,2.982));
    cyl(ext,silver,.08,.025,s*.819,.441,2.977,'z');
    cyl(ext,ivory,.049,.025,s*.819,.441,2.986,'z');
    beam(ext,M.black,[s*.681,1.264,2.992],[s*.228,1.427,2.967],.024);
    beam(ext,M.black,[s*.48,1.43,2.974],[-s*.05,1.43+.05*s,2.974],.021);
    round(ext,black,.133,.481,.067,s*.902,.992,-2.959,.03);
    for(const [row,list,material] of [[0,lamps.tail,M.tailOff],[1,lamps.reverse,M.revOff],[2,turn,M.ambOff],[3,lamps.tail,M.tailOff]])
      list.push(box(ext,material,.097,.063,.017,s*.902,.842+row*.101,-2.989));
    box(ext,M.tailOff,.113,.043,.014,s*.735,.461,-2.976);
    // 侧裙渐隐菱形装饰和细腰线，避开车门和轮拱。
    for(let col=0;col<10;col++)for(let row=0;row<5;row++){
      const d=.042-.0027*col;
      tile(details,ivory,d,d*.61,s*1.042,.549+.09*row,-1.65+.118*col+.04*row,s*Math.PI/2,-s*.51);
    }
    for(let col=0;col<8;col++)for(let row=0;row<3;row++)
      tile(details,trim,.033,.018,s*(.054+col*.079),.921+.061*row+.009*col,-2.976,Math.PI,-.64*s);
    box(ext,trim,.011,1.088,.009,s*.798,.865,-2.975);
  }
  box(ext,trim,1.595,.011,.008,0,1.312,-2.975);
  for(const s of sides)box(ext,colorMat(0x42a58a),.405,.124,.016,0,.411,s*2.978);
  // 浅顶盖、低矮空调舱与进气百叶。
  round(ext,ivory,2.078,.192,5.947,0,2.628,-.003,.094).castShadow=true;
  round(ext,ivory,1.55,.218,3.76,0,2.77,-.134,.104).castShadow=true;
  for(const z of [-1.989,1.609])for(let i=-3;i<=3;i++)
    box(details,dark,.132,.027,.285,i*.145,2.8,z);
  for(const z of [-1.05,.02]) {
    cyl(details,dark,.389,.012,0,2.877,z);
    for(let j=-4;j<=4;j++)box(details,silver,.042,.011,2*Math.sqrt(.38**2-(j*.08)**2),j*.08,2.884,z);
  }
  // 上围向内收，前后窗倾角与窗框一致。仅变换这一车型的独立几何，
  // 不写入共享几何缓存。动态显示屏在车辆主模块单独对位。
  for(const o of ext.children){
    if(!o.isMesh)continue;
    o.updateMatrix();
    const g=o.geometry, v=g.attributes.position, q=new THREE.Vector3();
    const inv=o.matrix.clone().invert();
    let local;
    for(let i=0;i<v.count;i++){
      q.fromBufferAttribute(v,i).applyMatrix4(o.matrix);
      const taper=Math.min(1,Math.max(0,(q.y-1.36)/1.21)) * Math.min(1,Math.max(0,(Math.abs(q.z)-2.56)/.29));
      if(taper<=0)continue;
      if(!local)local=copyBusPart(g);
      q.z-=Math.sign(q.z)*.102*taper;
      q.applyMatrix4(inv);
      local.attributes.position.setXYZ(i,q.x,q.y,q.z);
    }
    if(local){
      local.userData={...g.userData,shared:false};
      local.computeBoundingSphere();
      o.geometry=local;
    }
  }
  return details;
}

export function compactDoor({leaf, lw, M, box, cyl, mergeStatic}) {
  box(leaf,M.glass,.02,1.78,lw-.113,0,1.419,0);
  for(const s of [-1,1])box(leaf,M.black,.05,2.105,.066,0,1.362,s*(lw/2-.033));
  for(const [y,h] of [[.44,.26],[1.52,.042],[2.32,.19]])
    box(leaf,M.black,.05,h,lw-.01,0,y,0);
  cyl(leaf,M.rim,.015,1.02,.061,1.236,.138);
  for(const y of [.733,1.736])box(leaf,M.rim,.066,.026,.026,.037,y,.138);
  mergeStatic(leaf,new Set());
}

export function compactCabin({int, M, box, cyl, colorMat, seatList, lamps, doors}) {
  const steel = colorMat(0xbac5ce), priority = colorMat(0xf27547);
  box(int,M.ceiling,1.942,.061,5.532,0,2.512,0);
  for(let i=-9;i<=9;i++)box(int,M.grey,.009,.009,5.5,i*.038,2.478,0);
  for(const s of [-1,1]){
    box(int,M.wallIn,.286,.129,5.5,s*.815,2.418,0);
    lamps.interior.push(box(int,M.ceilOff,.139,.038,5.3,s*.492,2.461,0));
    cyl(int,steel,.017,3.035,s*.459,2.226,-.732,'z');
    for(const z of [-1.95,.04,.77])cyl(int,steel,.015,.26,s*.459,2.352,z);
  }
  // 靠门的两根柱子在门扇最大运动范围外。右侧柱上装读卡器。
  const dz=doors[0].localZ;
  for(const z of [dz-.895,dz+.895])cyl(int,steel,.019,1.88,-.454,1.294,z);
  cyl(int,steel,.019,1.88,.454,1.294,.932);
  cyl(int,steel,.019,1.88,.454,1.294,-1.24);
  box(int,M.dark,.192,.266,.084,-.483,1.41,dz+.844);
  box(int,colorMat(0x45cbb1),.158,.109,.01,-.483,1.451,dz+.798);
  box(int,M.bell,.055,.112,.072,.454,1.419,.925);
  for(const s of [-1,1]){
    for(const z of [-1.76,1.47])box(int,M.bell,.039,.168,.035,s*.952,2.142,z);
    box(int,M.wallIn,.047,.055,1.936,s*.96,.965,-.952);
  }
  for(const [i,p] of seatList.entries()){
    const rail=i<4?priority:steel;
    for(const s of [-1,1])cyl(int,rail,.014,.243,p.x+s*.178,p.y+1.069,p.z-.239);
    cyl(int,rail,.014,.38,p.x,p.y+1.184,p.z-.239,'x');
  }
}

export function compactConsole({dashboard, box, cyl, M, colorMat, mergeStatic}) {
  const brown=colorMat(0x634844), satin=colorMat(0xddd5c8);
  box(dashboard,satin,1.78,.539,.422,0,1.028,2.66);
  box(dashboard,brown,1.82,.157,.56,0,1.36,2.606);
  box(dashboard,brown,.208,.115,.815,.835,1.264,2.019);
  box(dashboard,satin,.42,.26,.234,-.16,1.295,2.34);
  cyl(dashboard,M.rim,.066,.082,-.155,1.379,2.304);
  cyl(dashboard,M.black,.052,.087,-.155,1.387,2.304);
  const panel=new THREE.Group(); dashboard.add(panel);
  panel.position.set(-.223,1.595,2.457); panel.rotation.set(.23,-.27,0,'YXZ');
  box(panel,M.dark,.49,.266,.047,0,0,0);
  box(panel,colorMat(0x15243c),.46,.235,.005,0,0,-.026);
  for(let i=0;i<4;i++){
    const x=(i-1.5)*.109;
    box(panel,colorMat(i===1?0x40c2bd:0x365581),.093,.097,.005,x,.009,-.03);
    box(panel,M.ceiling,.042,.008,.006,x,.027,-.033);
    box(panel,M.ceiling,.042,.008,.006,x,.002,-.033);
    for(const side of [-1,1])box(panel,M.ceiling,.006,.026,.006,x+side*.018,.014,-.033);
    box(panel,M.grey,.066,.007,.006,x,-.065,-.03);
  }
  mergeStatic(panel,new Set());
}

// 以连续截面成形的薄壳座椅，十二席共用一个实例几何。
export function compactSeatGeo() {
  const points=[],uv=[],index=[];
  const profile=[
    [.195,.394,.186],[.245,.444,.19],[.217,.477,.21],[.09,.476,.218],
    [-.09,.454,.207],[-.147,.508,.206],[-.158,.66,.202],[-.164,.84,.211],
    [-.187,1.012,.208],[-.21,1.055,.177],[-.235,1.061,.157],
    [-.257,1.037,.178],[-.245,.815,.212],[-.216,.494,.211],[-.17,.402,.205],[.04,.385,.208]
  ];
  const ring=profile.length;
  for (const x of [-1,-.83,0,.83,1]) for (const [z,y,w] of profile) {
    const rise=x*x;
    points.push(x*w,y+(y<.6 ? .026*rise:0),z+(y>.51 ? .034*rise:0));uv.push(x*.5+.5,y);
  }
  for(let c=0;c<4;c++)for(let j=0;j<ring;j++){
    const a=c*ring+j,b=c*ring+(j+1)%ring;
    index.push(a,b+ring,b,a,a+ring,b+ring);
  }
  const caps=THREE.ShapeUtils.triangulateShape(profile.map(([z,y])=>new THREE.Vector2(z,y)),[]);
  for(const [a,b,c] of caps)index.push(a,b,c,c+4*ring,b+4*ring,a+4*ring);
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(index);geo.computeVertexNormals();
  return geo;
}

// 仅烘焙一次的远景模型，保留曲线轮廓、门洞、窗带和轮距。
export function compactFar({M,box,cyl,paint,colorMat,T,axles}) {
  const shell=new THREE.Group(),glass=colorMat(0x334756),black=M.black;
  box(shell,paint,2.074,.24,5.94,0,.939,0);
  box(shell,paint,2.03,.61,3.436,0,.548,-.04);
  for(const z of [-2.828,2.782]) box(shell,paint,2.02,.598,z<0?.299:.391,0,.544,z);
  box(shell,black,2.069,1.525,5.899,0,1.799,0);
  box(shell,M.white,2.068,.177,5.879,0,2.635,0);
  box(shell,M.white,1.534,.197,3.734,0,2.781,-.13);
  box(shell,glass,1.823,.952,.036,0,1.806,2.952);
  box(shell,glass,1.74,.694,.036,0,1.974,-2.952);
  box(shell,black,1.09,.19,.022,0,1.528,-2.959);
  box(shell,black,1.12,.19,.022,0,2.42,2.96);
  box(shell,black,1.021,.209,.018,0,.742,2.967);
  box(shell,paint,2.044,.42,.036,0,1.23,-2.953);
  for(const s of [-1,1]){
    for(const z of axles){
      cyl(shell,M.tire,T.wheelRadius,T.wheelWidth,s*.866,T.wheelRadius,z,'x');
      cyl(shell,M.grey,.226,.025,s*.981,T.wheelRadius,z,'x');
    }
    box(shell,glass,.016,.794,1.04,s*1.037,1.875,-2.362);
    box(shell,glass,.016,1.164,1.623,s*1.037,1.69,-.925);
    box(shell,glass,.016,.684,1.262,s*1.037,1.934,2.11);
    if(s>0) box(shell,glass,.016,1.169,1.412,s*1.037,1.69,.687);
    box(shell,black,.149,.349,.101,s*1.207,2.19,2.891);
    box(shell,M.headOff,.294,.13,.016,s*.757,.747,2.973);
    box(shell,M.tailOff,.118,.462,.023,s*.915,.984,-2.972);
  }
  box(shell,black,.031,2.098,1.43,-1.03,1.366,.68);
  for(const z of [.33,1.03])box(shell,glass,.009,1.71,.553,-1.048,1.456,z);
  shell.updateMatrixWorld(true);
  return shell;
}
