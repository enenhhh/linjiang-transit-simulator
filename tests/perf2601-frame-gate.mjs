// Two already-prepared renderer instances. Both must reach the SAME fixed
// simulation ordinal; one real draw plus readback then the other, never in
// parallel. Flip first renderer every ordinal and every initialization order.
import assert from 'node:assert/strict';
export function frameGate(ids){
 assert(ids.length===2&&new Set(ids).size===2);let k=0,waiting=new Map(),busy=false,failure=null,notify;
 const firstReady=new Promise(r=>{notify=r});const orderLog=[];
 async function pump(){
  if(busy||failure||waiting.size!==2)return;
  busy=true;const batch=waiting;waiting=new Map();
  const order=k%2?[...ids].reverse():ids;
  try{const result=new Map();for(const id of order) result.set(id,await batch.get(id).fn());
   orderLog.push(order[0]);k++;busy=false;for(const [id,req] of batch)req.done(result.get(id));
  }catch(error){failure=error;busy=false;for(const q of batch.values())q.fail(error);for(const q of waiting.values())q.fail(error);waiting.clear();}
 }
 return{firstReady,orderLog,exec(id,ord,fn){
   if(failure)return Promise.reject(failure);
   assert(ids.includes(id)&&ord===k&&!waiting.has(id)&&typeof fn==='function');notify();
   return new Promise((done,fail)=>{waiting.set(id,{fn,done,fail});void pump()});
  },abort(e){failure=e;for(const q of waiting.values())q.fail(e);waiting.clear();}};
}
