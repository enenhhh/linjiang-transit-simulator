// Both interiors use metres. z=0 is the city facade, z<0 is the hall.
// +x points right when entering. T1 faces the opposite way to the station.
const cache = new WeakMap();
export const DOOR = 1.6, LINTEL = 4.14;
export const HALL_STARTS = [
  {name:'高铁站 · 南广场', note:'向前步行进入换乘大厅', request:{hall:'hsr'}},
  {name:'临江机场 T1 · 到达', note:'进入航站楼大厅，可步行至出发区', request:{hall:'t1'}},
];

export function hallPoint(h,x,z) {
  return { x:h.x+x*h.c+z*h.s, z:h.z-x*h.s+z*h.c };
}
export function hallLocal(h,p) {
  const x=p.x-h.x, z=p.z-h.z;
  return {x:x*h.c-z*h.s, z:x*h.s+z*h.c};
}
export function wallRuns(lo,hi,centres,half=DOOR) {
  const spans=[];
  let l=lo;
  for(const x of centres) {
    if(x-half>l) spans.push([l,Math.min(hi,x-half)]);
    l=Math.max(l,x+half);
    if(l>=hi) break;
  }
  if(l<hi) spans.push([l,hi]);
  return spans;
}

function layout(frame,hub,air,shell) {
  const r=(frame.rot||0), a=air?0:25, b=air?-35:25;
  const rot=r+(air?Math.PI:0), depth=air?22:24, height=air?8:9, gap=air?17:22;
  const h={id:air?'t1':'hsr', air, name:air?'临江机场 T1':'临江高铁站',hub, shell,
    x:frame.x+a*Math.cos(r)+b*Math.sin(r),z:frame.z-a*Math.sin(r)+b*Math.cos(r),
    c:Math.cos(rot),s:Math.sin(rot),rot,depth,height,gap,doors:[-gap,gap],
    ground:air?.13:.15, items:[],solids:[], service:[]};
  const solid=(type,x,z,w,d,t,y=0)=>{
    h.solids.push({...hallPoint(h,x,z),rot,w,d,h:t,y,type,walkOnly:true});
  };
  const l=air?-130:-145, rr=air?130:95, rear=air?70:110;
  solid('rear',(rr+l)/2,-(depth+rear)/2,rr-l,rear-depth,shell.h);
  solid('side',(l-32)/2,-depth/2,-32-l,depth,shell.h);
  solid('side',(rr+32)/2,-depth/2,rr-32,depth,shell.h);
  for(const [p,q] of wallRuns(-32,32,h.doors)) solid('front',(p+q)/2,.27,q-p,1.12,shell.h);
  for(const x of h.doors) solid('lintel',x,.27,DOOR*2,1.12,height-LINTEL,LINTEL);
  solid('ceiling',0,-depth/2,64,depth,shell.h-height,height);
  solid('canopy',0,air?7:9,64,air?14:18,.65,air?7.05:6.8);
  // Geometry, furniture collision and the service prompt all use the same footprints.
  function item(type,x,z,w,d,t,tag='') {
    const v={type,x,z,w,d,t,tag};
    h.items.push(v);solid(type,x,z,w,d,t+h.ground);
    if(type==='desk'||type==='kiosk') h.service.push(v);
  }
  for(const sign of [-1,1]){
    solid('ledge',sign*31.3,-depth/2,.74,depth-1,.92);
    solid('bin',sign*9,-3.37,.66,.56,1.2);
    item('pier',sign*11.8,-9.8,.95,.95,height);
    item('pier',sign*27.5,-9.8,.95,.95,height);
    item('planter',sign*29.9,-3.2,2.4,1.3,1.45);
    item('planter',sign*6,-12.1,1.6,1.3,1.55);
    item('bench',sign*5.8,-3.2,4.3,.92,1);
    item('bench',sign*5.8,-9.3,4.3,.92,1,'back');
  }
  item('desk',0,-12.1,6.6,1.55,1.26,'问讯服务');
  solid('restricted',air?-19.4:19.4,-depth+1,20,2.1,2);
  if(air) {
    for(const x of [-23,-12]){
      item('island',x,-16.4,8,3.3,1.35,x<-18?'A':'B');
      for(const m of [-1,1]) item('belt',x+m*2.7,-12.1,.26,4.2,1.04);
    }
    item('desk',8,-17.4,5,1.52,1.26,'行李查询');
    for(const x of [16,23]) item('bench',x,-14.5,4.3,.92,1);
    item('carts',28,-13,3.7,1.65,1.2);
    item('kiosk',9,-5.7,1.5,.9,1.94,'交通指南');
    item('screen',18.5,-19.9,10,1,4.8);
  } else {
    for(const x of [-24,-20,-16]) item('kiosk',x,-15,1.5,.9,1.94,'交通指南');
    for(const x of [-26,-19]) item('bench',x,-10.5,4.3,.92,1);
    item('desk',-20,-20.2,8,1.55,1.26,'换乘服务');
    item('screen',0,-20.8,13,1,5);
    for(const x of [13,17,21,25,29]) item('belt',x,-14.2,.26,6.4,1.04);
    item('security',21,-20.2,18,2.7,2.8);
  }
  return h;
}
export function publicHalls(city){
  if(cache.has(city)) return cache.get(city);
  const halls=[], rail=city.railHubs?.find(h=>h.id==='hsr'), lm=city.landmarks?.find(l=>l.kind==='hsr');
  const hall=rail?.solids?.find(l=>l.type==='hall'), ap=city.airport, t=ap?.solids?.find(l=>l.type==='terminal');
  if(hall&&lm) halls.push(layout(lm,rail,false,hall));
  if(t&&ap.frame&&ap.hub) halls.push(layout(ap.frame,ap.hub,true,t));
  cache.set(city,halls);
  return halls;
}
export function visitHall(city,p) {
  if((p.y||0)<-1||(p.y||0)>5) return null;
  for(const h of publicHalls(city)) {
    if(Math.abs(p.x-h.x)>43||Math.abs(p.z-h.z)>43) continue;
    const {x,z}=hallLocal(h,p);
    if(z>.7||z< -h.depth||Math.abs(x)>32) continue;
    const service=h.service.find(o=>Math.abs(x-o.x)<o.w/2+1.65 && Math.abs(z-o.z)<o.d/2+2.2);
    return {h,x,z,service,area:h.air?(x>4?'到达厅':x< -4?'出发厅':'公共服务区'):'南广场换乘大厅'};
  }
  return null;
}
// The two outer waypoints keep both approaches clear of existing canopy columns.
export function hallSpawn(wq,id) {
  const h=publicHalls(wq.city).find(h=>h.id===id);
  if(!h) return null;
  const p=hallPoint(h,h.gap,h.air?18:15);
  if(wq.pushOutLots(p.x,p.z,.7).hit||wq.pushOutMetro(p.x,p.z,.7).hit||wq.inWater(p.x,p.z,1)) return null;
  return {...p,y:wq.groundY(p.x,p.z),h:h.rot+Math.PI,kind:'hall',hall:id,
    name:HALL_STARTS.find(v=>v.request.hall===id).name,detail:'正对开放入口 · 直行进入公共大厅'};
}
