// Real, offline BusSim single-file A/B. No changes to the HTML, WebGL scene, LOD or effects.
// CHROMIUM_PATH=/tmp/chromium node tests/perf-benchmark.mjs before.html after.html --out tests/artifacts/perf
// Omit after.html for a baseline, or use --rounds 2 for mirrored AB/BA order.
// --scenes roam --peak-mins 10 runs both cities from 08:00 to 08:10 via production
// simulation updates (no drawing in that interval), then warms and measures complete 3D frames.
// Start with "npm ci && npx playwright install chromium" if there's no Chrome executable.
// Inputs are local files; no capture, HUD, shader, mesh, shadow, resolution or LOD substitutions.
// *-hud.png is a screen capture, *.png is the game canvas only. Pixel metrics use the latter.
// Frame timings include native frame() and synchronous GPU completion, not presentation / screen refresh.
// Use an otherwise idle machine. SwiftShader is a software GPU; do not extrapolate device FPS.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import {frameGate} from './perf2601-frame-gate.mjs';

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: 'tests/artifacts/perf' },
    frames: { type: 'string', default: '20' },
    'peak-mins': { type: 'string', default: '0' },
    warmup: { type: 'string', default: '5' },
    quality: { type: 'string', default: 'medium' },
    weather: { type:'string', default:'clear'}, hour: {type:'string',default:''},
    scenes: { type: 'string', default: 'roam,bus' },
    phone: { type: 'boolean', default: false },
    'same-build-aa': {type:'boolean',default:false},
    'require-parity':{type:'boolean',default:false},
    'frame-lockstep':{type:'boolean',default:false},
    'shader-receipt':{type:'boolean',default:false},
    'native-preset': { type: 'boolean', default:false },
    'gpu-timer': {type:'boolean',default:false},
    'actor-trace': {type:'boolean',default:false},
    'profile-phases': {type:'boolean',default:false},
    settled:{type:'boolean',default:false},
    rounds: { type: 'string', default: '1' },
    width: { type: 'string', default: '844' },
    height: { type: 'string', default: '390' },
    help: { type: 'boolean', short: 'h' },
  },
});
if (opt.help || ![1, 2].includes(positionals.length)) {
  console.log('node tests/perf-benchmark.mjs BEFORE.html [AFTER.html] [--quality medium|high|ultra|low] [--scenes roam,bus,bus-driving,heping,metro] [--phone] [--peak-mins 10] [--frames 20] [--warmup 5] [--rounds 1] [--width 844 --height 390] [--out tests/artifacts/perf]');
  process.exit(opt.help ? 0 : 2);
}
const asInt = name => {
  const n = Number(opt[name]);
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error('Invalid ' + name);
  return n;
};
const frames = asInt('frames'), warmup = asInt('warmup'), rounds = asInt('rounds');
const width = asInt('width'), height = asInt('height'), quality = opt.quality;
const scenes = [...new Set(opt.scenes.split(',').map(v => v.trim()))];
if (width < height || !['low','medium','high','ultra'].includes(quality) ||
    !scenes.every(v => ['roam','bus','bus-driving','heping','metro'].includes(v))) throw new Error('Check landscape viewport, quality and scenes (--help)');
