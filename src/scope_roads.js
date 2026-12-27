// Local, level-filtered road geometry used by both views. Points are world X,Z in metres.
export function roadSurface(city,edges,r,y){
  const strips=[],faces=[],nodes=new Map();
  const line=(p,q,width,ink,dashed=false)=>strips.push([p,q,width,ink,dashed]);
  const pavement='#233f54',curb='#87afc2',paint='#97b4c4',divider='#e6b46d';
  for(const e of edges){
    if(e.length<1)continue;
    const a=city.nodes[e.a],b=city.nodes[e.b],dx=e.dir?.x??(b.x-a.x)/e.length,dz=e.dir?.z??(b.z-a.z)/e.length;
    const along=Math.min(e.length,Math.max(0,(r.x-a.x)*dx+(r.z-a.z)*dz));
    if(e.id!==r.road && Math.abs(city.edgeHeight(e,along/e.length)-y)>3.6)continue;
    const m=(e.median||0)*.5, width=city.edgeHalfWidth?.(e)??e.lanes*e.laneWidth*(e.oneway?.5:1)+(e.oneway?0:m);
    const R=n=>Math.min(e.length*.49,city.nodeRadius?.(n)??0);
    const lo=Math.max(R(a),along-132),hi=Math.min(e.length-R(b),along+132);
    const p=(s,k=0)=>[a.x+dx*s-dz*k,a.z+dz*s+dx*k];
    if(lo>=hi)continue;
    faces.push([[p(lo,-width),p(hi,-width),p(hi,width),p(lo,width)],pavement]);
    const stripe=(k,w,c,dash=false)=>line(p(lo,k),p(hi,k),w,c,dash);
    const lanes=[];
    for(const sign of [-1,1]){
      stripe(sign*width,.18,curb);
      if(!e.oneway && e.bikeW)stripe(sign*(width-e.bikeW),.09,'#538b9e');
      if(!e.oneway && m>.35)stripe(sign*m,.105,divider);
      if(e.oneway&&sign<0)continue;
      for(let i=1;i<Math.min(e.lanes,10);i++){
        const k=e.oneway?(i-e.lanes/2)*e.laneWidth:sign*(m+i*e.laneWidth);
        stripe(k,.125,paint,true);lanes.push(k);
      }
    }
    if(!e.oneway && m<=.35)stripe(0,.145,divider);
    for(const [n,dir,s] of [[a,1,lo],[b,-1,hi]]){
      if(Math.hypot(n.x-r.x,n.z-r.z)>124||Math.abs((n.y||0)-y)>3.6)continue;
      if(!nodes.has(n))nodes.set(n,[]);
      nodes.get(n).push({x:dx*dir,z:dz*dir,angle:Math.atan2(dz*dir,dx*dir),radius:R(n),
        width,at:k=>p(s,k*dir),oneway:e.oneway,lanes:lanes.map(v=>v*dir).sort((a,b)=>a-b)});
    }
  }
  for(const [n,arms] of nodes){
    const c=[n.x,n.z];
    arms.sort((a,b)=>a.angle-b.angle);
    const curve=(a,b,u,v,fill,ink,dash=false)=>{
      const p=a.at(u),q=b.at(v),len=Math.hypot(q[0]-p[0],q[1]-p[1]);
      // Tangents follow each road edge, including skew intersections.
      const k=Math.min(.49*len,.8*a.radius,.8*b.radius);
      let last=p;
      const count=Math.max(6,Math.min(24,Math.ceil(len*1.45)));
      for(let i=1;i<=count;i++){
        const t=i/count,s=1-t,pa=s*s*(1+2*t),pb=t*t*(1+2*s);
        const pt=[pa*p[0]+pb*q[0]-3*s*t*k*(s*a.x+t*b.x),pa*p[1]+pb*q[1]-3*s*t*k*(s*a.z+t*b.z)];
        if(fill)faces.push([[c,last,pt],pavement]);
        if(!dash||i%8<4)line(last,pt,fill?.18:.12,ink);
        last=pt;
      }
    };
    for(const [i,a] of arms.entries()){
      const b=arms[(i+1)%arms.length];
      faces.push([[c,a.at(-a.width),a.at(a.width)],pavement]);
      if(arms.length>1)curve(a,b,a.width,-b.width,true,curb);
    }
    if(arms.length===2){
      const [a,b]=arms;
      if(!a.oneway&&!b.oneway)curve(a,b,0,0,false,divider);
      if(a.lanes.length===b.lanes.length&&a.oneway===b.oneway)
        a.lanes.forEach((k,j)=>curve(a,b,k,b.lanes.at(-1-j),false,paint,true));
    }
  }
  return {faces,strips};
}

// Smooth the displayed corridor by interpolation, preserving every recorded waypoint.
export function smoothPath(points){
  if(!points||points.length<3)return points||[];
  const out=[points[0]];
  for(let i=1;i<points.length;i++){
    const p=points[i-2]||points[i-1],a=points[i-1],b=points[i],q=points[i+1]||b;
    for(let j=1;j<=4;j++){
      const t=j/4,s=1-t;
      out.push([0,1].map(k=>a[k]*s*s*(1+2*t)+b[k]*t*t*(1+2*s)+.5*s*t*(s*(b[k]-p[k])-t*(q[k]-a[k]))));
    }
  }
  return out;
}
