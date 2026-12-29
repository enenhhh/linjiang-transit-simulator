// In the offline single-file build Vite embeds this worker; no network/credential needed.
import {hydrateFlowNetwork} from './flow_router.js';
import {pickFlowPath} from './flow_choice.js';
let net;
self.onmessage=({data})=>{try{
 if(data.network){net=hydrateFlowNetwork(data.network);return;}
 if(data.tramScale){net.retimeTrams(data.tramScale,data.change);return;}
 const results=[];for(const [id,job,avoid] of data.jobs){
   results.push([id,pickFlowPath(net,job,data.now,data.crowding,avoid)]);}
 self.postMessage({results});
}catch(e){self.postMessage({error:String(e.message||e)});}};
