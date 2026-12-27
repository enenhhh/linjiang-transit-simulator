// npm run build:single; CHROMIUM_PATH=/usr/bin/chromium node tests/bus-safety-browser.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage({ viewport: {width: 844, height: 390}, hasTouch: true, isMobile: true, offline: true });
  page.setDefaultTimeout(180_000);
  const external = [], unhandled = [];
  page.on('request', r => { if (/^https?:/.test(r.url())) external.push(r.url()); });
  page.on('pageerror', e => unhandled.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('bussim.settings.v1', JSON.stringify({
      rev:11, quality:'low', resolution:.60, shadows:false, reflections:'off', clouds:false,
      timeOfDay:11, timeMode:'fixed', weather:'clear', voiceAnnounce:true, busAnnounceStyle:'standard',
    }));
    window.sayCalls = [];
    if (!window.SpeechSynthesisUtterance) window.SpeechSynthesisUtterance = class { constructor(text){ this.text=text; } };
    // The test does not depend on an OS voice; count submissions from the existing PA.
    const synth = { speaking: false, pending: false, paused: false, getVoices() { return []; }, resume() {}, cancel() { this.speaking = false; },
      pause() {}, speak(u) { window.sayCalls.push(u.text); if (u.text.trim()) { this.speaking = true; u.onstart?.(); } } };
    Object.defineProperty(window, 'speechSynthesis', { value: synth });
  });
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
  url.search = 'debug';
  await page.goto(url.href);
  await page.waitForFunction(() => window.__bussim?.city && document.querySelector('.mm-home'));
  console.log('Booted menu');
  await page.evaluate(async () => {
    const b = window.__bussim;
    Object.assign(b.settings, { quality: 'low', resolution: .65, shadows: false, reflections: 'off', clouds: false });
    const l = b.city.lines.find(l => !l.trolley && !l.loop && !l.xway && l.type === 'main') || b.city.lines.find(l => !l.trolley && !l.loop);
    b.ui.closeMenu();
    await b.start({ lineId: l.id, busType: 'e12', difficulty: 'normal', weather: 'clear', timeMode: 'fixed', timeOfDay: 8 });
    b.renderer.setAnimationLoop(null);
    await b.audio.busSafetyReady;
    const expected = ['gap','left','left-safe','left-short','moving','overspeed','reverse','right','right-safe','right-short','yard-in','yard-out'];
    if (JSON.stringify(Object.keys(b.audio.busSafetyClips || {}).sort()) !== JSON.stringify(expected))
      throw new Error('all twelve embedded warnings must decode');
    if (b.audio.busSafetyClips['left-safe'].duration < .8 || b.audio.busSafetyClips.moving.duration < .6)
      throw new Error('invalid voice track duration');
    // Capture the actual Web Audio warning bus, not speech events or the driver's relay.
    const meter = b.audio.ctx.createAnalyser(), wave = new Float32Array(meter.fftSize);
    b.audio.warningG.connect(meter);
    window.measureLoop = async (tick, kind) => {
      const a=b.audio, first=a._busSafetyAudio?.source, t0=a.ctx.currentTime;
      if (!first || first.buffer !== a.busSafetyClips[kind]) throw new Error('expected '+kind);
      let peak=0;
      const deadline=performance.now()+9000;
      do {
        await new Promise(r => setTimeout(r, 36));
        tick();
        meter.getFloatTimeDomainData(wave);
        for (const v of wave) peak=Math.max(peak,Math.abs(v));
        const next=a._busSafetyAudio?.source;
        if (next && next !== first && next.buffer===first.buffer) {
          return {kind, peak, seconds:a.ctx.currentTime-t0, duration:first.buffer.duration};
        }
      } while (performance.now()<deadline);
      throw new Error('no second clip: '+kind);
    };
    const g = b.game;
    if (g.typeKey !== 'e12') throw new Error('test needs e12; got ' + g.typeKey);
    g.ann.cancelBus(); g.ann.cancelDriverTurn();
    g.stopIdx = Math.min(g.geo.stopAt.length-1, 2);
    window.turnSounds = [];
    const tick = b.audio._busIndicatorTick.bind(b.audio);
    b.audio._busIndicatorTick = (...args) => { window.turnSounds.push(args); return tick(...args); };
  });
  await page.locator('.touch [data-a="indicatorL"]').tap();
  const turn = await page.evaluate(() => {
    const b=window.__bussim, g=b.game;
    // Set a deterministic visual-on phase for this one real game update.
    const oldNow = performance.now.bind(performance);
    const phase = Math.ceil(oldNow()/760) * 760 + 5;
    Object.defineProperty(performance,'now',{configurable:true,value:()=>phase});
    try { g.update(.025); } finally { delete performance.now; }
    return {indicator:g.input.state.indicator, audio:b.audio._busSafetyAudio?.source?.buffer===b.audio.busSafetyClips['left-safe'],
      captions:document.body.innerText, ticks:window.turnSounds.length, blink:g.blink, state:b.audio.ctx.state};
  });
  assert.equal(turn.indicator,'left');
  assert.equal(turn.audio,true);
  assert(turn.ticks > 0, 'bus indicator sound plays independently of speech: '+JSON.stringify({ticks:turn.ticks,blink:turn.blink,state:turn.state}));
  assert.doesNotMatch(turn.captions,/左转弯，请注意安全/);
  const checkLoop = info => {
    console.log('Loop:', info);
    assert(info.peak>.001, 'audible signal after warning volume slider');
    assert(info.seconds>info.duration, 'no overlap between two phrases');
    assert(info.seconds<info.duration+1.5, 'repeat promptly after the previous phrase');
  };
  checkLoop(await page.evaluate(() => {
    const g=window.__bussim.game;
    return window.measureLoop(()=>g.safetyWarnings.update(.035,{speed:4,indicator:g.input.state.indicator}),'left-safe');
  }));
  // Use the real gear interlock and actual game update with the left indicator still active.
  await page.locator('.touch [data-a="gear"][data-p="R"]').tap();
  checkLoop(await page.evaluate(() => {
    const g=window.__bussim.game;
    g.update(.025);
    if(g.input.state.gear!=='R') throw new Error('R not engaged');
    return window.measureLoop(()=>g.safetyWarnings.update(.035,{reversing:g.input.state.gear==='R'}),'reverse');
  }));
  await page.locator('.touch [data-a="indicatorL"]').tap();
  await page.locator('.touch [data-a="gear"][data-p="D"]').tap();
  const motion = await page.evaluate(() => {
    const b=window.__bussim, g=b.game, a=b.audio;
    g.update(.025);
    const stopped = !a._busSafetyAudio && g.input.state.gear==='D';
    const step = () => g.safetyWarnings.update(.1,{speed:0,indicator:'right',inside:true});
    step();
    const right = a._busSafetyAudio?.source?.buffer===a.busSafetyClips['right-safe'];
    const volume=a.vol.ambient;
    a.setVolume('ambient',0); step(); const muted=!a._busSafetyAudio;
    a.setVolume('ambient',volume); step(); const restored=!!a._busSafetyAudio;
    const warning=a._busSafetyAudio?.source;
    g.ann.announceNext('测试站','1路','终点');
    window.ongoingWarning=warning;
    return {stopped,right,muted,restored,paCoexists:!!a._narrating && warning===a._busSafetyAudio?.source,
      warningCaption:/转弯，请注意安全|车辆行驶，请注意安全|倒车请注意/.test(document.body.innerText)};
  });
  assert.deepEqual(motion,{stopped:true,right:true,muted:true,restored:true,paCoexists:true,warningCaption:false});
  await page.waitForFunction(() => window.sayCalls.some(x => x.includes('测试站')));
  const overlap=await page.evaluate(async()=>{
    const app=window.__bussim, a=app.audio, g=app.game;
    g.safetyWarnings.update(.025,{speed:0,indicator:'right'});
    const meter=a.ctx.createAnalyser(), wave=new Float32Array(meter.fftSize);
    a.warningG.connect(meter);
    let peak=0;
    for(let i=0;i<8;i++){
      await new Promise(r=>setTimeout(r,35));
      meter.getFloatTimeDomainData(wave);
      for(const v of wave) peak=Math.max(peak,Math.abs(v));
    }
    a.warningG.disconnect(meter);
    return {peak, same:window.ongoingWarning===a._busSafetyAudio?.source, pa:window.speechSynthesis.speaking, gain:a.warningG.gain.value};
  });
  console.log('Simultaneous PA (speech stub) and real WebAudio:',overlap);
  assert(overlap.same && overlap.pa && overlap.peak>.001 && overlap.gain>0 && overlap.gain<.9);
  const caption=page.locator('.bus-pa-caption');
  assert.equal(await caption.isVisible(),false,'audible station PA should not display a caption');
  await page.evaluate(()=>window.__bussim.game.ann.setVoice(false));
  await caption.waitFor({state:'visible'});
  assert.match(await caption.innerText(),/测试站/);
  const spoken=await page.evaluate(()=>window.sayCalls.filter(x=>x.trim()));
  assert.equal(spoken.length,1);
  assert.match(spoken[0],/测试站/);
  assert(!spoken.some(x=>/转弯|车辆行驶/.test(x)));
  console.log('Offline manual controls, simultaneous PA, no safety TTS or captions, muted/restored.');
  await page.evaluate(()=>window.__bussim.quitToMenu());
  await page.locator('.mm-item').filter({hasText:'模拟乘坐'}).tap();
  await page.locator('.ride-setup-actions .primary').tap();
  await page.waitForFunction(()=>window.__bussim.explore?.rideBus && !document.querySelector('#loading'));
  const passenger = await page.evaluate(async () => {
    // Reuse a scheduled vehicle in the real session. Hold conditions to measure real-time repeats.
    const app=window.__bussim, G=app.explore, b=G.rideBus, a=app.audio;
    app.renderer.setAnimationLoop(null);
    G.ann.setVoice(false);
    const i=Math.min(1,b.geo.stopAt.length-1), next=b.geo.stopAt[i];
    Object.assign(b,{s:next.s-250,stopIdx:i,blinkL:false,blinkR:true,state:'drive',v:9,curStop:null,doorT:0,_recalling:false});
    G.traffic._placeBus(b);
    G.setState('busPassenger',{bus:b});
    const s=G.state;
    Object.assign(s,{phase:'ride',_welcomePending:false,_audioPrevSlot:next.stopId});
    G.ann.cancelBus();
    const tick=()=>s.updateAudio(.035);
    tick();
    const profile=G.safetyWarnings.profile.turn;
    const info=await window.measureLoop(tick, profile==='full' ? 'right' : 'right-'+profile);
    G.togglePause(true);
    const paused=!a._busSafetyAudio && !G.safetyWarnings.bus;
    G.togglePause(false); await a.ctx.resume();
    Object.assign(b,{opsPhase:'yard-in',inService:false,_yard:{steering:{shifted:false}},v:.7});
    tick();
    const forwardSilent=!a._busSafetyAudio;
    b._yard.s=.2; tick();
    const gate=a._busSafetyAudio?.source?.buffer===a.busSafetyClips['yard-in'];
    b._yard.steering.shifted=true; tick();
    const rev=await window.measureLoop(tick,'reverse');
    b._yard=null; G.traffic._opsOpenDrop(b, {}, 'yard-dropoff'); tick();
    const parked=!a._busSafetyAudio;
    Object.assign(b,{opsPhase:'service',inService:true,state:'drive',blinkL:true,blinkR:false}); tick();
    const resumed=G.safetyWarnings.kind==='left';
    app.quitToMenu();
    return {info,rev,checks:{paused,forwardSilent,gate,parked,resumed,disposed:!a._busSafetyAudio}};
  });
  checkLoop(passenger.info); checkLoop(passenger.rev);
  assert.deepEqual(passenger.checks,{paused:true,forwardSilent:true,gate:true,parked:true,resumed:true,disposed:true});
  assert.deepEqual(unhandled, []);
  assert.deepEqual(external, []);
  console.log('Offline AI rider cabin turn and reverse, pause, vehicle parked, disposal and zero remote requests OK.');
} finally { await browser.close(); }
