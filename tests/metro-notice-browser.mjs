// Build single-file offline HTML before running. Reproducible views of actual TrainView.
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const out=process.env.NOTICE_PROOF || '/tmp/bussim-metro-notice'; await mkdir(out,{recursive:true});
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try{
const p=await b.newPage({viewport:{width:1180,height:660},isMobile:true,hasTouch:true,offline:true});
p.setDefaultTimeout(150000);
const errors=[],net=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url());});
await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'low',resolution:1,shadows:false,reflections:'off',clouds:false,timeMode:'fixed',timeOfDay:8,voiceAnnounce:false})));
const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html',import.meta.url);
await p.goto(url.href+'?debug');
await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
console.log('city ready');
await p.evaluate(async()=>{
 const b=window.__bussim, city=b.city; b.garage.stop();b.ui.closeMenu();await b.startExplore();b.renderer.setAnimationLoop(null);await document.fonts.ready;
 const g=b.explore, ops=g.metroOps, M=city.metro, h=g.metroHook, V=g.metroView;
 const S=M.stations.find(s=>s.name==='天元南大道'), d=M.stations.find(s=>s.name==='奥体中心');
 const t=ops.addPlayerTrain({lineId:6,dir:1,startStationId:S.id,mode:'CM'});
 const v=V._acquireView(t);v.setLOD(1);
 const ctx=v.canvas.getContext('2d'), fill=ctx.fillText.bind(ctx), trace=[];
 ctx.fillText=(...args)=>{trace.push(args);return fill(...args);};
 const caption={space:'train',train:t,ops,M,_trainSeen:{},_boardSid:S.id,ann:h.ann,_dest:()=> '东港'};
 caption.ann.muted=true;
 const c=document.createElement('canvas');c.id='lcd';c.width=1024;c.height=256;c.style.cssText='position:fixed;top:0;left:0;z-index:999999;width:1024px;height:256px;';
 document.body.append(c);const g2=c.getContext('2d');
 const paint=(right=false)=>{
   trace.length=0;v.update(0,ops,g.camera.position,0);
   g2.drawImage(v.canvas,0,100,1024,256,0,0,1024,256);
   if(right)g2.drawImage(v.canvas,132,532,172,42,646,14,172,42);
   return trace.map(a=>a[0]);
 };
 window.lcdTest={g,ops,t,d,v,caption,watch:h._watch,paint};
});
const apply=code=>p.evaluate(code);
const shot=name=>p.locator('#lcd').screenshot({path:out+'/'+name+'.png'});
let depart=await apply(()=>{
 const {ops,t,d,paint,watch,caption}=window.lcdTest;ops._depart(t);watch.call(caption,0);
 return {time:ops.time, until:t.pis.end, station:t.pis.stop.stationId, expected:d.id, texts:paint(), heard:caption.ann.log.at(-1)};
});
assert.equal(depart.station,depart.expected);assert.equal(depart.until-depart.time,6);
assert.match(depart.heard.zh,/下一站，奥体中心.*可换乘2号线/);
for(const t of ['下一站','奥体中心','可换乘','2 号线','本侧开门','对侧开门'])assert.ok(depart.texts.includes(t),t);
await shot('LCD-离站报站');
let normal=await apply(()=>{
 const {ops,t,paint}=window.lcdTest;ops.time=t.pis.end+.01;return paint();
});
assert.ok(normal.includes('●  已过站   ·   彩色编号为换乘线路'));
await shot('LCD-自动恢复全线图');
let approach=await apply(()=>{
 const {ops,t,caption,watch,paint}=window.lcdTest;const i=t.stopIdx, st=t.path.stops[i];
 t.d=st.d-350;t.dyn.v=12;
 ops.update(.1,{timeOfDay:8});watch.call(caption,.1);
 const right = t.aEnd?st.doorSide==='left':st.doorSide==='right';
 return {time:ops.time, end:t.pis.end, kind:t.pis.kind, texts:paint(right), heard:caption.ann.log.at(-1)};
});
assert.equal(approach.kind,'approach');assert.equal(approach.end-approach.time,7);
assert.match(approach.heard.zh,/奥体中心.*可换乘2号线/);
assert.ok(approach.texts.includes('即将到站'));assert.ok(approach.texts.includes('2 号线'));
await shot('LCD-临近到站对侧');
let again=await apply(()=>{
 const {ops,t,watch,caption,paint}=window.lcdTest;ops.time=t.pis.end+.01;ops.update(.1,{timeOfDay:8});watch.call(caption,.1);
 return {texts:paint(), count:caption.ann.log.filter(x=>['approach','depart'].includes(x.kind)).length};
});
assert.ok(again.texts.includes('●  已过站   ·   彩色编号为换乘线路'));
assert.equal(again.count,2);
assert.deepEqual(net,[]);assert.deepEqual(errors,[]);
console.log('Packaged offline browser: departure 6 s, approach 7 s, timed return, transfer and both physical cues; exactly two shared PA events.');
}finally{await b.close();}
