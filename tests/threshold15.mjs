// One-state control sweep. Isolate closing-speed blending from vehicle motion.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const {anticipation}=await import(pathToFileURL(resolve(process.argv[2]||'.','src/road_driver.js')));
const v=2.264,car={type:'car',mode:'lane',e:{id:9}},b={type:'bus',roadEdge:9,h:0,P:{T:1.502,b:1.8636,s0:2.654},driver:{pace:1,coast:.23}};
function sample(v,c,base=-.25) {
 const lead={obj:{ref:car,h:0,acc:-4.5},v:v-c,gap:5.1806};
 return Math.min(base,anticipation(v,lead,b,base));
}
for(const [edge,fn] of [['closing',x=>sample(v,.6+x)],['ego',x=>sample(2+x,.8)]]){
 const a=fn(-1e-6),z=fn(1e-6);
 console.log({edge,a,z,delta:z-a});
 if(!process.argv[2])assert(Math.abs(a-z)<.001);
}
for(let i=0;i<200;i++)assert(sample(v,i*.01,-5)<=-5);
