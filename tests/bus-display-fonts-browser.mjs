// Tests the production single-file with the actual vehicles (old and new).
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
import {writeFileSync,mkdirSync} from 'node:fs';

const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--ignore-gpu-blocklist']});
try {
 const p=await b.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,offline:true});
 const errors=[], http=[];
 p.on('pageerror',e=>errors.push(e.message)); p.on('request',r=>{if(/^https?:/.test(r.url()))http.push(r.url());});
 const url=pathToFileURL(resolve(process.argv[2]||'dist_single/index.html')); url.search='debug';
 await p.goto(url.href);
 await p.waitForFunction(()=>__bussim?.city && __bussim.garage.bus,{},{timeout:150000});
 const result=await p.evaluate(()=>{
  const g=__bussim.garage; g.stop();
  const c=document.createElement('canvas').getContext('2d');
  const base='"Noto Sans SC Variable","HarmonyOS Sans SC","PingFang SC","Microsoft YaHei UI","Microsoft YaHei",sans-serif';
  const measure=(font,s)=>{c.font='700 26px '+font;return c.measureText(s).width;};
  const nums='0123456789:12-00-03', cn='开往临江西站';
  const alias='"Bus Display Numbers",'+base;
  const metrics={
   alias:measure(alias,nums), plain:measure('Rajdhani',nums), fallback:measure(base,nums),
   mixedChinese:measure(alias,cn), originalChinese:measure(base,cn),
   loaded:[...document.fonts].some(f=>f.family.includes('Bus Display Numbers')&&f.status==='loaded'),
  };
  const draws=[];
  const fn=CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText=function(text,...args){
   const accept=this.canvas.height===32 || this.canvas.height===192;
   if(accept && (/[0-9]|东城公交/.test(text))) draws.push({h:this.canvas.height,w:this.canvas.width,text,font:this.font});
   return fn.call(this,text,...args);
  };
  const shots={};
  for(const model of ['e12','b12']){
   g.setBus(model,'#1c7765','102路',{origin:'西城公交总站',destination:'东城公交总站'});
   g._swap();
   const u=g.bus.userData;
   const info={line:'102路',dest:'东城公交总站',color:'#1c7765',mode:'run',next:'滨江北路',routeStops:['滨江北路','东城公交总站'],routeIndex:0,tod:12,date:'2026-12-16',weather:'clear'};
   u.updateCabin(info,.08,true);
   u.cabinLed.program.cursor=2;
   u.cabinLed.program.elapsed=100;
   u.updateCabin(info,.08,true);
   if(u.cabinLed._cfg.text!=='2026-12-16 12:00')throw Error('clock did not cycle');
   shots[model+'-cabin-led']=u.cabinLed.canvas.toDataURL();
   shots[model+'-lcd']=u.lcd.canvas.toDataURL();
   const seen=new Set();
   g.bus.traverse(x=>{
    const map=x.material?.map, a=map?.image;
    if(a instanceof HTMLCanvasElement && a.height===64 && !seen.has(a) && a!==u.cabinLed.canvas){
      seen.add(a); shots[model+'-exterior-'+a.width]=a.toDataURL();
    }
   });
  }
  CanvasRenderingContext2D.prototype.fillText=fn;
  return {metrics,draws,shots};
 });
 const {metrics:m,draws:d,shots}=result;
 assert(m.loaded&&m.alias===m.plain&&m.alias!==m.fallback&&m.mixedChinese===m.originalChinese,JSON.stringify(m));
 const num=d.filter(x=>x.font.includes('Bus Display Numbers'));
 assert(num.some(x=>x.h===32&&x.w===256&&x.text==='102'));
 assert(num.some(x=>x.h===32&&x.w===128&&x.text.includes('102')));
 assert(num.filter(x=>x.h===32&&x.text==='2026-12-16 12:00').length>=2);
 assert(num.filter(x=>x.h===192&&x.text==='102路').length>=2);
 assert(d.filter(x=>x.h===192&&x.text==='12:00'&&x.font.includes('Rajdhani')).length>=2);
 assert.deepEqual(errors,[]); assert.deepEqual(http,[]);
 if (process.argv[3]) {
  mkdirSync(process.argv[3],{recursive:true});
  for(const [name,data] of Object.entries(shots))writeFileSync(join(process.argv[3],name+'.png'),Buffer.from(data.split(',')[1],'base64'));
 }
 console.log(JSON.stringify({metrics:m,photos:Object.keys(shots),numericScreenCalls:num.length,offline:true}));
}finally{await b.close();}
