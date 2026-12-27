// 15路东湖路无干扰直线，同种子、同一车长、同一位置起步。独立测试所有效率与个性组合。
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const load=s=>import(new URL(s+'.js',pathToFileURL(resolve(process.argv[2]||'.','src')+'/')));
const [{buildCity},{Traffic}]=await Promise.all(['city','traffic'].map(load));
const map=buildCity(20261029),city=Object.assign(Object.create(map),{busDepots:[],depots:[]});
const line=city.lines.find(l=>l.name==='15路'),dt=.1;
const modes=['slow','gentle','normal','brisk','extreme','auto'];
const habits=process.argv[3]==='base'?['auto']:['auto','veteran','smooth','regular','timely','direct','learner'];
for(const habit of habits){
 const means=[];
 for(const mode of modes){
  let total=0;
  for(let i=0;i<16;i++){
   const T=new Traffic(null,city,null,{driverSeed:7331+83*i,passengerRate:0,maxBuses:0});
   const b=T.addRideBus(line.id,mode,'b12',false,{habit});
   const L=b.geo.lines.find(l=>l.node===1118);
   const start=L.s-330-b.len/2-.3;
   Object.assign(b,{s:start,v:0,pi:0,acc:0,stopIdx:b.geo.stopAt.findIndex(q=>q.s>start),laneCooldown:1e6,skipChance:0});
   T._placeBus(b);
   let at30=null;
   for(let j=1;j<=150;j++){
    T._dt=dt;T.time=j*dt;T._rebuildHash(null);T._updateBus(b,dt,{timeOfDay:12,weather:'clear',grip:1});
    if(b.v*3.6>=30)at30??=T.time;
   }
   total+=b.s-start;
   console.log(JSON.stringify({mode,habit,i,pace:b.driverStyle.pace,actual:b.habit,at30,meters:b.s-start,kmh:b.v*3.6}));
   if(process.argv[3]!=='base'&&habit!=='auto')assert.equal(b.habit,habit);
  }
  means.push(total/16);
 }
 assert(means.slice(1,5).every((v,i)=>v>means[i]),JSON.stringify(means));
}
