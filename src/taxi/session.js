import {createPlayerCarMesh,createPlayerAvatar,disposeObject3D} from '../vehicles.js';
import {dist,side} from './roads.js';
import {RoadHires,validFoot,clearPavement,viewTest,doorFree,inBay} from './physical.js';
import {rearDoor,seated} from './ride.js';
import {Duty} from './duty.js';
import {CabPanel,formatDist,duration} from './phone.js';

const receiptKey='lj.hire.receipts.1';
export class TaxiSession {
  constructor(G){
    this.G=G;const m=this.m=G.cityFlow.hire;
    this.road=new RoadHires(m,G.traffic,{
      makeMesh(d){
        const car=createPlayerCarMesh(d.prefab.body,d.color,d);
        seated(createPlayerAvatar(2701+d.id),car,true,G.time);
        return car;
      },
      freeMesh:disposeObject3D,
      stalled:o=>this.rematch(o)
    });
    this.panel=new CabPanel(this);
    this.receipts=[];
    try{const a=JSON.parse(localStorage.getItem(receiptKey));if(Array.isArray(a))this.receipts=a.slice(0,40);}catch{}
    m.localEvent=(event,o,previous)=>this.event(event,o,previous);
    this.strip=document.createElement('div');this.strip.className='hire-trip';
    G.hud.el.append(this.strip);this.strip.hidden=true;
    this.strip.addEventListener('click',e=>{
      const act=e.target.closest('[data-hire]')?.dataset.hire;
      if(act==='accept'||act==='decline')this.duty?.control(act);
      else if(act==='follow')this.follow();
      else if(act==='board')this.act('hireBoard',{});
      else if(act==='alight')G.state.action('alightTaxi');
      else this.open();
    });
    this.pin=document.createElement('div');this.pin.className='hire-pin';this.pin.hidden=true;
    G.hud.el.append(this.pin);this.pinPoint=G.camera.position.clone();
  }
  startDriver(kind){
    const duty=new Duty(this,kind);
    if(duty.start())this.duty=duty;
  }
  get driver(){return this.duty?.d;}
  save(){
    try{localStorage.setItem(receiptKey,JSON.stringify(this.receipts));}catch{}
  }
  record(o){
    const row={source:o.source==='rider'?'rider':'driver',kind:o.kind,a:o.a.name,b:o.b.name,
      plate:o.driver?.plate||'',meters:o.meters,seconds:Math.max(0,this.m.time-(o.boarded??this.m.time)),
      fare:o.charge,net:o.net||0,state:o.state,time:this.m.calendar,rating:o.rating,linked:o.linked||false};
    this.receipts.unshift(row);this.receipts.length=Math.min(40,this.receipts.length);this.save();
    return row;
  }
  event(type,o,previous){
    this.road.event(type,o,previous);
    if((o.driver||previous)?.player)this.duty?.event(type,o);
    if(o.source!=='rider')return;
    const G=this.G;
    if(type==='pickup'){
      this.retryAt=Infinity;
      G.hud.toast(o.driver.plate+' 已接单 · '+o.driver.paint+o.driver.prefab.model);
    }else if(type==='waiting'){
      G.audio.playCardBeep?.();G.hud.banner('车已到，请从右后门上车',4);
    }else if(type==='drop'){
      G.audio.playCardBeep?.();G.hud.banner('已到达 '+o.b.name+' · 请从右侧下车',4);
    }else if(type==='done'||type==='cancelled'){
      this.order=null;this.canWalk=false;this.walking=null;this.face=null;this.retryAt=Infinity;
      if(G.roadNav?.dest.hireId===o.id)G.stopRoadNav(true);
      const receipt=this.record(o);
      if(type==='done'){
        G.audio.playCardBeep?.();this.panel.receipt=receipt;this.open('receipt');
      }else G.hud.toast(o.reason||'订单已取消');
    }
    this.panel.changed=true;
  }
  context(){
    const G=this.G,player=G.location();
    return {player,visible:viewTest(G.camera,player),obstructed:p=>G.wq.inWater(p.x,p.z,1,p.y||0)||
      G.wq.inLandmark(p.x,p.z,1,p.y||0)||G.wq.pushOutLots(p.x,p.z,1,p.y||0).hit};
  }
  available(p){return this.m.free(p)&&validFoot(this.G.wq,p.foot);}
  request(trip,kind,hail=false){
    const G=this.G,m=this.m;
    if(this.order||this.driver||G.mode!=='onFoot'||G.state.visit?.inside||!trip||!this.available(trip.a)){
      G.hud.toast('请先回到街边，重新选择上车点');return false;
    }
    m.clock();
    const o=m.request({...trip,kind,rider:'walk-player',source:'rider',channel:hail?'hail':'app',
      response:G.settings.pickupMode,wallRequested:performance.now(),requestedAt:G.time});
    if(!o)return false;
    this.order=o;G.setBusWait(null);this.panel.close(true);
    this.match();this.walkAvailable();this.hud();
    if(dist(G.player,o.a.foot)>5)this.walkGuide(o);
    return true;
  }
  walkAvailable(){
    const G=this.G,o=this.order;
    this.checkedAt=G.time;
    this.checkedPos={x:G.player.x,z:G.player.z};
    this.canWalk=G.mode==='onFoot'&&!!o&&!G.state.visit?.inside&&
      dist(G.player,o.a.foot)>1.4&&clearPavement(G.wq,G.player,o.a.foot);
    return this.canWalk;
  }
  follow(){
    const G=this.G,o=this.order;
    if(this.walking){this.walking=null;this.face=null;this.panel.changed=true;this.hud();return;}
    if(!this.walkAvailable()){G.hud.toast('请沿人行道步行到上车点');this.hud();return;}
    this.walking={o,best:Infinity,at:G.time};this.panel.changed=true;
    this.face=o;
    if(G.roadNav?.dest.hireId===o.id)G.stopRoadNav(true);
    this.hud();
  }
  // This is a motion request to the normal pedestrian controller, never
  // a position change. Manual controls always have priority.
  walkInput(m,dt,allow){
    const G=this.G,p=G.player,w=this.walking,o=this.order;
    if(!o||!allow||m.mag>.06||p.stagger>0||o!==w?.o&&w){
      if(w)this.panel.changed=true;
      this.walking=null;this.face=null;return m;
    }
    const q=o.a.foot,delta=dist(q,p),c=G.xcam;
    if(w){
      if(delta<.53||this.boardable()){
        this.walking=null;this.panel.changed=true;
      }else{
        if(delta<w.best-.15){w.best=delta;w.at=G.time;}
        const dx=(q.x-p.x)/delta,dz=(q.z-p.z)/delta;
        const ahead={x:p.x+dx*Math.min(.75,delta),z:p.z+dz*Math.min(.75,delta),y:p.y};
        if(G.time-w.at>1.25||!validFoot(G.wq,ahead)){
          this.walking=null;this.face=null;
          G.hud.toast('前方受阻，请手动步行');return m;
        }
        // Walking speed is bounded by the existing controller. Ease off
        // near the kerb, and during the initial turn on the pavement.
        const h=Math.atan2(dx,dz),yaw=c.yaw;
        const turn=Math.atan2(Math.sin(h-yaw),Math.cos(h-yaw));
        if(this.face)c.yaw+=Math.min(1,dt*6)*turn;
        const mag=Math.min(.55,delta*.43,Math.cos(h-p.h)<.85&&G.state.view!=='first'?.12:1);
        return {x:Math.sin(c.yaw-h)*mag,y:Math.cos(c.yaw-h)*mag,mag};
      }
    }
    if(this.face===o&&o.state==='waiting'&&delta<3){
      const a=o.driver?.agent;
      if(a){
        const h=Math.atan2(a.x-p.x,a.z-p.z)-c.yaw;
        const turn=Math.atan2(Math.sin(h),Math.cos(h));
        c.yaw+=Math.min(1,dt*5)*turn;
        if(Math.abs(turn)<.015)this.face=null;
      }
    }
    return m;
  }
  walkGuide(o){
    this.G.startRoadNav({...o.a.foot,hireId:o.id,name:'上车点 · '+o.a.road},'walk');
  }
  match(){
    const G=this.G,o=this.order;if(!o||o.state!=='open')return;
    this.retryAt=G.time+4;
    if(this.road.match(o,this.context()))return;
    if(!o.noCar){o.noCar=true;G.hud.toast('正在寻找能安全靠边的车辆，可在订单中换上车点');}
  }
  rematch(o){
    if(o!==this.order||!['waiting','pickup','open'].includes(o.state)||this.G.mode!=='onFoot')return;
    if(o.driver)this.m.requeue(o,50);
    o.noCar=false;this.retryAt=this.G.time+.5;this.G.hud.toast('已重新派车');
  }
  distance(){
    const a=this.order?.driver?.agent;
    return a?dist(this.G.player,rearDoor(a,a.mesh)):Infinity;
  }
  boardable(){
    const o=this.order,a=o?.driver?.agent,p=this.G.player;
    if(this.G.mode!=='onFoot'||o?.state!=='waiting'||!a||Math.abs((a.y||0)-p.y)>1.1||this.distance()>2.6)return false;
    const across=-(p.x-a.x)*Math.cos(a.h)+(p.z-a.z)*Math.sin(a.h);
    return across>a.wid/2&&inBay(a,o.a,1.5);
  }
  act(k,p){
    const G=this.G,d=this.driver;
    if(p.down===false)return false;
    if(k==='hireBoard'||k==='interact'&&this.boardable()){
      if(!this.boardable())G.hud.toast('请走到车辆右后门旁');
      else if(!doorFree(G.traffic,this.order.driver.agent,this.order.a.foot))G.hud.toast('请先让右侧车辆通过');
      else {this.walking=null;this.face=null;G.setState('taxiPassenger',{order:this.order});}
      return true;
    }
    if(d&&G.mode==='driving'&&(k==='exit'||k==='interact'&&p.source==='pad')){
      if(d.current||d.offer||this.duty.passage){G.hud.toast('请先完成订单或取消接驾');return true;}
      this.duty.control('pause');
    }
    if(d&&this.duty.passage&&['gearP','gearR','gearN','gearD','interact'].includes(k))return true;
    return false;
  }
  open(tab){
    const G=this.G;
    if(!G.phone?.isOpen)G.togglePhone();
    this.panel.open(tab||(this.driver?'duty':this.order?'order':'book'));
  }
  serviceCard(){
    return '<div class="tp-svc-card hire-entry"><h4>临江出行<em>出租车 · 网约车</em></h4><div class="tp-svc-row">'+
      '<button class="tp-svc-btn" data-svc="taxi">'+(this.driver?'司机工作台':this.order?'查看行程':'打车')+'</button>'+
      '<button class="tp-svc-btn" data-svc="taxiHistory">订单记录</button><button class="tp-svc-btn" data-svc="taxiLive">运营看板</button></div></div>';
  }
  update(dt){
    const G=this.G,o=this.order;
    this.m.clock();this.m.weather=G.weather;
    if(o){
      if(!['onFoot','taxiPassenger'].includes(G.mode))this.m.cancel(o,'已切换其他出行方式');
      else if(o.state==='open'&&G.time-o.requestedAt>180)this.m.cancel(o,'附近暂时没有可用车辆');
      else if(o.state==='open'&&G.time>=this.retryAt)this.match();
      else if(o.state==='waiting'&&G.mode==='onFoot'&&o.driver.dwell>110)this.m.cancel(o,'候客超时，车辆已离开');
    }
    if(this.road.local.size)this.road.step(dt,this.context());
    if(this.walking&&this.panel.el&&this.panel.tab!=='order'){this.walking=null;this.face=null;}
    this.duty?.step(dt);
    if(this.panel.el&&G.time>=(this.nextDraw||0)){this.nextDraw=G.time+.45;this.panel.refresh();}
  }
  hud(){
    const G=this.G,o=this.order,d=this.driver;
    const hidden=G.phone?.isOpen||(!o&&!d)||G.hud.helpOpen;
    this.strip.hidden=!!hidden;this.pin.hidden=true;if(hidden)return;
    let html='',target;
    if(d){html=this.duty.strip();target=this.duty.target();}
    else{
      const a=o.driver?.agent,number=o.driver?.plate||'临江出行';
      const label=o.state==='open'?'正在附近找车':o.state==='pickup'?'约 '+duration(o.eta)+' 到达':o.state==='waiting'?
        '右后门 '+formatDist(this.distance()):o.state==='riding'?duration(o.remaining)+' · ¥'+o.charge.toFixed(2):'已到达 · ¥'+o.charge.toFixed(2);
      if(G.mode==='onFoot')target=o.state==='waiting'?rearDoor(a,a.mesh):o.a.foot;
      if(G.mode==='onFoot'&&!this.walking&&G.time>=(this.checkedAt||0)+.7&&(!this.checkedPos||dist(this.checkedPos,G.player)>1))this.walkAvailable();
      const walk=G.mode==='onFoot'&&(this.walking||this.canWalk&&dist(G.player,o.a.foot)>1.4);
      html='<button data-hire="open"><strong>'+number+'</strong>　'+label+'</button>'+
        (this.boardable()?'<button data-hire="board">上车</button>':o.state==='drop'?'<button data-hire="alight">下车结算</button>':
         walk?'<button data-hire="follow">'+(this.walking?'停步':'走到上车点')+'</button>':'');
    }
    if(html!==this.last){this.strip.innerHTML=html;this.last=html;}
    if(target){
      const q=this.pinPoint.set(target.x,(target.y||0)+1.95,target.z).project(G.camera);
      if(q.z<1&&q.z>0&&Math.abs(q.x)<.94&&Math.abs(q.y)<.89){
        this.pin.hidden=false;this.pin.style.left=50*(q.x+1)+'%';this.pin.style.top=50*(1-q.y)+'%';
        this.pin.textContent=(d?.current?.state==='riding'?'下车点':'上车点')+' '+formatDist(dist(G.location(),target));
      }
    }
  }
  dispose(){
    this.m.localEvent=null;
    this.panel.close();this.strip.remove();this.pin.remove();
    this.duty?.dispose();
  }
}
