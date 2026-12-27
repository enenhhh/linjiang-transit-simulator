import {localPhaseProbe} from '../src/local_phase_probe.js';import assert from 'node:assert/strict';
let t=0;const rt={width:128,height:32},aux={width:200,height:80},proxy=Object.create({render(){t+=5;}});let target;
proxy.getRenderTarget=()=>target;const traffic={update(){t+=3;}},g={traffic,renderer:proxy,mirrorRT:rt,update(){t++;traffic.update();t++;}};
const logic=g.update,step=traffic.update;assert(!Object.hasOwn(proxy,'render'));const p=localPhaseProbe(g,()=>t);
for(let i=0;i<4;i++){g.update();for(target of [rt,null,aux])proxy.render();p.commit();}
const r=p.result();assert.equal(r.stages.logic.p95,5);assert.equal(r.stages.traffic.p95,3);assert.equal(r.stages.renderSubmit.mean,15);assert.deepEqual(r.renderPasses,{'后视镜 128×32':4,'主画布':4,'离屏 200×80':4});
p.close();p.close();assert.equal(g.update,logic);assert.equal(traffic.update,step);assert(!Object.hasOwn(proxy,'render'));console.log('PASS optional sampled stages, mirror/aux targets, idempotent cleanup, exact prototype restoration.');

let clock=0;const renderer={getRenderTarget:()=>null,render(n){clock+=2;if(n)this.render(n-1);clock+=3;}};
const nested=localPhaseProbe({renderer},()=>clock);renderer.render(1);nested.commit();assert.equal(nested.result().stages.renderSubmit.mean,10);assert.equal(nested.result().renderPasses['主画布'],2);nested.close();
console.log('PASS: nested render counts draws but does not double-count same-stage time.');
