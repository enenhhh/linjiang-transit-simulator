import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const root=new URL('..',import.meta.url).pathname,base=pathToFileURL(resolve(root,'src')+'/'),load=n=>import(new URL(n+'.js',base));
const [{buildCitySteps},{SignalSystem},{signalPlacements,buildSignalPoles},{directionHeadLayout,directionDisplay,countdownDisplay,ARROW_TURNS,HEAD_WIDTH,TIMER_WIDTH},{getTurnExits}]=await Promise.all(['city','signals','city_props','signal_lamp_layout','lane_rules'].map(load));
const raw=readFileSync(resolve(root,'dist_single/index.html'),'utf8'),i=raw.indexOf('{"seed":20261029,"routes":'),bake=JSON.parse(raw.slice(i,raw.indexOf("')",i)));
const it=buildCitySteps(20261029,false,{plan:bake});let done;do{done=it.next()}while(!done.done);const city=done.value;
const sg=new SignalSystem(city,7331),all=signalPlacements(city,sg);buildSignalPoles(all);
const cmp=new SignalSystem(city,7331);assert.equal(cmp.nodes.size,sg.nodes.size);
for(const [id,a] of sg.nodes){const b=cmp.nodes.get(id);for(const k of ['gA','gB','Y','R','cycle','offset','pedOnlyB'])assert.equal(a[k],b[k],id+':'+k);assert.deepEqual([...a.groups],[...b.groups]);}
const heads=[],layouts=[],banks={};let nTimers=0,nCircles=0,minGap=Infinity,three=0,skipped=0;
for(const s of all){
 const e=city.edges[s.edge],dir=e.b===s.node?1:-1,legal=new Set(getTurnExits(city,e,dir).map(x=>x.turn));
 const bank=sg.arrowBank(s.node,s.edge),h=directionHeadLayout(city,s,bank);
 if(s.countdownEnabled){nTimers++;if(legal.size)assert(legal.has(s.countdownTurn));if(legal.has('straight'))assert.equal(s.countdownTurn,'straight');assert(s.cdY<6);}
 if(s.directional){assert(bank);assert.equal(h.length,legal.size);assert(s.countdownEnabled);assert.equal(buildSignalPoles([s]).attributes.position.count/30,4,'pole+arm+single timer+bracket, no round housings');
  const primary=h.find(x=>x.turn===s.countdownTurn);assert(primary);const d=Math.abs(s.cdAt-primary.offset);assert(d>=.9);
  for(let k=0;k<h.length;k++){const a=h[k];assert(legal.has(a.turn));assert(Math.abs(a.offset-s.cdAt)>=HEAD_WIDTH/2+TIMER_WIDTH/2+.18-1e-4);assert(a.y-.75>=4.6);if(k){const gap=h[k-1].offset-a.offset;assert(gap>.9);minGap=Math.min(minGap,gap);assert(ARROW_TURNS.indexOf(h[k-1].turn)<ARROW_TURNS.indexOf(a.turn));}heads.push(a);banks[bank]=(banks[bank]||0)+1;}
  layouts.push({s,h});if(h.length>=3)three++;
 }else if(!s.railOnly){nCircles++;assert.equal(buildSignalPoles([s]).attributes.position.count/30,5,'one ordinary circle main+side, one timer');assert.equal(h.length,0);}
 else{assert.equal(buildSignalPoles([s]).attributes.position.count/30,2);skipped++;}
}
let checks=0,permissive=0,banned=0,unknownTimers=0,knownTimers=0;
function check(s,h,locked){
 for(const a of h){
  const st=sg.rawState(a.node,a.edge,a.turn),shown=directionDisplay(sg,a,locked),red=sg.entryReds(a.node,a.edge)[a.turn];
  if(a.turn==='right'&&st?.color==='red'&&!red){assert.equal(shown.color,'none');assert.equal(shown.permissive,true);permissive++;}
  else if(a.turn==='right'&&st?.color==='red'&&red){assert.equal(shown.color,'red');banned++;}
  else if(a.bank==='rail-only'&&!locked)assert.equal(shown.color,'none');
  else assert.equal(shown.color,st?.color??'none');
  checks++;
 }
 const t=countdownDisplay(sg,s),st=sg.rawState(s.node,s.edge,s.countdownTurn);
 if(!st||st.uncertain||st.tram&&st.color==='red'||s.directional&&s.countdownTurn==='right'&&st.color==='red'&&!sg.entryReds(s.node,s.edge).right){assert.equal(t.remain,null);unknownTimers++;}
 else{assert.equal(t.remain,Math.min(99,Math.max(0,Math.ceil(st.remain))));assert.equal(t.color,st.color);knownTimers++;}
 checks++;
}
for(let t=0;t<125;t+=1.37){sg.time=t;cmp.time=t;for(const {s,h} of layouts){check(s,h,false);for(const a of h)assert.deepEqual(sg.rawState(a.node,a.edge,a.turn),cmp.rawState(a.node,a.edge,a.turn));}}
for(const age of [0,1.3,2.7,8])for(const id of sg.railArrowNodes){sg.tramLocks=new Map([[id,{age}]]);for(const {s,h} of layouts)if(s.node===id)check(s,h,true);}
const info=sg.nodes.get(2426),p=info.overlap,h=heads.find(x=>x.node===2426&&x.edge===12730&&x.turn==='right');
sg.tramLocks=new Map();sg.time=(p.group==='B'?1:info.gA+info.Y+info.R+1)-info.offset+info.cycle;
p.stage='off';p.wantU=false;assert.equal(directionDisplay(sg,h).color,'none');
p.stage='green';p.stem={color:'green',remain:20};assert.equal(directionDisplay(sg,h).color,'green');assert.equal(directionDisplay(sg,h).remain,null);
p.stage='off';p.wantU=true;p.uInside=true;assert.equal(directionDisplay(sg,h).color,'red');assert.equal(sg.entryReds(2426,12730).right,true);
console.log(JSON.stringify({signals:sg.nodes.size,poles:all.length,fullDirectionalApproaches:layouts.length,heads:heads.length,banks,nTimers,nCircles,skipped,threeOrMore:three,minHeadSpacing:minGap,checks,permissiveRedRightShownDark:permissive,explicitRedRightShownRed:banned,unknownTimers,knownTimers,sameControlStates:true,site2426:layouts.filter(x=>x.s.node===2426).map(x=>({edge:x.s.edge,turns:x.h.map(h=>h.turn),primary:x.s.countdownTurn,offset:x.s.cdAt,headOffsets:x.s.directionOffsets}))},null,2));
