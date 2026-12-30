// 实车 ATO。排图/初始布车仍以 signal.js 的定员基准车为准；同一张时刻表上
// 的实车持有各自的操纵参数，既不为每列车重排时刻表，也不改变 ATP 和联锁。
import { CBTC, curveV, upcomingTargetIndex } from './signal.js';

const KMH=1/3.6;
const clamp01=x=>Math.max(0,Math.min(1,x));

// 每 10 个相邻车组覆盖三个维度的各 10 档，整个 1000 项映射不重复。
// b 依赖百位与新 a，c 依赖新 a、b；按 c→b→a 可逆。每维再打散档位次序。
// 由运营层分配槽号，不使用全局列车 ID、站数、帧数或共享随机数发生器。
const POWER=[4,9,2,6,10,3,7,1,8,5];
const BRAKE=[9,5,2,7,1,6,4,3,8,10];
const COAST=[6,3,8,1,7,10,2,9,5,4];
export function metroStyle(slot) {
  const k=Math.floor(slot/100)%10, j=Math.floor(slot/10)%10;
  const a=(slot+3*j+7*k)%10, b=(j+3*a+4*k)%10, c=(k+7*a+2*b)%10;
  const power=POWER[a], brake=BRAKE[b], coast=COAST[c];
  return Object.freeze({code:power+'-'+brake+'-'+coast,power,brake,coast});
}

