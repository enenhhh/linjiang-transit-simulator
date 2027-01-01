// Run from optimized/ with npm run bench:p0 -- --help. No arguments = no game launch.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { cpus } from 'node:os';
import { analyze, compare, fixedPlan } from './perf-p0-stats.mjs';
import { measureDriver, seedPage } from './perf-p0-page.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const help=`临江公交 P0（从源码根目录运行；不安装依赖、不构建）
  node tests/perf-p0.mjs                              仅复算交接包 0101 / 0102 最终轮
  node tests/perf-p0.mjs fixed A.html [B.html]        900 步预热、270×2 + 120×6，停 WebGL 提交
  node tests/perf-p0.mjs live A.html [B.html]         原生出画和 WebGL，5 秒预热 + 30 秒实际时间
  node tests/perf-p0.mjs report A.json [B.json]       只读复算存档（支持原 short.mjs 格式）
  --order AB|BA|ABBA|BAAB   单文件只跑 A；每次独立上下文，串行，不混合分位数
  --density 1|0.8           默认 1。0.8 仅用于旧密度对照；司机种子实读校验 7331
  --natural                 仅 fixed：用原始加载时限和回包节奏（诊断）；默认完整短历史、按帧等客流追平
  --seconds 30 --drive      live 可选时长（秒）和实际前进输入，缺省在社区7原地
  --phone                   961×434 DPR 11/6；缺省 844×390 DPR 1。均为触屏布局
  --software                显式使用 SwiftShader。固定回放默认启用；不推算手机 FPS
  --smoke | --detail        快速接线检查 | 额外热路径计时；两者均不作提速证据
  --out 新目录              原始逐帧 JSON 和 report.json；不覆盖。复算默认只打印
