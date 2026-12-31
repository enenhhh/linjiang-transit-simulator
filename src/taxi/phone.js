import {CityMapView} from '../menu_map.js';
import {planRoad} from '../road_nav.js';
import {esc} from '../explore/util.js';
import {CLASSES,estimate,money} from './dispatch.js';
import {dist} from './roads.js';
import {SPEED_TARGET} from './physical.js';
import './taxi.css';
export const formatDist=n=>n>=1000?(n/1000).toFixed(2)+' km':Math.ceil(n)+' m';
export const duration=t=>!Number.isFinite(t)?'计算中':t<60?Math.ceil(t)+' 秒':Math.ceil(t/60)+' 分钟';
const yuan=v=>'¥'+(v||0).toFixed(2);
const stamp=t=>[Math.floor((t||0)/3600)%24,Math.floor((t||0)/60)%60].map(v=>String(v).padStart(2,'0')).join(':');
const status={open:'正在派单',offer:'等待接单',pickup:'司机来接你',waiting:'车辆已到达',riding:'行程中',drop:'已抵达',done:'已完成',cancelled:'已取消'};
const btn=(k,label,cls='')=>`<button type="button" class="${cls}" data-cab="${k}">${label}</button>`;
const line=(k,v)=>`<div class="hc-stat"><span>${k}</span><b>${v}</b></div>`;
const row=(...items)=>'<div class="hc-row">'+items.join('')+'</div>';
const badge=(k,v)=>btn(k,v,'hc-go');
const percent=(n,d)=>d?(100*n/d).toFixed(1)+'%':'—';
const title={book:'叫车',duty:'司机端',order:'行程',history:'记录',receipt:'结算',live:'运营'};
const responses={fast:'快速',balanced:'均衡',real:'真实'};
const req=(o)=>`<b>${esc(o.a.name)} → ${esc(o.b.name)}</b><p>载客约 ${formatDist(o.route.meters)} · ${o.n} 人 · 预估 ${yuan(o.quote)} · ${o.source==='driver'?'专属单':o.channel==='rank'?'枢纽候车':o.channel==='hail'?'路边扬招':'城市通'}</p>`;
export function driverMenu(ui){
  const el=document.createElement('div');el.className='hire-modal';
  el.innerHTML=`<section class="hc-start"><header><strong>临江出行</strong><span>司机工作台</span>${btn('close','返回')}</header>
    <div class="hc-start-body"><h2>今天，开哪一辆？</h2><p>出车后自动听单，接驾与送客都需要靠右停稳。可在司机端调整偏好。</p>
    <div class="hc-start-cars">${Object.entries(CLASSES).map(([key,k])=>btn(key,`<span>${k.label}</span><small>${k.model} · ${k.capacity} 客</small><b>起步 ${yuan(k.base)}　›</b>`)).join('')}</div>
    <p>巡游出租可在路边接客，平台车按车型收取服务费。费用使用游戏币。</p></div></section>`;
  ui.root.append(el);el.onclick=e=>{const k=e.target.closest('[data-cab]')?.dataset.cab;if(!k)return;el.remove();if(CLASSES[k])ui.cb.onHire(k);};
}
export class CabPanel {
  constructor(s){this.s=s;this.G=s.G;this.kind='eco';this.pick='to';this.trip=null;}
  open(tab){
    this.close();this.tab=tab;const G=this.G;
    if(!this.origin||!this.fixed)this.origin={...G.location(),name:'我的位置'};
    const el=this.el=document.createElement('div');el.className='hire-modal';
    el.innerHTML=`<section class="hc-window"><header><strong>临江出行</strong><nav></nav>${btn('close','返回街道','hc-close')}</header>
      <div class="hc-main"><div class="hc-map"><canvas></canvas><span></span><aside>${btn('focus','定位')}${btn('plusMap','＋')}${btn('minusMap','－')}</aside></div>
      <main><div class="hc-content"></div><div class="hc-bottom"></div></main></div></section>`;
    const parent=G.phone;
    parent.coveredByCab=true;
    parent.el.inert=true;
    parent.el.hidden=true;
    G.ui.root.append(el);
    const canvas=el.querySelector('canvas');
    this.map=new CityMapView(canvas,G.city,{maxZoom:96,baseMap:parent._mapView});
    if(typeof ResizeObserver!=='undefined'){
      this.observer=new ResizeObserver(()=>{if(this.map&&canvas.clientWidth&&canvas.clientHeight)this.map.redraw();});
      this.observer.observe(canvas);
    }
    this.map.onTap=h=>{if(this.tab==='book')this.select({x:h.x,z:h.z,name:h.station?.name||'地图选点'});};
    el.onclick=e=>this.action(e.target.closest('[data-cab]')?.dataset.cab);
    el.oninput=e=>{if(e.target.matches('input'))this.search(e.target.value);};
    el.onchange=e=>{if(e.target.dataset.pref)this.s.duty.control(e.target.dataset.pref,e.target.value);};
    el.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();this.close(true);}else if(e.key==='Enter'&&this.hits?.length)this.select(this.hits[0]);};
    if(tab==='book')this.calculate();
    this.render();this.draw(true);
  }
  close(phone=false){
    this.observer?.disconnect();this.observer=null;
    this.map?.dispose();this.map=null;this.el?.remove();this.el=null;
    this.lastView=null;
    const parent=this.G.phone;
    if(parent?.coveredByCab){
      parent.coveredByCab=false;parent.el.hidden=false;parent.el.inert=false;
    }
    if(phone)parent?.close();
  }
  search(raw){
    const G=this.G,list=this.el.querySelector('.hc-hits');if(!list)return;
    const key=raw.trim(),a=key?G.phone._placeMatches(key,6):[];
    const at=G.location(),all=key?[...a,...G.city.stops.filter(q=>q.name?.includes(key)),
      ...G.city.railHubs.filter(q=>q.name?.includes(key))]:[];
    if(key&&'临江国际机场'.includes(key)&&G.city.airport)all.unshift({...G.city.airport.terminal,name:'临江机场'});
    const seen=new Set();
    this.hits=all.filter(p=>{if(!Number.isFinite(p.x+p.z)||seen.has(p.name))return false;seen.add(p.name);return true;}).slice(0,8);
    list.innerHTML=this.hits.map((p,i)=>btn('hit-'+i,esc(p.name)+' <small>'+formatDist(dist(p,at))+'</small>')).join('')||(key?'<p>没找到地点，可在地图点选</p>':'');
  }
  select(p){
    if(this.pick==='from'){this.origin=p;this.fixed=true;this.pick='to';}else this.dest=p;
    this.hits=null;this.calculate();this.render();this.draw(true);
  }
  calculate(){
    this.trip=this.dest&&this.s.m.roads.journey(this.origin,this.dest,q=>this.s.available(q));
    if(this.trip)this.trip.b.name=this.dest.name==='地图选点'?this.trip.b.road:this.dest.name;
  }
  eta(){
    if(!this.trip)return '';
    const m=this.s.m,t=this.trip,mode=this.G.settings.pickupMode;
    const available=m.supply.near(t.a,mode==='real'?2700:590)
      .filter(d=>!d.player&&!d.current&&!d.temp&&d.kind===this.kind).slice(0,5).map(d=>m.quote(d,{...t,state:'open',kind:this.kind,source:'rider'},true)).filter(Boolean);
    const eta=Math.min(...available.map(q=>q.eta));
    return Number.isFinite(eta)&&eta<SPEED_TARGET[mode]*1.8?'接驾约 '+duration(eta):mode==='real'?'等候附近空车':'目标接驾 '+(mode==='fast'?'5–15 秒':'10–30 秒');
  }
  booking(){
    const t=this.trip,G=this.G,mode=G.settings.pickupMode;
    const name=(point,fallback)=>esc(point?.name||fallback);
    let text=`<div class="hc-fields">${btn('from','<i></i>'+name(this.origin,'我的位置'),this.pick==='from'?'active':'')}${btn('to','<i></i>'+name(this.dest,'去哪儿？'),this.pick==='to'?'active':'')}</div>
      <div class="hc-search"><input type="search" placeholder="搜索${this.pick==='from'?'上车点':'目的地'}、站名或道路" autocomplete="off">${btn('here','当前位置')}</div><div class="hc-hits"></div>`;
    if(!t){
      if(this.dest)text+='<p>起终点间没有合适的临停路线，请另选附近道路。</p>';
      else text+='<h4>附近目的地</h4>'+this.nearby();
    }else{
      text+=`<p>至 ${esc(t.a.road)} 步行 ${formatDist(dist(G.location(),t.a.foot))} · 下车后步行 ${formatDist(t.b.walk)}</p>`;
      text+=`<div class="hc-choices">${Object.entries(CLASSES).map(([k,v])=>btn('kind-'+k,'<span>'+v.label+'</span><b>'+yuan(estimate(k,t.route,this.s.m.hour))+'</b>',k===this.kind?'active':'')).join('')}</div>
        <p>${CLASSES[this.kind].model} · ${formatDist(t.route.meters)} · 行程约 ${duration(t.route.seconds)}<br>${responses[mode]}模式 · ${this.eta()}</p>`;
    }
    const able=G.mode==='onFoot'&&!G.state.visit?.inside&&!this.s.driver;
    return [text,!able?'<p>请在街边步行时叫车</p>':t?row(this.kind==='cab'?btn('hail','路边扬招'):'',badge('call','确认叫车　'+yuan(estimate(this.kind,t.route,this.s.m.hour)))):''];
  }
  nearby(){
    const p=this.G.location(),names=new Set();
    this.near=this.G.city.stops.filter(s=>s.name&&dist(p,s)>90&&dist(p,s)<950).sort((a,b)=>dist(a,p)-dist(b,p))
      .filter(s=>{if(names.has(s.name))return false;names.add(s.name);return true;}).slice(0,5);
    return this.near.map((s,i)=>btn('near-'+i,esc(s.name)+'　<small>'+formatDist(dist(s,p))+'</small>','hc-near')).join('');
  }
  order(){
    const o=this.s.order,d=o.driver,a=d?.agent,late=o.state==='riding'||o.state==='drop',p=this.G.location();
    const board=this.s.boardable(),walking=this.s.walking;
    const guide=!late&&!board&&this.G.mode==='onFoot'&&(walking||this.s.canWalk&&dist(p,o.a.foot)>1.4);
    const actions=late||this.G.mode==='taxiPassenger'
      ?(o.state==='drop'&&!this.G.state.door?badge('alight','靠稳下车 · 结算'):badge('close','返回行程'))
      :(board?badge('board','从右后门上车'):guide?badge('follow',walking?'停止步行':'沿人行道走到上车点'):'')+
        row(btn('cancel','取消'),btn('rematch','重派'),btn('relocate','换点'),btn('walk','步行导航'));
    return [`<h3>${status[o.state]}</h3>${d?`<div class="hc-plate">${d.plate}</div> ${d.paint} · ${d.prefab.model}`:'<p>正在查看附近车辆和可用的临停位置。</p>'}
      <h4>${esc(o.a.road)} → ${esc(o.b.name)}</h4>
      ${!late?line('步行至上车点',formatDist(dist(p,o.a.foot)))+line('车辆距你',a?formatDist(dist(p,a)):'—')+line('接驾预计',a?duration(o.eta):'匹配中'):line('已行驶',formatDist(o.meters))+line('预计还需',duration(o.remaining))}
      ${line('预估车费',yuan(o.quote))}${late?line('当前计价',yuan(o.charge)):''}
      <p>${o.state==='waiting'?'走到右后门旁，确认侧方安全后上车。':late?'车辆靠稳后，从右后门下车。':'在预约点等候，留意车辆位置和车牌。'}</p>`,
      actions];
  }
  duty(){
    const s=this.s,d=s.driver,w=s.duty,o=d.current,n=d.next,p=d.prefs,a=d.stats;
    const pick=(k,opts)=>`<select data-pref="${k}">${opts.map(([v,t])=>`<option value="${esc(v)}" ${String(p[k==='boundary'?'area':k])===String(v)?'selected':''}>${esc(t)}</option>`).join('')}</select>`;
    const toggle=(k,t)=>btn(k,t+' '+(p[k]?'开':'关'),p[k]?'active':'');
    let text=`<h3>${d.prefab.label} · ${d.plate}</h3>`;
    if(d.offer)text+=`<div class="hc-box">${req(d.offer)}${row(badge('accept','接单'),btn('decline','拒绝'))}</div>`;
    if(o)text+=`<div class="hc-box">${req(o)}${line(o.state==='riding'?'计价器':'接驾预计',o.state==='riding'?yuan(o.charge):duration(o.eta))}
      ${o.state==='pickup'?line('接驾规划里程',formatDist(o.pickup.meters)):o.state==='riding'?line('已载客行驶',formatDist(o.meters)):''}
      ${row(btn('guide','重新导航'),o.state==='pickup'?btn('giveback','退回此单'):'')}</div>`;
    if(n)text+=`<h4>已预派 · 约 ${duration(n.eta)} 接客</h4>${req(n)}${btn('release','退回下一单')}`;
    const areas=Array.from(new Set([...s.m.drivers.values()].map(d=>d.pos?.zone).filter(Boolean)));
    text+=`<h4>接单偏好</h4>${row(toggle('auto','自动'),toggle('chain','连单'),toggle('toward','顺路'))}
      ${row(pick('radius',[[1000,'1 km'],[2000,'2 km'],[3000,'3 km'],[0,'不限距离']]),pick('length',[['any','全程'],['short','短途'],['mid','中途'],['long','长途']]),pick('boundary',[['','全区'],...areas.map(k=>[k,k])]))}
      <h4>本班流水 · ${duration(w.onlineTime)}</h4>${line('完成 / 连单',a.done+' / '+a.completedLinks)}${line('流水 / 净收',yuan(a.fares)+' / '+yuan(a.net))}
      ${line('载客 / 空驶',formatDist(a.paid)+' / '+formatDist(a.empty))}${line('评分',a.done?(a.stars/a.done).toFixed(1)+' 星':'—')}`;
    return [text,row(d.online?btn('pause','暂停听单'):badge('resume','开始听单'),btn('end','收车'),btn('close','继续驾驶'))];
  }
  live(){
    const m=this.s.m,h=m.summary(),f=m.buckets;
    const regions=new Map();
    for(const d of m.drivers.values())if(d.online&&!d.current&&!d.offer){const z=d.pos?.zone||'城区';regions.set(z,(regions.get(z)||0)+1);}
    const detail=(prefix,names={})=>[...f].filter(([k])=>k.startsWith(prefix)).sort((a,b)=>b[1].requested-a[1].requested)
      .map(([k,v])=>{k=k.slice(prefix.length);return line(esc(names[k]||k)+(prefix==='region:'?' · 空 '+(regions.get(k)||0):''),v.requested+' / '+v.done+' / '+yuan(v.fares));}).join('');
    return [`<h3>全城运力 · ${stamp(m.calendar)}</h3>${line('注册 / 在线 / 空闲',h.registered+' / '+h.live+' / '+h.free)}
      ${line('载客 / 待配 / 预派',h.busy+' / '+h.open+' / '+h.reserved)}${line('临时车 · 在用 / 回收',h.temporary+' / '+h.recycled)}
      <h4>本次运营</h4>${line('下单 / 完成 / 取消',h.requested+' / '+h.done+' / '+h.cancelled)}${line('完成率 / 取消率',percent(h.done,h.requested)+' / '+percent(h.cancelled,h.requested))}
      ${line('平均 / P95 接驾',h.picked?duration(h.mean)+' / '+duration(h.p95):'—')}
      ${line('平均 / P95 距离',h.picked?formatDist(h.meanM)+' / '+formatDist(h.p95m):'—')}
      ${line('载客 / 空驶',formatDist(h.paid)+' / '+formatDist(h.empty+h.cruise))}
      ${line('连单完成 / 预派',h.completedLinks+' / '+h.pre+' · '+percent(h.completedLinks,h.pre))}
      ${line('对比当时空车省下',formatDist(h.avoided))}${line('总流水 / 净收',yuan(h.fares)+' / '+yuan(h.net))}
      <h4>来源 · 下单 / 完成 / 流水</h4>${detail('src:',{rider:'玩家打车',driver:'司机专属',city:'市民出行'})||'<p>暂无订单</p>'}
      <h4>区域</h4>${detail('region:')}<h4>车型</h4>${detail('kind:',Object.fromEntries(Object.entries(CLASSES).map(([k,v])=>[k,v.label])))}
      <h4>时段</h4>${detail('hour:')}`,''];
  }
  history(){
    return [this.s.receipts.map(r=>`<div class="hc-box"><b>${stamp(r.time)}　${esc(r.plate)} · ${r.source==='driver'?'出车':'乘车'}</b>
      <p>${esc(r.a)} → ${esc(r.b)}</p>${line(status[r.state],r.state==='done'?yuan(r.fare)+' · '+formatDist(r.meters):'—')}
      ${r.stars?line('你的评价',r.stars+' 星'):''}</div>`).join('')||'<p>暂无出行记录</p>',''];
  }
  receiptPage(){
    const r=this.receipt;
    return [`<h3>已到达 · ${esc(r.b)}</h3><h2>${yuan(r.fare)}</h2>${line('行程',formatDist(r.meters)+' · '+duration(r.seconds))}${line('车辆',esc(r.plate))}
      <h4>这次乘坐体验如何？</h4>${row(...[1,2,3,4,5].map(n=>btn('star-'+n,n+'★',n===r.stars?'active':'')))}`,badge('close','完成')];
  }
  render(){
    if(!this.el)return;
    if(this.tab==='order'&&!this.s.order)this.tab='book';
    const s=this.s,home=s.driver?'duty':s.order?'order':'book';
    this.el.querySelector('nav').innerHTML=[home,'history','live'].map(k=>btn(k,title[k],k===this.tab?'active':'')).join('');
    const [v,actions]=this.tab==='receipt'?this.receiptPage():this.tab==='order'?this.order():this.tab==='book'?this.booking():this.tab==='history'?this.history():this.tab==='live'?this.live():this.duty();
    this.el.querySelector('.hc-content').innerHTML=v;
    this.el.querySelector('.hc-bottom').innerHTML=actions;
    this.el.querySelector('.hc-map>span').textContent=this.tab==='book'?'点选'+(this.pick==='to'?'目的地':'上车点')+' · 双指缩放':title[this.tab]+' · '+stamp(this.s.m.calendar);
    this.changed=false;
  }
  draw(reset=false){
    const s=this.s,G=this.G,p=G.location(),o=s.order||s.driver?.current,journey=o||(!s.driver?this.trip:null);
    const markers=[],vehicle=o?.driver?.agent;
    const key=[p.x,p.z,p.h,vehicle?.x,vehicle?.z,vehicle?.id,journey,this.origin];
    if(!reset&&this.lastView&&key.every((v,i)=>v===this.lastView[i]))return;
    this.lastView=key;
    if(journey){
      markers.push({...journey.a,label:'上车',color:'#52f3ab'},{...journey.b,label:'下车',color:'#ffbd64'});
      if(journey!==this.mapped){this.route=planRoad(G.city,journey.a,journey.b,{mode:'drive',directed:journey.route.legs});this.mapped=journey;}
    }else if(this.origin&&!s.driver)markers.push({...this.origin,label:'起点'});
    if(vehicle)markers.push({x:vehicle.x,z:vehicle.z,label:o.driver.plate,color:'#ffed69'});
    const fitPoints=journey?[p,journey.a,journey.b]:[p];
    if(reset||!this.fit||journey!==this.shownJourney){
      this.shownJourney=journey;
      if(vehicle)fitPoints.push(vehicle);
      this.fit=fitPoints.map(a=>({x:a.x,z:a.z}));
    }
    this.map.draw({selectedIds:[],showStops:false,metro:false,markers,fitPoints:this.fit,marker:p,navRoute:journey?this.route:null,resetView:reset});
    // resetView is an action, not a persistent camera lock on pan/zoom.
    if(reset)this.map._lastOpts.resetView=false;
  }
  action(k){
    if(!k)return;
    const s=this.s,o=s.order;
    if(k==='close')return this.close(true);
    if(k==='follow'){if(o&&this.G.mode==='onFoot')s.follow();this.render();return;}
    if(k==='board'){if(o){this.close(true);s.act('hireBoard',{});}return;}
    if(k==='alight'){if(o&&this.G.mode==='taxiPassenger'){this.close(true);this.G.state.action('alightTaxi');}return;}
    if(['cancel','relocate','rematch','walk'].includes(k)&&(!o||this.G.mode!=='onFoot'||!['open','pickup','waiting'].includes(o.state)))return this.close(true);
    if(['book','duty','live','history','order'].includes(k)){this.tab=k;this.render();this.draw(true);return;}
    if(k==='focus'){this.draw(true);const p=this.G.location();this.map.focusOn(p.x,p.z,1.6);return;}
    if(k==='plusMap'||k==='minusMap'){this.map.zoomBy(k==='plusMap'?1.6:.625);return;}
    if(k==='from'||k==='to'){this.pick=k;this.render();this.el.querySelector('input')?.focus();return;}
    if(k==='here'){this.origin={...this.G.location(),name:'我的位置'};this.fixed=false;this.pick='to';this.calculate();}
    else if(k.startsWith('hit-'))return this.select(this.hits[+k.slice(4)]);
    else if(k.startsWith('near-'))return this.select(this.near[+k.slice(5)]);
    else if(k.startsWith('kind-'))this.kind=k.slice(5);
    else if(k==='call'||k==='hail')return s.request(this.trip,this.kind,k==='hail');
    else if(k==='cancel'){s.m.cancel(o,'已取消叫车');this.tab='book';}
    else if(k==='relocate'){s.m.cancel(o,'请重新选择上车点');this.tab='book';this.pick='from';this.trip=null;}
    else if(k==='rematch'){s.rematch(o);return this.close(true);}
    else if(k==='walk'){this.close(true);return s.walkGuide(o);}
    else if(k.startsWith('star-')){this.receipt.stars=+k.slice(5);s.save();}
    else if(s.driver){s.duty.control(k);if(k==='accept'||k==='guide')return this.close(true);}
    this.render();this.draw();
  }
  refresh(){
    if(this.tab==='book')return;
    if(this.changed||['order','live','duty'].includes(this.tab)&&this.G.time>=(this.next||0)&&!this.el.matches(':has(select:focus)')){
      this.render();this.next=this.G.time+1.5;
    }
    this.draw();
  }
}
