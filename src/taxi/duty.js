import {createPlayerAvatar,disposeObject3D} from '../vehicles.js';
import {dist,side} from './roads.js';
import {validFoot,doorFree,trackMovement,inBay,travelGuide} from './physical.js';
import {Passage} from './ride.js';
import {esc} from '../explore/util.js';

const base='lj.hire.preferences.';
const usable=(s,q)=>s.m.roads.legal(s.G.city.edges[q.edge],q.dir,q.s)&&s.available(q);
// Player-only requests remain separate from CityFlow. Their endpoints are
// physical kerbs; the driver still has to reach both in the normal car.
export class Duty {
  constructor(s,kind){
    this.s=s;this.G=s.G;this.m=s.m;this.kind=kind;this.last=0;this.due=0;this.id=0;
    this.onlineTime=0;this.extra=0;this.natural=0;this.lastDue=0;this.steady=0;
  }
  start(){
    const G=this.G,m=this.m,r=m.roads;
    const options=r.near(G.location(),620,100,q=>this.s.available(q));
    // Start a new shift at a kerb with a clear approach and enough length
    // to practice the first pick-up. No relocation once the session starts.
    let best=Infinity,spot=null;
    for(const q of options){
      const e=G.city.edges[q.edge],len=G.city.usableLength(e);
      const p=r.pos(e,q.dir,Math.max(24,q.s-110));
      const use=usable(this.s,p)&&validFoot(G.wq,p.foot)?p:q;
      const score=dist(G.player,use)+Math.max(0,255-(len-use.s))*2+(e.cls==='arterial'?32:0);
      if(score<best){spot=use;best=score;}
    }
    if(!spot){G.hud.toast('附近没有安全的出车点');return false;}
    const d=this.d=m.register(spot,this.kind,{player:true,online:false});
    try{
      const prefs=JSON.parse(localStorage.getItem(base+d.kind)||'{}');
      for(const k of ['radius','length','auto','chain','area','toward'])if(typeof prefs[k]===typeof d.prefs[k])d.prefs[k]=prefs[k];
    }catch{}
    if(!G.summonCar(d.prefab.body,d,spot)){m.remove(d);return false;}
    const car=G.car,lo=car.mesh.userData.doorOutside;
    Object.assign(G.player,side(spot,-lo.x,lo.z),{v:0});
    G.setState('driving');
    this.autoStart=true;return true;
  }
  target(){
    const o=this.d.current;
    if(!o)return null;
    return o.state==='riding'||o.state==='drop'?o.b:o.a;
  }
  startPoint(p,min=26){
    const r=this.m.roads,e=r.city.edges[p.edge],u=r.city.usableLength(e);
    for(let delta=min;delta<Math.min(325,u-p.s-15);delta+=9){
      const q=r.pos(e,p.dir,p.s+delta);
      if(usable(this.s,q))return q;
    }
    return null;
  }
  nextKerb(p,min,max){
    const r=this.m.roads,first=this.startPoint(p,min);if(first)return first;
    const center=side(p,0,min+90),near=r.near(center,Math.min(450,max),22,q=>this.s.available(q));
    let best=Infinity,b=null;
    for(const q of near){
      const direct=dist(p,q);if(direct<min*.72||direct>max)continue;
      const path=r.path(p,q,this.m.time);
      if(path&&path.meters>=min&&path.meters<=max&&path.seconds<best){b=q;best=path.seconds;}
    }
    return b;
  }
  extraOrder(){
    const d=this.d,m=this.m,p=m.source(d);if(!p||d.offer||d.next)return;
    const a=this.nextKerb(p,d.current?32:40,850);if(!a)return;
    const b=this.nextKerb(a,105,1750);if(!b)return;
    const pickup=m.roads.path(p,a,m.time),route=m.roads.path(a,b,m.time);
    if(!pickup||!route||pickup.meters>(d.prefs.radius||Infinity))return;
    const o=m.request({a,b,route,kind:d.kind,only:d,source:'driver',channel:d.kind==='cab'&&pickup.meters<115&&!d.current?'hail':'app',rider:'exclusive-'+d.id+'-'+(++this.id)});
    if(!o)return;
    if(!m.assign(m.quote(d,o)))m.cancel(o,'暂无合适司机');
    else this.extra++;
  }
  control(k,v){
    const d=this.d,m=this.m,G=this.G;
    if(!d)return;
    switch(k){
      case 'resume':
        if(G.mode!=='driving'){G.hud.toast('请先进入营运车辆');break;}
        if(!d.online){m.resume(d);this.due=G.time+3;G.hud.toast('已开始听单');}
        break;
      case 'pause': case 'end':
        m.pause(d,k==='end');this.autoStart=false;G.hud.toast(d.current?'本单结束后停止接单':k==='end'?'已收车':'听单已暂停');break;
      case 'accept':if(!m.accept(d))G.hud.toast('订单状态已改变');break;
      case 'decline':if(d.offer)m.requeue(d.offer);break;
      case 'giveback':if(d.current&&!this.passage)m.requeue(d.current);break;
      case 'release':if(d.next)m.requeue(d.next);break;
      case 'guide':if(this.target())travelGuide(G,m,d,this.target());break;
      case 'boundary':d.prefs.area=String(v||'');break;
      case 'auto':case 'chain':case 'toward':
        d.prefs[k]=!d.prefs[k];
        if(k==='chain'&&!d.prefs.chain){
          if(d.next)m.requeue(d.next);
          if(d.current&&d.offer)m.requeue(d.offer);
        }
        if(k==='auto'&&d.prefs.auto&&d.offer)m.accept(d);
        break;
      case 'radius':d.prefs.radius=Number(v);break;
      case 'length':d.prefs.length=v;break;
    }
    m.index(d);this.s.panel.changed=true;
    try{localStorage.setItem(base+d.kind,JSON.stringify(d.prefs));}catch{}
  }
  removeAvatar(){
    if(!this.av)return;
    this.av.removeFromParent();disposeObject3D(this.av);this.av=null;
  }
  event(type,o){
    const G=this.G,d=this.d,m=this.m;
    this.s.panel.changed=true;
    if(type==='offer'||type==='reserved'){
      G.audio.playCardBeep?.();G.hud.toast((type==='reserved'?'已预接下一单 · ':'新订单 · ')+o.a.road+' → '+o.b.road);
    }
    if(type==='pickup'||type==='riding'){
      this.steady=0;d.motion=0;
      if(type==='pickup'){
        this.removeAvatar();this.av=createPlayerAvatar(o.id+3001);G.scene.add(this.av);
        const p=o.a.foot;this.av.position.set(p.x,G.wq.groundY(p.x,p.z,p.y||0),p.z);this.av.rotation.y=p.h+Math.PI/2;
        if(o.party)this.natural++;this.tripStart=G.time;
      }
      this.due=G.time+(type==='riding'?6:3);
      travelGuide(G,m,d,this.target());
      if(type==='riding')G.hud.toast('乘客已上车 · 开始计费');
    }
    if(type==='waiting'||type==='drop'){
      G.stopRoadNav(true);G.state._setGear?.('P');
      G.hud.toast(type==='waiting'?'已靠稳，请等乘客上车':'到达目的地，请等乘客下车');
    }
    if(type==='requeue'||type==='done'||type==='cancelled'){
      if(o.source==='driver'&&type==='requeue')m.cancel(o,'已退单');
      if(!d.current){this.removeAvatar();G.stopRoadNav(true);this.due=G.time+6;}
      if(type==='done'){
        this.s.record(o);G.audio.playCardBeep?.();
        G.hud.banner('到账 ¥'+o.net.toFixed(2)+' · '+o.rating+' 星'+(o.linked?' · 连单完成':''),4);
      }
    }
  }
  strip(){
    const d=this.d,o=d.current,q=d.offer;
    if(q)return '<button data-hire="open">'+(o?'预派':'新单')+' · '+esc(q.a.road)+' → '+esc(q.b.road)+' ¥'+q.quote.toFixed(1)+'</button><button data-hire="accept">接单</button><button data-hire="decline">拒绝</button>';
    const state=!o?d.online?'听单中':d.prefs.closeAfter?'已收车':'暂停听单':o.state==='pickup'?
      '接客 '+Math.ceil(dist(this.G.location(),o.a))+' m':o.state==='riding'?'送客 ¥'+o.charge.toFixed(2):o.state==='waiting'?'乘客上车':'乘客下车';
    const suffix=d.next?'下单 '+esc(d.next.a.road):o?(o.source==='driver'?'专属单':o.n+' 人'):'净收 ¥'+d.stats.net.toFixed(2);
    return '<button data-hire="open"><strong>'+state+'</strong>　'+suffix+' ›</button>';
  }
  step(dt){
    const d=this.d,m=this.m,G=this.G,P=G.car?.phys;
    if(!P||G.mode!=='driving'||G.state.phase!=='drive')return;
    if(this.autoStart){this.autoStart=false;this.control('resume');}
    if(d.online||d.current)this.onlineTime+=dt;
    const o=d.current;
    trackMovement(m,d,P,dt);
    if(!o&&G.time>=this.last){
      this.last=G.time+.8;d.pos=m.roads.locate(P)||d.pos;m.index(d);
    }
    if(m.source(d)&&G.time>=this.due){
      this.due=G.time+14;this.extraOrder();
    }
    const mesh=G.car.mesh;
    mesh.userData.meter(o?.state==='riding'?'¥ '+o.charge.toFixed(1):o?'已约':d.online?'空车':'收车',!o&&d.online);
    if(!o)return;
    if(this.passage){
      if(this.passage.step(dt)){
        const exit=this.passage.exit;this.passage=null;
        if(exit)m.settle(d);else m.board(d);
      }
      return;
    }
    const target=this.target();
    if(this.av&&(o.state==='pickup'||o.state==='waiting')){
      this.av.visible=m.time>=(o.readyAt||0);
      if(this.av.visible)this.av.userData.animate({mode:'walk',phase:0,speed:0,time:G.time,dt});
    }
    if(o.state==='pickup'&&G.time-this.tripStart>Math.max(240,o.pickup.seconds+150)&&!inBay(P,o.a)){
      m.requeue(o,90);G.hud.toast('接驾超时，已退回订单');return;
    }
    if(o.state==='pickup'||o.state==='riding'){
      this.steady=inBay(P,target,3.6)&&Math.abs(P.speed)<.055?this.steady+dt:0;
      if(this.steady<.35)return;
      if(!validFoot(G.wq,target.foot)||!doorFree(G.traffic,P,target.foot))return;
      d.pos=m.roads.locate(P);
      if(o.state==='pickup')m.arrive(d);else m.drop(d);
    }
    if((o.state==='waiting'||o.state==='drop')&&m.time>=(o.readyAt||0)&&doorFree(G.traffic,P,target.foot)){
      this.passage=new Passage(G,this.av,P,mesh,target.foot,o.state==='drop');
    }
  }
  dispose(){this.removeAvatar();}
}
