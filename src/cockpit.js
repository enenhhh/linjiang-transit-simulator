import {saveSettings,onSettingsChange} from './settings.js';

const names={wheel:'方向盘',pedals:'踏板',signals:'转向灯',doors:'门控与视角',aux:'照明与影像',drive:'挡位与车速'};
const limit=(v,a,b)=>Math.max(a,Math.min(b,v));
const number=(n,d=0)=>Number.isFinite(n)?n:d;
export function readCockpit(s){
 const out={left:s?.left===true};
 for(const id in names){
  const q=s?.[id];
  out[id]={x:limit(number(q?.x),-.9,.9),y:limit(number(q?.y),-.6,.6),size:limit(number(q?.size,100),85,120)};
 }
 return out;
}
const crosses=(a,b)=>a.x<b.x+b.w+3&&b.x<a.x+a.w+3&&a.y<b.y+b.h+3&&b.y<a.y+a.h+3;
// The envelope is independent of camera, speed, steering and stop state.
export function arrange(w,h,raw){
 const s=readCockpit(raw), gap=w<525?4:6;
 const edge=8,bottom=h-10;
 const base=limit(Math.floor(Math.min(h*.132,(w-212)/6.7)),36,48);
 const sc=id=>s[id].size/100;
 const turn=limit(Math.round(base*sc('signals')),38,Math.min(50,Math.floor((w*.31-8)/3)));
 const diameter=Math.round(limit(h*.297*sc('wheel'),84,Math.min(w*.218,156)));
 const pw=Math.round(limit(w*.104*sc('pedals'),44,78))*2+8;
 const ph=Math.round(limit(h*.39*sc('pedals'),90,165));
 const lw=s.left?pw:diameter,rw=s.left?diameter:pw;
 const dims={wheel:[diameter,diameter],pedals:[pw,ph],signals:[3*turn+8,turn]};
 const keys=['doors','aux','drive'],columns=[2,1,3];
 const room=w-lw-rw-edge*2-gap*4;
 const cell=keys.map(k=>Math.max(35,Math.round(base*sc(k))));
 const total=()=>cell.reduce((n,v,i)=>n+v*columns[i],12);
 while(total()>room&&Math.max(...cell)>33)cell[cell.indexOf(Math.max(...cell))]--;
 if(total()>room)return null;
 const left=s.left?'pedals':'wheel',right=s.left?'wheel':'pedals';
 const rects={};
 function put(id,x,y,width,height){rects[id]={x,y,w:width,h:height}}
 for(const id of [left,right]){
  const [a,b]=dims[id];put(id,id===left?edge:w-edge-a,bottom-b,a,b)
 }
 const top=rects[left].y;
 put('signals',edge,top-turn-gap,...dims.signals);
 let x=edge+lw+gap;
 const free=room-total();
 for(const [i,id] of keys.entries()){
  const a=cell[i]*columns[i]+4*(columns[i]-1),b=cell[i]*2+4;
  if(i===1)x+=Math.floor(free*.16);
  if(i===2)x=w-edge-rw-gap-a;
  put(id,x,bottom-b,a,b);x+=a+gap;
 }
 // Leave the top and the central sightline clear. Clip saved offsets on smaller screens.
 const cab={x:edge,y:rects.signals.y-51,w:144,h:46};
 const ok=(id,q)=>q.x>=5&&q.y>=Math.floor(h*(id==='signals'?.40:id===left||id===right?.475:.585))&&
  q.x+q.w<=w-5&&q.y+q.h<=h-6&&!crosses(q,cab)&&
  Object.entries(rects).every(([k,b])=>k===id||!crosses(q,b));
 if(cab.y<40||Object.entries(rects).some(([k,q])=>!ok(k,q)))return null;
 const homes=structuredClone(rects);
 // The inner keys yield a little space to wheel/pedal drags.
 const pushL=limit(Math.round(s[left].x*w),0,Math.floor(free*.45));
 const pushR=limit(-Math.round(s[right].x*w),0,Math.floor(free*.45));
 rects.doors.x+=pushL;rects.aux.x+=pushL;rects.drive.x-=pushR;
 const rise=limit(-Math.round(s[left].y*h),0,Math.max(0,Math.floor(rects.signals.y-h*.4)));
 rects.signals.y-=rise;cab.y-=rise;
 if(rise&&(!ok('signals',rects.signals)||cab.y<40)){rects.signals.y+=rise;cab.y+=rise}
 
 for(const id in names){
  const r=rects[id],dx=Math.round(s[id].x*w),dy=Math.round(s[id].y*h);
  // Constrain each axis separately so an edge does not block sliding along it.
  for(const [axis,d] of [['y',dy],['x',dx]]){
   const sign=Math.sign(d);
   for(let n=0;n<Math.abs(d);n++){
    if(!ok(id,{...r,[axis]:r[axis]+sign}))break;
    r[axis]+=sign;
   }
  }
 }
 const tray={x:Math.max(rects.signals.x+rects.signals.w+5,rects[left].x+lw+5),
  y:Math.min(...keys.map(k=>rects[k].y))-49};
 tray.w=rects[right].x-tray.x-4;
 if(tray.w<167||tray.y<h*.34)return null;
 return {rects,homes,cab,tray,left,right};
}

