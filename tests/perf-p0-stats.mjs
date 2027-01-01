// Pure reduction of raw driver records. Never compare the rounded summary fields.
import assert from 'node:assert/strict';
import { isDeepStrictEqual as same } from 'node:util';
import { reduceIntervals } from '../src/local_frame_sample.js';

export const fixedPlan = { warmFrames:150, normalFrames:270, catchupFrames:120 };
const finite = Number.isFinite;
const round = x => Math.round(x * 1000) / 1000;
const sum = a => a.reduce((s,x) => s+x,0);
const mean = a => sum(a)/a.length;
const eps = 1e-7;
export function stats(values) {
  const a = values.filter(finite).sort((x,y) => x-y);
  const n = a.length;
  if (!n) return null; // Missing probes / unobserved trailing intervals are NOT zero.
  const q = p => round(a[Math.ceil(n*p)-1]);
  return { n,mean:round(mean(a)),p50:q(.5),p95:q(.95),p99:q(.99),max:q(1),
    over50:a.filter(x => x>50).length,over100:a.filter(x => x>100).length,over200:a.filter(x => x>200).length };
}

// short.mjs wrote outside and interval BEFORE calling frame(). The wall interval
// belonging to frame i (including any timers after it) therefore ends on row i+1.
// Do not cross a phase boundary when computing per-phase interval statistics.
export function align(rows) {
  return rows.slice(0,-1).map((r,i) => {
    const next = rows[i+1];
    // Older records timed only the whole off-frame pump. Keep the missing
    // sub-phases unknown; a path is nested in an offer, not additional cost.
    const taxi = finite(next.offOffer) ? {
      offOffer:next.offOffer, offPath:next.offPath, offMaxOffer:next.offMaxOffer,
      offerWithTimers:r.offer+next.offOffer, pathWithTimers:r.path+next.offPath,
      maxOfferWithTimers:Math.max(r.maxOffer,next.offMaxOffer), offers:r.offers+next.offOffers
    } : {};
    return { i:r.i, interval:next.interval, outside:next.outside, offPeak:next.offPeak, settleMs:r.settleMs, ...taxi,
      flowWithTimers:r.flow + next.outside, unaccounted:next.interval-r.js-next.outside,
      presented:finite(next.raf) && finite(r.raf) ? next.raf-r.raf : null };
  });
}

const groups = ['planning','walking','waiting','bus','metro','tram','hireWait','hireRide','completed','abandoned'];
function checkSnapshot(s) {
  assert(s.balanced && groups.every(k => Number.isInteger(s.live[k]) && s.live[k]>=0) &&
    s.live.generated===sum(groups.map(k=>s.live[k])), '客流账本不守恒');
  assert(Number.isInteger(s.n) && finite(s.debt) && s.debt>=0 && finite(s.lag) &&
    s.near.length===5 && s.near.every(Number.isInteger), '场景快照不完整');
}

