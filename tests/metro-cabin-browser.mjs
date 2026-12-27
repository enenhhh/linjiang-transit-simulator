// npm run build:single && CHROMIUM_PATH=… CABIN_SHOTS=… node tests/metro-cabin-browser.mjs
// 只在起点选择入口，沿实际闸机、候车区和门洞进入 4 号线。固定同一次乘车的位置，分别渲染昼夜。
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const out = process.env.CABIN_SHOTS;
if(out) await mkdir(out,{recursive:true});
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
const errors=[];
try {
  const page=await browser.newPage({viewport:{width:1120,height:630},deviceScaleFactor:1,isMobile:true,hasTouch:true,offline:true});
  page.setDefaultTimeout(180000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
  await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,quality:'low',resolution:1,shadows:false,reflections:'off',clouds:false,timeMode:'fixed',timeOfDay:8,voiceAnnounce:false,
  })));
  const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
  await page.goto(url.href+'?debug');
  await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
  const ride=await page.evaluate(async()=>{
    const b=window.__bussim;
    b.garage.stop();b.ui.closeMenu();await b.startExplore();b.renderer.setAnimationLoop(null);
    await document.fonts.ready;
    const g=b.explore,m=g.metroHook,ops=g.metroOps,V=g.metroView;
    if(navigator.onLine||!g.touch||!m||!g.enterMetroStation(g.city.metro.stations.find(s=>s.name==='东港').id,0))throw Error('启动失败');
    const tick=(dt=1/30)=>{g.time+=dt;ops.update(dt,{timeOfDay:8});g.state.update(dt,false);};
    const until=(test,sec,dt=1/30)=>{
      for(let i=0;i<sec/dt&&!test();i++)tick(dt);
      if(!test())throw Error('超时：'+test+' '+JSON.stringify(m.events.slice(-4)));
    };
    const walk=goal=>{
      if(!m.autoTo(goal,{timeout:200}))throw Error('寻路失败：'+JSON.stringify(goal));
      until(()=>!m.auto,210);
    };
    walk({kind:'platform',lineId:4,dir:1});
    until(()=>!!m._boardTrain(1),640,.2);
    walk({kind:'board',dir:1});
    const t=m.train;
    if(!m.ticket||!t||t.lineId!==4)throw Error('未通过闸机和车门');
    const origin=t.d;
    until(()=>t.state==='run'&&t.v>5,160,.1);
    // 沿实际车厢碰撞移动到过道，避免门边近景挡住镜头。
    for(let i=0;i<35&&Math.abs(m.tx)>.12;i++) {
      const a=m._lastH-Math.sign(m.tx)*Math.PI/2;
      m._trainStep(1/30,{x:Math.sin(a),z:Math.cos(a),mag:1});
    }
    const move=distance=>until(()=>t.d-origin>=distance,270,.1);
    const render=(hour,offset,pitch)=>{
      m.view='first';g.tod=hour;
      Object.assign(g.xcam,{_blendT:1,yaw:m._lastH+offset,fpPitch:pitch});
      m._avatar(0);g.state.updateCamera(.4);
      const P=g.camera.position;
      g.world.setCameraTarget(P.clone());V.prime(P);
      V.update(.1,g.camera,hour,true);
      g.world.update(.1,{timeOfDay:hour,weather:g.weather,signals:g.signals});
      V.update(.1,g.camera,hour,true);
      g.hud.bannerBar.hide();g._updateHud(.12);g.hud.drawMap(0,g._mapOpt(g.location()));
      b.renderer.render(g.scene,g.camera);
      const view=V.views.get(t.id);
      if(!view||!view.cars[m.ci].int.visible)throw Error('乘车内景未启用');
      const gl=b.renderer.getContext(),w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
      const rgb=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgb);
      // 测实际游戏帧，排除 DOM HUD；按 4 像素间隔取样，不靠主观截图估算。
      let n=0,total=0,dark=0,white=0,lights=0;
      for(let x=0;x<w;x+=4)for(let y=0;y<h;y+=4){
        const p=(y*w+x)*4,lum=(rgb[p]*.2126+rgb[p+1]*.7152+rgb[p+2]*.0722);
        n++;total+=lum;if(lum<40)dark++;if(lum>250)white++;
      }
      g.scene.traverse(o=>{if(o.isLight)lights++;});
      return {hour,mode:V.mode,y:+P.y.toFixed(2),car:m.ci,tx:+m.tx.toFixed(2),distance:Math.round(t.d-origin),
        mean:+(total/n).toFixed(1),dark:+(100*dark/n).toFixed(1),clip:+(100*white/n).toFixed(1),
        calls:b.renderer.info.render.calls,tri:b.renderer.info.render.triangles,lights};
    };
    window.cabinProof={move,render};
    return m.events.filter(e=>['tapIn','board'].includes(e.type));
  });
  console.log('board',ride);
  assert.deepEqual(ride.map(e=>e.type),['tapIn','board']);
  const stats={};
  for(const [place,distance,mode] of [['tunnel',620,'under'],['viaduct',2760,'surface']]){
    await page.evaluate(d=>window.cabinProof.move(d),distance);
    for(const [label,hour] of [['night',21],['day',12]]){
      const name=place+'-'+label;
      const s=stats[name]=await page.evaluate(h=>window.cabinProof.render(h,0,-.08),hour);
      console.log(name,s);assert.equal(s.mode,mode);assert(s.mean>5&&s.mean<245);
      if(out)await page.screenshot({path:out+'/'+name+'.png',animations:'disabled'});
    }
  }
  if(out)await writeFile(out+'/stats.json',JSON.stringify(stats,null,2));
  if(!process.argv.includes('--baseline')) {
    const night=stats['viaduct-night'];
    assert(night.mean>80 && night.dark<48,'高架夜间车内仍过暗');
    assert(stats['tunnel-night'].mean>95,'隧道车内过暗');
    for(const frame of Object.values(stats)) assert(frame.clip<6,'白色材质过曝');
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
