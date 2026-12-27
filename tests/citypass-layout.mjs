// npm run build:single && CHROMIUM_PATH=/path/to/chromium CITYPASS_SHOTS=/tmp/ux node tests/citypass-layout.mjs
// Exercises the shipped offline entry with the city's own lines, stops, timetables and planner.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const url = process.env.BUSSIM_HTML ? pathToFileURL(process.env.BUSSIM_HTML) : new URL('../dist_single/index.html', import.meta.url);
url.search = 'debug';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport:{ width:844,height:390 }, hasTouch:true, isMobile:true, deviceScaleFactor:1.5 });
  const problems = [];
  page.setDefaultTimeout(135000);
  if (process.env.CITYPASS_SHOTS) await mkdir(process.env.CITYPASS_SHOTS,{recursive:true});
  page.on('pageerror',e=>problems.push(e.message));
  page.on('request',r=>{ if (/^https?:/.test(r.url())) problems.push(r.url()); });
  await page.context().setOffline(true);
  page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,300))});
  page.on('pageerror',e=>console.log(e.message.slice(0,300)));
  await page.addInitScript(()=>{
    localStorage.setItem('bussim.settings.v1',JSON.stringify({quality:'low',resolution:.58,
      shadows:false,reflections:'off',clouds:false,volMaster:0,timeMode:'fixed',timeOfDay:10,rev:11}));
  });
  await page.goto(url.href,{timeout:120000});

  await page.waitForFunction(()=>window.__bussim?.city && document.querySelector('.mm-quick'), null, { timeout:180000 });
  const one = s=>page.locator(s).first();
  const tap = s=>one(s).tap();
  const resize = async (width,height)=>{
    await page.setViewportSize({width,height});
    await page.waitForFunction(([w,h])=>innerWidth===w && innerHeight===h,[width,height]);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  };
  const shot = name=>process.env.CITYPASS_SHOTS && page.screenshot({path:process.env.CITYPASS_SHOTS+'/'+name+'.png',animations:'disabled'});
  const visible = async (selector,minWidth=36,minHeight=38)=>{
    const dim = await one(selector).evaluate(el=>{
      const r=el.getBoundingClientRect();
      return { width:r.width,height:r.height,onScreen:r.x>=0 && r.y>=0 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1,
        touch:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) };
    });
    assert(dim.onScreen && dim.touch && dim.width>=minWidth-1 && dim.height>=minHeight-1,selector+' '+JSON.stringify(dim));
    return [Math.round(dim.width), Math.round(dim.height)];
  };
  const noOverflow = async (...selectors)=>{
    for(const s of selectors) {
      const spill=await one(s).evaluate(el=>el.scrollWidth-el.clientWidth);
      assert(spill<=1, s+' wider than viewport by '+spill+'px');
    }
  };


  await page.locator('.mm-item').filter({hasText:'城市漫游'}).tap();
  await page.waitForFunction(()=>window.__bussim?.explore?.traffic?._ops&&!document.querySelector('#loading'),null,{timeout:120000});
  await page.waitForFunction(()=>window.__bussim.explore.traffic.getBuses().some(b=>b.inService!==false && b.fleetId));
  // Freeze this actual game frame so the selected bus doesn't depart between gestures.
  await page.evaluate(()=>window.__bussim.renderer.setAnimationLoop(null));
  await tap('.xp-tr [data-a="phone"]');
  await tap('[data-tab="lines"]');
  const line=await page.evaluate(()=>{
    const app=window.__bussim,g=app.explore,{phone,city}=g;

    const candidates=[];
    for(const l of city.lines) {
      for(const rev of [false,true]) {
        const buses=phone._buses.filter(b=>b.lineId===l.id && !!b.rev===rev && b.inService!==false);
        if (!buses.length) continue;
        const choices=(rev?l.stopsBack:l.stops) || [];
        for(const [idx,s] of choices.entries()) {
          const a=phone._lineArrivals(l,s,rev);
          if(!a.length) continue;
          const score=5*Math.min(2,a.length)+Math.min(3,idx)+Math.min(3,choices.length-1-idx)-.001*a[0].sec;
          candidates.push({id:l.id,rev,s,score,name:l.name,stop:city.stops[s].name});
        }
      }
    }
    return {calls:phone._buses.length,row:candidates.sort((a,b)=>b.score-a.score)[0]};
  });
  console.log(line);
  assert(line.row);
  const {id,rev,s}=line.row;
  await tap('[data-line-id="'+id+'"]');
  if(rev) await tap('[data-act="ring-dir"]');
  await tap('[data-act="watch-stop"][data-sid="'+s+'"]');
  await shot('mobile-bus');
  assert.match(await one('.tp-arrival-grid').innerText(), /自编/);
  assert.equal(await one('.tp-waiting-at strong').textContent(),line.row.stop);
  await noOverflow('.tp-phone','.tp-bus-split','.tp-line-info','.tp-stop-rail');
  await resize(740,320);
  await shot('small-bus');
  await noOverflow('.tp-phone','.tp-bus-split','.tp-line-info','.tp-stop-rail');
  await visible('[data-act="back-lines"]');
  await tap('[data-tab="nav"]');
  await shot('small-search');
  await one('[data-dest]').fill('机场航站楼');
  await shot('small-suggest');
  await tap('[data-suggest-metro]');
  await shot('small-plans');
  await visible('[data-act="preview-map"]');
  await visible('[data-sort="transfer"]');
  await noOverflow('.tp-phone','.tp-page-nav','.tp-query','.tp-nav-result');
  await tap('[data-act="preview-map"]');
  await page.waitForFunction(()=>window.__bussim.explore.phone._previewView?._view);
  await shot('small-map');
  console.log('740x320 map',await visible('.tp-preview-canvas',500,220));
  await tap('[data-act="preview-plans"]');
  await resize(844,390);
  await shot('mobile-plans');
  await resize(1250,760);
  await page.waitForFunction(()=>{
    const c=document.querySelector('.tp-preview-canvas');
    return c.clientWidth>350 && Math.round(c.clientWidth*devicePixelRatio)===c.width;
  });
  await shot('desktop-plans');
  console.log('1250x760 split',await visible('.tp-preview-canvas',420,420));
  await noOverflow('.tp-phone','.tp-page-nav','.tp-query','.tp-nav-result');
  await tap('[data-tab="lines"]');
  await shot('desktop-bus');
  assert.deepEqual(problems,[]);
} finally { await browser.close(); }
