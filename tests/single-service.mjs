import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
  const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  const errors=[], remote=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url())});
  await p.goto(new URL('../dist_single/index.html?debug',import.meta.url).href);
  await p.waitForFunction(()=>window.__bussim?.city && document.querySelector('.mm-quick'),null,{timeout:180000});
  const trips=await p.evaluate(()=>{
    const {ui,garage}=window.__bussim;
    garage.stop();
    ui._menuDispatch();
    const results=[garage._want];
    document.querySelectorAll('.ln-row')[1].click();
    results.push(garage._want);
    document.querySelectorAll('.dp-dir-btn')[1].click();
    results.push(garage._want);
    return results.map(w=>[w.lineName,w.trip.origin,w.trip.destination]);
  });
  console.log('Garage:',trips);
  assert.notEqual(trips[0][0],trips[1][0]);
  assert.notDeepEqual(trips[0].slice(1),trips[1].slice(1));
  assert.notDeepEqual(trips[1].slice(1),trips[2].slice(1));
  await p.evaluate(async()=>{
    const b=window.__bussim;
    Object.assign(b.settings,{quality:'low',resolution:.5,shadows:false,reflections:'off',clouds:false});
    b.ui.closeMenu(); await b.startExplore();
    const G=b.explore; G.togglePause(true); G.togglePhone();
  });
  const result=await p.evaluate(()=>{
    const {city,explore:G}=window.__bussim;
    const click=s=>document.querySelector(s).click();
    const fill=(s,v)=>{const el=document.querySelector(s); el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));};
    click('.tp-quick');fill('[data-dest]',city.stops[10].name);click('[data-suggest-stop]');
    const plans=G.phone._plans.length;
    click('[data-tab=lines]');fill('[data-filter]',city.stops[10].name);
    const count=document.querySelectorAll('.tp-line-row').length;
    G.togglePhone(); G.togglePause(false);
    G.enterMetroStation(city.metro.stations[0].id,0);
    const R=G.metroHook;
    const labels=R.sw.kiosks.filter(k=>!k.closed).map(k=>{G.action('bike');return R.guide?.text});
    return {plans,count,labels};
  });
  console.log(result);
  assert(result.plans && result.count && result.count<121 && result.labels.length && result.labels.every(s=>s?.includes('口')));
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
  console.log('Single HTML offline check OK');
} finally {await browser.close();}
