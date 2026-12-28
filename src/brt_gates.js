import {hex} from './city_geo.js';

// The renderer batches a whole block in two buffers. Keep each panel's
// original vertices and adjust only its two longitudinal ends on a door
// event. No material, extra draw, geometry rebuild or per-frame upload.
export function platformGate(stop,half,gaps,frame,glass,dark,teal,steel){
  const sn=Math.sin(stop.h),cs=Math.cos(stop.h),limit=half-.4;
  const parts=[],idle=gaps.map(a=>[a-1.2,a+1.2]),centres=[],slots=6;
  let prior='',buffers;
  function box(b,lo,hi,y,w,height,col,slot,kind){
    const a=(lo+hi)*.5,x=stop.x+sn*a+cs*1.55,z=stop.z+cs*a-sn*1.55,first=b.nv;
    b.box(x,y,z,w,height,hi-lo,stop.h,col);
    const end=b.nv,sign=[];
    for(let i=first*3;i<end*3;i+=3)sign.push((b.p[i]-x)*sn+(b.p[i+2]-z)*cs>0);
    parts.push({layer:b===frame?0:1,first,end,sign,slot,kind,base:lo,top:hi});
  }
  for(let j=0;j<=slots;j++){
    const l=j?idle[j-1]?.[1]??limit:-limit,r=idle[j]?.[0]??limit;
    box(glass,l,Math.max(l+.02,r),.38,.05,1.15,hex('#b5e6df'),j,'panel');
    box(frame,l,Math.max(l+.02,r),1.53,.07,.06,steel,j,'panel');
    if(j===slots)break;
    const [a,b]=idle[j]??[limit-.1,limit];
    for(const [x,k]of [[a,'left'],[b,'right']]){
      box(frame,x-.07,x+.07,.35,.14,1.5,dark,j,k);
      box(frame,x-.04,x+.04,1.5,.08,.4,dark,j,k);
    }
    box(frame,a-.07,b+.07,1.85,.1,.12,teal,j,'bar');
  }
  function move(open){
    for(const p of parts){
      const pair=open[p.slot];
      let l=limit,r=limit;
      if(p.kind==='panel'){l=p.slot?open[p.slot-1]?.[1]??limit:-limit;r=pair?.[0]??limit;}
      else if(pair){
        if(p.kind==='bar'){l=pair[0]-.07;r=pair[1]+.07;}
        else{const x=pair[p.kind==='left'?0:1],d=(p.top-p.base)/2;l=x-d;r=x+d;}
      }
      const attr=buffers[p.layer],a=attr.array;
      for(let i=p.first;i<p.end;i++){
        const positive=p.sign[i-p.first],u=(positive?r:l)-(positive?p.top:p.base),j=(i-p.first)*3;
        a[3*i]=p.raw[j]+u*sn;a[3*i+2]=p.raw[j+2]+u*cs;
        a[3*i+1]=l===r?.35:p.raw[j+1];
      }
    }
    for(const attr of buffers)attr.needsUpdate=true;
  }
  return {stop,bind(f,g){
    buffers=[f.attributes.position,g.attributes.position];
    for(const p of parts)p.raw=buffers[p.layer].array.slice(3*p.first,3*p.end);
    move(idle);
  },reset(){centres.length=0;},
  add(bus,amount){
    for(let i=0;i<bus.doorCount;i++){
      if(amount&&!(amount[i]>0))continue;
      const p=bus.doorWorldPos(i),a=(p.x-stop.x)*sn+(p.z-stop.z)*cs;
      if(Math.abs(a)<limit-.8)centres.push(Math.round(a*100)/100);
    }
  },commit(){
    centres.sort((a,b)=>a-b);
    const key=centres.join(',');
    if(prior!==key){
      prior=key;
      const open=[];
      for(const a of centres){
        const lo=Math.max(-limit,a-1.2),hi=Math.min(limit,a+1.2),last=open.at(-1);
        if(last&&lo-last[1]<.3)last[1]=hi;
        else open.push([lo,hi]);
      }
      // Each 18 m bus uses three doors. Handle a crowded stop without
      // dropping an occupied doorway when intervals meet at the end.
      while(open.length>slots){
        let j=1;for(let i=2;i<open.length;i++)if(open[i][0]-open[i-1][1]<open[j][0]-open[j-1][1])j=i;
        open[j-1][1]=open[j][1];open.splice(j,1);
      }
      move(open.length?open:idle);
    }
    return centres.length>0;
  }};
}
