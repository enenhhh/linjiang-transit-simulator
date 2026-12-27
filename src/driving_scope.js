import {DrivingScene} from './driving_scene.js';
import {roadSurface,smoothPath} from './scope_roads.js';
import {drivingRisk} from './driving_debug_path.js';
// Read-only console renderer. Only constructed from the open inspector.
const ink='#86acc1', cyan='#61f5d4', blue='#64b5ff', amber='#ffbd79', red='#ff826d';
const signalColors={red:'#ff625d',yellow:'#ffcc5b',green:'#63ed9e'};
const pathNames={meeting:'会车 · 道内微调',lane:'当前车道预测',merge:'执行并线预览',turn:'执行转弯预览',hold:'静止 / 保持车道'};
const title={ 'scheduled-road-center':'线路基准（非控制轨迹）','turn-preview':'候选转弯轨迹','active-turn':'当前转弯轨迹','yard-path':'场站行驶轨迹','selected-bus-arc':'当前公交规划弧线' };
const finite=Number.isFinite;
const f=(n,d=1)=>finite(n)?n.toFixed(d):'—';
const sq=x=>x*x;
function edgeDistance(e,city,x,z) {
  const a=city.nodes[e.a], b=city.nodes[e.b];
  const dx=b.x-a.x,dz=b.z-a.z, t=Math.min(1,Math.max(0,((x-a.x)*dx+(z-a.z)*dz)/Math.max(1,dx*dx+dz*dz)));
  return sq(x-a.x-dx*t)+sq(z-a.z-dz*t);
}
export class DriveScope {
  constructor(route, trend) {
    this.route=route; this.trend=trend;
    this.scene=route.getContext('2d',{alpha:true});this.chart=trend.getContext('2d',{alpha:false});
    this.spatial=true;this.zoom=1;this.hits=[];this.layers={traffic:true,trail:true,labels:true,signals:true};this.near=[];this.edges=[];this.stamp=null;
  }
  dispose(){this.model?.dispose();this.model=null;}
  localRoads(city,r,y) {
    const ix=Math.floor(r.x/24), iz=Math.floor(r.z/24), iy=Math.round(y/3);
    const key=[ix,iz,iy,r.road].join(':');
    if(this.stamp===key)return this.edges;
    this.stamp=key;
    const x=ix*24+12,z=iz*24+12;
    this.edges=city.edgesNear(x,z,125)
      .map(e=>({e,d:edgeDistance(e,city,x,z)}))
      .filter(q=>q.d<145*145)
      .sort((a,b)=>a.d-b.d).slice(0,40).map(q=>q.e);
    return this.edges;
  }
  paint(t,r,actor,compact=false,watch=null) {
    const ctx=this.scene,canvas=this.route;
    if(!ctx)return;
    const w=canvas.width,h=canvas.height;
    this.hits=[];
    const spatial=!!(r&&this.spatial&&!r.rail&&!this.failed&&typeof document!=='undefined'&&w>0&&h>0);
    if(!spatial&&this.model)this.model.renderer.domElement.hidden=true;
    const cx=w*.5,cy=h*.735, scale=Math.min(w/74,h/45)*this.zoom;
    const sn=Math.sin(r?.heading||0),cs=Math.cos(r?.heading||0), ox=r?.x??0,oz=r?.z??0;
    const seen=(u,v)=>[cx+u*scale,cy-v*scale];
    const map=(x,z)=>seen(-(x-ox)*cs+(z-oz)*sn,(x-ox)*sn+(z-oz)*cs);
    const reserved=[[0,0,206,100],[w-70,h-210,w,h],[0,h-29,w,h]];
    const tagAt=(msg,x,y,color,size=compact?21:16)=>{
      if(!this.layers.labels||x<0||y<0||x>w||y>h)return;
      ctx.font='550 '+size+'px system-ui';
      const width=(ctx.measureText(msg)?.width??msg.length*size)+12;
      for(const [left,top] of [[x+8,y-size],[x+8,y+4],[x-width-9,y-size],[x+8,y-size*2-10]]){
        const bottom=top+size+7,right=left+width;
        if(left<0||top<0||bottom>h||right>w||reserved.some(([a,b,c,d])=>right>a&&left<c&&top<d&&bottom>b))continue;
        reserved.push([left,top,right,bottom]);ctx.fillStyle='#071621cf';ctx.fillRect(left,top,width,size+6);ctx.fillStyle=color;ctx.fillText(msg,left+6,top+size+1);break;
      }
    };
    const trace=(pts,project)=>{
      ctx.beginPath();let n=0;
      for(const [x,z] of pts){const [X,Y]=project(x,z);if(n++)ctx.lineTo(X,Y);else ctx.moveTo(X,Y);}
    };
    const seg=(a,b,project=map)=>{trace([a,b],project);ctx.stroke();};
    const flatBackground=()=>{
      const grad=ctx.createLinearGradient(0,0,0,h);
      if(grad?.addColorStop){grad.addColorStop(0,'#0e3c57');grad.addColorStop(.6,'#092536');grad.addColorStop(1,'#091520');}
      ctx.fillStyle=grad||'#081c2c';ctx.fillRect(0,0,w,h);
      ctx.lineWidth=1;ctx.strokeStyle='#22516a';
      for(let u=-160;u<=160;u+=10)seg([u,-20],[u,160],seen);
      for(let v=-20;v<=160;v+=10)seg([-160,v],[160,v],seen);
      ctx.font='18px system-ui,sans-serif';ctx.fillStyle=ink;
    };
    if(!spatial)flatBackground();
    if(!r){ctx.textAlign='center';ctx.fillText('选择车辆后接入道路与驾驶数据',cx,h*.43);ctx.textAlign='left';return;}
    const y=r.y??actor?.y??0,city=t.city;
    if(r.rail&&r.path?.length>1){
      trace(smoothPath(r.path),map);ctx.strokeStyle='#5c8097';ctx.lineWidth=28;ctx.stroke();
      ctx.strokeStyle='#112736';ctx.lineWidth=19;ctx.stroke();
    }
    const roads=r.rail?[]:this.localRoads(city,r,y); const lights=[];
    for(const e of roads) {
      const a=city.nodes[e.a],b=city.nodes[e.b],dx=b.x-a.x,dz=b.z-a.z;
      if(e.length<1)continue;
      const d=Math.max(0,Math.min(1,((r.x-a.x)*dx+(r.z-a.z)*dz)/(e.length*e.length)));
      if(e.id!==r.road && Math.abs(city.edgeHeight(e,d)-y)>3.6)continue;
      for(const [node,dir] of [[e.b,1],[e.a,-1]]) {
        if(!this.layers.signals||lights.length>=22||(dir<0&&e.oneway)||!(r.phases?r.phases[node+'/'+e.id]:t.signals?.nodes?.has(node)))continue;
        const nd=city.nodes[node];
        if(sq(nd.x-r.x)+sq(nd.z-r.z)>110*110)continue;
        const phase=r.phases?{color:r.phases[node+'/'+e.id]}:t.signals.rawState(node,e.id);
        if(!phase||!signalColors[phase.color])continue;
        const p=city.laneCenter(e,dir,0,city.usableLength(e));
        const q=city.laneCenter(e,dir,e.lanes-1,city.usableLength(e));
        const dx=e.dir.x*dir,dz=e.dir.z*dir,pad=e.laneWidth*.45;
        lights.push({phase:phase.color,important:r.line?.node===node&&r.road===e.id,
          a:[p.x+dz*pad,p.z-dx*pad],b:[q.x-dz*pad,q.z+dx*pad]});
      }
    }
    const others=r.neighbors??t.hash.query(r.x,r.z,64,this.near);
    const risk=r.neighbors?r.risk:drivingRisk(r,actor,others);
    const surface=roadSurface(city,roads,r,y);
    const trail=(watch?.recent(16)||[]).filter(q=>r.time-q.time<1.65&&sq(q.x-r.x)+sq(q.z-r.z)<2500).map(q=>[q.x,q.z]);
    if(spatial){
      try{
        this.model??=new DrivingScene();
        this.model.render(this,r,surface,lights,others,risk,trail,tagAt,compact);
        this.near.length=0;
        ctx.font=(compact?'20':'16')+'px system-ui';ctx.fillStyle='#c7e9ff';
        ctx.fillText('3D  /  '+(pathNames[r.preview?.kind]||title[r.pathType]||'道路感知'),15,h-13);
        if(w>470)ctx.fillText('10 m / 格   '+this.zoom.toFixed(1)+'×',w-(compact?156:123),h-13);
        return risk;
      }catch(error){
        console.warn('3D 驾驶面板已回退至俯视',error);
        this.dispose();this.failed=true;this.hits=[];flatBackground();
      }
    }
    for(const [pts,c] of surface.faces){
      trace(pts,map);ctx.closePath();ctx.fillStyle=c;ctx.fill();
      ctx.lineWidth=1;ctx.strokeStyle=c;ctx.stroke();
    }
    for(const [a,b,width,c,dash] of surface.strips){
      ctx.strokeStyle=c;ctx.lineWidth=Math.max(1,width*scale);ctx.setLineDash(dash?[3*scale,3*scale]:[]);seg(a,b);
    }
    ctx.setLineDash([]);
    if(r.blind&&this.layers.traffic){
      for(const sign of [-1,1]){
        const inner=sign*r.width/2,outer=inner+sign*3.25,front=r.length/2;
        if(!r.blind[sign===1?'right':'left']?.length)continue;
        trace([[inner,front],[outer,front],[outer,-front-4],[inner,-front-4]],seen);
        ctx.closePath();ctx.fillStyle='#ffba4f38';ctx.fill();ctx.strokeStyle='#ffbe75';ctx.setLineDash([6,5]);ctx.stroke();ctx.setLineDash([]);
      }
    }
    if(this.layers.labels&&finite(r.stopPoint?.x)&&finite(r.stopPoint.z)){
      const [x,y]=map(r.stopPoint.x,r.stopPoint.z);
      ctx.fillStyle='#489df1';ctx.fillRect(x-8,y-8,16,16);tagAt(String(r.stopPoint.name||'站台').slice(0,compact?9:15),x+3,y,'#c1ecff');
    }
    if(this.layers.trail&&trail.length>1){trace(trail,map);ctx.lineWidth=2;ctx.strokeStyle='#55dcc58e';ctx.stroke();}
    if(r.path?.length>1) {
      const planned=['scheduled-road-center','turn-preview'].includes(r.pathType);
      if(!r.preview||planned){
        trace(smoothPath(r.path),map);ctx.strokeStyle=planned?'#89b4c789':risk?red:cyan;
        ctx.lineWidth=planned?2.3:4;ctx.setLineDash(planned?[12,8]:[]);ctx.stroke();ctx.setLineDash([]);
      }
    }
    if(r.preview?.points?.length>1&&r.speed>.01){
      const c=risk?red:r.preview.kind==='merge'?amber:cyan;
      const pts=smoothPath(r.preview.points),corridor=(r.width||2)*.5, left=[],right=[];
      for(const [i,[x,z]] of pts.entries()){
        const p=pts[Math.max(0,i-1)],n=pts[Math.min(i+1,pts.length-1)], hd=Math.atan2(n[0]-p[0],n[1]-p[1]);
        const dx=Math.cos(hd)*corridor,dz=-Math.sin(hd)*corridor;
        left.push([x+dx,z+dz]);right.push([x-dx,z-dz]);
      }
      trace([...left,...right.reverse()],map);ctx.closePath();ctx.fillStyle=c+'4a';ctx.fill();
      trace(pts,map);ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=c+'45';ctx.lineWidth=12;ctx.stroke();
      ctx.strokeStyle=c;ctx.lineWidth=4;ctx.stroke();ctx.lineCap='butt';
    }
    for(const l of lights){
      ctx.strokeStyle=l.important?'#e3edf6':'#b2c5ce';ctx.lineWidth=l.important?2.5:1.4;seg(l.a,l.b);
      const [X,Y]=map(...l.b);
      ctx.fillStyle='#07141e';ctx.fillRect(X-8,Y-42,16,42);
      for(const [i,key] of ['red','yellow','green'].entries()){
        ctx.fillStyle=key===l.phase?signalColors[key]:'#2a4052';ctx.beginPath();ctx.arc(X,Y-34+13*i,5,0,Math.PI*2);ctx.fill();
      }
      if(l.important){ctx.font='12px system-ui';ctx.fillText(({red:'红',yellow:'黄',green:'绿'})[l.phase],X+9,Y-8);}
    }
    const vehicle=(x,z,hd,ww,ll,color,tag,id,ego=false)=>{
      const [mx,my]=map(x,z);if(mx< -60||mx>w+60||my< -60||my>h+60)return;
      if(!ego&&id!=null)this.hits.push({x:mx,y:my,id});
      const fx=Math.sin(hd),fz=Math.cos(hd);
      const p=(u,v)=>[x+fx*v-fz*u,z+fz*v+fx*u];
      const front=ll*.5;
      trace([p(-ww/2,-front),p(ww/2,-front),p(ww/2,front),p(-ww/2,front)],map);
      ctx.closePath();ctx.fillStyle=color+'36';ctx.fill();ctx.lineWidth=1.7;ctx.strokeStyle=color;ctx.stroke();
      seg(p(-ww*.17,front*.5),p(0,front));seg(p(0,front),p(ww*.17,front*.5));
      const lift=Math.max(3,Math.min(29,(ll>7?14:8)*this.zoom));
      const roof=(x,z)=>{const [u,v]=map(x,z);return [u,v-lift];};
      const corners=[p(-ww/2,-front),p(ww/2,-front),p(ww/2,front),p(-ww/2,front)];
      for(const c of corners)seg(map(...c),roof(...c),(x,y)=>[x,y]);
      trace(corners,roof);ctx.closePath();ctx.fillStyle=ego?'#c4def0':color+'50';ctx.fill();ctx.stroke();
      if(ego){
        ctx.fillStyle='#142d40';
        for(const [u,v] of [[.36,.86],[-.92,-.58],[-.32,.2]]){
          trace([p(-ww*.4,front*u),p(ww*.4,front*u),p(ww*.4,front*v),p(-ww*.4,front*v)],roof);ctx.closePath();ctx.fill();
        }
        for(const k of [-1,1]){
          const [tx,ty]=roof(...p(k*ww*.36,-front));ctx.fillStyle=r.lights?.brake?'#ff574a':'#943f43';ctx.fillRect(tx-3,ty,6,4);
          if((k<0?r.flags?.left:r.flags?.right)&&Math.floor(r.time*3)%2){ctx.fillStyle=amber;ctx.fillRect(tx-3,ty-6,6,5);}
        }
      }
      if(tag&&this.layers.labels){const [X,Y]=map(...p(0,front));tagAt(tag,X+3,Y-lift-5,color);}
    };
    let used=0;
    for(const o of others) {
      if(!this.layers.traffic||used>=32)break;
      const b=o.ref||o,id=b.id??o.kind;
      if(b===actor||id===r.perception?.id||!finite(o.h)||Math.abs((o.y||0)-y)>2.7)continue;
      const person=o.kind==='ped',bike=o.kind==='bike',hot=id===risk?.id||id===r.conflict?.id;
      const tag=person?'行人':bike?'骑行':o.kind==='player'?'玩家':'#'+id;
      vehicle(b.x??o.x,b.z??o.z,b.h??o.h,Math.max(.8,o.wid||1),o.len||2,hot?red:person?'#ffd789':bike?'#bf9aff':blue,hot||used<(compact?3:6)?tag:null,id);used++;
    }
    this.near.length=0; // release hash actor references between visual updates
    const lead=r.perception,hit=r.conflict;
    if(finite(lead?.x)&&finite(lead?.z))vehicle(lead.x,lead.z,lead.heading??r.heading,lead.width||2,lead.length||4.6,risk&&lead.id===risk.id?red:amber,'前车 #'+(lead.id??'—'),lead.id);
    if(finite(hit?.x)&&finite(hit?.z)){
      const [X,Y]=map(hit.x,hit.z);ctx.strokeStyle=red;ctx.lineWidth=2;ctx.strokeRect(X-8,Y-8,16,16);
      if(!compact){ctx.fillStyle=red;ctx.fillText('冲突 #'+(hit.id??'—'),X+10,Y);}
    }
    if(risk?.point?.every(finite)){
      const [X,Y]=map(...risk.point);ctx.strokeStyle=red;ctx.lineWidth=2;ctx.beginPath();ctx.arc(X,Y,9,0,Math.PI*2);ctx.stroke();
    }
    vehicle(r.x,r.z,r.heading||0,r.width||2,r.length||4.6,'#aafaf2',null,null,true);
    ctx.font=(compact?'20':'15')+'px system-ui,sans-serif';ctx.fillStyle=ink;
    ctx.fillText(r.rail?'前方轨道 · 头车示意':pathNames[r.preview?.kind]||(r.path?.length>1?(title[r.pathType]||'已记录路径'):'暂无控制轨迹'),14,h-13);
    if(w>470)ctx.fillText('10 m / 格  ·  '+this.zoom.toFixed(1)+'×',w-(compact?160:124),h-13);
    return risk;
  }
  plot(W,r) {
    const ctx=this.chart,w=this.trend.width,h=this.trend.height;
    if(!ctx)return;
    ctx.fillStyle='#0a1a2a';ctx.fillRect(0,0,w,h);
    const tiny=this.trend.clientHeight<205;
    const entries=W?.recent(150)||[];
    const sections=[
      {label:'速度 km/h',series:[['speed',cyan,3.6],['desired',blue,3.6]], min:0,max:40},
      {label:'加速度 m/s²',series:[['acceleration',amber,1],['command',blue,1]],min:-3,max:3},
      {label:'Jerk m/s³',series:[['jerk',cyan,1]], min:-4,max:4},
    ];
    for(let j=0;j<sections.length;j++){
      const {label,series,min,max}=sections[j];
      let lo=min,hi=max;for(const row of entries){for(const [key,,factor] of series){const v=row[key]*factor;if(finite(row[key])){lo=Math.min(lo,v);hi=Math.max(hi,v);}}}
      const last=series[0], y0=j*h/3, x0=44, x1=w-13, top=y0+31, bottom=y0+h/3-16;
      const y=v=>top+(hi-v)/(hi-lo)*(bottom-top);
      ctx.font=(tiny?'20':'16')+'px system-ui,sans-serif';ctx.fillStyle=ink;ctx.fillText(tiny?['km/h','m/s²','m/s³'][j]:label,12,y0+22);
      ctx.fillStyle=last[1];ctx.textAlign='right';ctx.fillText(f(r?.[last[0]]==null?null:r[last[0]]*last[2],j===0?1:2),w-13,y0+20);ctx.textAlign='left';
      ctx.strokeStyle='#254156';ctx.lineWidth=1;
      for(let i=0;i<5;i++){const x=x0+i*(x1-x0)/4;ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,bottom);ctx.stroke();}
      for(const v of lo===0?[hi,hi/2,lo]:[hi,0,lo]){const yy=y(v);ctx.beginPath();ctx.moveTo(x0,yy);ctx.lineTo(x1,yy);ctx.stroke();ctx.font=(tiny?'17':'12')+'px system-ui';ctx.fillStyle=ink;ctx.fillText(f(v,tiny?0:1),5,Math.min(bottom+4,yy+4));}
      if(entries.length<2)continue;
      const end=entries[entries.length-1].time;
      for(const [key,c,factor] of series){
        ctx.strokeStyle=c;ctx.lineWidth=2;ctx.setLineDash(key==='desired'||key==='command'?[5,4]:[]);
        ctx.beginPath();let prev=null;
        for(const row of entries){
          const x=x1+(row.time-end)*(x1-x0)/12;
          if(x<x0||!finite(row[key])){prev=null;continue;}
          const Y=y(row[key]*factor);
          if(prev==null||row.time-prev>.45)ctx.moveTo(x,Y);else ctx.lineTo(x,Y);
          prev=row.time;
        }
        ctx.stroke();ctx.setLineDash([]);
      }
    }
  }
}