// The archive has exactly one documented fixed plan, no observed seeds, and no
// individual step timings. Its results are diagnostic, not a matched new run.
export function validate(d) {
  const legacy = d.schema===undefined;
  const cfg = legacy ? {mode:'fixed', ...fixedPlan} : d.config;
  assert(legacy || d.schema==='p0/v1', '不支持的采样格式');
  assert(['fixed','live'].includes(cfg.mode) && d.rows.length>=2, '采样不完整');
  assert(d.errors.length===0 && d.external.length===0, '存在页面异常或外部请求');
  checkSnapshot(d.first); checkSnapshot(d.last);
  if (d.after) checkSnapshot(d.after);
  if (!legacy) {
    checkSnapshot(d.initial);
    assert(d.scene.driverSeed===cfg.seed && Number.isInteger(d.scene.spawnSeed), '司机或刷车种子异常');
    assert(d.scene.density===cfg.density && d.scene.quality===cfg.quality && d.scene.mobileFactor===.8 &&
      d.scene.line==='社区7' && d.scene.passengerRate===1 && d.scene.timeScale===4 && d.scene.fpsLimit===0, '实读设置与基准不符');
    assert(d.build.sha256 && d.host.browser && d.scene.mirror && d.scene.size, '缺少构建或环境信息');
  }
  const fixed = cfg.mode==='fixed';
  if (fixed) {
    assert(d.first.n===6*cfg.warmFrames && d.rows.length===cfg.normalFrames+cfg.catchupFrames &&
      cfg.catchupFrames%10===0 && d.first.debt<eps, '预热或固定段长度不符');
  }
  // Check both sides of the measurement boundary. Timers may move the ledger
  // between frames, but they must not change physics ticks or outstanding time.
  function checkRows(rows, start, end, opening) {
    let tick=start.n, debt=start.debt;
    for (const [i,r] of rows.entries()) {
      const where=(opening?'预热':'测量')+' #'+(i+1);
      const dt = !fixed ? r.raw : opening ? .1 : i<cfg.normalFrames ? 1/30 :
        (i-cfg.normalFrames)%10===0 ? .55 : .05;
      assert(r.i===i+1 && [r.js,r.traffic,r.flow,r.outside,r.pending,r.lag,r.debt,dt].every(x=>finite(x) && x>=-eps) &&
        (i===0 ? r.interval===null : finite(r.interval) && r.interval>0), `无效帧 ${where}`);
      assert(Number.isInteger(r.steps) && r.steps===Math.min(6,Math.floor((debt+dt+1e-10)*60)), `补步不符 ${where}`);
      debt=Math.max(0,debt+dt-r.steps/60); tick+=r.steps;
      assert(Math.abs(debt-r.debt)<eps, `物理欠时不守恒 ${where}`);
      if (legacy) continue;
      assert(r.tick===tick && finite(r.raw) && Math.abs(r.raw-dt)<eps && r.stepTraffic.length===r.steps &&
        r.stepTraffic.every(x=>finite(x) && x>=0) && Math.abs(sum(r.stepTraffic)-r.traffic)<eps, `单步计时不完整 ${where}`);
      assert([r.offer,r.path,r.maxOffer,r.offOffer,r.offPath,r.offMaxOffer,r.offPeak].every(x=>finite(x) && x>=0) &&
        [r.pending,r.waiting,r.offN,r.offOffers,r.offers,r.paths].every(x=>Number.isInteger(x) && x>=0) &&
        r.offPeak<=r.outside+eps && r.offMaxOffer<=r.offOffer+eps && r.maxOffer<=r.offer+eps, `客流计时不完整 ${where}`);
      if (fixed && cfg.settled && (opening || i+1<rows.length)) {
        assert(finite(r.settleMs) && r.settleMs>=0 && r.postPending===0 && Math.abs(r.postLag)<eps,
          `客流结算边界不完整 ${where}`);
      }
      if (fixed) assert(r.draws===0 && r.raf===null, '固定回放不能混入绘制');
      else assert(finite(r.raf) && (!i || r.raf>rows[i-1].raf) && r.draws>0 && finite(r.main), `非真实出画 ${where}`);
    }
    assert(tick===end.n && Math.abs(debt-end.debt)<eps && (!fixed || debt<eps), '末尾步数或欠时不符');
  }
  if (!legacy) {
    assert(d.initial.n===0 && d.initial.debt<eps && Array.isArray(d.warmRows) &&
      (!fixed || d.warmRows.length===cfg.warmFrames), '预热样本不完整');
    checkRows(d.warmRows,d.initial,d.first,true);
  }
  checkRows(d.rows,d.first,d.last,false);
  if (!fixed) assert(d.rows.at(-1).raf-d.rows[0].raf>=cfg.seconds*1000, '实时样本提前结束');
  return cfg;
}

function longestRun(rows,predicate) {
  let longest=0,run=0;
  for (const r of rows) { run=predicate(r)?run+1:0; longest=Math.max(longest,run); }
  return longest;
}

// Debt below one tick is interpolation residue. Measure recovery only in live
// time; do not count an unfinished streak as a fast (or successful) recovery.
function recovery(rows) {
  let start=null;
  const durations=[];
  for (const r of rows) {
    if (r.debt+1e-10>=1/60) start??=r.raf;
    else if (start!==null) { durations.push(r.raf-start); start=null; }
  }
  return {cleared:durations.length,ms:stats(durations),
    unfinishedMs:start===null?null:round(rows.at(-1).raf-start)};
}

