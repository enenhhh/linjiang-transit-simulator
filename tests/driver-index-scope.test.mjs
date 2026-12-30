import assert from 'node:assert/strict';
import {Game} from '../src/game.js';
import {setStaticPrefixMemo} from '../src/visible_geometry.js';
const scope=()=>{const old=setStaticPrefixMemo(false);setStaticPrefixMemo(old);return old};
for(const [inside,speed,inspect,throwRender] of [[true,0,false,false],[true,.01,false,false],[true,.051,false,false],[false,0,false,false],[true,0,true,false],[true,0,false,true]]){
 let expected=inside&&speed<=.05&&!inspect,main=0,mirrors=0;
 const r={shadowMap:{autoUpdate:true},render(){main++;assert.equal(scope(),expected);if(throwRender)throw Error('test render error')}};
 const g=Object.assign(Object.create(Game.prototype), {clock:{getDelta:()=>0},fpsAcc:0,fpsN:0,paused:false,ended:false,simClock:{advance(){},display(){}},input:{pollPad(){}},rig:{inside,update(){}},phys:{speed},mesh:{userData:{mirror:{}}},camera:{layers:{mask:1}},mirrorCam:{layers:{mask:1}},renderer:r,scene:{matrixWorldAutoUpdate:true},world:{},updateMirror(){mirrors++;assert.equal(scope(),expected);return true}});
 if(inspect)g._inspectCamera=()=>g.camera;
 if(throwRender)assert.throws(()=>g.frame(),/test render error/);else g.frame();
 assert.equal(scope(),false);assert.equal(r.shadowMap.autoUpdate,true);assert.equal(g.scene.matrixWorldAutoUpdate,true);assert.equal(main,1);assert.equal(mirrors,inspect?0:1);
}
console.log('PASS Game.frame scope for parked, slow, moving, exterior, inspector, and thrown render; mirror and main cadence unchanged');
