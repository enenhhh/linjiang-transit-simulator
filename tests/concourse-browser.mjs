// Paired production WebGL shots. Use the same script on 2005 and 2006.
// node tests/concourse-browser.mjs dist_single/index.html dist/inside [metro|bike|all|movie] [medium|high]
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const [html,out,what='all',quality='medium']=process.argv.slice(2),movie=what==='movie';
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({offline:true,viewport:{width:844,height:390},deviceScaleFactor:2,isMobile:true,hasTouch:true});
 const errors=[],data={};
 p.setDefaultTimeout(210000);
 p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
 p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
 p.on('console',m=>{if(m.type()==='error'){console.log(m.text().slice(0,700));errors.push(m.text().slice(0,700))}});
 await p.addInitScript(q=>{
   let x=0x1445ae2;Math.random=()=>((x=Math.imul(1664525,x)+1013904223>>>0)/4294967296);
   localStorage.setItem('bussim.settings.v1',JSON.stringify({rev:11,quality:q,viewScale:.75,resolution:1,shadows:q==='high',shadowQuality:q==='high'?'auto':'off',reflections:q==='high'?'auto':'static',timeOfDay:12,timeMode:'fixed',clouds:true,trafficDensity:1,passengerRate:1,volMaster:0,voiceAnnounce:false,weather:'clear',driverSeed:365102}));
 },quality);
 await p.goto(pathToFileURL(resolve(html))+'?debug');
 await p.waitForFunction(()=>window.__bussim?.city);
 const version=await p.title(),current=version.includes('2006');console.log(version);
 await p.evaluate(async movie=>{
   const B=__bussim;B.garage.stop();B.ui.closeMenu();await B.startExplore(null,{stopId:14});
   const g=B.explore,r=g.renderer,w=g.world,T=B.THREE,m=g.metroView,cam=g.camera;
   r.setAnimationLoop(null);r.info.autoReset=false;w.freezeStream=true;g.avatar.visible=false;
   const v=new Uint8Array(4),gl=r.getContext(),pos=new T.Vector3();
   if(movie){r.setPixelRatio(1);r.setSize(768,432,false);cam.aspect=768/432}
   Object.assign(window,{g,r,w,T,m,cam,pos,gl});
   window.pose=(from,to,fov=60)=>{
     cam.position.copy(from);cam.lookAt(to);cam.fov=fov;cam.updateProjectionMatrix();cam.updateMatrixWorld(true);
   };
   window.draw=(count=1)=>{
     let frames=[];
     for(let k=0;k<count;k++){
       r.info.reset();r.render(g.scene,cam);
       gl.readPixels(3,3,1,1,gl.RGBA,gl.UNSIGNED_BYTE,v);
       if(gl.getError()||gl.isContextLost())throw Error('WebGL');
       frames.push([r.info.render.calls,r.info.render.triangles]);
     }
     const c=m.concourse||w.halls?.current?.people;
     return {png:r.domElement.toDataURL(),frames,visible:c?.visibleCount??0,near:c?.people.geometry.instanceCount??0,
       total:c?.plan.people.length??0,station:c?.station?.S?.id,open:c?.station?.gates.filter(x=>x.flowOpen).length};
   };
   window.setupBike=()=>{
     const t=g.traffic;
     const bike=t._mesh('bicycle'),eb=t._mesh('ebike');
     pos.set(-2506,0,-700);w.prime(pos,g.gfx.near,true);w.setCameraTarget(pos);w.walking=false;
     for(let i=0;i<24;i++)w.update(1/30,{timeOfDay:12,weather:'clear',signals:g.signals});
     for(const o of g.scene.children)if(o!==w.root&&o!==bike&&o!==eb&&!o.isLight)o.visible=false;
     const agent={v:4.2,acc:0,h:0};
     let dist=0;
     window.cycle=(dt,speed,dv,ride=true)=>{
       agent.v=speed;agent.acc=dv;dist+=dt*speed;
       const z=-717+(ride?dist:0);
       bike.position.set(-2509.7,.022,z);eb.position.set(-2511.8,.022,z+1.9);
       for(const o of [bike,eb])o.userData.setWheels(0,dist,agent,dt);
       pose(new T.Vector3(-2506.7,1.17,z+1.04),new T.Vector3(-2509.72,.95,z+.26),43);
     };
   };
   window.setupHall=air=>{
     const pt=(x,z,y)=>air?new T.Vector3(9050-Math.cos(.6)*x-Math.sin(.6)*(35+z),y,8040+Math.sin(.6)*x-Math.cos(.6)*(35+z)):new T.Vector3(625+x,y,-4935+z);
     const pt1=air?pt(-15.5,-5,1.68):pt(18,-4.28,1.75);
     pose(pt1,air?pt(-20,-16,2.05):pt(13,-16.35,2.07),66);
     pos.copy(pt1);pos.y=0;w.prime(pos,g.gfx.near,true);w.setCameraTarget(pos);w.walking=true;
     for(let i=0;i<35;i++)w.update(1/30,{timeOfDay:12,weather:'clear',signals:g.signals});
     window.advanceHall=dt=>w.halls.update(pos,true,false,dt,0);
   };
   window.setupMetro=(id,line,sign=1)=>{
     g.debugMetroCam({stationId:id,lineId:line,where:'gates'});
     const st=m.LA.stationLayout(id),c=st.concourses.find(k=>k.lineId===line);
     const q=c.center,u=sign*(c.paid.u1+10.2);
     const pt=(a,b,h)=>new T.Vector3(q.x+Math.sin(c.h)*a-Math.cos(c.h)*b,c.y+h,q.z+Math.cos(c.h)*a+Math.sin(c.h)*b);
     pose(pt(u,-2.83,1.69),pt(u-sign*12,.48,1.33),63);
     w.setCameraTarget(cam.position);
     w.update(.03,{timeOfDay:12,weather:'clear',signals:g.signals});
     m.walkFocus=cam.position;
     window.advanceMetro=dt=>{
       m.update(dt,cam,12);
     };
     for(let i=0;i<14;i++)advanceMetro(.08);
   };
 },movie);
 function save(name,q){
   fs.writeFileSync(out+'/'+name+'.png',Buffer.from(q.png.split(',')[1],'base64'));delete q.png;
   data[name]=q;
   if(!movie)console.log(name,JSON.stringify(q));
 }
 const snap=async name=>save(name,await p.evaluate(()=>draw(3)));
 const clip=async(label,ticks,part)=>{
   for(let i=0;i<ticks;i++){
     const q=await p.evaluate(([i,part])=>{
        const dt=1/18;
        if(part==='bike'){
          const t=i/18,speed=t<2.35?4.4:t<4.15?4.4*(4.15-t)/1.8:0;
          cycle(dt,speed,t<2.35?0:t<4.15?-2.44:0);
        }else if(part==='hall')advanceHall(dt);
        else advanceMetro(dt);
        return draw();
     },[i,part]);save(label+'-'+String(i).padStart(3,'0'),q);
   }
   console.log(label,ticks);
 };
 if(what==='all'||what==='hubs'||movie){
   for(const air of [false,true]){
     await p.evaluate(a=>setupHall(a),air);
     const label=air?'checkin':'security';
     if(movie)await clip(label,90,'hall');else await snap(label);
   }
 }
 if(['all','metro','movie'].includes(what)){
   for(const [id,l,tag] of (movie?[[19,2,'metro']]:[[19,2,'metro'],[47,4,'elevated'],[49,5,'interchange']])){
     await p.evaluate(([id,l])=>setupMetro(id,l),[id,l]);
     if(movie)await clip(tag,90,'metro');
     else{
       await snap(tag);
       if(current){
         assert.equal(data[tag].station,id);assert(data[tag].visible>0);
         const ck=await p.evaluate(()=>{
           const c=m.concourse,orig=c.plan.gates.map(q=>q.gate.flap.on);
           let hits=0,first=0;
           for(let k=0;k<250;k++){
             c.advance(.05,c.focusX,c.focusZ,0,c.station);m._updateGates(c.station,.05,false);
             if(c.station.gates.some(g=>g.flowOpen))hits++;
             if(c.plan.gates.some(q=>q.gate.flap.on!==orig[c.plan.gates.indexOf(q)]))throw Error('fare state changed');
             if(k===0)first=c.visibleCount;
           }
           return {hits,first};
         });assert(ck.hits>0);data[tag].check=ck;
       }
     }
   }
   await p.evaluate(()=>{m.walker=null;g.debugMetroCam(null);m.update(.03,cam,12);m.setMode('surface',0,cam);if(m.concourse||w.metroPeople)throw Error('concourse still active')});
 }
 if(['all','bike','movie'].includes(what)){
   await p.evaluate(()=>setupBike());
   if(movie)await clip('bike',96,'bike');
   else{
     await p.evaluate(()=>{for(let i=0;i<35;i++)cycle(1/30,4.2,0,false)});await snap('bike');
     await p.evaluate(()=>{for(let i=0;i<22;i++)cycle(1/30,0,-2,false)});await snap('rest');
   }
 }
 fs.writeFileSync(out+'/measure.json',JSON.stringify({version,quality,errors,data},null,2));assert.deepEqual(errors,[]);
}finally{await browser.close()}