function summarize(rows,live) {
  const spans = align(rows);
  const steps = sum(rows.map(r=>r.steps));
  const metrics = {};
  for (const k of ['js','traffic','flow','receipts','offer','path','maxOffer','rail','tram','models','boards',
    'logic','tramView','stream','render','main','mirror','busFull','busShell','hash','lanes','turns','dispatch','buses','yieldPath']) {
    if (rows.some(r=>finite(r[k]))) metrics[k] = stats(rows.map(r=>r[k] ?? 0));
  }
  const end = rows.at(-1);
  const worst = [...rows].sort((a,b)=>b.js-a.js).slice(0,5).map(r=>{
    const next=spans[r.i-rows[0].i];
    return { i:r.i,tick:r.tick,steps:r.steps,js:round(r.js),traffic:round(r.traffic),flow:round(r.flow),
      tram:round(r.tram),rail:round(r.rail),models:round(r.models),debt:round(r.debt),lag:round(r.lag),
      nextInterval:next?round(next.interval):null,outsideAfter:next?round(next.outside):null };
  });
  return { ...metrics, steps, trafficMsPerTick:steps?round(sum(rows.map(r=>r.traffic))/steps):null,
    individualTraffic:stats(rows.flatMap(r=>r.stepTraffic??[])),
    stepCounts:Array.from({length:7},(_,n)=>rows.filter(r=>r.steps===n).length),
    longestSix:longestRun(rows,r=>r.steps===6),longestOver100:longestRun(rows,r=>r.js>100),
    over200WithFlowAtMost1:rows.filter(r=>r.js>200 && r.flow<=1).length,
    peakDebtSec:round(Math.max(...rows.map(r=>r.debt))),endDebtSec:round(end.debt),
    peakLagServiceSec:round(Math.max(...rows.map(r=>r.lag))),endLagServiceSec:round(end.lag),
    peakPending:Math.max(...rows.map(r=>r.pending)),endPending:end.pending,
    offersInSpans:spans.length && spans.every(x=>finite(x.offers)) ? sum(spans.map(x=>x.offers)) : null,
    ...Object.fromEntries(['interval','outside','offPeak','settleMs','flowWithTimers','unaccounted',
      'offOffer','offPath','offMaxOffer','offerWithTimers','pathWithTimers','maxOfferWithTimers'
    ].map(k=>[k,stats(spans.map(x=>x[k]))])),
    // Count delivered game callbacks, not GPU time or display scan-out.
    debtRecovery:live ? recovery(rows) : null,
    presentation:live ? reduceIntervals(spans.map(x=>x.presented)) : null, worst };
}

export function analyze(d) {
  const cfg=validate(d), live=cfg.mode==='live';
  let tick=d.first.n;
  const rows=d.rows.map(r=>({...r,tick:tick+=r.steps}));
  const issues=[];
  if (!d.schema) issues.push('历史样本没有实读种子和环境，不能作为新配对验收');
  if (cfg.smoke) issues.push('仅冒烟验证');
  if (cfg.detail) issues.push('细分探针开启，仅定位，不能作速度验收');
  if (d.schema && !live) {
    const h=d.warm;
    if (!cfg.settled) issues.push('未锁定开局和异步回包，仅诊断');
    else {
      // Even two equally truncated histories are not the controlled fixture.
      if (!h || h.extended!==false || h.seconds!==240 || h.replayedDemandSeconds!==h.seconds ||
          h.deferredSeconds!==0 || h.target-h.start!==h.seconds || h.target!==d.initial.target ||
          !(h.groups>0) || d.cutoffsHeld>1) issues.push('未完整回放 240 运营秒的短历史客流');
      if (d.initial.pending || d.initial.waiting || d.initial.live.planning || d.initial.lag>eps)
        issues.push('进入场景时客流仍未结清');
    }
  }
  if ([d.first,d.last].some(s=>s.workerErrors || s.fallback || (d.schema && !s.worker))) issues.push('存在 Worker 缺失、错误或回退');
  if (d.schema && !live && [d.first,d.last].some(s=>!Array.isArray(s.trafficTrace) || s.trafficTrace.length!==5 ||
    s.trafficTrace.some((list,i)=>list.length!==(i===4?s.tramCount:s.near[[1,2,0,3][i]])))) issues.push('车辆明细与负载不符');
  if (!live && [d.first,d.last].some(s=>s.pending || s.waiting || s.lag>eps || s.live.planning)) issues.push('预热或结束时客流未追平');
  if (live && rows.length<101) issues.push('出画间隔不足 100 个，尾部仅作参考');
  if (cfg.drive && Math.hypot(d.last.x-d.first.x,d.last.z-d.first.z)<1) issues.push('行驶场景未实际移动');
  const phases={all:summarize(rows,live)};
  if (!live) {
    phases.normal=summarize(rows.slice(0,cfg.normalFrames),false);
    phases.catchup=summarize(rows.slice(cfg.normalFrames),false);
  }
  if (d.warmRows?.length) phases.opening=summarize(d.warmRows,live && d.warmRows.length>1);
  return {mode:cfg.mode,issues,phases};
}

