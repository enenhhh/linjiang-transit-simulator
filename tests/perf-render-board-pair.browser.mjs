// Actual Canvas2D board atlas pixels; no world or GPU.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {fileURLToPath} from 'node:url';
import {resolve,relative} from 'node:path';
import {writeFileSync} from 'node:fs';
const root=fileURLToPath(new URL('../',import.meta.url));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({offline:true,locale:'zh-CN'});
 for(const [id,src] of [['A',(process.env.PERF_BASELINE?relative(root,resolve(process.env.PERF_BASELINE,'src')):'../../audio-r1-0105/bus-candidate/src')],['B','src']]){
  const bundle=await build({absWorkingDir:root,bundle:true,write:false,platform:'browser',globalName:id,format:'iife',stdin:{resolveDir:root,contents:`export {arrivalBoardAtlas} from './${src}/city_tex.js';`}});
  await p.addScriptTag({content:bundle.outputFiles[0].text});
 }
 const result=await p.evaluate(()=>{
  const count={A:0,B:0};let active;
  const old=CanvasRenderingContext2D.prototype.measureText;
  CanvasRenderingContext2D.prototype.measureText=function(...args){if(active)count[active]++;return old.apply(this,args);};
  const stops=Array.from({length:23},(_,id)=>({id,name:id%3?'临江新城综合枢纽北区东门'+id:'汽车站'+id,lines:[0,1,2,3],zone:id%7===0?{unload:true,drop:new Set([1]),label:'北区'}:null}));
  const lines=Array.from({length:4},(_,id)=>({id,name:['社区7','高峰大站快线123456','BRT2','夜班115'][id],color:'#'+['ff0033','225577','11bb99','aa3377'][id],stops:stops.map(s=>s.id),stopsBack:stops.map(s=>s.id).reverse(),loop:id===3}));
  const make=(step)=>({tod:8+step/120,weather:step%4===0?'rain':'clear',simT:step*3,timeScale:4,arrivals:new Map(stops.map((s,i)=>[i,Array.from({length:4},(_,k)=>({lineId:k,eta:step%3===0?k*18+step:15+(k+i)%3,destination:'临江东站公交枢纽'+k,arrived:k===0&&step%2===0}))]))});
  const create=(id,m)=>{active=id;const a=m.arrivalBoardAtlas(stops,lines,stops,make(0));active=null;return a;};
  const a=create('A',A),b=create('B',B);let canvases=0,pixels=0;
  function check(step){if(a.textures.length!==b.textures.length)throw Error('atlas count');for(let i=0;i<a.textures.length;i++){const A=a.textures[i],B=b.textures[i],x=A.image,y=B.image;const ar=x.getContext('2d').getImageData(0,0,x.width,x.height).data,br=y.getContext('2d').getImageData(0,0,y.width,y.height).data;for(let j=0;j<ar.length;j++)if(ar[j]!==br[j])throw Error(`step ${step} texture ${i} byte ${j}`);if(A.version!==B.version)throw Error('upload behavior changed');pixels+=x.width*x.height;canvases++;}}
  check(0);
  const time={A:0,B:0};
  for(let step=1;step<=21;step++){const snap=make(Math.floor(step/2));for(const [id,atlas] of step%2?[['A',a],['B',b]]:[['B',b],['A',a]]){active=id;const t=performance.now();atlas.update(snap);time[id]+=performance.now()-t;active=null;}check(step);}
  a.dispose();b.dispose();CanvasRenderingContext2D.prototype.measureText=old;
  const rounds=[];for(let r=0;r<4;r++){const pair=[['A',create('A',A)],['B',create('B',B)]],times={};for(const [id,atlas] of r%2?[...pair].reverse():pair){const start=performance.now();for(let n=1;n<=100;n++)atlas.update(make(n));times[id]=performance.now()-start;atlas.dispose();}rounds.push(times);}return {canvases,pixels,count,time,rounds};
 });
 assert(result.count.B<result.count.A);console.log(result);if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(result,null,2));
}finally{await browser.close();}
