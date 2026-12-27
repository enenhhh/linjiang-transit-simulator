import RouterWorker from './flow_route_worker.js?worker&inline';
import {installFlowWorker} from './flow_system.js';
installFlowWorker((_city,net)=>{const w=new RouterWorker();w.postMessage({network:{stops:net.stops,services:net.services,walks:net.walks}});return w;});