// Compare like schedules, not the Nth natural callback across two devices.
// Signed changes are B minus A regardless of run order. No pooled percentiles.
export function compare(a,b,sa=analyze(a),sb=analyze(b)) {
  const issues=[...new Set([...sa.issues,...sb.issues])];
  if (sa.mode!==sb.mode || !same(a.config,b.config)) issues.push('采样模式或参数不同');
  if (!same(a.host,b.host) || !same(a.scene,b.scene)) issues.push('浏览器、设备、实读种子或场景设置不同');
  if (a.build && a.build.sha256===b.build?.sha256) issues.push('相同构建，仅用于估算噪声');
  for (const k of ['target','seconds','replayedDemandSeconds','deferredSeconds','extended','groups']) {
    if (a.warm?.[k]!==b.warm?.[k]) issues.push(`历史客流不同：${k}`);
  }
  const fixed=sa.mode==='fixed' && sb.mode==='fixed';
  if (fixed) {
    for (const k of a.config?.settled && b.config?.settled ? ['initial','first','last'] : ['first','last']) {
      for (const name of ['n','near','live','now','target','events','tramCount','worker','x','z','speed','trafficTrace']) {
        if (!same(a[k][name],b[k][name])) issues.push(`负载或状态不同：${k}.${name}`);
      }
    }
  } else {
    // Different tick counts and end populations are outcomes, not exclusions.
    if (!same(a.initial?.near,b.initial?.near) || a.initial?.live.generated!==b.initial?.live.generated) issues.push('实时起点负载不同');
  }
  const result={matched:!issues.length,issues};
  if (issues.length) return result;
  const delta=(x,y)=>round(y-x);
  if (fixed) {
    for (const phase of ['normal','catchup']) {
      const x=sa.phases[phase], y=sb.phases[phase];
      const lo=phase==='normal'?0:a.config.normalFrames;
      const ds=a.rows.slice(lo,lo+x.js.n).map((r,i)=>b.rows[i+lo].js-r.js);
      result[phase]={jsMeanMs:delta(x.js.mean,y.js.mean),jsP95Ms:delta(x.js.p95,y.js.p95),
        jsP99Ms:delta(x.js.p99,y.js.p99),jsOver100:y.js.over100-x.js.over100,jsOver200:y.js.over200-x.js.over200,
        trafficMsPerTick:delta(x.trafficMsPerTick,y.trafficMsPerTick),
        flowWithTimersP99Ms:delta(x.flowWithTimers.p99,y.flowWithTimers.p99),
        pairedMedianMs:stats(ds).p50,slowerFrames:ds.filter(d=>d>0).length};
    }
  } else {
    const x=sa.phases.all, y=sb.phases.all;
    result.live={deliveredFps:delta(x.presentation.observedRafHz,y.presentation.observedRafHz),
      low1:delta(x.presentation.low1,y.presentation.low1),p99Ms:delta(x.presentation.p99Ms,y.presentation.p99Ms),
      endDebtSec:delta(x.endDebtSec,y.endDebtSec),peakDebtSec:delta(x.peakDebtSec,y.peakDebtSec)};
  }
  return result;
}
