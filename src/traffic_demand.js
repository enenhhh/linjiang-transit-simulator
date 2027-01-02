// Actuated extension on uncoordinated surface crossings. Demand is sampled
// from live approaches. Never advance a red, skip a clearance, reopen a
// pedestrian window or alter a tram/priority lock.
export function sampleDemand(T) {
  const sg=T.signals;
  if(!sg?.nodes?.size || !sg.extendGreen || !T.city.edgeHalfWidth || sg.timeScale!==1 || T.settings?.adaptiveSignals===false) return;
  if(T.time<(T._senseAt??0))return;
  T._senseAt=T.time+.48;
  const demand=T._activeDemand??=new Map();
  demand.clear();
  function add(a,bus){
    if(a.bike || (bus?a.state!=='drive'||a.roadNode!=null:a.mode!=='lane'||!a.decision))return;
    const edge=bus?T.city.edges[a.roadEdge]:a.e;
    if(!edge||edge.gradeSep||edge.ramp||edge.roundaboutRole)return;
    const node=bus?a._nl?.node:a.decision.node, info=sg.nodes.get(node);
    if(!info || info.rePaired || info.pedOnlyB || info.groups.size!==4 ||
        sg.coordInfo?.has(node)||sg.hasPriorityControl?.(node)||sg.tramLocks?.has(node))return;
    const g=info.groups.get(edge.id);
    const dist=bus?a._nl.d:T.city.usableLength(edge)-a.s-a.len*.5-.3;
    if(!g||!(dist>=0&&dist<65))return;
    let row=demand.get(node);
    if(!row){row={A:{n:0,w:0,q:0,d:Infinity},B:{n:0,w:0,q:0,d:Infinity}};demand.set(node,row)}
    const d=row[g];
    d.n++;
    if(a.v<1.2)d.q++;
    if(a.v<.5){
      if(a._demandNode!==node || T.time-(a._sampled??0)>1){a._demandNode=node;a._waitFrom=T.time}
      a._sampled=T.time;
      d.w=Math.max(d.w,T.time-a._waitFrom);
    }
    if(!bus && dist<d.d){d.d=dist;d.head=a;d.edge=edge.id}
  }
  for(const a of T.cars)add(a,false);
  for(const b of T.buses)add(b,true);
  for(const [node,row] of demand){
    const info=sg.nodes.get(node);
    if(info.tspAt!=null&&sg.time-info.tspAt<info.cycle)continue;
    for(const g of ['A','B']){
      const d=row[g],other=row[g==='A'?'B':'A'];
      if(!d.head||d.d>22||d.n<3||other.w>24||d.q===0||d.n+d.q+d.w/6<other.n+other.q+other.w/6+2)continue;
      const state=sg.rawState(node,d.edge);
      if(state?.color!=='green'||state.remain<2||state.remain>13)continue;
      const h=d.head,dc=h.decision;
      if(h._yieldPed||h._pyObj||T._exitBlocked(h,dc.edge,dc.dir,T._outLane(h,dc)))continue;
      const ext=Math.min(5,Math.max(2,d.q+1));
      // If WALK is already closed it must remain closed after the extension.
      let legal=true;
      for(const [e,group] of info.groups){
        if(g===group)continue;
        const tail=Math.max(4,T.city.edgeHalfWidth(T.city.edges[e])*2-info.Y-info.R);
        if(state.remain<=tail && state.remain+ext>tail){legal=false;break}
      }
      if(!legal)continue;
      
      const seconds=sg.extendGreen(node,d.edge,ext,5,true);
      if(seconds>0){
        
        const log=T.adaptiveStats??={grants:0,seconds:0};
        log.grants++;log.seconds+=seconds;
      }
    }
  }
}