export function mountCockpit(ui,hud){
 const q=s=>hud.querySelector(s), els={wheel:q('.wheel'),pedals:q('.pedals'),signals:q('.tbtns.indicators')};
 const dock=q('.touch.dock'),tray=q('.more-tray');
 const original=[...dock.children],extras=[...tray.children],speed=q('.speed-hud');
 const groups=new Map();
 function group(enabled){
  if(enabled===dock.contains(speed))return;
  if(enabled){
   for(const [block,children] of groups){block.append(...children);dock.append(block)}
   tray.append(edit);
  }else{
   dock.replaceChildren(...original);tray.replaceChildren(...extras);tray.after(speed);
  }
 }
 for(const [key,selectors] of Object.entries({
  doors:['[data-r=tdoor0]','[data-r=tdoor1]','[data-a=camera]','[data-r=moreBtn]'],
  aux:['[data-r=lightBtn]','[data-a=rearCam]'],
  drive:['.speed-hud','[data-r=thb]','.gear-sel']
 })){
  const group=document.createElement('div');group.className='cp-'+key;
  for(const sel of selectors)group.append(q(sel));
  groups.set(group,[...group.children]);dock.append(group);els[key]=group;
 }
 for(const [key,el] of Object.entries(els))el.dataset.block=key;
 const probe=document.createElement('i');probe.className='cp-area';hud.append(probe);
 const edit=document.createElement('button');edit.className='btn';edit.textContent='布局';edit.dataset.layout='edit';
 q('.more-tray').append(edit);
 let box,plan,dialog,draft,active='wheel',drag,oldPause;
 function project(layout){
  const a=probe.getBoundingClientRect(),w=Math.floor(a.width),h=Math.floor(a.height);
  if(w<h||w<430||h<245)return;
  const p=arrange(w,h,layout);
  if(!p)return;
  hud.style.setProperty('--cp-toast',Math.max(80,Math.floor(q('.next-stop').getBoundingClientRect().left-a.x-13))+'px');
  group(true);box={x:a.x,y:a.y,w,h};plan=p;
  const place=(el,r)=>{
   // ResizeObserver runs before paint. Percentages also keep the controls in bounds
   // for events delivered between a viewport change and the next frame.
   const X='(100vw - var(--sal) - var(--sar))',Y='(100vh - var(--sat) - var(--sab))';
   el.style.setProperty('--cp-x','calc(var(--sal) + '+X+' * '+r.x/w+')');
   el.style.setProperty('--cp-y','calc(var(--sat) + '+Y+' * '+r.y/h+')');
   el.style.setProperty('--cp-w','calc('+X+' * '+r.w/w+')');
   if(r.h)el.style.setProperty('--cp-h','calc('+Y+' * '+r.h/h+')');
  };
  for(const [key,r] of Object.entries(p.rects)){
   place(els[key],r);
   if(dialog)place(dialog.querySelector('[data-grip='+key+']'),r);
  }
  place(q('.cab-strip'),p.cab);place(q('.more-tray'),p.tray);
  hud.style.setProperty('--cp-cab-y',a.y+p.cab.y+'px');
  const l=p.rects[p.left],r=p.rects[p.right];
  hud.style.setProperty('--cp-l',l.x+l.w+8+'px');hud.style.setProperty('--cp-r',w-r.x+8+'px');
  hud.classList.add('custom-cab');
  return true;
 }
 function sync(){
  if(!document.body.classList.contains('touch-on')){hud.classList.remove('custom-cab');return}
  if(!project(draft||ui.settings.cockpit)&&!project({left:!!(draft||ui.settings.cockpit)?.left})&&!project({})){
   group(false);hud.classList.remove('custom-cab');if(dialog)finish(false);
  }
 }
 window.addEventListener('resize',sync);
 const ro=new ResizeObserver(sync);ro.observe(probe);ro.observe(q('.next-stop'));
 const off=onSettingsChange((s,key)=>{if(['reset','controlMode','cockpit'].includes(key))requestAnimationFrame(sync)});
 const watch=new MutationObserver(()=>{if(!hud.isConnected){if(dialog)finish(false);off();window.removeEventListener('resize',sync);ro.disconnect();watch.disconnect()}else sync()});
 watch.observe(document.documentElement,{attributes:true,attributeFilter:['style']});
 watch.observe(hud.parentNode,{childList:true});watch.observe(document.body,{attributes:true,attributeFilter:['class']});
 sync();
 function finish(saved){
  if(!dialog)return;
  const d=dialog;dialog=null;drag=null;draft=null;
  d.close();d.remove();hud.classList.remove('cp-edit');
  if(oldPause)oldPause.style.removeProperty('display');
  window.removeEventListener('keydown',keys,true);
  ui.cockpitOpen=false;sync();
  if(saved&&oldPause===ui.layers.pause)ui.hidePause();
 }
 function keys(e){
  e.stopImmediatePropagation();
  if(e.key==='Escape'){e.preventDefault();finish(false)}
 }
 function status(note='拖动描边区域调整位置'){
  const get=s=>dialog.querySelector(s);
  get('output').textContent=names[active]+' '+draft[active].size+'%';
  get('small').textContent=note;
  for(const t of dialog.querySelectorAll('[data-grip]'))t.classList.toggle('chosen',t.dataset.grip===active);
  for(const side of ['left','right'])get('[data-do='+side+']').setAttribute('aria-pressed',String(draft.left===(side==='left')));
 }
 function show(){
  if(dialog||!hud.classList.contains('custom-cab'))return;
  if(ui.mapBig)ui.toggleMap(false);
  if(!ui.isPaused)ui._act('pause');
  if(!ui.isPaused)return;
  oldPause=ui.layers.pause;oldPause.style.display='none';
  ui.cockpitOpen=true;hud.classList.add('cp-edit');hud.classList.remove('more-open');ui.r.cabPanel.open=false;
  draft=readCockpit(ui.settings.cockpit);
  const d=dialog=document.createElement('dialog');
  d.className='cp-editor';d.setAttribute('aria-label','触屏布局');
  d.innerHTML='<header><div><b>触屏布局</b><button data-do="right">右手油门</button><button data-do="left">左手油门</button><button data-do="reset">恢复默认</button><span></span><button data-do="cancel">取消</button><button data-do="save">保存</button></div><div><output></output><button data-do="less" aria-label="缩小">−</button><button data-do="plus" aria-label="放大">＋</button><small role="status"></small></div></header>';
  for(const id in names){
   const pad=document.createElement('button');pad.dataset.grip=id;pad.setAttribute('aria-label',names[id]);d.append(pad);
   pad.onpointerdown=e=>{
    if(drag)return;
    active=id;status();pad.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,start:{...plan.rects[id]}};
   };
   pad.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const r=plan.homes[id],v=draft[id],prev={...v};
    v.x=(drag.start.x+e.clientX-drag.x-r.x)/box.w;
    v.y=(drag.start.y+e.clientY-drag.y-r.y)/box.h;
    if(!project(draft)){Object.assign(v,prev);status('为其他按键预留空间');return}
    const target=plan.rects[id];
    status(Math.abs(target.x-r.x-v.x*box.w)+Math.abs(target.y-r.y-v.y*box.h)>2?'已到安全边界':'松开定位');
    v.x=(target.x-r.x)/box.w;v.y=(target.y-r.y)/box.h;
   };
   pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=()=>{drag=null};
  }
  const command=e=>{
   const k=e.target.dataset.do;if(!k||drag)return;
   if(k==='cancel')return finish(false);
   if(k==='save'){
    const old=ui.settings.cockpit;ui.settings.cockpit=readCockpit(draft);
    if(saveSettings('cockpit').ok)return finish(true);
    ui.settings.cockpit=old;status('未保存，请重试或取消');return;
   }
   const prev=structuredClone(draft);
   if(k==='plus'||k==='less'){
    const v=draft[active];v.size=limit(v.size+(k==='plus'?5:-5),85,120);
   }else draft=readCockpit({left:k==='left'});
   if(!project(draft)){draft=prev;status('空间不足，请缩小其他组');return}
   status(k==='reset'?'默认布局 · 保存后生效':'拖动位置，按 − / ＋ 调大小');
  };
  // Treat the next deliberate tap independently from a drag's synthetic mouse events.
  let pressed;
  d.addEventListener('touchstart',e=>{if(e.cancelable)e.preventDefault()},{passive:false});
  d.onpointerdown=e=>{if(e.target.dataset.do&&e.isPrimary){pressed=e.target;e.preventDefault()}};
  d.onpointercancel=()=>{pressed=null};
  d.onpointerup=e=>{
   const target=pressed;pressed=null;
   if(target&&e.isPrimary&&document.elementFromPoint(e.clientX,e.clientY)===target){
    e.preventDefault();command({target});
   }
  };
  d.onclick=e=>{if(e.detail===0)command(e)};
  d.oncancel=e=>{e.preventDefault();finish(false)};
  document.body.append(d);d.showModal();window.addEventListener('keydown',keys,true);project(draft);status();
 }
 edit.onclick=show;
 hud.openCockpit=show;
}
