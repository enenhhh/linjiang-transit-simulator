// npm run build:single && CHROMIUM_PATH=... LCD_SHOTS=... node tests/metro-lcd-browser.mjs
// 真实离线乘车：只选择进站口，走过闸机、等候两种交路的列车，核对车载纹理和门顶实景。
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const out=process.env.LCD_SHOTS;
if(out) await mkdir(out,{recursive:true});
const html=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try {
  for (const fast of [true,false]) {
    const page=await browser.newPage({viewport:{width:1536,height:864},hasTouch:true,isMobile:true,offline:true});
    const errors=[],remote=[];
    page.setDefaultTimeout(180000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
    page.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url());});
    await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
      rev:11,quality:'low',resolution:1,shadows:false,reflections:'off',clouds:false,timeMode:'fixed',timeOfDay:8,voiceAnnounce:false,
    })));
    await page.goto(html.href+'?debug');
    await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
    const ride=await page.evaluate(async fast=>{
      const b=window.__bussim;
      b.garage.stop(); b.ui.closeMenu(); await b.startExplore();
      b.renderer.setAnimationLoop(null); await document.fonts.ready;
      const g=b.explore,m=g.metroHook,ops=g.metroOps,V=g.metroView,M=g.city.metro;
      const start=M.stations.find(s=>s.name===(fast?'西环路':'滨江西'));
      if(navigator.onLine||!g.touch||!m||!g.enterMetroStation(start.id,0))throw Error('启动失败');
      const tick=(dt)=>{g.time+=dt;ops.update(dt,{timeOfDay:8});g.state.update(dt,false);};
      const until=(test,sec=200,dt=1/30)=>{
        for(let i=0;i<sec/dt&&!test();i++)tick(dt);
        if(!test())throw Error('超时：'+test+' / '+JSON.stringify(m.events.slice(-4)));
      };
      const walk=goal=>{
        if(!m.autoTo(goal,{timeout:200}))throw Error('寻路失败：'+JSON.stringify(goal));
        until(()=>!m.auto);
      };
      walk({kind:'platform',lineId:10,dir:1});
      until(()=>m._boardTrain(1)?.express===fast,1100,.2);
      walk({kind:'board',dir:1});
      const t=m.train;
      if(!m.ticket||!t||t.lineId!==10||t.express!==fast)throw Error('未登上指定交路');
      until(()=>t.state==='run' && t.pis?.kind==='depart',120);
      const v=V.trainMesh(t)||V._acquireView(t),ctx=v.canvas.getContext('2d');
      const fill=ctx.fillText.bind(ctx),text=[];
      ctx.fillText=(...a)=>{text.push(a[0]);return fill(...a);};
      const lcd=document.createElement('canvas');lcd.id='lcd';lcd.width=1024;lcd.height=256;
      lcd.style.cssText='position:fixed;top:0;left:0;z-index:999999;width:1024px;height:256px;';
      document.body.append(lcd);
      const paint=()=>{
        text.length=0;v.setLOD(1);v.update(0,ops,g.camera.position,ops.time);
        lcd.getContext('2d').drawImage(v.canvas,0,100,1024,256,0,0,1024,256);
        return {texts:text.slice(),name:M.stations[t.nextStop.stationId].name,notice:t.pis?.kind,time:ops.time,until:t.pis?.end};
      };
      window.lcdRide={b,g,m,t,v,ops,V,until,paint,lcd};
      return {events:m.events.filter(e=>e.type==='tapIn'||e.type==='board').map(e=>e.type),stops:t.path.stops.length,depart:paint()};
    },fast);
    const label=fast?'express':'local';
    console.log(label,ride.events,ride.stops,ride.depart.name);
    assert.deepEqual(ride.events,['tapIn','board']);
    assert.equal(ride.stops,fast?6:21);
    assert.equal(ride.depart.name,'西江');
    assert.equal(ride.depart.notice,'depart');
    for (const s of ['西江 · 临江西站','临江西站','C口  /  Exit C','5 号线','6 号线','本侧开门','对侧开门',fast?'快车':'普车']) assert.ok(ride.depart.texts.includes(s),s);
    const shot=async name=>{if(out) await page.locator('#lcd').screenshot({path:out+'/'+label+'-'+name+'.png'});};
    await shot('departure');
    const route=await page.evaluate(()=>{
      const {t,until,ops,paint}=window.lcdRide;
      const end=t.pis.end, from=t.path.stops[t.stopIdx-1].d;
      until(()=>ops.time>end && t.d>from+(t.nextStop.d-from)*.48,360,.2);
      return paint();
    });
    assert.ok(route.texts.includes('西江 · 临江西站')&&!route.texts.includes('可换乘'));
    assert.equal(route.texts.includes('快车不停靠'),fast);
    assert.ok(route.texts.includes(fast?'大站快车 · 全线停靠 6 站':'全线 21 站 · 站站停靠'));
    await shot('map');
    const approach=await page.evaluate(()=>{
      const {t,until,paint}=window.lcdRide;
      until(()=>t.pis?.kind==='approach',360,.2);return paint();
    });
    for (const s of ['即将到站','西江 · 临江西站','C口  /  Exit C','可换乘','5 号线','6 号线']) assert.ok(approach.texts.includes(s),s);
    await shot('arrival');
    const arrived=await page.evaluate(()=>{
      const {t,until,paint}=window.lcdRide;
      until(()=>t.state==='dwell'&&t.doors.anyOpen&&t.tState>3,100,.1);return paint();
    });
    assert.equal(arrived.name,'西江');assert.ok(arrived.texts.includes('本站')&&!arrived.texts.includes('可换乘'));
    await shot('station');
    // Also start a real service one stop before each airport terminal.
    const airport=await page.evaluate(fast=>{
      const {g,ops,V,lcd}=window.lcdRide;
      const lineId=fast?10:4, start=fast?'万象城':'空港新城';
      const startStationId=g.city.metro.stations.find(s=>s.name===start).id;
      const t=ops.addPlayerTrain({lineId,dir:1,startStationId,mode:'CM',express:fast});
      const v=V._acquireView(t),ctx=v.canvas.getContext('2d'),text=[],draw=ctx.fillText.bind(ctx);
      ctx.fillText=(...a)=>{text.push(a[0]);return draw(...a);};
      ops._depart(t);v.setLOD(1);v.update(0,ops,g.camera.position,ops.time);
      lcd.getContext('2d').drawImage(v.canvas,0,100,1024,256,0,0,1024,256);
      return text;
    },fast);
    assert.ok(airport.includes('B口出站换乘 '+(fast?4:10)+' 号线'));
    assert.ok(airport.includes('换乘需重新进站')&&!airport.includes('可换乘'));
    await shot('airport');
    if(out) {
      await page.evaluate(()=>{
        const {b,g,m,t,v,V,lcd}=window.lcdRide;
        lcd.remove();g.hud.el.style.display='none';g.hud.bannerBar.hide();
        for(const e of document.querySelectorAll('.xp-joystick,.touch-controls'))e.style.display='none';
        m.view='first';m._avatar(0);g.state.updateCamera(.4);
        const car=v.cars[2];v.root.updateMatrixWorld(true);
        const side=(t.aEnd?t.doorSide==='left':t.doorSide==='right')?1:-1;
        const a=car.int.geometry.attributes,z=[];
        for(let i=0;i<a.emit.count;i++)if(a.emit.getX(i)===23&&a.position.getX(i)*side>0)z.push(a.position.getZ(i));
        const zs=[...new Set(z)].sort((a,b)=>a-b);
        const door=(zs[2]+zs[3])/2-side*.76*(2*(646+86)/1024-1);
        const world=(x,y,z)=>car.body.localToWorld(g.camera.position.clone().set(x,y,z));
        const cam=g.camera;
        cam.position.copy(world(.29*side,2.72,door+.27*side));
        cam.up.copy(world(0,1,0).sub(world(0,0,0)).normalize());
        cam.lookAt(world(1.115*side,2.92,door+.035*side));
        cam.fov=72;cam.updateProjectionMatrix();cam.layers.enable(1);
        g.world.setCameraTarget(cam.position.clone());V.prime(cam.position);V.update(.1,cam,8,true);
        g.world.update(.1,{timeOfDay:8,weather:g.weather,signals:g.signals});
        V.update(.1,cam,8,true);
        b.renderer.render(g.scene,cam);
      });
      await page.screenshot({path:out+'/'+label+'-cabin.png'});
    }
    assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
    await page.close();
  }
  console.log('Line 10 mobile passenger journeys: real local/express boarding, 21/6 stops, West hub, timed notices and map recovery OK.');
} finally { await browser.close(); }