const out = path.resolve(opt.out);
fs.mkdirSync(out, { recursive: true });
const file = n => path.join(out, n);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const inputs = positionals.map((n, i) => ({
  id: i ? 'after' : 'before', name: path.basename(n), sha256: sha(fs.readFileSync(n)), url: pathToFileURL(path.resolve(n)).href + '?debug',
}));
if(opt['same-build-aa']&&(!opt.phone||!opt['native-preset']||quality!=='low'||inputs.length!==2||inputs[0].sha256!==inputs[1].sha256))throw Error('--same-build-aa needs two identical offline HTMLs and --phone --quality low --native-preset');
if(opt['same-build-aa'] && (inputs[0].sha256!=='7251167ce17fba1af5a6c636af9eabd87bfe860274ac37ed0ee12a43c6816f81'||!opt['actor-trace']||!opt.settled))throw Error('AA crossover must pin the pristine 2401 and include per-tick actor/geometry checks.');
if(opt['require-parity']&&inputs.length!==2)throw Error('Paired release parity needs both builds.');
const seed = 0x1445ae2, dt = 1 / 30;
const settings = {
  quality, rev: 11, resolution: 1, viewScale: 1, shadows: true, shadowQuality: 'auto',
  clouds: true, reflections: 'auto', maxBuses: 36, trafficDensity: 1, passengerRate: 1,
  timeOfDay: 8, timeMode: 'fixed', weather: 'clear', volMaster: 0, voiceAnnounce: false,
};
// 2026121403 玩家反馈：4 路和平路桥口，均衡、阴影关、静态反射、云开、原分辨率、75% 视距。
// 触屏 DPR=2，按游戏原有上限实际渲染 DPR=1.5；不修改 WebGL 抗锯齿或 HUD。
// The real mobile default (settings.js) is 75% view distance. Native preset
// leaves shadows/reflections at auto; it must not secretly use desktop 100%.
if(opt.phone && opt['native-preset'])settings.viewScale=.75;
if (opt.phone && !opt['native-preset']) Object.assign(settings, {viewScale:.75, shadows:false, shadowQuality:'off', reflections:'static', clouds:true, timeOfDay:12 + 7 / 60, showFps:true});
if(!['clear','cloudy','rain','fog'].includes(opt.weather))throw Error('Unknown weather');
settings.weather=opt.weather;
if(opt.hour!==''){const h=Number(opt.hour);if(!Number.isFinite(h)||h<0||h>=24)throw Error('Invalid hour');settings.timeOfDay=h;}
const peakMins=Number(opt['peak-mins']);
if(!Number.isInteger(peakMins)||peakMins<0||peakMins>60||(peakMins && (scenes.length!==1 || scenes[0]!=='roam')))throw Error('--peak-mins 1–60 currently supports --scenes roam only');
if(peakMins) Object.assign(settings,{timeOfDay:8,timeScale:4,timeMode:'auto'});
if(opt['frame-lockstep']&&(inputs.length!==2||!opt.settled||!opt['actor-trace']||!opt['gpu-timer']))throw Error('Lockstep requires two matched offline pages, settled+actor-trace+GPU.');
const config = { afterTimedShaderReceipt:opt['shader-receipt'],frameLockstep:opt['frame-lockstep'], requireParity:opt['require-parity'],sameBuildAA:opt['same-build-aa'], settled:opt.settled,actorTrace:opt['actor-trace'],profilePhases:opt['profile-phases'],gpuTimer:opt['gpu-timer'],peakMins, phone:opt.phone, nativePreset:opt['native-preset'], width, height, frames, warmup, rounds, scenes, dt, seed, settings };
const round = v => Math.round(v * 1000) / 1000;
const median = values => {
  const a = [...values].sort((x,y) => x - y), mid = Math.floor(a.length / 2);
  return round(a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2);
};
function stats(samples) {
  const result = {};
  for (const key of Object.keys(samples[0])) {
    const a = samples.map(s => s[key]).sort((x,y) => x-y);
    result[key] = { median: median(a), p95: round(a[Math.ceil(a.length * .95) - 1]), mean: round(a.reduce((a,b) => a + b, 0) / a.length) };
  }
  return result;
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage',...(opt['frame-lockstep']?['--disable-renderer-backgrounding','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows']:[])],
});
const report = {
  method: 'SwiftShader; fixed simulation ticks; full scene frame() plus synchronous 1px GPU readback. Not real FPS. Camera and pixel metrics use unscaled native WebGL canvas, not transient HTML overlays.',
  createdUTC: new Date().toISOString(), chromium: browser.version(), config,
  inputs: inputs.map(({url, ...info}) => info), runs: [], comparisons: [],
};
const save = () => fs.writeFileSync(file('report.json'), JSON.stringify(report, null, 2) + '\n');
save();

