// Actual game map/OD catchments/kerb polygons and taxi dispatch. Driver motions
// during settlement are simulated along the selected route's measured metres.
import assert from 'node:assert/strict';
import {readFileSync}from'node:fs';import{resolve}from'node:path';import{pathToFileURL}from'node:url';import{performance}from'node:perf_hooks';
const root=process.argv[2]||'.',mod=n=>import(pathToFileURL(resolve(root,'src',n+'.js')));
const [{buildCitySteps},{RoadBook,dist},{Dispatch},{Duty},{WorldQuery},{validFoot},{createFlowNetwork},{buildFlowCatchments}]=await Promise.all(['city','taxi/roads','taxi/dispatch','taxi/duty','explore/world_query','taxi/physical','flow_network','flow_demand'].map(mod));
const data=readFileSync(process.env.PLAN,'utf8'),at=data.indexOf('{"seed":20261029,"routes":'),plan=JSON.parse(data.slice(at,data.indexOf("')",at)));
const it=buildCitySteps(20261029,false,{plan});let v;do{v=it.next()}while(!v.done);const city=v.value;
const net=createFlowNetwork(city),catchments=buildFlowCatchments(city,net),wq=new WorldQuery(city),r=new RoadBook(city),m=new Dispatch(r);
m.flow={demand:{zones:catchments.zones},opts:{timeScale:4}};
m.stands=[...(city.railHubs||[]),...(city.airport?[{...city.airport.terminal,name:'临江机场'}]:[])].flatMap(p=>{
 const q=r.near(p,700,5,q=>validFoot(wq,q.foot))[0];return q?[{...q,name:p.name+'候客区'}]:[];
});
const available=q=>m.free(q)&&validFoot(wq,q.foot),G={city,wq};
const starts=[];
for(const p of [ {x:0,z:0,name:'市中心'},{x:4000,z:4500,name:'江南新区'},{x:-4500,z:-1800,name:'西城'},{x:5000,z:-3000,name:'东部'},{x:6500,z:7300,name:'机场'},...(city.railHubs||[])]){
 const s=r.near(p,950,10,q=>available(q)).find(q=>r.legal(city.edges[q.edge],q.dir,q.s));
 if(s)starts.push({...s,originName:p.name});
}
assert(starts.length>=4,'not enough actual starting districts');
if(process.env.START==='1'){
 for(let i=0;i<starts.length;i++){
  const p=starts[i],duty=new Duty({G:{...G,location:()=>p,player:p},m,available},'cab');
  let q=duty.startSpot?.();
  if(!duty.startSpot){
   // Exact 3102 opening point ranking, without constructing a 3D vehicle.
   let score=Infinity;
   for(const k of r.near(p,620,100,available)){
    const e=city.edges[k.edge],len=city.usableLength(e),alt=r.pos(e,k.dir,Math.max(24,k.s-110));
    const use=r.legal(e,alt.dir,alt.s)&&available(alt)&&validFoot(wq,alt.foot)?alt:k;
    const val=dist(p,use)+Math.max(0,255-(len-use.s))*2+(e.cls==='arterial'?32:0);
    if(val<score){score=val;q=use;}
   }
  }
  if(q)starts[i]={...q,originName:p.originName};
 }
}
const baseline=process.env.BASELINE==='1',rows=[];
const stats=(arr)=>{const a=arr.slice().sort((a,b)=>a-b);return {mean:a.reduce((s,v)=>s+v,0)/Math.max(a.length,1),min:a[0],p50:a[Math.floor(a.length*.5)],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)}};
function finish(d,o){assert.equal(o.state,'pickup');m.move(d,o.pickup.meters,o.pickup.seconds,9);assert.equal(o.meters,0);m.time+=o.pickup.seconds;d.pos=o.a;assert(m.arrive(d));assert(m.board(d));m.move(d,o.route.meters,o.route.seconds,10);assert.equal(o.meters,o.route.meters);m.time+=o.route.seconds;d.pos=o.b;assert(m.drop(d));assert(m.settle(d));assert.equal(o.state,'done');assert(m.check());}
for(const kind of ['cab','eco']){
 const d=m.register(starts[0],kind,{player:true}),duty=new Duty({G,m,available},kind);duty.d=d;m.calendar=8*3600;
 for(const [pref,count] of [['any',24],['short',8],['mid',8],['long',8]]){
  d.prefs.length=pref;
  for(let i=0;i<count;i++){
   const spot=starts[i%starts.length];d.pos=spot;d.prefs.toward=(i%5===4);d.prefs.area=i%9===8?spot.zone:'';m.index(d);const stamp=performance.now(),solves=r.solved;
   duty.extraOrder();const elapsed=performance.now()-stamp,o=d.current;
   if(!o){rows.push({kind,pref,place:spot.originName,toward:d.prefs.toward,area:d.prefs.area,none:true,elapsed,solves:r.solved-solves});continue}
   const row={kind,pref,place:spot.originName,toward:d.prefs.toward,area:d.prefs.area,from:o.a.road,to:o.b.name,toZone:o.b.zone,
    pickup:o.pickup.meters,ride:o.route.meters,air:dist(o.a,o.b),eta:o.eta,legs:o.route.legs.length,elapsed,solves:r.solved-solves};
   rows.push(row);assert(r.legal(city.edges[o.a.edge],o.a.dir,o.a.s)&&r.legal(city.edges[o.b.edge],o.b.dir,o.b.s));
   assert(validFoot(wq,o.a.foot)&&validFoot(wq,o.b.foot));assert(o.pickup.meters<=d.prefs.radius);
   finish(d,o);
  }
 }
 // Chain reservation, cancel a separate reserved order, then promote another.
 d.prefs.length='any';d.prefs.area='';d.prefs.toward=false;d.pos=starts[0];m.index(d);
 duty.extraOrder();let first=d.current;assert(first);m.time+=first.pickup.seconds;d.pos=first.a;assert(m.arrive(d));assert(m.board(d));
 m.predict(d,Math.min(first.remaining,90));for(let i=0;i<4&&!d.next;i++)duty.extraOrder();let next=d.next;assert(next&&next.state==='reserved'&&next.meters===0);assert(m.cancel(next));assert(!d.next&&d.current===first);
 for(let i=0;i<4&&!d.next;i++)duty.extraOrder();next=d.next;assert(next&&next.state==='reserved'&&next.meters===0);
 m.move(d,first.route.meters,first.route.seconds,10);m.time+=Math.min(first.remaining,90);d.pos=first.b;assert(m.drop(d)&&m.settle(d));assert(d.current===next&&next.state==='pickup');finish(d,next);
 console.log(JSON.stringify({kind,driverComplete:d.stats.done,chain:d.stats.completedLinks,cancel:d.stats.cancelled}));
 assert(m.check());
}
for(const row of rows)console.log(JSON.stringify(row));
for(const pf of ['any','short','mid','long']){
 const arr=rows.filter(z=>z.pref===pf),good=arr.filter(z=>!z.none),len=good.map(z=>z.ride),tiers=[len.filter(m=>m<3000).length,len.filter(m=>m>=3000&&m<8500).length,len.filter(m=>m>=8500).length];
 console.log(JSON.stringify({pref:pf,orders:good.length,failed:arr.length-good.length,tiers,ride:stats(len),pickup:stats(good.map(z=>z.pickup)),elapsed:stats(arr.map(z=>z.elapsed)),solves:stats(arr.map(z=>z.solves))}));
 if(!baseline){assert(good.length>=arr.length*(process.env.START==='1'?.85:.70));if(pf==='any')assert(tiers.every(n=>n>0)&&stats(len).p50>=800);else assert(tiers[['short','mid','long'].indexOf(pf)]>=good.length*.55)}
}
