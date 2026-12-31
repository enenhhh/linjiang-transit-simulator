// Small actual WebGL framebuffer A/B; no world startup, no external assets.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';import {build} from 'esbuild';import {chromium} from 'playwright';
const root=resolve('.'),baseline=resolve(process.env.PERF_BASELINE||'../../public3108-prep/public-source');
const {outputFiles}=await build({absWorkingDir:root,bundle:true,write:false,format:'iife',globalName:'Draw',
stdin:{resolveDir:root,contents:`export * as T from 'three';export {GeoBuilder} from './src/city_geo.js';export {cullStaticMesh as A} from '${baseline}/src/visible_geometry.js';export {cullStaticMesh as B} from './src/visible_geometry.js';`}});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({offline:true});await page.addScriptTag({content:outputFiles[0].text});
 const out=await page.evaluate(()=>{
  const {T,GeoBuilder,A,B}=Draw,gb=new GeoBuilder();
  for(let i=0;i<300;i++)gb.box((i%20-10)*6,0,(Math.floor(i/20)-7)*6,4,5+i%4,4,.03*(i%5),[1,.7,.6]);
  const geometry=gb.build(),renderer=new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});renderer.setSize(240,160);renderer.shadowMap.enabled=true;
  const objects=[A,B].map(cull=>{const scene=new T.Scene();scene.background=new T.Color(0x546784);const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:1});
   const mesh=new T.Mesh(geometry.clone(),mat);mesh.castShadow=mesh.receiveShadow=true;scene.add(mesh);cull(mesh,20,true);
   const sun=new T.DirectionalLight(0xffe0bb,2);sun.position.set(-20,40,10);sun.castShadow=true;sun.shadow.camera.left=-50;sun.shadow.camera.right=50;sun.shadow.camera.top=50;sun.shadow.camera.bottom=-50;sun.shadow.mapSize.set(128,128);scene.add(sun,sun.target,new T.AmbientLight(0xffffff,.5));
   return scene});
  const main=new T.PerspectiveCamera(85,1.5,.1,120),mirror=new T.PerspectiveCamera(75,1.5,.1,120),gl=renderer.getContext();let pixels=0,frames=0;
  for(let i=0;i<16;i++){
   const x=2.1*Math.sin(i*.33),z=4.4+2.8*Math.cos(i*.25);
   main.position.set(x,3.2,z);main.rotation.y=.1*Math.sin(i*.2);main.updateMatrixWorld();
   mirror.position.set(x+.2,3.4,z+1);mirror.rotation.y=Math.PI+main.rotation.y;mirror.updateMatrixWorld();
   for(const cam of [main,mirror]){
    const data=objects.map(scene=>{renderer.render(scene,cam);const a=new Uint8Array(240*160*4);gl.readPixels(0,0,240,160,gl.RGBA,gl.UNSIGNED_BYTE,a);return a});
    for(let k=0;k<data[0].length;k++)if(data[0][k]!==data[1][k])return{frames,firstDifference:k,a:data[0][k],b:data[1][k],pass:false};
    pixels+=240*160;frames++;
   }
  }
  renderer.dispose();return{frames,pixels,pass:true};
 });
 assert(out.pass,JSON.stringify(out));console.log(JSON.stringify(out));
}finally{await browser.close()}
