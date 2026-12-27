// 网格差异图直接使用上游未取整的距离；图上的每个色块代表一个样点。
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

export async function renderCoverage(path,{stats,grid,views,districts,water}) {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
  try {
    const page = await browser.newPage({offline:true});
    const png = await page.evaluate(({stats,grid,views,districts,water})=>{
      const W=1440, H=2070, canvas=document.createElement('canvas');
      canvas.width=W;canvas.height=H;
      const g=canvas.getContext('2d'), light='#f3f7fe', soft='#a9c2d9', accent='#53efd0', old='#416586', gap='#ffab55';
      const text=(x,y,t,size,fill=light,bold=false,align='left')=>{
        g.font=(bold?'700 ':'400 ')+size+'px "Arial","Noto Sans CJK SC","Microsoft YaHei",sans-serif';
        g.textAlign=align; g.textBaseline='middle'; g.fillStyle=fill;g.fillText(t,x,y);
      };
      const rect=(x,y,w,h,c,r=0)=>{g.fillStyle=c;g.beginPath();g.roundRect(x,y,w,h,r);g.fill()};
      const line=(x,y,a,b,c,w=1)=>{g.strokeStyle=c;g.lineWidth=w;g.beginPath();g.moveTo(x,y);g.lineTo(a,b);g.stroke()};
      const at=h=>views.find(v=>v.h===h), morning=at(8), s=morning.main.standard;
      rect(0,0,W,H,'#0a1728');
      // 标志沿用公交站牌语汇，不使用外部图片。
      rect(62,49,58,58,accent,15);
      rect(76,60,30,32,'#10253c',6);
      rect(80,64,22,14,accent,2);
      for (const x of [80,96]){rect(x,83,6,4,accent,2);rect(x,90,6,6,'#10253c',1);}
      text(142,80,'临江公交',35,light,true);
      text(332,81,'常规线路增补   /   '+stats.old+' → '+stats.now+' 条公交',28,soft);
      text(1374,80,'08:00    ·    500 米',31,soft,true,'right');
      text(62,175,'新增 '+stats.added+' 条常规线，多覆盖 '+s.added+' 个样点',62,light,true);
      text(64,278,s.pctOld+'%',83,'#bfd5eb',true);
      line(378,278,465,278,soft,6);line(441,255,465,278,soft,6);line(441,301,465,278,soft,6);
      text(510,278,s.pctNow+'%',83,accent,true);
      text(1378,262,s.pp+' 个百分点',45,accent,true,'right');
      text(1378,320,'未覆盖样点：'+(grid.length-s.old)+' → '+s.left,30,soft,false,'right');
      rect(46,366,1348,1210,'#10263b',30);
      const legends=[[old,'原已覆盖',s.old],[accent,'新增覆盖',s.added],[gap,'仍未覆盖',s.left]];
      legends.forEach(([c,label,n],i)=>{
        const x=103+i*379;rect(x,414,26,26,c,6);text(x+44,429,label+'  '+n,29,light,true);
      });
      const ax=1315, ay=427;
      text(ax-36,ay,'北',24,soft,true,'right');
      g.fillStyle=soft;g.beginPath();g.moveTo(ax,ay-24);g.lineTo(ax+14,ay+16);g.lineTo(ax,ay+10);g.lineTo(ax-14,ay+16);g.closePath();g.fill();
      const S=15.4/250, origin=[724,1002];
      const X=x=>origin[0]+x*S, Y=z=>origin[1]+z*S;
      const pos=(x,z)=>[X(x),Y(z)];
      g.save();g.beginPath();g.rect(66,466,1308,1090);g.clip();
      // 柔和水系和片区轮廓，保留所有样点在最上层。
      for(const r of water){
        g.strokeStyle='#1f4973';g.lineWidth=r.half*2*S+2;g.beginPath();
        r.pts.forEach(({x,z},i)=>i?g.lineTo(X(x),Y(z)):g.moveTo(X(x),Y(z)));g.stroke();
      }
      for(const [i,[x,z]] of grid.entries()) {
        const c=morning.b.dist[i]<=500?old:morning.a.dist[i]<=500?accent:gap;
        const a=X(x),b=Y(z), half=c===old?7.0:7.3;
        rect(a-half,b-half,2*half,2*half,c,2.3);
      }
      // 标签自动移到最近的旧覆盖区，避免挡住本次变化；找不到合适留白则略过。
      const labels=['老城区','高铁新城','开发区','大学城','西城北','江湾新城','南城外','江南新区','新区南','东港工业区','西南新区','东城','北岗新城','南苑北'];
      const taken=[];
      const critical=grid.flatMap(([x,z],i)=>morning.b.dist[i]>500?[pos(x,z)]:[]);
      for(const name of labels) {
        const d=districts.find(e=>e.name===name), pts=grid.filter(p=>p[2]===d?.id);
        if(!pts.length)continue;
        const center=[X(pts.reduce((t,p)=>t+p[0],0)/pts.length),Y(pts.reduce((t,p)=>t+p[1],0)/pts.length)];
        const w=name.length*23+20,h=34;
        const choices=pts.map(([x,z])=>pos(x,z)).sort((a,b)=>Math.hypot(a[0]-center[0],a[1]-center[1])-Math.hypot(b[0]-center[0],b[1]-center[1]));
        const hit=choices.find(([a,b])=>a>w/2+85&&a<W-w/2-85&&b>488&&b<1506&&
          !critical.some(([x,z])=>Math.abs(x-a)<w/2+8&&Math.abs(z-b)<h/2+8)&&
          !taken.some(([x,z,v])=>Math.abs(x-a)<(w+v)/2+20&&Math.abs(z-b)<h+16));
        if(!hit)continue;
        const [a,b]=hit;taken.push([a,b,w]);
        rect(a-w/2,b-h/2,w,h,'#112b43df',8);text(a,b,name,22,'#edf7ff',true,'center');
      }
      g.restore();
      const barX=103,barY=1511,barW=2000*S;
      line(barX,barY,barX+barW,barY,light,3);line(barX,barY-5,barX,barY+6,light,3);line(barX+barW,barY-5,barX+barW,barY+6,light,3);
      text(barX+barW/2,barY+24,'2 km',21,soft,true,'center');
      // 复测表覆盖近距离、末班和夜网时段。
      const cols=[72,400,770,1040,1363];
      const headers=['时刻','站台直线距离','增补前','增补后','变化 / 百分点'];
      headers.forEach((h,i)=>text(cols[i],1637,h,28,soft,false,i?'right':'left'));
      line(66,1671,1374,1671,'#35516a',2);
      [[8,300],[22.5,500],[23,500],[23.5,500]].forEach(([hour,m],i)=>{
        const q=at(hour),v=q.main[m===500?'standard':'near'],y=1710+i*63;
        [q.label,m+' 米',v.pctOld+'%',v.pctNow+'%',v.pp].forEach((t,j)=>text(cols[j],y,t,34,j>2&&v.added?accent:light,true,j?'right':'left'));
        line(66,y+33,1374,y+33,'#213b52',1.5);
      });
      text(68,1983,'主城 4,055 个固定样点，间距 250 米。只计当时可上车的站台，不计只能下车的终点站。',26,soft);
      text(68,2025,'色块对应等权样点，不代表人口覆盖、实际步行距离或候车时间。',26,soft);
      return canvas.toDataURL('image/png').split(',')[1];
    },{stats,grid,views,districts,water});
    writeFileSync(path,Buffer.from(png,'base64'));
  } finally { await browser.close(); }
}
