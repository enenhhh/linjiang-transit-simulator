// Candidate selection only. All variants render the same frozen simulation
// snapshot; do NOT quote these numbers as gameplay FPS. No private canvas or
// WebGL handle is used in the production entry.
export async function depthStudy(page, save) {
  const detail=await page.evaluate(()=>{
    const {r,g,w,gl,V,sync,check}=f2602,T=__bussim.THREE;
    const draw=r.renderBufferDirect,previous=r.shadowMap.autoUpdate;
    const mat=new T.MeshBasicMaterial({colorWrite:false,depthWrite:true,depthTest:true,side:T.FrontSide,
      polygonOffset:true,polygonOffsetFactor:0,polygonOffsetUnits:4,toneMapped:false,fog:false});
    const roads=new Set([w.roadMat,w.roadOldMat,w.walkMat,w.vcMat,...w.buildingMats]);
    const major=new Set([V.mats.floor,V.mats.wall,V.mats.ceil,V.mats.con,V.mats.lin]);
    const center=new T.Vector3();
    let ran=false,extraCalls=0,extraTris=0,mode='',worldCalls=0,actorCalls=0,railCalls=0;
    r.shadowMap.autoUpdate=false;
    const depth=(cam,sc)=>{
      const list=r.renderLists.get(sc,0).opaque;
      for(const item of list){
        const {geometry:geo,object:o,material:m,group}=item;
        if(!o.isMesh||!o.visible||o.isInstancedMesh||o.isBatchedMesh||o.isSkinnedMesh||group||o.isSprite||
          m.side!==T.FrontSide||!m.visible||m.transparent||!m.depthWrite||!m.depthTest||m.depthFunc!==T.LessEqualDepth||
          m.alphaTest||m.alphaHash||m.displacementMap||m.wireframe||m.polygonOffset||m.clippingPlanes?.length||m.transmission||
          m.stencilWrite||!m.colorWrite||!(m.isMeshStandardMaterial||m.isMeshBasicMaterial)||Object.keys(geo.morphAttributes).length)continue;
        if(!geo.boundingSphere)geo.computeBoundingSphere();
        const rad=geo.boundingSphere.radius*o.matrixWorld.getMaxScaleOnAxis();
        center.copy(geo.boundingSphere.center).applyMatrix4(o.matrixWorld).applyMatrix4(cam.matrixWorldInverse);
        const d=-center.z,closest=d-rad;
        let use=false;
        if(roads.has(m)&&o.parent?.parent===w.chunkRoot){
          use=mode==='all'||(mode==='near'?closest<55:closest<160)&&rad/Math.max(.1,d)>.15;
          if(use)worldCalls++;
        }else if(major.has(m)){
          use=closest<50;if(use)railCalls++;
        }else if(o.onBeforeRender===T.Object3D.prototype.onBeforeRender&&closest<25&&rad/Math.max(.1,d)>(mode==='near'?.26:.11)){
          let x=o;while(x&&x.parent!==sc)x=x.parent;
          use=!!x&&x!==w.root&&x!==V.root;
          if(use)actorCalls++;
        }
        if(!use)continue;
        if(o.onBeforeRender!==T.Object3D.prototype.onBeforeRender)o.onBeforeRender(r,sc,cam,geo,m,group);
        o.modelViewMatrix.multiplyMatrices(cam.matrixWorldInverse,o.matrixWorld);o.normalMatrix.getNormalMatrix(o.modelViewMatrix);
        const before=r.info.render.triangles,calls=r.info.render.calls;
        draw.call(r,cam,sc,geo,mat,o,null);
        extraCalls+=r.info.render.calls-calls;extraTris+=r.info.render.triangles-before;
      }
    };
    r.renderBufferDirect=function(cam,sc){
      if(!ran&&cam===g.camera&&sc===g.scene&&mode!=='base'){ran=true;depth(cam,sc)}
      return draw.apply(this,arguments);
    };
    const read=()=>{const a=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);
      gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,a);return a};
    let initial=null;
    window.depthProbe=(which,compare)=>{
      ran=false;mode=which;extraCalls=extraTris=worldCalls=actorCalls=railCalls=0;
      r.info.reset();const t=performance.now();r.render(g.scene,g.camera);const u=performance.now();sync();const v=performance.now();check();
      const f={which,ms:v-t,submit:u-t,extraCalls,extraTris,worldCalls,actorCalls,railCalls,calls:r.info.render.calls};
      if(compare){
        const a=read();if(!initial)initial=a;
        let different=0,maxDiff=0;
        for(let i=0;i<a.length;i+=4){
          let d=0;for(let j=0;j<4;j++)d=Math.max(d,Math.abs(initial[i+j]-a[i+j]));
          if(d){different++;maxDiff=Math.max(maxDiff,d)}
        }
        f.different=different;f.maxDiff=maxDiff;
      }
      return f;
    };
    window.stopDepth=()=>{r.renderBufferDirect=draw;r.shadowMap.autoUpdate=previous;mat.dispose();initial=null};
    return {methods:['base','near','broad','all'],width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,notes:'frozen visible layer only, interleaved, queries disabled, shadow updates held, no game or physics updates, raw full-color readback outside timed region'};
  });
  const results={detail,warmup:[],trials:[]};
  const measure=(name,cmp)=>page.evaluate(([name,cmp])=>depthProbe(name,cmp),[name,cmp]);
  try{
    for(const name of ['base','near','broad','all'])results.warmup.push(await measure(name,true));
    for(let i=0;i<3;i++){
      const order=i===0?['base','near','broad','all']:i===1?['all','broad','near','base']:['broad','base','all','near'];
      for(const name of order)results.trials.push(await measure(name,i===1));save(results);
    }
    return results;
  }finally{await page.evaluate(()=>stopDepth())}
}
