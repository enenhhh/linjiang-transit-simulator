// node tests/city-pace.mjs [project] [start] [end] [seconds]
// The engine simulates traffic around the player. Sample several independent locations.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [root='.',from='0',to='6',seconds='240']=process.argv.slice(2);
const mod=n=>import(new URL(n,pathToFileURL(resolve(root,'src')+'/')));
const [{buildCity},{SignalSystem},{PassengerSystem},{defaults}]=await Promise.all(['city','signals','passengers','settings'].map(s=>mod(s+'.js')));
const city=buildCity(20261029), dt=.1;
for(let i=+from;i<+to;i++){
 const [node,hour,weather]=[[96,8,'clear'],[515,17,'rain'],[247,12,'clear'],[1290,17,'clear'],[7154,8,'rain'],[6763,12,'clear']][i];
 const seed=7331+311*i;let rng=seed;Math.random=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/4294967296);
 const {Traffic}=await mod('traffic.js?sample='+i);
 const options={...defaults,weather,driverSeed:seed,trafficDensity:1,maxBuses:36,timeOfDay:hour};
 const t=new Traffic(null,city,new SignalSystem(city,seed),options),pax=new PassengerSystem(null,city,options);
 const {x,z}=city.nodes[node],player={x,z,y:0,h:0,speed:0,len:.4,wid:.4,ped:true,noHash:true};
 const prev=new WeakMap(),lineIds=new Set();
 const newStat=()=>({distance:0,ticks:0,stopped:0,exits:0,dwells:0,jerk:0,hard:0});
 const bus=newStat(),car=newStat();
 for(let k=0;k< (+seconds+40)*10;k++){
  const timeOfDay=hour+k*dt*4/3600;
  t.signals.update(dt);t.update(dt,{player,passengers:pax,weather,timeOfDay,grip:weather==='rain'?.75:1});
  pax.update(dt,{player,buses:t.buses,weather,timeOfDay});
  for(const list of [t.cars,t.buses])for(const v of list){
    const b=list===t.buses,stat=b?bus:car;
    const inside=b?v.roadNode!=null:v.mode==='turn',dwell=b&&v.state==='dwell';
    let q=prev.get(v);
    if(q&&k>=400){
     if(b)lineIds.add(v.lineId);
     stat.ticks++;stat.distance+=v.v*dt;stat.stopped+=v.v<.3;
     stat.exits+=q.inside&&!inside;stat.dwells+=!q.dwell&&dwell;
     stat.jerk+=Math.abs(v.acc-q.acc);stat.hard+=v.v-q.v<-.421;
    }
    if(!q){q={};prev.set(v,q)}
    Object.assign(q,{inside,dwell,v:v.v,acc:v.acc});
  }
 }
 console.log(JSON.stringify({node,hour,weather,seed,seconds:+seconds,bus,car,lines:lineIds.size,reds:t.stats.redRuns}));
}
