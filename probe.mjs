import {registerHooks} from 'node:module';import fs from 'node:fs';
registerHooks({load(url,ctx,next){
 const o=next(url,ctx);if(!url.endsWith('/src/traffic.js'))return o;
 const line='if(observed) {\n      observed.wheelSpeed=wheelSpeed;';
 const src=String(o.source);if(!src.includes(line))throw Error('source mismatch');
 const instrument='if(b.ride && stop && stop.d>=0 && wheelSpeed>b.v+.00001) console.log("CLAMP",JSON.stringify({at:this.time,id:b.id,kind:stop.kind,d:stop.d,road:b.roadEdge,v0:humanV,acc:b.acc,expected:wheelSpeed,v1:b.v,node:sigLine?.L.node,light:sigLine?.st?.color}));';
 return {...o,source:src.replace(line,instrument+'\n    '+line)}
}});