浏览器优先使用 CHROMIUM_PATH，其次 Playwright Chromium、Windows 已装 Chrome。
固定帧与实时帧不能混比。JS 是墙钟耗时；阶段含子调用；interval 不是屏幕扫描。`;
const {positionals,values:opt}=parseArgs({allowPositionals:true,options:{
  help:{type:'boolean',short:'h'},out:{type:'string'},order:{type:'string'},density:{type:'string'},
  seconds:{type:'string'},drive:{type:'boolean'},detail:{type:'boolean'},smoke:{type:'boolean'},
  phone:{type:'boolean'},software:{type:'boolean'},natural:{type:'boolean'}
}});
const [cmd='archive',...args]=positionals;
const replay=cmd==='report'||cmd==='archive';
const json=path=>JSON.parse(readFileSync(path,'utf8'));
function inputs() {
  if (cmd==='archive' && !args.length) {
    const dir=join(root,'../verification');
    const meta=json(join(dir,'final.json'));
    if (meta.version!=='2027010102' || meta.finalBrowserSample!=='driver-0102-corrected.json') throw Error('请用 report 显式指定两份原始记录');
    return ['driver-0101.json',meta.finalBrowserSample].map(name=>join(dir,name));
  }
  if (!['report','fixed','live'].includes(cmd) || ![1,2].includes(args.length)) throw Error(help);
  return args.map(name=>resolve(name));
}
function config() {
  const smoke=!!opt.smoke,density=Number(opt.density??1);
  if (![1,.8].includes(density)) throw Error('请选择 --density 1 或 0.8');
  const base={mode:cmd,seed:7331,density,quality:'medium',smoke,detail:!!opt.detail,
    drive:!!opt.drive,phone:!!opt.phone,software:cmd==='fixed'||!!opt.software};
  if (cmd==='fixed') {
    if (opt.drive || opt.seconds!=null) throw Error('--drive 和 --seconds 只适用于 live');
    return {...base,settled:!opt.natural,...(smoke?{warmFrames:10,normalFrames:12,catchupFrames:10}:{warmFrames:150,normalFrames:12,catchupFrames:10})};
  }
  if (opt.natural) throw Error('live 总是按原始节奏运行，--natural 只适用于 fixed');
  const seconds=Number(opt.seconds??(smoke?2:30));
  if (!Number.isFinite(seconds) || seconds<1 || seconds>300) throw Error('--seconds 必须为 1–300 秒');
  return {...base,seconds,warmSeconds:smoke?0:5};
}
function output() {
  if (opt.out) { const dir=resolve(opt.out); mkdirSync(dir); return dir; }
  if (replay) return null;
  const parent=join(root,'tests/artifacts');
  mkdirSync(parent,{recursive:true});
  return mkdtempSync(join(parent,'p0-'+cmd+'-'));
}
function save(dir,name,value) {
  if (dir) writeFileSync(join(dir,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
}
function fingerprint(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}
async function launch(cfg) {
  const {chromium}=await import('playwright');
  const executablePath=[process.env.CHROMIUM_PATH,chromium.executablePath(),
    'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(p=>p && existsSync(p));
  if (!executablePath || (process.env.CHROMIUM_PATH && process.env.CHROMIUM_PATH!==executablePath)) throw Error('找不到指定浏览器；请设置 CHROMIUM_PATH');
  const args=['--autoplay-policy=no-user-gesture-required','--enable-precise-memory-info'];
  if (cfg.software) args.push('--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader');
  return chromium.launch({headless:true,executablePath,args});
}
async function run(browser,path,cfg,digest) {
  const begin=Date.now(),errors=[],external=[];
  const ctx=await browser.newContext({viewport:cfg.phone?{width:961,height:434}:{width:844,height:390},
    deviceScaleFactor:cfg.phone?11/6:1,isMobile:true,hasTouch:true,locale:'zh-CN',timezoneId:'Asia/Shanghai',offline:true});
  let timer;
  const sample=async()=>{
    const page=await ctx.newPage();
    page.on('pageerror',err=>errors.push(err.message));
    page.on('request',r=>{ if (/^(https?|wss?):/.test(r.url())) external.push(r.resourceType()); });
    page.setDefaultTimeout(180000);
    await page.addInitScript(seedPage,cfg);
    const url=pathToFileURL(path); url.search='debug';
    await page.goto(url.href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!!window.__bussim?.city && !document.querySelector('#loading'));
    const version=await page.evaluate(()=>document.querySelector('meta[name=application-version]')?.content);
    if (!/^\d{10}$/.test(version)) throw Error('不是已构建的临江离线包');
    const data=await page.evaluate(measureDriver,cfg);
    if (fingerprint(path)!==digest) throw Error('采样期间构建文件被替换');
    return {schema:'p0/v1',config:cfg,build:{name:basename(path),sha256:digest,version},
      host:{browser:browser.version(),node:process.version,platform:process.platform,cpu:cpus()[0]?.model},
      started:new Date(begin).toISOString(),durationMs:Date.now()-begin,...data,errors,external};
  };
  try {
    // Per-run timeout, not one shared deadline for a pair. Closing the owned
    // context interrupts even a stalled evaluate without leaking into the next run.
    return await Promise.race([sample(),new Promise((_,fail)=>{
      timer=setTimeout(()=>fail(Error('单轮浏览器超时')),300000+(cfg.seconds??0)*1000);
    })]);
  } finally { clearTimeout(timer); await ctx.close(); }
}
function print(label,summary) {
  for (const [part,s] of Object.entries(summary.phases)) {
    if (part==='opening') continue;
    const p=s.presentation;
    console.log(`${label} ${part} | JS n=${s.js.n} 均值/P95/P99 ${s.js.mean}/${s.js.p95}/${s.js.p99} ms`+
      ` | >50/100/200 ${s.js.over50}/${s.js.over100}/${s.js.over200} | 交通 ms/步 ${s.trafficMsPerTick}`+
      ` | 含帧间 P99 客流/报价/道路 ${s.flowWithTimers?.p99??'-'}/${s.offerWithTimers?.p99??'-'}/${s.pathWithTimers?.p99??'-'} ms`+
      ` | 欠时峰/尾 ${s.peakDebtSec}/${s.endDebtSec} s`+
      (p?` | 浏览器出画 ${p.observedRafHz} FPS，1% low ${p.low1}，间隔 P99 ${p.p99Ms} ms`+
        ` | 欠时恢复 ${s.debtRecovery.cleared} 次，未还清持续 ${s.debtRecovery.unfinishedMs??'-'} ms`:''));
  }
  if (summary.issues.length) console.warn(label,summary.issues.join('；'));
}
async function main() {
  if (opt.help) return console.log(help);
  const files=inputs();
  if (replay && Object.keys(opt).some(k=>k!=='out')) throw Error('复算只接受 --out；不能改写采样条件');
  const order=opt.order??(files.length===1?'A':'AB');
  if (!(files.length===1?['A']:['AB','BA','ABBA','BAAB']).includes(order)) throw Error('文件数和 --order 不匹配');
  const cfg=replay?null:config();
  const builds=files.map(p=>({name:basename(p),sha256:fingerprint(p)}));
  const out=output(),report={order,config:cfg,inputs:builds,runs:[],pairs:[]};
  if (out) console.log('输出目录:',out);
  let browser;
  try {
    if (!replay) browser=await launch(cfg);
    let pair={};
    for (const [i,id] of [...order].entries()) {
      const index=id==='A'?0:1,path=files[index],label=`${i+1}-${id}`;
      console.log(label,basename(path),cmd);
      const data=replay?json(path):await run(browser,path,cfg,builds[index].sha256);
      if (!replay) save(out,label+'.json',data); // keep raw evidence even if a check fails
      const summary=analyze(data);
      print(label,summary);
      report.runs.push({label,build:data.build,scene:data.scene,host:data.host,config:data.config,
        warm:data.warm,cutoffsHeld:data.cutoffsHeld,workerStopped:data.workerStopped,...summary});
      pair[id]={data,summary};
      if (pair.A && pair.B) {
        const result=compare(pair.A.data,pair.B.data,pair.A.summary,pair.B.summary);
        report.pairs.push(result);
        console.log(result.matched?'同条件差值 B−A（单轮不作发布结论）':'仅诊断，不算增益',result);
        pair={};
      }
    }
  } catch (error) {
    report.failure=error.message; throw error;
  } finally {
    save(out,'report.json',report);
    await browser?.close();
  }
}
await main();
