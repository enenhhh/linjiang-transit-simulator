// 离线模型检查。运行于项目根目录，独立加载游戏使用的车辆构造器。
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
const out=process.env.MODEL_OUT||'../deliver';
mkdirSync(out+'/renders',{recursive:true});
const bundle=await build({stdin:{contents:`
import * as T from 'three';
import { createBusMesh } from './src/vehicles.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
window.review={T,createBusMesh,RoomEnvironment,GLTFExporter,GLTFLoader};
`,resolveDir:process.cwd()},write:false,bundle:true,format:'iife',target:'es2020'});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
try{
 const p=await browser.newPage({offline:true});
 p.on('pageerror',err=>console.error(err.message));
 await p.addScriptTag({content:bundle.outputFiles[0].text});
 await p.evaluate(async()=>{
   const {T,createBusMesh,RoomEnvironment}=window.review;
   const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
   renderer.setSize(1920,1200);
   renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
   const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1.6,.025,98);
   const pmrem=new T.PMREMGenerator(renderer);
   scene.environment=pmrem.fromScene(new RoomEnvironment(),.035).texture;
   scene.environmentIntensity=.448;
   scene.background=new T.Color(0xe1e9ee);
   const sun=new T.DirectionalLight(0xfff5e7,1.29);
   sun.position.set(-4,7,6);sun.castShadow=true;
   Object.assign(sun.shadow.camera,{left:-6,right:6,bottom:-6,top:6,near:.2,far:22});
   sun.shadow.mapSize.set(2048,2048);sun.shadow.normalBias=.017;sun.shadow.bias=-.00015;
   scene.add(sun,sun.target,new T.HemisphereLight(0xf0f5ff,0xc8c2ba,.91));
   const fill=new T.DirectionalLight(0xe4eeff,1.18);fill.position.set(4,4,-4);scene.add(fill);
   const ground=new T.Mesh(new T.PlaneGeometry(160,160).rotateX(-Math.PI/2),new T.ShadowMaterial({opacity:.19}));
   ground.position.y=-.007;ground.receiveShadow=true;scene.add(ground);
   const bus=createBusMesh('city_electric_6m',{lineName:'试车',origin:'临江',destination:'试运行',wrapId:'plain'});
   const u=bus.userData;
   u.setDisplay({lineName:'试车',origin:'临江',destination:'试运行'});
   u.updateDash({gear:'N',speed:0,soc:.82,doors:[0],handbrake:true,cabPhase:'ready'});
   u.setLights({head:false,interior:false});
   u.updateCabin({mode:'off',line:'试车'},.016,true);
   bus.traverse(o=>{if(o.isMesh&&!o.material.transparent&&o.material!==undefined)o.castShadow=true;});
   scene.add(bus);
   await document.fonts.ready;
   window.rig={scene,renderer,camera,bus};
 });
 for(const [name,pos,look,fov,open=0] of [
    ['01-front',[-6.65,2.82,8.65],[0,1.335,.34],25.7],
    ['02-profile',[-13,1.51,0],[0,1.43,0],20.4],
    ['03-rear',[6.3,2.76,-8.27],[0,1.36,-.34],26.5],
    ['04-board',[-4.72,1.55,-.7],[-.4,1.325,.34],40,1],
    ['05-seats',[-.138,1.79,1.017],[0,1.277,-2.366],74],
    ['06-cab',[.402,2.064,1.403],[.244,1.426,2.435],69],
    ['07-roof',[5.17,6.951,6.12],[0,1.38,.48],39.5],
    ['08-front-on',[0,1.47,8.56],[0,1.45,0],34],
    ['09-saloon',[.017,1.793,-1.849],[.093,1.58,.799],68]
 ]){
    const data=await p.evaluate(([pos,look,fov,open])=>{
      const {scene,renderer,camera,bus}=window.rig;
      bus.userData.setDoor(0,open);
      camera.position.set(...pos);camera.lookAt(...look);camera.fov=fov;camera.updateProjectionMatrix();
      renderer.render(scene,camera);return renderer.domElement.toDataURL().split(',')[1];
    },[pos,look,fov,open]);
    writeFileSync(out+'/renders/'+name+'.png',Buffer.from(data,'base64'));
 }
 // 仅导出车辆网格，保留四轮、门扇和方向盘层级。静态展示版展开座椅实例。
 const binary=await p.evaluate(async()=>{
   const {T,GLTFExporter,GLTFLoader}=window.review,{bus}=window.rig;
   bus.userData.setDoor(0,0);
   for(const [i,d] of bus.userData.doors[0].leaves.entries())d.pivot.name='door_'+i;
   bus.userData.steeringWheel.userData.spin.name='steering';
   const copy=o=>{
     if(!o.visible||o.name==='blob'||o.name==='farLOD'||o.material?.blending===T.AdditiveBlending)return;
     const g=o.isMesh&&!o.isInstancedMesh?new T.Mesh(o.geometry,o.material):new T.Group();
     g.name=o.name;g.position.copy(o.position);g.quaternion.copy(o.quaternion);g.scale.copy(o.scale);
     if(o.isInstancedMesh)for(let i=0;i<o.count;i++){
       const mat=o.material.clone(),m=new T.Mesh(o.geometry,mat),mx=new T.Matrix4();
       if(o.instanceColor)o.getColorAt(i,mat.color);
       o.getMatrixAt(i,mx);m.applyMatrix4(mx);g.add(m);
     }
     for(const child of o.children){const m=copy(child);if(m)g.add(m);}
     return g;
   };
   const root=copy(bus);root.name='city_electric_6m';
   const data=await new GLTFExporter().parseAsync(root,{binary:true,trs:true});
   const model=await new GLTFLoader().parseAsync(data,'');
   const size=new T.Box3().setFromObject(model.scene,true).getSize(new T.Vector3());
   if(!(size.z>5.96&&size.z<6.1&&size.y>2.88&&size.y<2.91&&size.x<2.73))throw Error(JSON.stringify(size));
   if(!model.scene.getObjectByName('door_1')||!model.scene.getObjectByName('steering'))throw Error('missing parts');
   const view=new Uint8Array(data);let s='';
   for(let i=0;i<view.length;i+=32768)s+=String.fromCharCode(...view.subarray(i,i+32768));
   return {bytes:btoa(s),size:size.toArray()};
 });
 writeFileSync(out+'/city_electric_6m.glb',Buffer.from(binary.bytes,'base64'));
 console.log('GLB round-trip including mirror housings',binary.size);
}finally{await browser.close();}
