// Run the existing browser worker handler in a Node thread, using its same
// structured clone message format. No path/choice code is duplicated here.
import {parentPort,workerData} from 'node:worker_threads';
globalThis.self={postMessage:data=>parentPort.postMessage(data)};
await import(workerData);
parentPort.on('message',data=>self.onmessage({data}));
parentPort.postMessage({ready:true});
