import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
 const p=await b.newPage({viewport:{width:1180,height:660},hasTouch:true,isMobile:true,offline:true});
 const errors=[], remote=[]; p.on('pageerror',e=>errors.push(e.message)); p.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url());});
 p.setDefaultTimeout(180000);
 await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'low',resolution:1,shadows:false,reflections:'off',weather:'clear',voiceAnnounce:false})));
 const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
 await p.goto(url.href+'?debug');
 await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
 await p.evaluate(()=>window.__bussim.ui.showMetroSetup());
 await p.locator('.metro-lines button').filter({hasText:'10号线'}).tap();
 await p.getByRole('button',{name:'大站快车 · 6 站'}).tap();
 assert.equal(await p.locator('.ride-line-select option').count(),5);
 await p.getByRole('button',{name:'开始驾驶'}).tap();
 await p.waitForFunction(()=>window.__bussim.metro?.train?.express);
 assert.deepEqual(await p.evaluate(()=>{const m=window.__bussim.metro;return [m.train.lineId,m.train.path.stops.length,navigator.onLine];}),[10,6,false]);
 if(process.env.LINE10_DRIVE_SHOT)await p.screenshot({path:process.env.LINE10_DRIVE_SHOT});
 await p.reload();
 await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
 const result=await p.evaluate(async()=>{
  const b=window.__bussim;
  b.garage.stop();b.ui.closeMenu();await b.startExplore();b.renderer.setAnimationLoop(null);
  const g=b.explore,m=g.metroHook;
  g.hud.bannerBar.hide();
  const report=[];
  for(const [name,start,target] of [['科教园',3,10],['西江',6,10],['机场航站楼',10,10]]){
   const S=g.city.metro.stations.find(s=>s.name===name);
   m.auto=null;
   const index=name==='机场航站楼'?S.entrances.findIndex(e=>e.label==='B口'):0;
   if(!g.enterMetroStation(S.id,index))throw Error(name+' 进站失败');
   const tick=()=>{g.time+=1/30;g.state.update(1/30,false);};
   const reach=q=>{
    if(!m.autoTo(q,{timeout:220, accessibility:false})) throw Error(name+' 寻路 '+JSON.stringify(q));
    for(let i=0;m.auto&&!m._left&&g.state.name!=='onFoot'&&i<7200;i++)tick();
    if(m.auto&&!m._left&&g.state.name!=='onFoot') throw Error(name+' 超时 '+JSON.stringify(q));
   };
   const dir=name==='机场航站楼'?-1:1;
   reach({kind:'platform',lineId:start,dir});
   if(m.cur?.lineId!==start||m.cur?.level!=='platform'||!m.ticket) throw Error(name+' 到不了原站台 '+JSON.stringify(m.cur));
   if(target!==start)reach({kind:'platform',lineId:target,dir});
   if(m.cur?.lineId!==target||m.cur?.level!=='platform'||!m.ticket)throw Error(name+' 到不了 10 号线站台 '+JSON.stringify(m.cur));
   report.push([name,S.lines,m.cur.lineId]);
   reach({kind:'exit',label:S.entrances[index].label});
   if(m.ticket||m.space==='train')throw Error(name+' 出站失败');
   for(let i=0;i<40;i++)tick();
  }
  return report;
 });
 console.log(JSON.stringify(result));assert.equal(result.length,3);assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
 console.log('Offline mobile setup and express selection; both 3-line physical transfers and terminal exit OK.');
} finally {await b.close();}
