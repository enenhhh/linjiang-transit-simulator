// Read-only visual layout of the existing signal controllers. One signal
// approach has at most one real countdown sign, never one per arrow.
import {getTurnExits} from './lane_rules.js';
export const ARROW_TURNS=['uturn','left','straight','right'];
export const ARROW_COLORS=['none','red','yellow','green'];
export const HEAD_WIDTH=.62,HEAD_HEIGHT=1.50,TIMER_WIDTH=.85,TIMER_HEIGHT=.55;
export const HEAD_Y=5.36,COUNT_Y=5.36;
const PRIORITY=['straight','left','uturn','right'];
export function approachVisualLayout(city,s,signals){
  const e=city.edges[s.edge],dir=e.b===s.node?1:-1;
  const legal=new Set(getTurnExits(city,e,dir).map(t=>t.turn));
  const turns=ARROW_TURNS.filter(t=>legal.has(t));
  const bank=signals?.arrowBank?.(s.node,s.edge)??null;
  const primary=PRIORITY.find(t=>legal.has(t))??'straight';
  s.countdownTurn=primary;
  s.directional=!!bank&&turns.length>0;
  s.bank=bank;
  s.countdownEnabled=!s.railOnly||s.directional;
  s.headAt=s.arm-.6;s.cdAt=s.arm-1.9;s.cdY=5.12;
  s.directionOffsets=null;
  if(!s.directional)return s;
  // Order from driver's left: U-turn, left, straight, right. Insert the
  // one countdown beside its actual primary controlled movement.
  const order=turns.slice(),at=order.indexOf(primary);
  order.splice(at+1,0,'countdown');
  const lo=s.directionSpanLo??.72,margin=.48,minStep=.99;
  s.arm=Math.max(s.arm,lo+margin+minStep*(order.length-1));
  const hi=s.directionSpanHi===undefined?s.arm-margin:Math.max(s.directionSpanHi,lo+minStep*(order.length-1));
  s.arm=Math.max(s.arm,hi+margin);
  const step=(hi-lo)/(order.length-1);
  s.directionOffsets={};
  order.forEach((name,i)=>{const d=hi-step*i;if(name==='countdown'){s.cdAt=d;s.cdY=COUNT_Y;}else s.directionOffsets[name]=d;});
  return s;
}
export function directionHeadLayout(city,s,bank){
  if(!bank||!s.directional||!s.directionOffsets)return [];
  return ARROW_TURNS.filter(t=>t in s.directionOffsets).map(turn=>{
    const offset=s.directionOffsets[turn];
    return {turn,bank,node:s.node,edge:s.edge,offset,x:s.x-s.lx*offset,z:s.z-s.lz*offset,h:s.h,y:HEAD_Y};
  });
}
export function redRightPermissive(st,turn){
  // Identical to SignalSystem.entryReds: a circular red is not an explicit
  // right-turn ban. It must not be painted as a red directional arrow.
  return turn==='right'&&st?.color==='red'&&st.allowRedRight!==false&&!st.tram&&!st.arrow;
}
export function directionDisplay(signals,h,locked=signals.tramLocks?.has(h.node)){
  if(h.bank==='rail-only'&&!locked)return {color:'none',remain:null,permissive:h.turn==='right'};
  const st=signals.rawState(h.node,h.edge,h.turn);
  if(redRightPermissive(st,h.turn))return {color:'none',remain:null,permissive:true};
  if(!st||!ARROW_COLORS.includes(st.color))return {color:'none',remain:null,permissive:h.turn==='right'};
  const known=st.countdownKnown!==false&&!st.uncertain&&!(st.tram&&st.color==='red')&&Number.isFinite(st.remain);
  return {color:st.color,remain:known?Math.max(0,Math.min(99,Math.ceil(st.displaySeconds??st.remain))):null,permissive:false};
}
export function countdownDisplay(signals,s,ordinaryState){
  if(!s.countdownEnabled)return {color:'none',remain:null};
  const st=s.countdownTurn==='straight'&&ordinaryState!==undefined?ordinaryState:signals.rawState(s.node,s.edge,s.countdownTurn);
  if(!st||s.directional&&redRightPermissive(st,s.countdownTurn)||st.countdownKnown===false||st.uncertain||st.tram&&st.color==='red'||!Number.isFinite(st.remain))return {color:'none',remain:null};
  return {color:st.color,remain:Math.max(0,Math.min(99,Math.ceil(st.displaySeconds??st.remain)))};
}
