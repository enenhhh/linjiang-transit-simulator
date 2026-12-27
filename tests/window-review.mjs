// npm run build:single && CHROMIUM_PATH=… CABIN_SHOTS=… node tests/window-review.mjs
// 只在起点选择入口，沿实际闸机、候车区和门洞进入 4 号线。固定朝向，检查车窗暗部和灯带掠过。
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const out = process.env.CABIN_SHOTS || 'window-shots';
if(out) await mkdir(out,{recursive:true});
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
const errors=[];
try {
  const page=await browser.newPage({viewport:{width:800,height:390},deviceScaleFactor:2.6,isMobile:true,hasTouch:true,offline:true});
  page.setDefaultTimeout(180000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
  await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,quality:'medium',resolution:1,shadows:false,reflections:'off',clouds:false,timeMode:'fixed',timeOfDay:8,voiceAnnounce:false,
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
    window.cabinProof={move,render,m,g,t,V,b,ops,tick,origin};
    return m.events.filter(e=>['tapIn','board'].includes(e.type));
  });
  console.log('board',ride);
  assert.deepEqual(ride.map(e=>e.type),['tapIn','board']);

  const frames=[];
  for(const [name,dist,z] of [['tunnel',620,2.3],['side',625,0],
     ...[629,630,631,632,633,634,666,667,668,669,670,671,672].map(d=>['pass'+d,d,2.3]),
     ['portal',2910,2.3],['surface',3350,2.3]]){

    let r=await page.evaluate(({dist,z})=>{
     const {move,render,m,g,t,V,b,ops,tick,origin}=window.cabinProof;
     if(dist>628 && dist<700) {
       if(dist-(t.d-origin)>4) move(dist-3);
       for(let i=0;i<200&&t.d-origin<dist;i++) tick(.008);
     }else move(dist);
     m.seat=null;m.ta=29.62-z;m.tx=-.62;m.vl.x=m.vl.z=0;
     m._trainStep(0,{x:0,z:0,mag:0});
     m._lastH=m.pose.heading;
     const info=render(12,Math.PI/2+.18,-.13);
     const gl=b.renderer.getContext();
     const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
     const pixel=new Uint8Array(4);
     gl.readPixels(Math.floor(w*.496),Math.floor(h*.485),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
     // 仅统计门窗内部，排除窗框和中间立柱。
     const strip=new Uint8Array(4*64*72);
     const countWhite=x=>{
       gl.readPixels(Math.floor(w*x)-32,Math.floor(h*.55)-36,64,72,gl.RGBA,gl.UNSIGNED_BYTE,strip);
       let count=0;
       for(let i=0;i<strip.length;i+=4) if(strip[i]>190 && strip[i+1]>190 && strip[i+2]>190)count++;
       return count;
     };
     return {left:countWhite(.498),right:countWhite(.625),pixel:[...pixel],info,dpr:b.renderer.getPixelRatio(),aa:gl.getContextAttributes().antialias,
       s:t.path.pointAt(t.d-27).s,dir:t.dir,a:t.aEnd, k:V.mats.det.userData.tunnelK?.value,
       image:b.renderer.domElement.toDataURL('image/jpeg',.95)};
    },{dist,z});
    let {image,...info}=r; console.log(name,JSON.stringify(info));
    frames.push({name,...info});
    await writeFile(out+'/'+name+'.jpg',Buffer.from(image.split(',')[1],'base64'));
  }
  console.log(errors);assert.deepEqual(errors,[]);
  assert.equal(frames[0].k,1);
  assert.deepEqual(frames[0].pixel.slice(0,3),[0,0,0]);
  assert.equal(frames[0].dpr,1.85);
  const lit=frames.filter(f=>f.name.startsWith('pass'));
  const right=lit.findIndex(f=>f.right>90),left=lit.findIndex(f=>f.left>90);
  assert(right>=0 && left>right,'灯光按顺序穿过两扇车门');
  assert.equal(frames[0].left+frames[0].right,0);
  assert.equal(frames.at(-1).k,0);
  assert.equal(frames.at(-1).info.mode,'surface');
}finally{await browser.close()}
