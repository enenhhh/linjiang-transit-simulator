// Unmodified offline page, no debug, no preference writes, no manually advanced frames.
// Waits for the visible cab order and controls only. CDP captures the screen as drawn.
import {chromium} from 'playwright';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
const [html,out,seed='7331',type='eco']=process.argv.slice(2);
fs.mkdirSync(out,{recursive:true});
const start=Date.now(),write=(...a)=>{const v=[Date.now()-start,...a];console.log(JSON.stringify(v));fs.appendFileSync(join(out,'trace.jsonl'),JSON.stringify(v)+'\n')};
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--ignore-gpu-blocklist','--js-flags=--random-seed='+seed]});
const p=await b.newPage({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true,offline:true,locale:'zh-CN'});
const cd=await p.context().newCDPSession(p);
write('init',html,createHash('sha256').update(fs.readFileSync(html)).digest('hex'),b.version(),type,seed);p.setDefaultTimeout(175000);
const errors=[],ext=[];
p.on('request',r=>{if(/^(https?|wss?):/.test(r.url())){ext.push(r.url());write('external',r.url())}});
p.on('pageerror',e=>{errors.push(String(e));write('exception',String(e))});
p.on('console',m=>{if(m.type()==='error')write('console',m.text().slice(0,120))});
async function snapshot(n){
 const png=await cd.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,fromSurface:true});
 fs.writeFileSync(join(out,n+'.png'),Buffer.from(png.data,'base64'));write('shot',n);
}
const tap=async q=>{
 const l=typeof q==='string'?p.locator(q):q;
 const text=await l.first().innerText();write('before-tap',text);await l.first().tap();write('tapped',text);
};
const wait=q=>p.waitForSelector(q,{state:'visible'});
const book='[data-svc=taxi]', modal='.hc-window', order='.hire-trip [data-hire=open]';
const cab=k=>'.hc-window [data-cab="'+k+'"]';
try{
 await p.goto(pathToFileURL(resolve(html)).href,{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>document.querySelector('.mm-quick')&&!document.querySelector('#loading'));
 await tap(p.locator('.mm-item').filter({hasText:'城市漫游'}));
 await p.waitForFunction(()=>document.querySelector('.xp-ui [data-a=phone]')&&!document.querySelector('#loading')&&!document.getElementById('app').inert);
 await p.waitForTimeout(3000);await snapshot('00-roam');
 await tap('.xp-ui [data-a=phone]');await tap('.tp-tab[data-tab=svc]');
 await tap(book);await wait(modal);write('booked-page');
 await p.locator('.hc-search input').fill('南门');
 await wait(cab('hit-0'));write('search',await p.locator('.hc-hits').innerText());
 await p.locator('.hc-search input').fill('');
 await tap(cab('plusMap'));await tap(cab('minusMap'));
 const rect=await p.locator('.hc-map canvas').boundingBox();
 const x=rect.x+rect.width/2+.7,y=rect.y+rect.height/2-70.95;
 write('map-touch',rect,x,y,await p.evaluate(([x,y])=>document.elementFromPoint(x,y).nodeName,[x,y]));
 await p.touchscreen.tap(x,y);await wait(cab('call'));
 if(type!=='eco')await tap(cab('kind-'+type));
 const quote=await p.locator('.hc-content').innerText();write('quote',quote);
 assert.ok(quote.includes('元')||quote.includes('¥'), quote);
 await snapshot('01-quote');await tap(cab('close'));
 assert.equal(errors.length,0);assert.equal(ext.length,0);write('PASS',{errors,ext});
}catch(e){
 write('fail',e.message,errors,ext);try{write('where',await p.locator('body').innerText({timeout:5000}));await snapshot('failed');}catch{}process.exitCode=1
}finally{await b.close()}