// 每组 5 列生成一次独立排列，既不按快慢顺序发车，也不让所有同款车
// 共用一档。seed 仅在线网创建时确定，运营过程中不占用客流的随机数序列。
export function metroEfficiency(slot, seed) {
  let h = (seed ^ Math.imul(1 + Math.floor(slot / 5), 0x9e3779b9)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h = (h ^ (h >>> 16)) >>> 0;
  // 1…4 与 5 互素，每组的起点和步幅均独立变化。
  return 1 + ((h >>> 2) % 5 + (slot % 5) * (1 + (h & 3))) % 5;
}

export class ServiceATO {
  constructor(style, efficiency=3) {
    this.style=style;
    const x=(style.power-1)/9, y=(style.brake-1)/9, z=(style.coast-1)/9;
    // 3 档完整保留原曲线。等级主要影响空旷区间，追踪/限速的保护
    // 曲线仍按同一司机的基准制动算，不向前车多借几米来换取高效率。
    const k=efficiency-3, acc=.83+.20*x, baseBrake=.625+.145*y;
    this.efficiency=efficiency;
    this.p={
      aAcc:acc+k*(k>0?.44*(1.08-acc):.078),
      aBrake:baseBrake+k*(k>0?.038:.027), guardBrake:baseBrake,
      cruiseMargin:(3.05+1.85*z-k*(k>0?.78:1.55))*KMH,
      coastBand:(4.5+3.5*z-.6*k)*KMH, coastLead:(5.5+7.5*z)*(1-.15*k),
      easeMetres:7+3.5*(1-y)
    };
    this.reset();
  }
  reset() {
    this.coast=false; this.phase='hold'; this.binding='hold'; this.stopping=false; this.vRef=0;
  }
  control(st) {
    const {d,dyn,prof,atp,stopD,maD,maV=0}=st, P=this.p, v=Math.max(0,st.v);
    const grade=st.grade||0, m=dyn.mEff;
    const drag=(dyn.resistance(v,st.env||{tunnel:true})+dyn.mass*9.81*grade)/m;
    const b=P.aBrake, aMax=P.aAcc*(1-.035*clamp01(dyn.loadRatio));
    const station=stopD==null?Infinity:stopD-d;
    const authority=maD==null?Infinity:maD-d;
    const margin=P.cruiseMargin;
    let target=Math.max(4*KMH,atp.vCeil-margin), kind='cruise', feed=0;
    // 提前松牵引：即便此刻回零，电机扭矩也须按冲击率限制下降。
    const positive=Math.max(0,dyn.aCmd);
    const releaseSpeed=v+positive*(.5*positive/dyn.spec.jerk+.15);
    const lead=P.coastLead*Math.max(.42,1-2.4*Math.max(0,drag-.07));
    let earlyCoast=false;

    // ATP 的预警距离按当前速度算。用允许曲线相交点 (v·tWarn) 提前规划，
    // 否则刚出站就会在 35 km/h 渡线前继续牵引，逼到 ATP 常用制动介入。
    const td=CBTC.tDelay+CBTC.tWarn+.35;
    const guardB=Math.min(P.guardBrake,Math.max(.54,CBTC.aGuaranteed+9.81*Math.min(0,grade)-.06));
    for(let i=upcomingTargetIndex(prof.targets,d);i<prof.targets.length;i++) {
      const T=prof.targets[i];
      const D=T.d-d;
      if(D<=0)continue;
      if(D>1700)break;
      const vt=Math.max(0,T.v-margin);
      if(vt<target){
        const vr=curveV(D,vt,guardB,td);
        if(vr<target){target=vr;kind='limit';feed=vr>vt+.001?guardB*v/(vr+guardB*td):0;}
      }
      if(releaseSpeed>vt&&D<(releaseSpeed*releaseSpeed-vt*vt)/(2*guardB)+releaseSpeed*(td+lead*.65))earlyCoast=true;
    }
    if(authority<1700) {
      const vr=Math.max(0,curveV(authority-3,0,guardB,td)-.45);
      if(vr<target) {target=vr;kind='ma';feed=guardB*Math.max(0,v-maV)/(vr+.45+guardB*td);}
      if(authority-3<releaseSpeed*releaseSpeed/(2*guardB)+releaseSpeed*(td+2))earlyCoast=true;
    }
    // 停车标前最后数米逐步缓解常用制动。v² = 2 ∫ b(x) dx，
    // 与目标减速度成对计算，避免仅松最后一脚造成欠标、冲标或反复补牵引。
    if(station<1700) {
      const D=Math.max(0,station-.025), u=Math.min(1,D/P.easeMetres);
      const eff=D-.56*P.easeMetres*(u-.5*u*u);
      const vr=Math.sqrt(2*b*Math.max(0,eff));
      if(vr<target) {target=vr;kind='stop';feed=b*(.44+.56*u);}
      if(eff<releaseSpeed*releaseSpeed/(2*b)+releaseSpeed*lead)earlyCoast=true;
    }
    // 实时许可始终优先，包括临时进路、移动闭塞和限速变化。
    // 仅空旷且无下游动态限速时可更贴近顶棚；ATP 阈值与控制器外的
    // 防护逻辑不变。基准及更低档保持原余量。
    const headroom=atp.vPerm===atp.vCeil ? Math.min(.78,margin) : .78;
    const permit=Math.max(0,atp.vPerm-headroom);
    if(permit<target) {target=permit;kind='atp';feed=b;}
    this.binding=kind; this.vRef=target; this.stopping=kind==='stop'||kind==='ma';
    const cmd={traction:0,brake:0,hold:false};
    // 闭锁时不启用站台的欠标蠕行。给固定授权留出停车余量，直到信号开放，
    // 而不是以数厘米一步的速度逼近 MA，反复牵引或触发 ATP。
    if((station<.1 && v<.05) || (authority<9 && v<.18) || (target<.04 && kind!=='stop')) {
      this.phase='hold';cmd.brake=.6;cmd.hold=true;return cmd;
    }
    const err=target-v;
    // 移动闭塞前车匀速时，以相对速度计算曲线前馈，牵引只抵消滚阻和坡阻。
    // 不能按固定停车点持续减速再补牵引；前车突然停车仍受原 MA 和 ATP 双重约束。
    if(kind==='ma' && maV>.1) {
      const force=Math.min(aMax,.53*err-feed)+drag;
      if(force>.006) cmd.traction=clamp01(force*m/Math.min(dyn.tractionAvail(v),1.08*m));
      if(force<-.006) cmd.brake=clamp01(-force/dyn.spec.aService);
      this.phase=cmd.brake?'brake':cmd.traction?'traction':'coast';
      this.coast=false;return cmd;
    }
    // 速度曲线前馈 + 反馈，扣除本车实际质量下的坡道与运行阻力。
    // 近站收力不能抢在停车窗口之前完全停止，欠标时留下低速对标能力。
    const fine=kind==='stop' && station<15;
    const desiredBrake=feed-(fine?1.32:.85)*err-drag;
    if(desiredBrake>.012 && (err<.95 || kind==='atp')) {
      this.phase=kind==='stop' && station<P.easeMetres?'ease':'brake';
      this.coast=true;
      cmd.brake=clamp01(desiredBrake/dyn.spec.aService);
      return cmd;
    }
    const gap=Math.min(P.coastBand,.13*target);
    if(releaseSpeed>=target-.09) this.coast=true;
    else if(err>gap+.06) this.coast=false;
    // 保留惰行带；接近停车或降速点时不因刚好跌出节能带再点一下牵引。
    if((this.coast || (earlyCoast && v>6)) && v>.12) {
      this.phase='coast';return cmd;
    }
    const aAim=Math.max(.05,Math.min(aMax*(.88+.12*clamp01(v/4.5)),.84*(target-releaseSpeed)+.13));
    const avail=Math.min(dyn.tractionAvail(v),1.08*m);
    cmd.traction=clamp01((aAim+drag)*m/avail);
    this.phase=cmd.traction>0?'traction':'coast';
    return cmd;
  }
}
