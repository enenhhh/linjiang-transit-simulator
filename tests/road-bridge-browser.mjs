// 从触屏“出车运营”选择 4 路，定位到和平桥北口的复现坐标。其余使用游戏本身的更新与渲染。
// CHROMIUM_PATH=/usr/bin/chromium BUSSIM_HTML=dist_single/index.html node tests/road-bridge-browser.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
 const page=await browser.newPage({viewport:{width:1000,height:452},isMobile:true,hasTouch:true,offline:true});
 page.setDefaultTimeout(120000);
 const errors=[],net=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
 page.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url());});
 await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
   rev:11,quality:'medium',resolution:1,shadowQuality:'off',shadows:false,reflections:'static',
   clouds:true,viewScale:.75,voiceAnnounce:false,controlMode:'touch',timeOfDay:12,weather:'clear',
 })));
 const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
 url.search='debug';
 await page.goto(url.href); console.log('离线页载入');
 await page.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'),null,{timeout:180000});
 const id=await page.evaluate(()=>{const a=window.__bussim;a.garage.stop();a.settings.driverSeed=456789;return a.city.lines.find(l=>l.name==='4路').id;});
 console.log('主菜单'); await page.locator('.mm-item').filter({hasText:'出车运营'}).tap();
 await page.evaluate(()=>window.__bussim.garage.stop());
 await page.locator('.ln-row[data-id="'+id+'"]').tap();
 console.log('选中 4 路'); await page.getByRole('button',{name:'发车',exact:true}).tap();
 await page.waitForFunction(()=>window.__bussim.game?.traffic&&!document.querySelector('#loading'),null,{timeout:240000});
 console.log('已发车'); const info=await page.evaluate(()=>{
  const app=window.__bussim,g=app.game,c=g.city;
  app.renderer.setAnimationLoop(null);
  const j=g.traffic._routeGeo(g.line.id,g.rev).lines.find(x=>x.node===515),e=c.edges[j.edge];
  const p=c.laneCenter(e,j.dirIn,2,c.usableLength(e)-24);
  g.phys.reset(p.x,p.z,p.h,p.y,p.pitch);
  g.routeS=j.s-24;g.routeIdx=g.idxAt(g.routeS);g.stopIdx=3;g.docked=null;g.bus.nextStopId=g.nextStopId();
  g.tod=12+7/60;g.timeAuto=true;g.input.trigger('indicatorR');g.input.trigger('handbrake',true);
  const s=g.signals.nodes.get(515);
  for(let i=0;i<12;i++)g.update(.1);
  g.frame();
  return {line:g.line.name,road:e.name,turn:c.edges[j.edgeOut].name,way:j.tt,next:g.stopName(g.nextStopId()),
    distance:Math.round(g.geo.stopAt[3].s-g.routeS),cycle:s?.cycle,mobile:g.traffic.mobileFactor,stats:g.traffic.stats};
 });
 console.log('4 路驾驶位',JSON.stringify(info));
 assert.equal(info.line,'4路'); assert.equal(info.road,'滨江北路'); assert.equal(info.turn,'和平路'); assert.equal(info.way,'right');
 assert.equal(info.next,'游乐园南'); assert(Math.abs(info.distance-977)<5); assert(info.cycle>0);
 if(process.env.BRIDGE_SHOT)await page.screenshot({path:process.env.BRIDGE_SHOT,timeout:120000});
 const replay=await page.evaluate(()=>{
   const app=window.__bussim,g=app.game,t=g.traffic,s=g.signals,seen=new Set(),colors=new Set();
   let worst=0;
   for(let i=0;i<1100;i++) {
     g.update(.1);
     colors.add(s.rawState(515,10280).color);
     for (const a of t.cars) {
       if (a.jn===515 && a.mode==='turn') seen.add(a.id);
       if (a.mode==='lane' && t.endNode(a.e,a.dir)===515 && g.city.usableLength(a.e)-a.s < 15) worst=Math.max(worst,a.waitT);
     }
   }
   g.frame();return {seconds:110,entries:seen.size,colors:[...colors],worst:+worst.toFixed(2),redRuns:t.stats.redRuns};
 });
 console.log('离线触屏入口回放',JSON.stringify(replay));
 assert(replay.entries>0);assert.deepEqual(replay.colors.sort(),['green','red','yellow']);
 assert.deepEqual(errors,[]);assert.deepEqual(net,[]);
} finally {await browser.close();}