async function run(input, scene, r, gate=null) {
  const prefix = scene + '-' + input.id + (rounds > 1 ? '-' + (r + 1) : '');
  const log = (...a) => console.log('[' + prefix + ']', ...a);
  log('opening', input.name, quality, width + 'x' + height, 'local/offline');
  const ctx = await browser.newContext({ viewport: {width, height}, isMobile:true, hasTouch:true, deviceScaleFactor:opt.phone ? 2 : 1, offline:true });
  try {
    const p = await ctx.newPage(), errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.on('request', req => { if (/^(https?|wss?):/.test(req.url())) errors.push('Remote request: ' + req.url()); });
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0,250)); });
    const hotLow=opt['same-build-aa']&&input.id==='after';
    await p.addInitScript(({settings, seed,hotLow}) => {
      localStorage.setItem('bussim.settings.v1', JSON.stringify(hotLow?{...settings,quality:'high'}:settings));
      window.benchSeed = n => { Math.random = () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296); };
      window.benchSeed(seed);
    }, {...config,hotLow});
    await p.goto(input.url, { timeout: 180000 });
    await p.waitForFunction(() => !!window.__bussim?.city || document.querySelector('.gl-unavailable'), null, { timeout: 240000, polling: 100 });
    const meta = await p.evaluate(async ({scene, seed, dt, peakMins, gpuTimer, actorTrace, profilePhases, settled,hotLow}) => {
      const B = window.__bussim;
      if (!B?.city) throw new Error('WebGL 2 unavailable');
      B.garage.stop();
      if(hotLow){B.settings.quality='low';B.ui.cb.onSettingsChanged('quality','low',B.settings);}
      B.ui.closeMenu();
      window.benchSeed(seed);
      const t = performance.now();
      if (scene === 'roam' || scene === 'metro') await B.startExplore();
      else await B.start({ lineId: scene === 'heping' ? B.city.lines.find(l => l.name === '4路').id : 0, busType:'e12', rev: false, difficulty: scene==='bus-driving'?'easy':'normal' });
      const g = B.explore || B.game;
      if (!g || !g.metroOps || !g.metroView) throw new Error('Scene or metro simulation unavailable');
      // Drive the production frame() manually instead of letting machine speed change the game time.
      const renderer = g.renderer;
      renderer.setAnimationLoop(null);
      g.clock.getDelta = () => dt;
      const pos = g.player || g.phys;
      // Deterministic moving-bus test: same actual keyboard/gear controls as a
      // player. Easy mode boots with traction ready; no pose/speed injection.
      if(scene==='bus-driving'){
        g.input.trigger('gear','D');if(g.input.state.handbrake)g.input.trigger('handbrake');
        window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW',key:'w',bubbles:true,cancelable:true}));
        if(!g.driverPower.ready||g.input.state.gear!=='D'||g.input.state.handbrake||!g.input.keys.has('KeyW'))throw Error('Drive interlock/control not actually satisfied.');
      }
      if (scene === 'heping') {
        g.stopIdx = g.seqNames.indexOf('游乐园南');
        if (g.stopIdx < 0) throw new Error('4 路线路变化，找不到游乐园南');
        const s = g.geo.stopAt[g.stopIdx].s - 977;
        const q = g.pointAt(s);
        g.phys.reset(q.x, q.z, q.h, q.y, q.pitch);
        g.routeIdx = g.idxAt(s); g.routeS = s; g.bus.nextStopId = g.nextStopId();
        // 不手动打开闪灯：闪烁相位基于墙钟，而非模拟时间。
        if (Math.hypot(q.x - B.city.nodes[515].x, q.z - B.city.nodes[515].z) > 80) throw new Error('场景位置偏离和平路：' + JSON.stringify(q));
      }
      // Prepare ALL near chunks at the preset's normal radius, independently of wall-clock streaming budgets.
      g.world.prime(new B.THREE.Vector3(pos.x, pos.y || 0, pos.z), g.gfx.near, true);
      if (scene === 'roam') { g.xcam.yaw += 1.95; g.xcam.pitch = .12; }
      if (scene === 'metro') {
        const station = B.city.metro.stations.find(s => s.name === '西江');
        if (!station || !g.enterMetroStation(station.id, 0) ||
            !g.debugMetroCam({ stationId: station.id, lineId: 10, where: 'platform' })) throw new Error('10 号线西江站台不可用');
        g.hud.bannerBar.hide();
      }
      // Let both games actually run through the same morning rush period. Call
      // the production update incl. AI, rail, dispatch, visible pax and streaming
      // at 60 Hz exactly like the normal render-driven clock. Only skip submission during the warm-up.
      let populated=null;
      if(peakMins){
        const startTod=g.tod, railStart=g.metroOps.time, started=performance.now(), steps=Math.round(peakMins*60*60/g.timeScale);
        if(steps%2)throw Error('Peak fixture requires even 60Hz tick count');
        for(let i=0;i<steps;i+=2){
          g.world?.beginVisualFrame?.();g.traffic?.beginVisualFrame?.();
          g.update(1/60);g.update(1/60);
          g.world?.finishVisualFrame?.();g.traffic?.finishVisualFrame?.();
          if(i%32===0)await new Promise(r=>setTimeout(r,0));
        }
        const railAdvanced=g.metroOps.time-railStart;if(Math.abs(railAdvanced-steps/60)>1e-5)throw Error('Pre-roll rail clock did not advance with official roam physics');
        const s=B.flowSnapshot,tr=g.traffic;
        populated={startTod,endTod:g.tod,steps,railAdvanced,seconds:g.time,prepareMs:performance.now()-started,
          mode:s?'whole-city demand ledger':'legacy local passenger logic (different statistical scope)',
          cars:tr.cars.length,buses:tr.buses.length,trains:g.metroOps.trains.length,
          waiting:s?.waiting??g.passengers.totalWaiting(), onboardBus:s?.onboardBus??null,onboardMetro:s?.onboardMetro??null,
          boardings:s?.boardings??null,planning:s?.planner?.backlog??null,clockLag:s?.behind??null};
      }
      if(settled){
        // The audit fixture is deliberately distinct from the natural cold-entry
        // run. First establish the real game camera and final streaming target.
        // Complete pending near-chunk / station geometry with ORIGINAL builders,
        // unchanged world radius, no skipped triangles or hidden render layers.
        g.frame();
        g.world.prime(g.world.target.clone(),g.gfx.near,true);
        g.metroView.update(0,g.camera,g.tod,true);
        if(g.metroView._job)throw Error('Unfinished metro priming');
      }
      const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
      const timing = {};
      const targets=[['traffic',g.traffic,'update'],['passengers',g.passengers,'update']];
      // Optional function-level wall time, includes children. Never sum nested
      // stages or mistake render() return latency for hardware GPU time.
      if(profilePhases)targets.push(['allLogic',g,'update'],['metroOps',g.metroOps,'update'],
        ['metroView',g.metroView,'update'],['worldUpdate',g.world,'update'],
        ['beginWorld',g.world,'beginVisualFrame'],['endWorld',g.world,'finishVisualFrame'],
        ['beginTraffic',g.traffic,'beginVisualFrame'],['endTraffic',g.traffic,'finishVisualFrame'],
        ['mirror',g,'updateMirror'],['submitRender',renderer,'render'],['hud',g.hud,'update'],
        ['shadows',g.world,'updateMobileShadows']);
      for (const [name,obj,method] of targets) {
        if(typeof obj?.[method]!=='function')continue;
        timing[name]=0;const fn=obj[method];
        obj[method]=function(...args) {
          const t = performance.now();
          const result = fn.apply(this, args);
          timing[name] += performance.now() - t;
          return result;
        };
      }
      // Include ancillary renders (shadows, mirrors, environment map), not just the last draw.
      renderer.info.autoReset = false;
      const pixel = new Uint8Array(4);
      const timer=gpuTimer?gl.getExtension('EXT_disjoint_timer_query_webgl2'):null;
      const pending=[],gpuResults=[];
      window.takeGpuTimes=()=>{
        if(timer){
          const disjoint=gl.getParameter(timer.GPU_DISJOINT_EXT);
          for(const item of pending)if(disjoint)item.invalid=true;
          while(pending.length && gl.getQueryParameter(pending[0].query,gl.QUERY_RESULT_AVAILABLE)){
            const {query,ordinal,invalid}=pending.shift();const ns=gl.getQueryParameter(query,gl.QUERY_RESULT);gl.deleteQuery(query);
            gpuResults.push({ordinal,ms:(!invalid&&ns>0)?ns/1e6:null,disjoint:!!invalid,zero:!ns});
          }
        }
        return {available:!!timer,pending:pending.length,results:gpuResults};
      };
      let ordinal=0;
      window.benchFrame = capture => {
        for(const k of Object.keys(timing))timing[k]=0;
        renderer.info.reset();
        const query=timer?gl.createQuery():null;
        if(query)gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
        const t0=performance.now();
        g.frame();
        const t1=performance.now();
        if(query){gl.endQuery(timer.TIME_ELAPSED_EXT);pending.push({ordinal:ordinal++,query,invalid:false});}
        gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        const t2 = performance.now();
        if (g.paused || g.ended || gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw new Error('Invalid or paused frame');
        const { calls, triangles, lines, points } = renderer.info.render;
        if (!calls || !triangles) throw new Error('No geometry rendered');
        const sample = { syncedMs: t2 - t0, submittedMs: t1 - t0, syncWaitMs: t2 - t1, trafficMs: timing.traffic, passengerMs: timing.passengers, calls, triangles, lines, points };
        if(profilePhases)for(const k of Object.keys(timing))sample['phase_'+k+'Ms']=timing[k];
        const pose = [...g.camera.matrixWorld.elements, ...g.camera.projectionMatrix.elements, g.simT ?? g.time];
        // Outside the timed interval: exact simulation-state values, not render
        // objects or visual LOD counts. Keep storage small by hashing in Node.
        const roster=actorTrace ? [
          ...['cars','buses','bikes','peds'].map(k=>g.traffic[k].map((o,i)=>[o.id??i,o.x,o.y,o.z,o.h,o.speed??o.v,o.s,o.state,o.stopIdx,o.doorT])),
          g.metroOps.trains.map(t=>[t.id,t.lineId,t.dir,t.d,t.v,t.state,t.stopIdx,t.stationId,t.load,t.doorState?.kLeft,t.doorState?.kRight])
        ] : null;
        const geometryTrace=settled?[
          [...g.world.chunks.keys()],g.world._cjob?.k??null,
          [...g.metroView.segs.keys()],[...g.metroView.stations.keys()],[...g.metroView.views.keys()],
          g.metroView._job?.key??null,g.metroView._job?.n??null]:null;
        if (!capture) return {sample,pose,roster,geometryTrace};
        const camera = g.camera, tr = g.traffic;
        const state = {
          position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), fov: camera.fov, far: camera.far,
          time: g.simT ?? g.time, tod: g.tod, weather: g.weather, mode: g.mode || g.rig?.mode,
          chunks: g.world.chunks.size, cars: tr.cars.length, bikes: tr.bikes.length, buses: tr.buses.length, pedestrians: tr.peds.length,
          renderSize: [gl.drawingBufferWidth, gl.drawingBufferHeight], quality: g.quality,
          driving:scene==='bus-driving'?{speed:g.phys.speed,distance:g.distance,traction:g.driverPower.ready,gear:g.input.state.gear}:null,
        };
        return { sample, pose, roster, geometryTrace, state, png: renderer.domElement.toDataURL('image/png').split(',')[1] };
      };
      return {
        populated, boot: B.bootT, prepareMs: performance.now() - t, gfx: g.gfx,
        actualSettings:Object.fromEntries(['quality','resolution','viewScale','shadows','shadowQuality','reflections','clouds','mobileBoost','dynamicResolution','trafficDensity','passengerRate','maxBuses','timeMode','timeOfDay','weather'].map(k=>[k,B.settings[k]??null])),
        actualSurface:{coarse:matchMedia('(pointer:coarse)').matches,touch:navigator.maxTouchPoints||0,deviceDpr:devicePixelRatio,rendererDpr:renderer.getPixelRatio(),canvasCSS:[renderer.domElement.clientWidth,renderer.domElement.clientHeight],alpha:gl.getContextAttributes().alpha},
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        antialias: gl.getContextAttributes().antialias,mainSamples:gl.getParameter(gl.SAMPLES),qualityOnColdStart:hotLow?'high':g.quality, city: [B.city.lines.length, B.city.stops.length],
        line: g.line?.name, point: [pos.x,pos.y,pos.z], preset: g.quality,
      };
    }, {scene, seed, dt, peakMins, gpuTimer:opt['gpu-timer'],actorTrace:opt['actor-trace'],profilePhases:opt['profile-phases'],settled:opt.settled,hotLow});
    if(opt['same-build-aa']&&(!!meta.antialias!==hotLow))throw Error('Requested native-AA crossover not realized: '+JSON.stringify(meta));
    if (meta.preset !== quality) throw new Error('Wrong quality: ' + meta.preset);
    if(opt.phone && (!meta.actualSurface.coarse||meta.actualSurface.deviceDpr!==2||!meta.actualSettings.mobileBoost))throw Error('Mobile profile not actually active: '+JSON.stringify(meta.actualSurface));
    for(const k of ['resolution','viewScale','shadows','shadowQuality','reflections','clouds','trafficDensity','passengerRate','maxBuses','weather'])if(settings[k]!==meta.actualSettings[k])throw Error('Unexpected game setting '+k+': '+JSON.stringify([settings[k],meta.actualSettings[k]]));
    log('scene ready', meta.point, 'near', meta.gfx.near, 'm, warming up', warmup);
    const samples = [], warming = [], poses = createHash('sha256'), actors=createHash('sha256'),geoms=createHash('sha256');
    let state, imageSha256;
    for (let i = -warmup; i < frames; i++) {
      const hit = i === frames - 1;
      const draw=()=>p.evaluate(c => window.benchFrame(c), hit);
      const data = gate ? await gate.exec(input.id,i+warmup,draw) : await draw();
      (i < 0 ? warming : samples).push(data.sample);
      poses.update(JSON.stringify(data.pose));if(data.roster)actors.update(JSON.stringify(data.roster));if(data.geometryTrace)geoms.update(JSON.stringify(data.geometryTrace));
      if (i === -warmup || i === -1 || hit || (i >= 0 && (i+1) % 5 === 0)) log('tick', i + 1, round(data.sample.syncedMs), 'ms', data.sample.calls, 'calls', data.sample.triangles, 'tri');
      if (hit) {
        state = data.state;
        const png = Buffer.from(data.png, 'base64');
        imageSha256 = sha(png);
        fs.writeFileSync(file(prefix + '.png'), png);
        await p.screenshot({path: file(prefix + '-hud.png')});
      }
    }
    if (errors.length) throw new Error(JSON.stringify(errors));
    if(gate && await p.evaluate(()=>document.visibilityState)!=='visible')throw Error('Lockstep page was not visible; cannot interpret as a matched result.');
    const expectedElapsed=peakMins*60/(settings.timeScale||4)+(warmup+frames+(opt.settled?1:0))*dt;
    const expectedTod=settings.timeOfDay+(peakMins?expectedElapsed*settings.timeScale/3600:0);
    if (state.quality !== quality || Math.abs(state.tod-expectedTod)>1e-6 || state.weather !== settings.weather ||
        Math.abs(state.time-expectedElapsed)>1e-6) throw new Error('Preset or clock drift: '+JSON.stringify({state,expectedElapsed,expectedTod}));
    if(scene==='bus-driving'&&(!(state.driving?.speed>.10)||!(state.driving?.distance>.015)))throw Error('Bus did not move under its own traction: '+JSON.stringify(state.driving));
    const summary = stats(samples);
    log('result', summary.syncedMs, 'camera', state.position, 'city', state.cars, state.buses, state.pedestrians);
    const gpuTimes=await p.evaluate(()=>window.takeGpuTimes());
    // After every timed draw, GPU query and screenshot: inspect only the game's
    // own already-linked program variants. No frame is instrumented and no
    // shader is replaced. These are available variants, NOT draw counts.
    const shaderReceipt=opt['shader-receipt']?await p.evaluate(()=>{
      const g=window.__bussim.explore||window.__bussim.game,renderer=g.renderer,gl=renderer.getContext(),programs=renderer.info.programs;
      const a={linked:programs.length,metro:0,missingGLSource:0,envGuarded:0,envOriginal:0,noEnvGuarded:0,noEnvOriginal:0};
      for(const k of programs){
        if(!String(k.cacheKey).includes('metroEmit'))continue;
        a.metro++;
        let frag=null;try{frag=k.fragmentShader?gl.getShaderSource(k.fragmentShader):null;}catch{}
        if(typeof frag!=='string'||!frag.includes('uniform float uE[24]')){a.missingGLSource++;continue;}
        const env=/^\s*#define\s+USE_ENVMAP(?:\s|$)/m.test(frag);
        const guarded=frag.includes('if (envMapIntensity == 0.0) return vec3(0.0);')&&frag.includes('if (totalEmissiveRadiance != vec3(0.0))');
        a[env?(guarded?'envGuarded':'envOriginal'):(guarded?'noEnvGuarded':'noEnvOriginal')]++;
      }
      return a;
    }):null;
    const result = {id: input.id, scene, round:r+1, gpuTimes, shaderReceipt,meta, state, summary, poseSha256:poses.digest('hex'), actorTraceSha256:opt['actor-trace']?actors.digest('hex'):null, geometryTraceSha256:opt.settled?geoms.digest('hex'):null, image:prefix + '.png', imageSha256, warming, samples};
    report.runs.push(result); save();
    return result;
  } finally { await ctx.close(); }
}

