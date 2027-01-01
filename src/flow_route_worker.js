// In the offline single-file build Vite embeds this worker; no network/credential needed.
import {hydrateFlowNetwork} from './flow_router.js';
import {pickFlowPath} from './flow_choice.js';
import {createHireRouter} from './taxi/route_search.js';
let net,route;
self.onmessage=({data})=>{try{
 if(data.network)net=hydrateFlowNetwork(data.network);
 if(data.network||data.roads){
  // A late road index must not reset transit caches or tram retiming.
  route=null;
  if(data.roads)try{route=createHireRouter(data.roads);}catch{/* disabled on the first hint */}
  return;
 }
 // Hints have no entry in the passenger FIFO. A failed hint must not
 // terminate the transit worker or discard an outstanding transit batch.
 if(data.hireId!==undefined){
  try{
   const path=route?.(data.source,data.target)??null;
   self.postMessage({hireId:data.hireId,path,disabled:!route},path?[path.buffer]:[]);
  }catch{
   route=null;
   self.postMessage({hireId:data.hireId,disabled:true});
  }
  return;
 }
 if(data.tramScale){net.retimeTrams(data.tramScale,data.change);return;}
 // A deferred opening can contain hundreds of routes. Stream complete
 // prefixes while the next searches run. Keep the same network, epoch,
 // crowd snapshot and FIFO. The ledger stays fenced by outstanding IDs.
 let results=[];for(const [id,job,avoid] of data.jobs){
   results.push([id,pickFlowPath(net,job,data.now,data.crowding,avoid)]);
   if(results.length===4 && data.jobs.length>8){
    self.postMessage({results});results=[];
   }
 }
 if(results.length)self.postMessage({results});
}catch(e){self.postMessage({error:String(e.message||e)});}};
