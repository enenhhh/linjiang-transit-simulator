// npm run build:single && CHROMIUM_PATH=… node tests/metro-line6-browser.mjs [--line6|--line7|--line8|--line9] [--exit]
// --exit 抵达目标站后，继续走首个出入口刷卡出站并核对单次票价。
// 单文件离线版，触控城市通 + 自动走路（逐帧碰撞/刷卡）+ 真实运行中的两班 AI 车。仅初始出生选入口，不改闸机/车门/列车位置。
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
// --line7/8/9 复用同一套离线实乘；默认保留 6→4 回归。
const cases = [
  {line:6,from:'百合华庭东',change:'东港',to:'空港新城',next:4,dir:1,fare:3,km:'16.6',stops:13,links:5,fleet:13,terminal:true},
  {line:7,from:'弘毅道',change:'理工大学',to:'学府西',next:3,dir:-1,fare:2,km:'23.5',stops:17,links:7,fleet:14},
  {line:8,from:'滨江北路',change:'东江南岸',to:'东郊',next:5,dir:1,fare:2,km:'15.5',stops:11,links:3,fleet:10,terminal:true},
  {line:9,from:'保税区东',change:'仓储东路',to:'明珠花园',next:7,dir:1,fare:2,km:'21.6',stops:16,links:4,fleet:13,terminal:true},
];
const trip = cases.find(t=>process.argv.includes('--line'+t.line)) ?? cases[0];
const out = process.env['LINE'+trip.line+'_SHOTS'];
if (out) await mkdir(out,{recursive:true});
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist'] });
const errors = [];
try {
  const page = await browser.newPage({ viewport:{width: 1180,height:660}, hasTouch:true, isMobile:true, offline:true, deviceScaleFactor:out?1.5:1 });
  page.setDefaultTimeout(180000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=> { if (m.type()==='error') errors.push(m.text()); });
  await page.addInitScript(() => localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11, quality:'low', resolution:1, shadows:false, reflections:'off', clouds:false, timeMode:'fixed',timeOfDay:8,voiceAnnounce:false,
  })));
  const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html',import.meta.url);
  await page.goto(url.href + '?debug');
  await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
  await page.evaluate(async trip=>{
    const b=window.__bussim;
    b.garage.stop(); b.ui.closeMenu();
    await b.startExplore();
    b.renderer.setAnimationLoop(null);
    await document.fonts.ready;
    const g=b.explore, m=g.metroHook, ops=g.metroOps, phone=g.phone;
    if(!g.touch || !m || !phone || navigator.onLine) throw Error('离线触控版启动失败');
    const st=name=>g.city.metro.stations.find(s=>s.name===name);
    if(!g.enterMetroStation(st(trip.from).id,0))throw Error('无法进入车站');
    g.hud.bannerBar.hide();
    const tick=(dt=1/30)=>{
      g.time+=dt;
      ops.update(dt,{timeOfDay:8});
      g.state.update(dt,false);
    };
    const until=(test,sec,dt=1/30)=>{
      for(let i=0;i<sec/dt&&!test();i++) tick(dt);
      if(!test()) throw Error('等待超时：'+test+' / '+JSON.stringify(status()));
    };
    const walk=goal=>{
      if(!m.autoTo(goal,{timeout:200}))throw Error('找不到路线 '+JSON.stringify(goal));
      until(()=>!m.auto||g.state.name==='onFoot',210);
    };
    const status=()=>({station:m.S?.name,space:m.space,state:g.state.name,level:m.cur?.level,line:m.train?.lineId??m.cur?.lineId,
      ticket:m.ticket?.sid, fare:100-m.balance, at:m.train?.stationId, events:m.events.slice(-4), now:ops.time});
    const platform=(lineId,dir)=>{
      walk({kind:'platform',lineId,dir});
      if(m.space!=='station'||m.cur?.level!=='platform'||m.cur?.lineId!==lineId||!m.ticket)throw Error('未到达付费站台 '+JSON.stringify(status()));
      return status();
    };
    const wait=dir=>{
      until(()=>!!m._boardTrain(dir),600,.2);
      return m._boardTrain(dir).id;
    };
    const board=dir=>{
      walk({kind:'board',dir});
      if(m.space!=='train')throw Error('未上车 '+JSON.stringify(status()));
      return status();
    };
    const ride=name=>{
      const target=st(name).id;
      until(()=>m.train?.stationId===target&&m.train.doors.anyOpen&&m.train.tState>3,650,.2);
      return status();
    };
    const alight=()=>{
      const id=m.train?.id, offset=m.events.length;
      walk({kind:'alight'});
      if(m.space!=='station'||!m.events.slice(offset).some(e=>e.type==='alight'&&e.train===id&&e.station===m.S.name)) throw Error('未从真实门洞下车 '+JSON.stringify(status()));
      return status();
    };
    const draw=(dx=0,pitch=0)=>{
      if(m.space==='station') {
        m.view='first';
        const p=m.sw.per[m.cur.lineId]; g.xcam.yaw=p.F.h+dx;
      } else {
        g.xcam.yaw=m._lastH+dx;
      }
      Object.assign(g.xcam,{_blendT:1,fpPitch:pitch});
      m._avatar(0); g.state.updateCamera(.4);
      g.metroView.prime(g.camera.position);
      g.metroView.update(.1,g.camera,g.tod,true);
      g.hud.bannerBar.hide(); g._updateHud(.12);g.hud.drawMap(0,g._mapOpt(g.location()));
      b.renderer.render(g.scene,g.camera);
    };
    window.trip={trip,g,m,ops,phone,st,status,tick,until,walk,platform,wait,board,ride,alight,draw};
    window.trip.start=platform(trip.line,1);
    draw(-.38,.025);
    g.togglePhone();
  },trip);
  const shot=async name=>{if(out)await page.screenshot({path:out+'/'+name+'.png',animations:'disabled'});};
  const tap=selector=>page.locator(selector).tap({timeout:13000});
  await tap('[data-tab="lines"]');
  await tap('[data-seg="metro"]');
  await tap('[data-metro-line="'+trip.line+'"]');
  const info=await page.locator('[data-line-detail]').innerText();
  assert(info.includes(trip.km+' km'));
  assert.equal(await page.locator('[data-metro-station]').count(),trip.stops);
  assert.equal(await page.locator('[data-metro-station].is-x').count(),trip.links);
  console.log('城市通',info.slice(0,105));
  await page.evaluate(()=>{let el=document.querySelector('[data-line-detail]');while(el){el.scrollTop=0;el=el.parentElement;}});
  await shot('01-line');
  await tap('[data-act="detail-map"]');
  const map=await page.evaluate(()=>{
    const {phone,trip}=window.trip;
    phone._drawMap();
    return [phone._tab,phone._metroLineId,phone._metroTrains([trip.line]).length,phone.mapCanvas.width];
  });
  console.log('map',map);
  assert.deepEqual(map.slice(0,3),['map',trip.line,trip.fleet]);assert.ok(map[3]>100);
  await shot('02-map');
  const plans=await page.evaluate(()=>{
    const {phone,st,trip}=window.trip;
    phone._setTab('nav');phone._chooseMetroDest(st(trip.to).id);phone._planRoute();
    const i=phone._plans.findIndex(p=>p.sig==='m'+trip.line+'>m'+trip.next);
    if(i>=0)phone._selectPlan(i);
    return phone._plans.map(p=>p.sig);
  });
  console.log('plans',plans);assert.ok(plans.includes('m'+trip.line+'>m'+trip.next));
  await shot('03-transfer-plan');
  await page.evaluate(()=>window.trip.g.togglePhone());
  const start=await page.evaluate(()=>window.trip.start);console.log('walk to',trip.line,start);
  assert.equal(start.station,trip.from);
  const train=await page.evaluate(()=>window.trip.wait(1));console.log('train',train);
  await page.evaluate(()=>window.trip.draw(-.38,.025));await shot('04-platform');
  const got=await page.evaluate(()=>window.trip.board(1));console.log('board',got);
  assert.equal(got.line,trip.line);
  await page.evaluate(()=>{const t=window.trip;t.until(()=>t.m.train.state==='run'&&t.m.train.v>7,120,.1);t.draw(.08,.04);});
  await shot('05-train');
  const arrival=await page.evaluate(()=>window.trip.ride(window.trip.trip.change));console.log('arrival',arrival);
  await page.evaluate(()=>window.trip.draw(-1.25,.03));await shot('06-'+trip.change);
  const change=await page.evaluate(()=>window.trip.alight());console.log('change',change);
  assert.equal(change.station,trip.change);assert.equal(change.line,trip.line);
  const terminalInfo=await page.evaluate(()=>{ const t=window.trip; t.draw(-.18,.05); return t.m.rightPanel(t.g); });
  if(trip.terminal)assert.match(terminalInfo,/终到清客/); await shot('07-transfer');
  const next=await page.evaluate(()=>window.trip.platform(window.trip.trip.next,window.trip.trip.dir));console.log('walk to',trip.next,next);assert.equal(next.ticket,start.ticket);
  await page.evaluate(()=>window.trip.draw(-.27,.03));await shot('08-line'+trip.next);
  const second=await page.evaluate(()=>{const t=window.trip;t.wait(t.trip.dir);return t.board(t.trip.dir);});
  assert.equal(second.line,trip.next);
  const air=await page.evaluate(()=>{const t=window.trip;t.ride(t.trip.to);return t.alight();});console.log('air',air);
  assert.equal(air.station,trip.to);assert.equal(air.ticket,start.ticket);
  const journey=await page.evaluate(()=>window.trip.m.events.filter(e=>['board','alight','tapIn','tapOut'].includes(e.type)).map(e=>[e.type,e.station,e.line]));
  assert.deepEqual(journey,[['tapIn',trip.from,undefined],['board',trip.from,trip.line],['alight',trip.change,trip.line],['board',trip.change,trip.next],['alight',trip.to,trip.next]]);
  console.log('单次进闸，'+trip.line+' 号线至'+trip.change+'换乘 '+trip.next+' 号线至'+trip.to+'，全程通过。');
  if(process.argv.includes('--exit')) {
    const end=await page.evaluate(()=>{const t=window.trip;t.walk({kind:'exit',label:t.m.S.entrances[0].label});return t.status();});
    console.log('exit',end);
    assert.equal(end.state,'onFoot');
    assert.equal(end.ticket,undefined);
    assert.equal(end.fare,trip.fare);
    assert.equal(await page.evaluate(()=>window.trip.m.events.filter(e=>e.type==='tapOut').length),1);
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
