// npm run build:single && CHROMIUM_PATH=... BUS_WRAP_SHOTS=... node tests/bus-liveries-browser.mjs
import assert from 'node:assert/strict';
import { CITY_WRAPS } from '../src/bus_liveries.js';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';
const shots=process.env.BUS_WRAP_SHOTS;
if(shots) await mkdir(shots,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
  const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,deviceScaleFactor:1.5,offline:true});
  p.setDefaultTimeout(150000);
  const errors=[],remote=[];
  p.on('pageerror',e=>{console.error(e);errors.push(e.message);});
  p.on('console',m=>{if(m.type()==='error'||m.text().includes('[garage]'))errors.push(m.text());});
  p.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url());});
  await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({
    rev:11,quality:'medium',resolution:1.15,shadows:false,reflections:'off',clouds:false,
    timeMode:'fixed',timeOfDay:10,weather:'clear',voiceAnnounce:false,
  })));
  const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
  url.search='debug'; await p.goto(url.href,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>window.__bussim?.city && !!document.querySelector('.mm-quick'));
  const shot=async name=>{if(shots) await p.screenshot({path:shots+'/'+name+'.png',animations:'disabled'});};
  const tap=sel=>p.locator(sel).tap();
  const busId=()=>p.evaluate(()=>window.__bussim.garage.bus.userData.wrapId);
  const select=p.locator('.dp-wrap-options');
  const fit=async sel=>{const r=await p.locator(sel).boundingBox(),v=p.viewportSize();assert(r&&r.x>=0&&r.y>=0&&r.x+r.width<=v.width+1&&r.y+r.height<=v.height+1,JSON.stringify({sel,r,v}));};
  await p.locator('.mm-item').filter({hasText:'出车运营'}).tap();
  await tap('.ln-row[data-id="0"]');
  await fit('.sh-wrap'); await fit('.sh-foot .primary');
  await shot('dispatch');
  await tap('.sh-wrap');
  assert.equal(await busId(),'river');
  await fit('.dp-wrap-options');await fit('.dp-preview');await fit('.dp-head');
  await p.evaluate(async()=>{await document.fonts.ready;window.__bussim.garage._zoomNow=1.24;window.__bussim.garage._focusNow=.5;});
  await shot('river');
  await tap('.dp-preview-arrow:last-child');await tap('.dp-preview-arrow:first-child');
  assert.equal(await busId(),'river');
  for (const campaign of CITY_WRAPS) {
    assert.equal(await select.locator('option[value="'+campaign.id+'"]').count(),1);
  }
  for(const id of [...CITY_WRAPS.map(w=>w.id),'soda','books','tram','aero','plain','star']) {
    await select.selectOption(id);
    const label=await select.evaluate(el=>el.selectedOptions[0].textContent);
    assert(label.length<=12,label+' 避免横屏手机的选择器溢出');
    assert.equal(await busId(),id);
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('bussim.settings.v1')).wrapByLine[0]),id);
    if(shots){await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await shot(id);}
  }
  await select.selectOption('dental');
  await p.setViewportSize({width:375,height:812});
  await fit('.dp-wrap-options');await fit('.dp-preview');await fit('.dp-head');await shot('portrait');
  await p.setViewportSize({width:844,height:390});
  await select.selectOption('star');
  await tap('.dp-inspect');
  await tap('.ln-row[data-id="3"]');
  assert.equal(await busId(),'plain');
  await tap('.ln-row[data-id="0"]');
  assert.equal(await busId(),'star');
  await tap('.sh-foot .primary');
  await p.waitForFunction(()=>window.__bussim?.game?.mesh && !document.querySelector('#loading'));
  const status=await p.evaluate(()=>{
    const {game:g,renderer:r}=window.__bussim;
    r.setAnimationLoop(null);
    for(let i=0;i<5;i++)g.update(1/30);
    return {drive:g.mesh.userData.wrapId,line:g.line.name,ai:g.traffic.buses.map(b=>[b.id,b.typeKey,b.wrapId,b.mesh?.userData.wrapId])};
  });
  console.log(status);assert.equal(status.drive,'star');assert.equal(status.line,'1路');
  assert(status.ai.some(b=>b[2]==='plain'));assert(status.ai.some(b=>b[2]!=='plain'));
  for(const [,type,id,shown] of status.ai)if(shown)assert.equal(shown,id,type);
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
  console.log('Offline garage touchscreen, wrap picker, saved per-line selection and drive OK.');
} finally {await browser.close();}
