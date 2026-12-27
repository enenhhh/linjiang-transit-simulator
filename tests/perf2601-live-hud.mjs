// Per-update DOM/bitmap equality for the real HUD module in Chromium.
// No WebGL or city simulation here; counts are UI operations, not game FPS.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
import {build} from 'esbuild';import {chromium} from 'playwright';
const [a,b,out]=process.argv.slice(2).map(x=>path.resolve(x));assert(a&&b&&out);fs.mkdirSync(out,{recursive:true});
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'lj-hud-')),r={description:'Real production UI/CSS in Chromium, deterministic DOM transitions/visual parity, no game FPS claim.',runs:[]};let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--disable-gpu','--disable-dev-shm-usage']});
 for(const [tag,root]of [['2401',a],['2601',b]]){
  const html=path.join(tmp,tag+'.html');const built=await build({absWorkingDir:root,stdin:{contents:"import {UI} from './src/ui.js';import{defaults}from'./src/settings.js';window.mount=()=>{const s=structuredClone(defaults);s.controlMode='touch';const u=new UI(document.querySelector('#ui'),s);u.showHUD();return u;};",resolveDir:root},bundle:true,format:'iife',write:false,loader:{'.woff2':'dataurl','.png':'dataurl'},logLevel:'error'});
  fs.writeFileSync(html,'<!doctype html><meta charset="utf-8"><style>'+fs.readFileSync(path.join(root,'src/style.css'),'utf8')+'</style><div id="ui"></div><script>'+built.outputFiles[0].text.replaceAll('</script','<\\/script')+'</script>');
  const ctx=await browser.newContext({viewport:{width:844,height:390},hasTouch:true,isMobile:true,deviceScaleFactor:2,offline:true});const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(pathToFileURL(html).href);
  const result=await p.evaluate(async()=>{
   const u=mount(),g=u.r.gcv,r=u.r,c={txt:0,wx:0,w:0,pedal:0,wDriver:0},hud=u.layers.hud;
   const getter=Object.getOwnPropertyDescriptor(Element.prototype,'clientWidth').get;
   Object.defineProperty(g,'clientWidth',{get(){c.w++;if(hud.classList.contains('cam-driver'))c.wDriver++;return getter.call(this);}});
   const text=Object.getOwnPropertyDescriptor(Node.prototype,'textContent');Object.defineProperty(Node.prototype,'textContent',{...text,set(v){if(hud.contains(this))c.txt++;return text.set.call(this,v);}});
   const inner=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');Object.defineProperty(r.wicon,'innerHTML',{...inner,set(v){c.wx++;return inner.set.call(this,v);}});
   const sa=Element.prototype.setAttribute;Element.prototype.setAttribute=function(k,v){if((this===r.pthr||this===r.pbrake)&&k==='aria-valuenow')c.pedal++;return sa.call(this,k,v);};
   const hashes=[],hb=v=>Array.from(v).map(x=>x.toString(16).padStart(2,'0')).join('');const enc=new TextEncoder();const hash=async v=>hb(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof v==='string'?enc.encode(v):v)));
   let big=0;for(let i=0;i<96;i++){
    u.settings.units=i%24<14?'kmh':'mph';const v=(i>=70&&i%4===0)?-(i%8):i<48?0:Math.floor((i-48)/3);
    u.updateHUD({speed:v,fps:30,camera:i<42?'driver':i<66?'chase':i<84?'rear':'driver',weather:['clear','clear','rain','cloudy'][Math.floor(i/24)],
     battery:.68,batteryLevel:'ok',motorLoad:i%14<10?0:.3,powerKw:i%14<10?0:42,timeOfDay:9+Math.floor(i/18)/60,score:98,passengers:12+Math.floor(i/32),capacity:68,highBeam:i%16>10,throttle:i%18<12?0:.3101,brake:i%20<15?0:.55,lightMode:i%26<15?'auto':'on',lightsOn:i%26>=15,speedLimit:i<80?40:30,
     nextStop:i%21===0?null:{name:'临江站',dist:1002-Math.floor(i/6),waiting:2,terminal:i>81,transfers:['102路','地铁10号线']},gear:i>63?'R':'D',handbrake:i<40,energyLabel:'电量',showFps:true});
    const htmlHash=await hash(hud.outerHTML),bitmap=await hash(g.getContext('2d').getImageData(0,0,g.width,g.height).data);hashes.push([htmlHash,bitmap]);
    if(i===0||i===42||i===67)big++;
   }return {hashes,c,updates:hashes.length};
  });await p.screenshot({path:path.join(out,'hud-'+tag+'.png')});await ctx.close();r.runs.push({tag,uiSHA:createHash('sha256').update(fs.readFileSync(path.join(root,'src/ui.js'))).digest('hex'),errors,...result});assert.deepEqual(errors,[]);
 }
 const [A,B]=r.runs;r.changed=A.hashes.map((pair,i)=>JSON.stringify(pair)===JSON.stringify(B.hashes[i])?null:i).filter(i=>i!==null);
 fs.writeFileSync(path.join(out,'hud.json'),JSON.stringify(r,null,2));console.log(JSON.stringify({changed:r.changed,counts:r.runs.map(x=>x.c),updates:A.updates}));assert.deepEqual(r.changed,[]);assert(B.c.txt<A.c.txt&&B.c.wx<A.c.wx&&B.c.wDriver===0);
}finally{await browser?.close();fs.rmSync(tmp,{recursive:true,force:true});}
