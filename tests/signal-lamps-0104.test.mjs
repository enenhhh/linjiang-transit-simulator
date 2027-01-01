import {existsSync} from 'node:fs';
if(existsSync(new URL('../src/signal_lamp_layout.js',import.meta.url))){await import('./signal-lamps-0105.test.mjs');process.exit(0);}
import assert from 'node:assert/strict';import{readFileSync}from'node:fs';import{resolve}from'node:path';import{pathToFileURL}from'node:url';
const root=new URL('..',import.meta.url).pathname,old=root,base=pathToFileURL(resolve(root,'src')+'/'),load=n=>import(new URL(n+'.js',base));
const [{buildCitySteps},{SignalSystem},{signalPlacements,buildSignalPoles},{directionalHeadLayout,directionDisplay,ARROW_TURNS,HEAD_WIDTH,TIMER_WIDTH},{getTurnExits}]=await Promise.all(['city','signals','city_props','signal_lamps','lane_rules'].map(load));
const raw=readFileSync(resolve(old,'dist_single/index.html'),'utf8'),at=raw.indexOf('{"seed":20261029,"routes":'),plan=JSON.parse(raw.slice(at,raw.indexOf("')",at)));const gen=buildCitySteps(20261029,false,{plan});let r;do{r=gen.next()}while(!r.done);const c=r.value,sg=new SignalSystem(c,7331),sigs=signalPlacements(c);buildSignalPoles(sigs);
const heads=[],banks={},triple=[],near=[],bySig=[];let minGap=Infinity,onewaySkipped=0;
for(const s of sigs){
 const bank=sg.arrowBank(s.node,s.edge);if(!bank)continue;const h=directionalHeadLayout(c,s,bank);
 if(!h.length){onewaySkipped++;continue;}
 const e=c.edges[s.edge],dir=e.b===s.node?1:-1,legal=new Set(getTurnExits(c,e,dir).map(q=>q.turn));
 for(let i=0;i<h.length;i++){
  const a=h[i];assert(legal.has(a.turn));assert(Number.isFinite(a.x)&&Number.isFinite(a.z));assert.equal(a.h,s.h);
  assert(a.y-1.5/2>=4.5);assert(a.timerY-.38/2>6.2);
  if(i>0){const gap=h[i-1].offset-a.offset;minGap=Math.min(minGap,gap);assert(gap>=TIMER_WIDTH+.15);assert(ARROW_TURNS.indexOf(h[i-1].turn)<ARROW_TURNS.indexOf(a.turn));}
  // No arrow cabinet/time display intersects the original circular display.
  if(!s.railOnly){const q=Math.abs((s.x-s.head.x)*s.lx+(s.z-s.head.z)*s.lz-a.offset),z=Math.abs((s.x-s.cd.x)*s.lx+(s.z-s.cd.z)*s.lz-a.offset);assert(q>=.625+HEAD_WIDTH/2-.05,JSON.stringify({s,a,q}));assert(z>=.425+HEAD_WIDTH/2-.05);}
  banks[bank]=(banks[bank]||0)+1;heads.push(a);
 }
 if(h.length>=3)triple.push({site:s.node,edge:s.edge,bank,turns:h.map(q=>q.turn),arm:s.arm});
 if(s.node===2426)near.push({s,h});
 bySig.push({s,h});
}
let states=0,known=0,dark=0,unknown=0;
for(let t=0;t<120;t+=1.17){
 sg.time=t;
 for(const h of heads){const v=directionDisplay(sg,h,false),st=sg.rawState(h.node,h.edge,h.turn);if(h.bank.startsWith('rail')||h.bank==='right-main'&&!st?.arrow){assert.equal(v.color,'none');assert.equal(v.remain,null);dark++;}
 else{assert.equal(v.color,st.color);if(v.remain!=null){assert.equal(v.remain,Math.min(99,Math.max(0,Math.ceil(st.remain))));known++;}else unknown++;}
 states++;}
}
for(let age of [0,1.3,2.7,8])for(const id of sg.railArrowNodes){
 sg.tramLocks=new Map([[id,{age}]]);
 for(const a of heads.filter(h=>h.node===id)){const st=sg.rawState(id,a.edge,a.turn),v=directionDisplay(sg,a,true);assert.equal(v.color,st?.color??'none');if(st?.tram&&st.color==='red'){assert.equal(v.remain,null);unknown++;}states++;}
}
const overlap=sg.nodes.get(2426).overlap;sg.tramLocks=new Map();overlap.stage='green';overlap.stem={color:'green',remain:20};const info=sg.nodes.get(2426);sg.time=(overlap.group==='B'?1:info.gA+info.Y+info.R+1)-info.offset+info.cycle;
const right=heads.find(h=>h.node===2426&&h.turn==='right');assert.equal(directionDisplay(sg,right).color,'green');assert.equal(directionDisplay(sg,right).remain,null);
console.log(JSON.stringify({ordinarySignals:sg.nodes.size,poles:sigs.length,totalDirectionalHeads:heads.length,banks,minHeadSpacing:minGap,skippedNoLegalApproach:onewaySkipped,threeOrMore:triple.length,exampleTriples:triple.slice(0,10),near,states,known,dark,unknown,dynamicOverlapCountdownBlank:true},null,2));
