import RouterWorker from './flow_route_worker.js?worker&inline';
import {installFlowWorker} from './flow_system.js';
import {RoutePreview} from './taxi/route_preview.js';

installFlowWorker((city,net)=>{
 const w=new RouterWorker();
 const network={stops:net.stops,services:net.services,walks:net.walks};
 // A history-only worker never needs a copy of the road graph.
 try{w.postMessage({network});}catch(error){w.terminate();throw error;}
 try{w.hirePreview=new RoutePreview(w);}catch(error){console.warn('[出租车预计算] 使用即时寻路',error);}
 return w;
});
