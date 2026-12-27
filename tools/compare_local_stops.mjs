import {buildCity} from '../src/city.js';
import {createFlowNetwork} from '../src/flow_network.js';
import {createFlowDemand} from '../src/flow_demand.js';
import {pickFlowPath} from '../src/flow_choice.js';
const c=buildCity(20261029);
let z=c.localStopChanges;
console.log('added',z.length,new Set(z.map(q=>q.line)).size,'metro',z.filter(q=>c.stops[q.stop].metro!=null).length,'gaps',Object.fromEntries([...new Set(z.map(q=>q.gap))].map(k=>[k,z.filter(q=>q.gap===k).length])));
console.log('examples',z.filter(x=>!x.back).slice(0,10).map(x=>[c.lines[x.line].name,c.stops[x.stop].name]));
const plus=createFlowNetwork(c),d=createFlowDemand(c,plus,{seed:102,startDate:'2026-12-22'}), trips=[];
for(let h of [7,8,9,10,11,13,16,17,18,20])for(let m=0;m<60;m+=6){let t=h*3600+m*60;d.step(t,t+60,q=>trips.push(q))}
for(let q of z){let l=c.lines[q.line],a=l[q.back?'stopsBack':'stops'];a.splice(a.indexOf(q.stop),1)}
const base=createFlowNetwork(c);console.log('sample',trips.length)
let scores=[];for(let v of trips){
 const pair=[base,plus].map(n=>{let k=pickFlowPath(n,v,v.departSec,{});if(!k.legs?.length)return null;
 return [k.legs.length-1,(k.access+k.egress)/1.3+k.legs.reduce((a,l)=>a+l.walkSec+(l.egressSec||0)+l.rideSec+l.waitSec,0),k.legs.map(l=>l.service)]});
 scores.push([v.count,...pair])
}
const both=scores.filter(([,a,b])=>a&&b);
const sum=(rows,fn=()=>1)=>rows.reduce((t,[n,a,b])=>t+n*fn(a,b),0);
console.log({generated:sum(scores),before:sum(scores.filter(x=>x[1])),after:sum(scores.filter(x=>x[2])),both:sum(both),
 fewer:sum(both,(a,b)=>a[0]>b[0]),more:sum(both,(a,b)=>a[0]<b[0]),
 faster:sum(both,(a,b)=>a[1]>b[1]),slower:sum(both,(a,b)=>a[1]<b[1])});
for(const j of [0,1]) console.log(j?'补停后':'原站序',{
 direct:sum(both,(...x)=>x[j][0]===0),transfers:sum(both,(...x)=>x[j][0]),
 meanSec:sum(both,(...x)=>x[j][1])/sum(both)});
