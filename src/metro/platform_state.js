// Rebuilt in original fleet order once per displayed frame, as part of the
// existing LOD pass. Each station owns its own reusable list, so unloading it
// cannot leave a second map holding old trains or geometry.
export function clearPlatformVisits(stations){
  for(const rec of stations.values())(rec.frameTrains??=[]).length=0;
}
export function indexPlatformVisit(stations,t){
  if(t.stationId==null||(t.state==='run'&&!(t.inWindow&&t.flowExchange)))return;
  stations.get(t.stationId)?.frameTrains.push(t);
}
export function physicalPlatformSide(t){
  const side=t.doorSide||'left';return t.aEnd?side:side==='left'?'right':'left';
}
export function platformDoorState(t,state=t.doorState){
  return physicalPlatformSide(t)==='left'?state.kLeft:state.kRight;
}
export function movingDoor(state){
  const a=state.left,b=state.right;
  return a==='opening'||a==='closing'||a==='warning'||b==='opening'||b==='closing'||b==='warning';
}