async function compare(before, after) {
  const images = [before, after].map(v => 'data:image/png;base64,' + fs.readFileSync(file(v.image)).toString('base64'));
  const ctx = await browser.newContext({ offline:true, deviceScaleFactor:1, viewport:{width:width+48,height:2*height+320} });
  try {
    const p = await ctx.newPage();
    const visual = await p.evaluate(async urls => {
      const sources = await Promise.all(urls.map(async url => {
        const img = new Image();
        img.src = url;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const cx = c.getContext('2d', {willReadFrequently:true});
        cx.drawImage(img,0,0);
        return {w:c.width,h:c.height,data:cx.getImageData(0,0,c.width,c.height).data};
      }));
      const [a,b] = sources;
      if (a.w !== b.w || a.h !== b.h) return { error:'Native render sizes differ' };
      let changed = 0, over8 = 0, over32 = 0, l1 = 0, sumSq = 0, max = 0;
      const pixels = a.w * a.h;
      for (let i = 0; i < a.data.length; i += 4) {
        let d = 0;
        for (let c = 0; c < 3; c++) {
          const x = Math.abs(a.data[i + c] - b.data[i + c]);
          d = Math.max(d,x); l1 += x; sumSq += x * x;
        }
        max = Math.max(max,d);
        if (d) changed++;
        if (d > 8) over8++;
        if (d > 32) over32++;
      }
      return {pixels,changed,over8,over32,over8Pct:over8 * 100 / pixels,mae:l1 / (3*pixels),rmse:Math.sqrt(sumSq / (3*pixels)),max};
    }, images);
    const issues = [];
    const checkEqual = (label,a,b) => { if (JSON.stringify(a) !== JSON.stringify(b)) issues.push(label); };
    checkEqual('all camera matrices and simulation ticks', before.poseSha256, after.poseSha256);
    for (const k of ['quality','renderSize','position','quaternion','fov','far','tod','weather','mode','time','driving']) checkEqual('state.' + k,before.state[k],after.state[k]);
    if(opt['same-build-aa']){
      if(before.meta.antialias!==false||before.meta.mainSamples!==0||after.meta.antialias!==true||!(after.meta.mainSamples>0))issues.push('Expected cold/no-multisampling vs retained/multisampling not realized');
    }else{
      checkEqual('metadata.antialias',before.meta.antialias,after.meta.antialias);
      checkEqual('metadata.mainSamples',before.meta.mainSamples,after.meta.mainSamples);
    }
    for (const k of ['renderer','city','line','actualSettings','actualSurface']) checkEqual('metadata.' + k, before.meta[k], after.meta[k]);
    for (const k of ['near','viewDist','viewScale','shadow','shadowSize','shadowRange','shadowRadius','clouds','trees','px','detail','envSize','envEvery','paxDetail','vehView','mirrorRes','mirrorT','busLod']) checkEqual('quality.' + k,before.meta.gfx[k],after.meta.gfx[k]);
    if (visual.error) issues.push(visual.error);
    const populationChanges = ['cars','bikes','buses','pedestrians'].filter(k => before.state[k] !== after.state[k]);
    if (before.actorTraceSha256!==after.actorTraceSha256)populationChanges.push('per-frame actor/metro trace');
    if(before.geometryTraceSha256!==after.geometryTraceSha256)issues.push('different streamed geometry or builder state');
    if (populationChanges.length) console.warn('Traffic counts differ, check for simulation changes:',populationChanges);
    const delta = {};
    for (const [k,a] of Object.entries(before.summary)) {
      const b = after.summary[k];
      delta[k] = { medianReductionPct: a.median ? round((1 - b.median / a.median) * 100) : null, p95ReductionPct: a.p95 ? round((1 - b.p95 / a.p95)*100) : null };
    }
    const scene = before.scene, pair = {scene, round: before.round, issues, populationChanges, visual, delta: issues.length ? null : delta};
    report.comparisons.push(pair); save();
    if (issues.length) throw new Error('Invalid A/B: ' + issues.join(', '));
    console.log('[' + scene + '] median synced time reduction %',delta.syncedMs.medianReductionPct,'call reduction %',delta.calls.medianReductionPct,'triangle reduction %',delta.triangles.medianReductionPct,'pixel MAE',round(visual.mae),'RGB pixels >8',round(visual.over8Pct),'%');
    // The two original native captures are displayed 1:1, without any filters or retouching.
    const sceneName = scene === 'bus-driving' ? '1 路电动公交 · 实际挂 D 挡起步' : scene === 'roam' ? '城市漫游 · 市中心' : scene === 'heping' ? '4 路 · 和平路口驾驶舱' : scene === 'metro' ? '10 号线 · 西江站台' : '1 路公交 · 驾驶舱';
    const preset = {low:'流畅',medium:'均衡',high:'高',ultra:'极致'}[quality];
    const [w,h] = before.state.renderSize;
    const title = '临江公交  /  ' + sceneName;
    const h0=Math.floor(before.state.tod),m0=Math.floor((before.state.tod-h0)*60+1e-7), weatherCN={clear:'晴',rain:'雨',cloudy:'阴',fog:'雾'}[before.state.weather]??before.state.weather;
    const detail = [preset+'画质',w+' × '+h,String(h0).padStart(2,'0')+':'+String(m0).padStart(2,'0')+' '+weatherCN,before.meta.gfx.shadow?'实时阴影':'无实时阴影','视距 '+Math.round(before.meta.gfx.viewScale*100)+'%','预热 '+warmup+' 帧','采样 '+frames+' 帧'].join('　·　');
    await p.setViewportSize({width:w+48,height:2*h+480});
    await p.setContent('<!doctype html><meta charset="utf-8"><style>' +
      '*{box-sizing:border-box}body{margin:0;background:#091529;color:#f4f8ff;font:16px/1.45 system-ui,sans-serif}main{padding:22px 24px}h1{margin:0;font-size:clamp(19px,3.2vw,30px);letter-spacing:.02em}p{margin:8px 0 0;font-size:15px;color:#bbcde0}section{margin-top:17px}div{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;background:#182d48;font-size:clamp(12px,1.72vw,18px);font-variant-numeric:tabular-nums;flex-wrap:wrap}b{color:#ffc34c;font-size:1.05em}img{display:block}footer{margin-top:15px;line-height:1.65;font-size:14px;color:#bbcde0}</style><main><h1>' +
      title + '</h1><p>' + detail + '</p>' +
      [before,after].map((run,i) => {
        const s = run.summary;
        return '<section><div><b>' + (opt['same-build-aa']?(i?'同版：高档启动后切低':'同版：低档冷启动'):(before.image && inputs[0].sha256===inputs[1].sha256?(i?'同版本 · B 槽':'同版本 · A 槽'):(i?'候选版本':'对照版本'))) + '</b><span>帧耗时中位 ' + s.syncedMs.median.toFixed(1) + ' ms</span><span>绘制调用 ' + s.calls.median.toLocaleString('en-US') + '</span><span>三角形 ' + s.triangles.median.toLocaleString('en-US') + '</span></div><img width="' + w + '" height="' + h + '" src="' + images[i] + '"></section>';
      }).join('') +
      '<footer>同机 Chromium · SwiftShader 软件渲染 · 同一模拟时刻的原始游戏画布（不含界面层）。<br>帧耗时含提交及同步读回，不代表手机实际帧率。绘制调用和三角形为每帧中位数。</footer></main>');
    await p.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(i => i.decode())); });
    await p.locator('main').screenshot({path:file(scene + '-comparison' + (rounds > 1 ? '-' + before.round : '') + '.png')});
  } finally {await ctx.close();}
}

