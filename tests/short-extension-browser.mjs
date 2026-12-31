import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const output=process.env.SHOTS||'../evidence/screens';
mkdirSync(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',
 args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({offline:true,isMobile:true,hasTouch:true,viewport:{width:1160,height:522},deviceScaleFactor:1,locale:'zh-CN'});
 const errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
 page.setDefaultTimeout(180000);
 await page.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:12,quality:'medium',resolution:1,reflections:'static',weather:'clear',difficulty:'easy',
  timeMode:'fixed',timeOfDay:8,timeScale:4,eventDay:'workday',voiceAnnounce:false,volMaster:0,controlMode:'touch',driverSeed:7331})));
 const boot=Date.now();await page.goto(new URL('../dist_single/index.html?debug',import.meta.url).href);
 await page.waitForFunction(()=>__bussim?.city&&document.querySelector('.mm-quick')&&!document.querySelector('#loading'));
 const ready=Date.now();
 const lines=await page.evaluate(()=>__bussim.city.shortBusExtensions.map(q=>{const l=__bussim.city.lines[q.line];return {id:l.id,name:l.name,n:l.stops.length,nBack:l.stopsBack.length,terminal:__bussim.city.stops[q.terminal].name,reverseStart:l.stopsBack[0]};}));
 assert.deepEqual(lines.map(l=>[l.name,l.n,l.nBack]),[['99路',14,14],['122路',15,15],['138路',9,9],['40路',12,12]]);
 await page.locator('.mm-item').filter({hasText:'出车运营'}).tap();
 for(const row of [...lines.slice(1),lines[0]]){
  await page.locator('.dp-search').fill(row.name);await page.locator('.ln-row[data-id="'+row.id+'"]').tap();
  await page.locator('.dp-dir-btn').first().tap();
  const count=await page.locator('.dp-stops > span').count();assert.equal(count,row.n);
  const names=await page.locator('.dp-stops > span').allTextContents();assert(names.some(n=>n.includes(row.terminal)));
  console.log('menu',JSON.stringify({line:row.name,n:count,terminal:row.terminal,names}));
  if(row.name==='40路'||row.name==='138路'||row.name==='99路'){
   // The map canvas paints asynchronously as the menu lays out.
   await page.waitForTimeout(250);
   await page.screenshot({path:output+'/3105-line-'+row.name.replace('路','')+'.png'});
  }
 }
 await page.locator('.dp-dir-btn').last().tap();
 await page.getByRole('button',{name:'线路起点',exact:true}).tap();
 const chosen=await page.locator('.sh-bus-mid b').textContent();
 assert(chosen.includes('12米'));
 await page.evaluate(()=>{const A=__bussim;A.garage.stop();const setter=A.renderer.setAnimationLoop.bind(A.renderer);A.renderer.setAnimationLoop=f=>{if(!f)setter(null)};});
 const start=Date.now();await page.getByRole('button',{name:'发车',exact:true}).tap();
 await page.waitForFunction(()=>__bussim.game?.phys&&__bussim.game.simClock&&!document.querySelector('#loading'));
 const enter=Date.now();
 const result=await page.evaluate(()=>{
  const g=__bussim.game;for(let i=0;i<6;i++)g.update(1/60);g.frame();
  const ops=g.traffic._ops, first=g.geo.stopAt[0].stopId;
  const F=g.cityFlow,snap=F.snapshot(),l=snap.live,conserved=l.generated===['planning','walking','waiting','bus','metro','tram','hireWait','hireRide','completed','abandoned'].reduce((n,k)=>n+(l[k]||0),0);
  return {line:g.line.name,rev:g.rev,type:g.typeKey,stops:g.geo.stopAt.length,first,name:g.city.stops[first].name,end:g.dirName(),
   compact:ops.compactSlots.length,small:ops.roster.filter(v=>v.compactPilot).map(v=>v.typeKey),excluded:ops.compactSlots.filter(s=>s.p.line.shortExtension).length,roster:ops.roster.length,
   sharedLedger:ops===F.busOps,conserved};
 });
 assert.equal(result.line,'99路');assert.equal(result.rev,true);assert.equal(result.stops,14);assert.equal(result.first,lines[0].reverseStart);assert.equal(result.name,'玉泉家园');assert.equal(result.end,'西岭公交总站');
 assert.equal(result.excluded,0);assert.equal(result.roster,5266);assert.equal(result.compact,27);assert.deepEqual(result.small,['city_electric_6m','city_electric_6m']);assert(result.sharedLedger&&result.conserved);
 console.log('drive',JSON.stringify({bootMs:ready-boot,enterMs:enter-start,...result}));
 await page.screenshot({path:output+'/3105-new-terminus.png'});
 await page.locator('#minimap-wrap').tap();
 await page.evaluate(()=>{const g=__bussim.game;g.frame()});
 await page.waitForTimeout(200);await page.screenshot({path:output+'/3105-route-map.png'});
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 console.log('PASS final mobile offline gameplay: extended new terminus and same physical/flow fleet');
}finally{await browser.close()}
