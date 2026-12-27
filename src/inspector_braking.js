// Isolated approach to a stationary marker. No traffic, grade, actuation clamp
// at the marker or signal transitions. Uses the production brake/ramp functions.
import {plannedStop} from './road_driver.js';
import {takeUp} from './human_longitudinal.js';
export function brakingTrial(a,speed,room,wet){
  if(!a?.driver||!a.P||!(speed>0&&speed<=120&&room>=1&&room<=300))return null;
  const bus=a.type==='bus',dt=1/60;
  const ghost={type:a.type,v:speed/3.6,driver:a.driver,acc:0};
  const grip=(wet?.81:1)*(1-.09*Math.min(1,(a.passengers?.length||0)/(a.capacity||1)));
  const comfortable=(a.stopDecel||a.P.b)*grip,max=(bus?4.2:8)*grip;
  let x=0,t=0,peak=0;
  for(;t<70&&ghost.v>.03;t+=dt){
    const target=Math.min(0,Math.max(-max,plannedStop(ghost.v,room-x,ghost.acc,comfortable,a.P,a.driver.coast)));
    ghost.acc=takeUp(ghost,dt,target,a.P.jUp,bus&&target< -2.4?7:!bus&&target< -4.5?40:a.P.jDn);
    peak=Math.min(peak,ghost.acc);ghost.v=Math.max(0,ghost.v+ghost.acc*dt);x+=ghost.v*dt;
  }
  return {x,t,margin:room-x,peak,stopped:ghost.v<=.03};
}