try {
  for (let r = 0; r < rounds; r++) {
    for (const scene of scenes) {
      const pair = {};
      // Reverse A/B order every other round to expose warm-cache / load-order effects.
      const ordered=r%2?[...inputs].reverse():inputs;
      if(!opt['frame-lockstep']){
        for(const input of ordered)pair[input.id]=await run(input,scene,r);
      }else{
        const gate=frameGate(ordered.map(x=>x.id)),first=run(ordered[0],scene,r,gate);
        // Prepare one page fully before loading the other. During measured
        // draw calls the peer is idle. This is not an ordinary gameplay FPS test.
        try{await Promise.race([gate.firstReady,first]);
          const runs=await Promise.all([first,run(ordered[1],scene,r,gate)]);
          for(const t of runs)pair[t.id]=t;
          (report.interleaving??=[]).push({round:r+1,scene,initializationOrder:ordered.map(t=>t.id),drawingFirst:gate.orderLog});save();
        }catch(e){gate.abort(e);await first.catch(()=>{});throw e;}
      }
      if (pair.after) await compare(pair.before, pair.after);
    }
  }
  report.aggregate = scenes.map(scene => ({
    scene, ...Object.fromEntries(inputs.map(input => [input.id,stats(report.runs.filter(v => v.scene === scene && v.id === input.id).flatMap(v => v.samples))])),
  }));
  save();
  if(opt['require-parity']||opt['same-build-aa']){
    const invalid=report.comparisons.filter(x=>x.issues.length||x.populationChanges.length||x.visual.error||(!opt['same-build-aa']&&x.visual.changed!==0));
    report.parityGate={passed:invalid.length===0&&report.comparisons.length===rounds*scenes.length,expectedPairs:rounds*scenes.length,
      actualPairs:report.comparisons.length,differences:invalid.map(x=>({scene:x.scene,round:x.round,issues:x.issues,population:x.populationChanges,changedPixels:x.visual.changed})),
      pixelsAreExpectedToDifferForSameBuildAA:opt['same-build-aa']};save();if(!report.parityGate.passed)process.exitCode=1;
  }
  console.log('Report and PNGs:', out);
} finally { await browser.close(); }
