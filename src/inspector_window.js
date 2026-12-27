const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const key='lj.telemetry.1909';
export function mountWindow(panel){
  const {el,nodes:L,scope}=panel,head=el.querySelector('header');
  let w,h,x=12,y=12,screen=false,saved,fold=false;
  try{saved=JSON.parse(localStorage.getItem(key));}catch{}
  function resize(reset=false){
    const W=innerWidth,H=innerHeight;
    if(reset){
      w=Math.min(742,W<=H?W*.84:W*.54);
      h=Math.min(466,H*.66,w*.68);
      x=12;y=Math.min(54,H*.08);
      if(saved&&saved.W===W&&saved.H===H&&[saved.w,saved.h,saved.x,saved.y].every(Number.isFinite))({x,y,w,h}=saved);
    }
    w=clamp(w,Math.min(312,W-12),W-12);h=clamp(h,Math.min(236,H-12),H-12);
    const ww=fold?Math.min(390,w):screen?W-12:w,hh=fold?40:screen?H-12:h;
    if(!screen||fold){x=clamp(x,6,W-ww-6);y=clamp(y,6,H-hh-6);}
    Object.assign(el.style,{left:(screen&&!fold?6:x)+'px',top:(screen&&!fold?6:y)+'px',width:ww+'px',height:hh+'px'});
    el.classList.toggle('inspector-collapsed',fold);
    L.expand.textContent=screen?'↙':'⛶';L.collapse.textContent=fold?'展开':'收起';
    L.collapse.setAttribute('aria-expanded',String(!fold));
    if(!fold)panel.paint(true);
  }
  function save(){
    saved={W:innerWidth,H:innerHeight,w,h,x,y};
    try{localStorage.setItem(key,JSON.stringify(saved));}catch{}
  }
  const onResize=()=>{saved=null;resize(true);};
  window.addEventListener('resize',onResize);
  L.collapse.onclick=()=>{fold=!fold;resize();};
  L.expand.onclick=()=>{screen=!screen;fold=false;resize();};
  L.reset.onclick=()=>{saved=null;screen=fold=false;scope.zoom=1;resize(true);save();};
  function scale(k){screen=fold=false;w*=k;h*=k;resize();save();}
  L.smaller.onclick=()=>scale(.83);L.larger.onclick=()=>scale(1.2);
  for(const n of [head,L.grip]){
    let drag;
    n.onpointerdown=e=>{
      if(e.target.closest('button')||screen||e.button!==0)return;
      drag={id:e.pointerId,px:e.clientX,py:e.clientY,x,y,w,h};n.setPointerCapture(e.pointerId);
    };
    n.onpointermove=e=>{
      if(drag?.id!==e.pointerId)return;
      const dx=e.clientX-drag.px,dy=e.clientY-drag.py;
      if(n===head){x=clamp(drag.x+dx,5,innerWidth-el.offsetWidth-5);y=clamp(drag.y+dy,5,innerHeight-el.offsetHeight-5);el.style.left=x+'px';el.style.top=y+'px';}
      else{w=drag.w+dx;h=drag.h+dy;resize();}
    };
    n.onlostpointercapture=()=>{drag=null;save();};
  }
  const map=L.route,points=new Map();
  let distance=0,start;
  function zoom(k){scope.zoom=clamp(scope.zoom*k,.65,3.5);panel.paint(true);}
  // Use the full 3D view on touch as well. Only a saved manual choice overrides it.
  scope.spatial=true;
  try{const v=localStorage.getItem('lj.inspector.spatial');if(v!==null)scope.spatial=v==='on';}catch{}
  L.spatial.onclick=()=>{
    scope.spatial=!scope.spatial;
    try{localStorage.setItem('lj.inspector.spatial',scope.spatial?'on':'off');}catch{}
    panel.paint(true);
  };
  L.zin.onclick=()=>zoom(1.25);L.zout.onclick=()=>zoom(.8);
  map.onwheel=e=>{e.preventDefault();zoom(e.deltaY<0?1.12:1/1.12);};
  map.onpointerdown=e=>{
    if(e.button!==0)return;
    points.set(e.pointerId,e);map.setPointerCapture(e.pointerId);start=points.size===1?e:null;distance=0;
  };
  map.onpointermove=e=>{
    if(!points.has(e.pointerId))return;
    points.set(e.pointerId,e);
    if(points.size===2){
      const [a,b]=points.values(),d=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
      if(distance>5)zoom(d/distance);distance=d;
    }
  };
  map.onpointerup=e=>{
    if(start&&Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)<7&&!panel.playback){
      const b=map.getBoundingClientRect(),u=(e.clientX-b.left)*map.width/b.width,v=(e.clientY-b.top)*map.height/b.height;
      let best=28,hit;
      for(const p of scope.hits){const d=Math.hypot(p.x-u,p.y-v);if(d<best){best=d;hit=p;}}
      if(hit)panel.choose(String(hit.id));
    }
  };
  map.onlostpointercapture=e=>{points.delete(e.pointerId);start=null;};
  const obs=new ResizeObserver(()=>{
    if(!panel.el||!map.clientWidth||fold)return;
    for(const n of [map,L.trend]){
      if(!n.clientHeight)continue;
      const factor=n===map?Math.max(1.5,Math.min(2.5,365/n.clientHeight)):Math.max(1.4,Math.min(2.25,330/n.clientHeight));
      const width=Math.round(n.clientWidth*factor),height=Math.round(n.clientHeight*factor);
      if(n.width!==width)n.width=width;
      if(n.height!==height)n.height=height;
    }
    panel.paint(true);
  });
  obs.observe(map);obs.observe(L.trend);
  resize(true);
  return ()=>{obs.disconnect();window.removeEventListener('resize',onResize);};
}
