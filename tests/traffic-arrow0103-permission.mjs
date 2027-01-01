import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [old,nw='.']=process.argv.slice(2);if(!old)throw Error('Usage: node tests/traffic-arrow0103-permission.mjs <0102 source root> <0103 source root>');
const lib=(root,n)=>import(pathToFileURL(resolve(root,'src',n+'.js')));
const [{buildCitySteps},{SignalSystem:Old},{SignalSystem:New},{signalPlacements:oldPoles},{signalPlacements:newPoles},{RightOverlap}]=await Promise.all([lib(nw,'city'),lib(old,'signals'),lib(nw,'signals'),lib(old,'city_props'),lib(nw,'city_props'),lib(nw,'right_overlap')]);
const html=readFileSync(resolve(old,'dist_single/index.html'),'utf8'),at=html.indexOf('{"seed":20261029,"routes":');
const plan=JSON.parse(html.slice(at,html.indexOf("')",at)));const gen=buildCitySteps(20261029,false,{plan});let q;do{q=gen.next()}while(!q.done);const c=q.value,a=new Old(c,7331),b=new New(c,7331);
assert.equal(a.nodes.size,b.nodes.size);
const natural=[...b.naturalLeftHeads],rails=[...b.railArrowNodes];let n=0;
for(let t=0;t<200;t+=1.37){
 a.time=b.time=t;
 for(const [id,info] of a.nodes)if(id!==2426){for(const e of info.groups.keys())for(const turn of ['straight','left','right','uturn']){
  assert.deepEqual(b.rawState(id,e,turn),a.rawState(id,e,turn)); assert.deepEqual(b.entryReds(id,e),a.entryReds(id,e));n++; 
 }for(const e of info.groups.keys())assert.deepEqual(b.pedState(id,e),a.pedState(id,e));}
}
for(const id of rails)for(let age of [0,1.5,3.1,9]){
 // legacy unconditional lock form is accepted by restriction() in both versions.
 a.tramLocks=b.tramLocks=new Map([[id,{age}]]);
 for(const e of c.nodes[id].edges)for(const turn of ['straight','left','right','uturn']){
  assert.deepEqual(b.rawState(id,e,turn),a.rawState(id,e,turn));assert.deepEqual(b.entryReds(id,e),a.entryReds(id,e));n++;
 }
}
const newHeads=newPoles(c),oldHeads=oldPoles(c),railOnly=rails.filter(id=>!b.nodes.has(id)),nr=rails.filter(id=>b.nodes.has(id));
for(const [id,e] of natural){assert.equal(b.arrowBank(id,e),'natural-left');assert.equal(b.getState(id,e,'left').arrow,true);}
for(const id of railOnly)assert(newHeads.some(s=>s.node===id));
const p=b.nodes.get(2426).overlap;assert(p);p.observed=p.wantRight=p.compatTraffic=true;
const R={color:'red',remain:100},G={color:'green',remain:100};p.step(1/60,R,G,false);
assert.equal(p.stage,'green');assert.equal(p.state(12730,'right',R).color,'green');assert.equal(p.state(979,'uturn',G).color,'red');
p.wantU=true;p.step(1/60,R,G,false);assert.equal(p.stage,'yellow');
p.rightInside=true;for(let i=0;i<600;i++)p.step(1/60,R,G,false);
assert.equal(p.stage,'clear');assert.equal(p.state(979,'uturn',G).color,'red');assert.equal(p.state(12730,'right',R).color,'red'); 
p.rightInside=false;p.step(1/60,R,G,false);assert.equal(p.stage,'off');assert.equal(p.state(979,'uturn',G).color,'green');
p.wantU=false;p.uncertain=true;p.step(1/60,R,G,false);assert.equal(p.stage,'off');assert.deepEqual(p.state(12730,'right',R),R); 
console.log(JSON.stringify({signals:a.nodes.size,rawStateAndRedMapChecks:n,naturalLeft:natural.length,natural,railTotal:rails.length,railSignalized:nr.length,railOnly:railOnly.length,railOnlyIds:railOnly,railHeadCount:newHeads.filter(s=>rails.includes(s.node)).length,oldPoleCount:oldHeads.length,newPoleCount:newHeads.length,overlap:{site:2426,states:p.events,uncertainFallback:true,tailInterlock:true,preserveCircularRight:true}},null,2));
