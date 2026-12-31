// Choose from the actual access points of the same two land-use sites.
// Never move waiting/rerouting people to a different origin after they've arrived.
function choose(net,g,now,crowding,avoid) {
 const p=g.profile||{},walkCap=p.maxWalkM??650;
 const starts=g.accessChoices?.length?g.accessChoices:[{id:g.from,m:g.access||0}];
 const ends=g.egressChoices?.length?g.egressChoices:[{id:g.to,m:g.egress||0}];
 const pairs=[];for(const a of starts)for(const b of ends)if((a.m||0)+(b.m||0)<=walkCap)pairs.push({a,b,m:(a.m||0)+(b.m||0),first:a.id===g.from&&b.id===g.to});
 if(!pairs.length)return {result:{why:'access'},cost:Infinity};
 pairs.sort((a,b)=>Number(b.first)-Number(a.first)||a.m-b.m);
 // 在有限搜索次数内，先比较原首选、可直达组合和两端轨道站。
 const direct=pairs.find(q=>net.direct?.(q.a.id,q.b.id));
 const rail=pairs.find(q=>String(q.a.id).startsWith('metro:')&&String(q.b.id).startsWith('metro:'));
 // Each pair is a distinct object. Promote by identity, retaining the
 // same stable order, without copying every pair into a Set and back.
 const shortlist=[pairs[0]];
 if(direct&&direct!==pairs[0])shortlist.push(direct);
 if(rail&&rail!==pairs[0]&&rail!==direct)shortlist.push(rail);
 for(let i=1;i<pairs.length&&shortlist.length<6;i++){
   const q=pairs[i];if(q!==direct&&q!==rail)shortlist.push(q);
 }
 let best=null,bestCost=Infinity,count=0;
 for(const {a,b,m} of shortlist){if(++count>6)break;
   const common={from:a.id,to:b.id,access:a.m||0,egress:b.m||0};
   if(a.id===b.id){const cost=m/1.3*(p.walkWeight||1.2);if(cost<bestCost){bestCost=cost;best={...common,walkOnly:true};}continue;}
   const legs=net.plan(a.id,b.id,{...p,maxWalkM:walkCap-m},{nowSec:now+Math.max(0,(a.m||0)/1.3-(g.initialWalk||0)),crowding,avoidService:avoid});
   if(!legs?.length)continue;
   let cost=(m/1.3+(legs.at(-1).egressSec||0))*(p.walkWeight||1.2);
   for(const l of legs){cost+=(l.fareYuan||0)*(p.fareWeight??20)+(l.walkSec||0)*(p.walkWeight||1.2)+(l.waitSec||0)*(p.waitWeight||1.3)+(l.rideSec||0)*((p.timeWeight||1)+(p.crowdWeight||0)*Math.max(0,(l.crowding||0)-.45));}
   cost+=(legs.length-1)*(p.transferPenaltySec??100);
   if(cost<bestCost){bestCost=cost;best={...common,legs};}
   if(count>=3 || (count>=2 && legs.length<=2 && (!rail || shortlist.indexOf(rail)<count)))break;
 }
 return {result:best||{why:'noRoute'},cost:bestCost};
}

export function pickFlowPath(net,g,now,crowding,avoid){
 const chosen=choose(net,g,now,crowding,avoid);
 // Adding a service can alter a bounded search's labels and prune a cheaper
 // already-existing alternative. Only newly selected tram paths need this
 // check; ordinary pre-existing bus/metro callers retain the old behavior.
 if(!chosen.result.legs?.some(l=>l.mode==='tram'))return chosen.result;
 const excluded=new Set(avoid instanceof Set||Array.isArray(avoid)?avoid:avoid?[avoid]:[]);
 for(const s of net.services)if(s.mode==='tram')excluded.add(s.id);
 const alternative=choose(net,g,now,crowding,excluded);
 return alternative.cost<chosen.cost?alternative.result:chosen.result;
}
