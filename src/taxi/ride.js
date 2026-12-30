import {PlayerState} from '../explore/states.js';
import {side,dist,clamp} from './roads.js';
import {doorFree,validFoot,inBay} from './physical.js';

const lerp=(a,b,u)=>a+(b-a)*u;
const smooth=t=>{const u=clamp(t,0,1);return u*u*(3-2*u);};
export const rearDoor=(car,mesh)=>side(car,-mesh.userData.rearOutside.x,mesh.userData.rearOutside.z);
export function seated(av,mesh,driver,time){
  const seat=driver?mesh.userData.driverSeat:mesh.userData.rearSeat;
  mesh.add(av);av.position.set(seat.x,seat.y-av.userData.hipHeight+.08,seat.z);
  av.rotation.set(0,0,0);av.visible=true;
  av.userData.animate({mode:'sit',drive:driver,time,dt:1/60});
}
// The same real door, foot path and animated avatar for a controlled rider
// and the person picked up by a player driver. The car remains held throughout.
export class Passage {
  constructor(G,av,car,mesh,walk,exit=false){
    Object.assign(this,{G,av,car,mesh,walk,exit});
    this.out=rearDoor(car,mesh);
    this.duration=Math.max(.24,dist(walk,this.out)/1.42);
    this.t=0;this.total=this.duration+1.28;
    G.audio.playDoorOpen?.();
  }
  step(dt){
    const {G,av,mesh,walk,out}=this,u=mesh.userData,seat=u.rearSeat;
    this.t+=dt;
    const t=this.exit?this.total-this.t:this.t,at=t-this.duration;
    const door=smooth((at+.05)/.39)*(1-smooth((at-.87)/.41));
    u.setRear(door);
    av.visible=true;av.userData.setHeadVisible(true);
    if(at<.35){
      if(av.parent!==G.scene)G.scene.add(av);
      const k=clamp(t/this.duration,0,1),x=lerp(walk.x,out.x,k),z=lerp(walk.z,out.z,k);
      av.position.set(x,G.wq.groundY(x,z,this.car.y||0),z);
      av.rotation.set(0,(this.exit?Math.PI:0)+Math.atan2(out.x-walk.x,out.z-walk.z),0);
      av.userData.animate({mode:'walk',speed:k<1?1.4:0,phase:this.t*5.8,time:G.time,dt});
    }else{
      if(av.parent!==mesh)mesh.add(av);
      const k=smooth((at-.35)/.55);
      av.position.set(lerp(u.rearOutside.x,seat.x,k),lerp(0,seat.y-av.userData.hipHeight+.08,k),lerp(u.rearOutside.z,seat.z,k));
      av.rotation.set(0,(1-k)*Math.PI/2,0);
      av.userData.animate({mode:'sit',drive:false,time:G.time,dt});
    }
    if(this.t<this.total)return false;
    u.setRear(0);G.audio.playDoorClose?.();return true;
  }
}

export class TaxiPassenger extends PlayerState {
  constructor(G){super(G,'taxiPassenger');}
  enter(prev,{order}){
    const G=this.G,a=order.driver.agent;
    this.order=order;this.car=a;this.inner=false;
    this.door=new Passage(G,G.avatar,a,a.mesh,{...G.player});
    this.look(0,0);G.xcam.lookYaw=0;G.xcam.lookPitch=0;G.xcam.blend(.45);
    G.traffic.setPlayerCrosswalk(null);G.stopRoadNav(true);G.setBusWait(null);
    G.passengers.clearPlayerWait();
  }
  exit(){
    const G=this.G;
    G.scene.add(G.avatar);G.avatar.userData.setHeadVisible(true);G.avatar.visible=true;
    this.car?.mesh?.userData.setRear(0);this.car=null;this.order=null;this.door=null;
  }
  look(dx,dy){
    if(!this.inner)return;
    const c=this.G.xcam;
    c.lookYaw=clamp(c.lookYaw-dx*.005,-2.7,2.7);c.lookPitch=clamp(c.lookPitch-dy*.0045,-1.1,1.1);
  }
  update(dt){
    const G=this.G,o=this.order,d=o.driver,a=this.car;
    if(this.door){
      if(!this.door.step(dt))return;
      const exiting=this.door.exit;this.door=null;
      if(exiting){
        const p=o.b.foot;
        Object.assign(G.player,{x:p.x,y:G.wq.groundY(p.x,p.z,p.y||0),z:p.z,h:p.h,v:0,vy:0});
        G.setState('onFoot',{yaw:p.h});G.taxi.m.settle(d);
        return;
      }
      G.taxi.m.board(d);this.view(true);
    }
    Object.assign(G.player,{x:a.x,y:a.y||0,z:a.z,h:a.h,v:0});
  }
  view(inner){
    this.inner=inner;
    const G=this.G;G.xcam.lookYaw=0;G.xcam.lookPitch=0;G.xcam._chaseYaw=null;G.xcam.blend(.34);
    G.avatar.userData.setHeadVisible(!inner);
  }
  action(k){
    if(this.door)return true;
    if(k==='view'||k==='camera'){this.view(!this.inner);return true;}
    if(['exit','interact','alightTaxi'].includes(k)){
      const G=this.G,a=this.car,p=this.order.b;
      if(this.order.state!=='drop'){G.hud.toast('到达目的地、靠稳后下车');return true;}
      if(!inBay(a,p,1.5)||!validFoot(G.wq,p.foot)||!doorFree(G.traffic,a,p.foot)){
        G.hud.toast('右侧有通行车辆，请稍候');return true;
      }
      this.view(false);
      this.door=new Passage(G,G.avatar,a,a.mesh,p.foot,true);return true;
    }
    return false;
  }
  playerObstacle(){return {...this.location(),speed:this.car.v,noHash:true,len:.6,wid:.5,ped:true};}
  location(){const a=this.car;return {x:a.x,z:a.z,y:a.y||0,h:a.h};}
  speed(){return this.car.v;}
  mapHeading(){return this.car.h;}
  updateAudio(){
    const G=this.G,a=this.car;
    G.audio.update({speed:a.v,motorLoad:clamp((a.acc||0)/3,0,1),motorRpm:a.v*128,regen:clamp(-(a.acc||0)/4,0,1),
      inside:this.inner,doorsMoving:false,indicator:false,raining:G.weather==='rain',wind:a.v/30});
  }
  updateCamera(dt){
    const a=this.car,c=this.G.xcam,v={...this.location(),pitch:a.pitch||0,speed:a.v};
    if(!this.inner)c.chase(dt,v,{back:6.8,up:2.25});
    else c.mounted(dt,v,a.mesh.userData.rearEye,{fov:74,pitch:-.05});
  }
  hudStatus(){
    const d=this.order.driver,a=this.car,show=this.G.settings.showRideSpeed;
    return {icon:'car',mode:d.prefab.label,hideSpeed:!show,speed:a.v*3.6,
      sub:d.plate+(show?' · '+({calm:'稳健',normal:'平稳',aggressive:'积极'}[a.pers]||''):'')};
  }
  prompts(){
    if(this.door)return [];
    const list=[{key:'C',text:this.inner?'车外视角':'后排视角',action:'camera'}];
    if(this.order.state==='drop')list.unshift({key:'F',text:'下车结算',action:'alightTaxi'});
    return list;
  }
}
