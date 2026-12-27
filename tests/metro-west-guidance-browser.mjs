// Offline, touch-sized setup check. Run with CHROMIUM_PATH=... node tests/metro-west-guidance-browser.mjs
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
 const p=await browser.newPage({viewport:{width:1000,height:575},hasTouch:true,isMobile:true,offline:true,deviceScaleFactor:1.25});
 const errors=[],remote=[]; p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url());});
 p.setDefaultTimeout(160000);
 await p.addInitScript(()=>localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:'low',resolution:1,shadows:false,reflections:'off',voiceAnnounce:false})));
 const url=process.env.BUSSIM_HTML?pathToFileURL(process.env.BUSSIM_HTML):new URL('../dist_single/index.html',import.meta.url);
 await p.goto(url.href+'?debug');
 await p.waitForFunction(()=>window.__bussim?.city&&document.querySelector('.mm-quick'));
 await p.evaluate(()=>window.__bussim.ui.showMetroSetup());
 await p.locator('.metro-lines button').filter({hasText:'10号线'}).tap();
 await p.getByText('临江西站 ↔ 机场航站楼',{exact:true}).waitFor();
 await p.getByText('西江站接临江西站，列车实际从科教园始发',{exact:true}).waitFor();
 assert.match(await p.locator('.ride-line-select option').first().textContent(),/科教园/);
 await p.getByRole('button',{name:'大站快车 · 6 站'}).tap();
 const station=p.locator('.ride-line-select option').filter({hasText:'临江西站（地铁西江站）'});
 assert.equal(await station.getAttribute('value'),'49');
 assert.equal(await p.locator('.ride-line-select option').count(),5);
 await p.locator('.ride-line-select').selectOption('49');
 if(process.env.WEST_GUIDANCE_SHOT)await p.screenshot({path:process.env.WEST_GUIDANCE_SHOT});
 const result=await p.evaluate(()=>{const b=window.__bussim;const S=b.city.metro.stations.find(s=>s.id===49);return [navigator.onLine,S.name,S.lines]});
 assert.deepEqual(result,[false,'西江',[5,6,10]]);
 assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
 console.log('Offline touch menu: West Railway is foregrounded, 科教园 stays the origin, 西江 correctly selects all-stop and express at the real station.');
} finally {await browser.close();}
