// From real touch picker to both doors and the staffed information counter.
// Fixed-step input replays exercise OnFootState, camera, geometry and HUD. Traffic
// is frozen for deterministic routes. Ten cache eviction cycles check WebGL ownership.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const dir=process.argv[2]||'dist/hall-walk';
mkdirSync(dir,{recursive:true});
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
const results=[];
try {
  for(const id of ['hsr','t1']){
    const p=await b.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,offline:true,deviceScaleFactor:1});
    p.setDefaultTimeout(180000);
    const errors=[];
    p.on('pageerror',e=>{console.error(e);errors.push(e.message)});
    p.on('console',m=>{if(m.type()==='error'){console.error(m.text().slice(0,220));errors.push(m.text().slice(0,220))}});
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
    await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'medium',resolution:1,viewScale:.75,shadows:false,shadowQuality:'off',reflections:'static',voiceAnnounce:false,volMaster:0,timeMode:'fixed',timeOfDay:11,driverSeed:365102})));
    await p.goto(pathToFileURL(resolve('dist_single/index.html'))+'?debug');
    await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
    await p.evaluate(()=>__bussim.garage.stop());
    await p.locator('.mm-spawn-entry').tap();
    await p.locator('.sp-result').filter({hasText:id==='hsr'?'高铁站 · 南广场':'临江机场 T1'}).first().tap();
    await p.locator('.sp-go:enabled').waitFor({timeout:20000});
    await p.screenshot({path:dir+'/'+id+'-map.png'});
    await p.locator('.sp-go').tap();
    await p.waitForFunction(()=>window.__bussim.explore);
    const first=await p.evaluate(()=>{
      const B=__bussim,g=B.explore,r=g.renderer,w=g.world;
      r.setAnimationLoop(null);w.freezeStream=true;
      const site=w.halls.current;
      if(!site||!site.detailed||!g.spawnPoint)throw Error('spawn unavailable '+JSON.stringify(g.spawnPoint));
      const h=site.h,body=g.player;
      if(Math.hypot(g.camera.position.x-body.x,g.camera.position.z-body.z)>10)throw Error('first frame camera');
      const coords=pt=>({x:(pt.x-h.x)*h.c-(pt.z-h.z)*h.s,z:(pt.x-h.x)*h.s+(pt.z-h.z)*h.c});
      const dt=1/40, tick=()=>{
        g.state.update(dt,false);
        w.setCameraTarget(body);
        w.halls.update(body,true,false,dt,0);
        g.state.updateCamera(dt);
        const a=coords(body),v=coords(g.camera.position);
        if(Math.abs(a.z)<1&&site.gate.slide[a.x<0?0:1]<.99)throw Error('shut door at threshold');
        if(!Number.isFinite(v.x+v.z))throw Error('camera');
        if(g.camera.position.y>h.height-.1&&v.z<-.3)throw Error('through roof');
        window.ticks++;
      };
      function draw(){
        g._updateHud(.12);r.render(g.scene,g.camera);
        const gl=r.getContext();if(gl.isContextLost()||gl.getError())throw Error('WebGL');
      }
      function walk(x,z){
        const a=coords(body),dx=x-a.x,dz=z-a.z;
        g.xcam.yaw=body.h=h.rot+Math.atan2(dx,dz);
        g.input.joy.active=true;g.input.joy.y=-1;g.input.joy.x=0;
        let left=Infinity;
        for(let j=0;j<600;j++){
          tick();const q=coords(body);left=Math.hypot(x-q.x,z-q.z);
          if(left<1.025)break;
        }
        g.input.joy.active=false;g.input.joy.y=0;
        for(let j=0;j<23;j++)tick();
        const v=coords(body);
        if(Math.hypot(v.x-x,v.z-z)>.33)throw Error('blocked '+JSON.stringify({x,z,v}));
      }
      Object.assign(window,{ticks:0,g,r,w,h,site,body,coords,walk,tick,draw});draw();
      return {spawn:g.spawnPoint.hall,coords:coords(body),mode:g.mode,ready:site.detailed};
    });
    console.log(first);assert.equal(first.spawn,id);
    await p.screenshot({path:dir+'/'+id+'-spawn.png'});
    const steps=await p.evaluate(()=>{
      walk(h.gap,-7.25);
      if(!w.halls.inside)throw Error('outside');
      const out=[coords(body)];
      g.state.view='first';walk(0,-7.25);walk(0,-10.23);
      g.xcam.fpPitch=0;draw();
      out.push(coords(body));
      return out;
    });
    console.log('enter',steps);
    await p.locator('.xp-btn[data-a="interact"]').filter({hasText:'查换乘'}).first().tap({timeout:10000});
    const info=await p.evaluate(()=>g.state.rightPanel());
    assert.match(info,/地面换乘/);assert.match(info,id==='t1'?/机场快线/:/社区33/);
    await p.screenshot({path:dir+'/'+id+'-info.png'});
    await p.locator('.xp-btn[data-a="interact"]').filter({hasText:'收起'}).first().tap({timeout:10000});
    assert.equal(await p.evaluate(()=>g.state.rightPanel()),'');
    const end=await p.evaluate(()=>{
      walk(0,-7.25);walk(-h.gap,-7.25);walk(-h.gap,10);
      draw();
      return {coordinates:coords(body),inside:w.halls.inside,ticks,guide:g.state.rightPanel()};
    });
    assert(!end.inside&&!end.guide);console.log('exit',end);
    const memory=await p.evaluate(()=>{
      const rec=[],t0=performance.now(),cam=g.camera;
      const pt=(x,z,y=0)=>new __bussim.THREE.Vector3(h.x+x*h.c+z*h.s,y,h.z-x*h.s+z*h.c);
      cam.position.copy(pt(2,-3,1.7));cam.lookAt(pt(0,-17,2));cam.updateMatrixWorld(true);
      const gl=r.getContext();
      for(let i=0;i<11;i++){
        w.halls.update(pt(2,220),true,false,.1,0);
        if(site.base.children.length||site.full.children.length||site.mat||site.active)throw Error('eviction');
        const release={...r.info.memory};
        w.halls.update(pt(h.gap,119),true,false,.04,0);
        for(let i=0;i<60&&!site.detailed;i++) w.halls.update(pt(h.gap,29),true,false,.025,0);
        if(!site.detailed)throw Error('incremental loading');
        w.halls.update(pt(2,-3),true,false,.1,0);
        r.render(g.scene,cam);
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
        if(gl.getError()||gl.isContextLost())throw Error('GL after reload');
        rec.push({release,back:{...r.info.memory}});
      }
      return {rec,elapsed:performance.now()-t0};
    });
    console.log('cycles',memory.rec[1],memory.rec.at(-1));
    assert.deepEqual(memory.rec[1],memory.rec.at(-1));
    assert.deepEqual(errors,[]);
    results.push({id,first,steps,end,memory,errors});
    writeFileSync(dir+'/walk.json',JSON.stringify(results,null,2));await p.close();
  }
}finally{await b.close()}
