// Replay a moving target against the real street batch and the loaded chunk index.
// Times cover JS selection/buffer writes only, not a rendered frame or the GPU.
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {writeFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const dir=process.argv[2]||'dist/street-stream';
mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try {
 const p=await browser.newPage({offline:true,isMobile:true,hasTouch:true,viewport:{width:844,height:390},deviceScaleFactor:2});
 p.setDefaultTimeout(180000);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
 await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'medium',resolution:1,viewScale:.75,shadows:false,shadowQuality:'off',reflections:'static',timeMode:'fixed',timeOfDay:12,volMaster:0,voiceAnnounce:false})));
 await p.goto(pathToFileURL(resolve('dist_single/index.html')).href+'?debug');
 await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
 await p.evaluate(()=>__bussim.garage.stop());
 await p.locator('.mm-spawn-entry').tap();
 await p.locator('.sp-result').filter({hasText:'和平路 · 沿街商铺'}).first().tap();
 await p.locator('.sp-go:enabled').tap();
 await p.waitForFunction(()=>window.__bussim.explore);
 const result=await p.evaluate(()=>{
   const B=__bussim,g=B.explore,w=g.world,f=w.streetFronts;
   g.renderer.setAnimationLoop(null);
   const origin=g.spawnPoint;
   if(!origin||Math.hypot(origin.x+2514,origin.z+740)>30)throw Error('street start');
   const m=f.mesh,geo=m.geometry,buf=geo.attributes.position,tex=m.material.map;
   const point=new B.THREE.Vector3(-2506,0,-700);
   w.prime(point,640,true);
   let peak=0,n=0,swaps=0,active=0,reconsidered=0;
   const times=[],changes=[];
   for(let pass=0;pass<8;pass++){
     for(let step=0;step<1200;step++){
       point.z=pass%2?-400-step*.5:-1000+step*.5;
       w.setCameraTarget(point);
       const version=buf.version,last=f.lastZ;
       const t=performance.now();f.update(w,pass>3?.9:0,false);
       const dt=performance.now()-t;
       times.push(dt);n++;
       if(last!==f.lastZ)reconsidered++;
       if(buf.version!==version){swaps++;changes.push(dt)}
       if(m.visible){
         if(m.geometry!==geo||m.material.map!==tex||geo.attributes.position!==buf)throw Error('buffer replaced');
         if(f.count>12||geo.drawRange.count>7200||geo.drawRange.count%3!==0||f.members.size!==f.count)throw Error('batch bound');
         peak=Math.max(peak,geo.drawRange.count/3);
         active=Math.max(active,f.count);
       }
       if(step%200===0){
         f.update(w,0,true);if(m.visible)throw Error('underground');
         f.update(w,0,false);
       }
     }
   }
   const stats=a=>{a.sort((a,b)=>a-b);return {mean:+(a.reduce((v,t)=>v+t,0)/a.length).toFixed(4),p95:+a[Math.floor(a.length*.95)].toFixed(3),p99:+a[Math.floor(a.length*.99)].toFixed(3),max:+a.at(-1).toFixed(3)}};
   return {start:origin.name,steps:n,distanceMetres:n/2,reconsidered,swaps,peakTriangles:peak,peakFacades:active,jsMs:stats(times),writeMs:stats(changes)};
 });
 console.log(result,errors);
 assert.equal(result.peakFacades,12);assert(result.peakTriangles>0&&result.peakTriangles<=2400);
 assert(result.swaps>60&&result.swaps<result.reconsidered&&result.reconsidered<result.steps*.2);
 assert.deepEqual(errors,[]);
 writeFileSync(dir+'/stream.json',JSON.stringify({result,errors},null,2)+'\n');
}finally{await browser.close()}
