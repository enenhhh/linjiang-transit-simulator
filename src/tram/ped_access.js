// Physically swept median walks to existing zebras, including the track-end clearance.
// No new road node, signal, bus route, passenger ledger or direct transfer edge.
const SPEC=[{"station":7,"edge":13262,"node":1014,"fromS":4384.63,"crossS":4409.39,"a":[-279.599579,1885.430154],"b":[-255.106857,1881.804454],"cw":[-255.103245,1881.806029],"crossHalf":2.5},{"station":8,"edge":12127,"node":1019,"fromS":5228.66,"crossS":5204.0,"a":[549.158687,1834.930364],"b":[524.536441,1833.573044],"cw":[524.585673,1833.577908],"crossHalf":2.5},{"station":18,"edge":12825,"node":1212,"fromS":10960.56,"crossS":11007.76,"a":[2322.398445,4697.570008],"b":[2277.527145,4712.21034],"cw":[2277.516972,4712.208372],"crossHalf":2.5}];
const BUS_WALKS=[{"station":7,"id":"bus:610","name":"海棠路碧云东巷口","m":80.4,"points":[{"x":-299.819,"z":1888.423},{"x":-279.6,"z":1885.43},{"x":-255.107,"z":1881.804},{"x":-252.577,"z":1898.87},{"x":-261.099,"z":1914.644}]},{"station":7,"id":"bus:201","name":"锦绣府","m":280.8,"points":[{"x":-299.819,"z":1888.423},{"x":-279.6,"z":1885.43},{"x":-255.107,"z":1881.804},{"x":-257.629,"z":1864.742},{"x":-473.973,"z":1894.596}]},{"station":7,"id":"bus:200","name":"锦绣府","m":280.9,"points":[{"x":-299.819,"z":1888.423},{"x":-279.6,"z":1885.43},{"x":-255.107,"z":1881.804},{"x":-252.577,"z":1898.87},{"x":-468.291,"z":1932.977}]},{"station":8,"id":"bus:542","name":"海棠华庭","m":204.3,"points":[{"x":569.567,"z":1836.055},{"x":549.159,"z":1834.93},{"x":524.536,"z":1833.573},{"x":525.535,"z":1816.354},{"x":667.382,"z":1822.018}]},{"station":8,"id":"bus:543","name":"海棠华庭","m":204.4,"points":[{"x":569.567,"z":1836.055},{"x":549.159,"z":1834.93},{"x":524.536,"z":1833.573},{"x":523.636,"z":1850.802},{"x":665.247,"z":1860.759}]},{"station":18,"id":"bus:534","name":"奥体中心地铁站","m":269.1,"points":[{"x":2341.83,"z":4691.23},{"x":2322.398,"z":4697.57},{"x":2277.527,"z":4712.21},{"x":2283.874,"z":4731.698},{"x":2382.874,"z":4700.683},{"x":2421.374,"z":4692.983},{"x":2458.706,"z":4686.383}]},{"station":18,"id":"bus:535","name":"奥体中心地铁站","m":277.8,"points":[{"x":2341.83,"z":4691.23},{"x":2322.398,"z":4697.57},{"x":2277.527,"z":4712.21},{"x":2271.16,"z":4692.719},{"x":2273.674,"z":4692.096},{"x":2371.674,"z":4659.896},{"x":2405.974,"z":4649.396},{"x":2453.389,"z":4641.396}]},{"station":8,"id":"bus:72","name":"世纪大道地铁站","m":243.9,"points":[{"x":569.567,"z":1836.055},{"x":549.159,"z":1834.93},{"x":524.536,"z":1833.573},{"x":523.636,"z":1850.802},{"x":498.856,"z":1854.602},{"x":449.156,"z":1908.502},{"x":449.156,"z":1933.002},{"x":425.356,"z":1953.302},{"x":425.356,"z":1955.402},{"x":436.956,"z":1977.834}]},{"station":8,"id":"bus:73","name":"世纪大道地铁站","m":215.5,"points":[{"x":569.567,"z":1836.055},{"x":549.159,"z":1834.93},{"x":524.536,"z":1833.573},{"x":523.636,"z":1850.802},{"x":498.483,"z":1854.602},{"x":449.483,"z":1908.502},{"x":450.183,"z":1928.802},{"x":468.083,"z":1958.392}]}];
const METRO_WALKS=[{"station":8,"id":"metro:21","name":"世纪大道","label":"B口","idx":1,"m":251.4,"points":[{"x":569.567,"z":1836.055},{"x":549.159,"z":1834.93},{"x":524.536,"z":1833.573},{"x":523.636,"z":1850.802},{"x":498.47,"z":1854.602},{"x":449.47,"z":1908.502},{"x":450.17,"z":1928.802},{"x":487.27,"z":1982.702},{"x":488.67,"z":1983.402},{"x":490.07,"z":1982.002},{"x":489.77,"z":1980.56}],"ent":{"x":487.2801061587552,"z":1976.573313436768,"h":0.5583202603548769,"face":-1,"label":"B口","edge":13328}},{"station":18,"id":"metro:24","name":"奥体中心","label":"D口","idx":3,"m":114.4,"points":[{"x":2341.83,"z":4691.23},{"x":2322.398,"z":4697.57},{"x":2277.527,"z":4712.21},{"x":2271.16,"z":4692.719},{"x":2290.36,"z":4681.203},{"x":2289.66,"z":4679.103},{"x":2288.028,"z":4678.803}],"ent":{"x":2283.56,"z":4680.26,"h":1.886095707997243,"face":-1,"edge":12825,"label":"D口"}}];
export const ACCESS_WIDTH=1.50, ACCESS_Y=.12, METRO_ACCESS_Y=.15;
// Local left/right uses the entrance heading and its original sidewalk-facing side.
// Finite rectangles: existing entrance apron, short side connection, and door threshold.
export function metroApronRects(ent){
 const side=ent.face||1;
 return [{f0:4.95,f1:7.60,b0:-2.70,b1:2.70},{f0:5.35,f1:6.85,b0:Math.min(-.75*side,4.20*side),b1:Math.max(-.75*side,4.20*side)},{f0:4.60,f1:6.85,b0:-.75,b1:.75}];
}
export function metroApronPoint(e,f,b){return {x:e.x+Math.sin(e.h)*f+Math.cos(e.h)*b,z:e.z+Math.cos(e.h)*f-Math.sin(e.h)*b}};
export function installTramPedAccess(city){
 if(city.seed!==20261029||!city.tram)return;
 const paths=[];
 for(const s of SPEC){
  const edge=city.edges[s.edge],st=city.tram.stops[s.station],cw=city.crosswalks.find(c=>c.node===s.node&&c.edge===s.edge);
  if(!st||st.id!==s.station+1||Math.abs(Math.abs(st.s-s.fromS)-20.44)>.06||!edge?.tram||edge.tramMixed||edge.gradeSep||!cw||Math.hypot(cw.x-s.cw[0],cw.z-s.cw[1])>.06||cw.width!==s.crossHalf*2||Math.abs((cw.median||0)-9.6)>.05)continue;
  const a={x:s.a[0],z:s.a[1]},b={x:s.b[0],z:s.b[1]},dx=b.x-a.x,dz=b.z-a.z,len2=dx*dx+dz*dz,L=Math.sqrt(len2);
  const w=ACCESS_WIDTH/2;
  // Crossing belongs to the original real intersection. Original node/edge key
  // remains the one used by signals and pedestrian occupancy.
  const link={...s,a,b,dx,dz,L,len2,cw,wx:dx/L,wz:dz/L,minX:Math.min(a.x,b.x)-w,maxX:Math.max(a.x,b.x)+w,minZ:Math.min(a.z,b.z)-w,maxZ:Math.max(a.z,b.z)+w};
  link.connections=BUS_WALKS.filter(w=>{if(w.station!==s.station)return false;const st=city.stops[Number(w.id.slice(4))],end=w.points.at(-1);return st?.name===w.name&&st.lines?.length&&Math.hypot(st.x-Math.cos(st.h)*.65-end.x,st.z+Math.sin(st.h)*.65-end.z)<.08;}).map(w=>({...w,lines:city.stops[Number(w.id.slice(4))].lines.map(id=>city.lines[id]?.name).filter(Boolean)}));
  // These are actual existing entrances; only the small apron-to-sidewalk gap is paved.
  // Keep the physical metro entry trigger and all road geometry unchanged.
  link.metroConnections=METRO_WALKS.filter(w=>{
   if(w.station!==s.station)return false;
   const st=city.metro?.stations?.[Number(w.id.slice(6))],ent=st?.entrances?.[w.idx],a=w.ent;
   return st?.name===w.name&&ent?.label===w.label&&!ent.closed&&ent.edge===a.edge&&ent.face===a.face&&Math.hypot(ent.x-a.x,ent.z-a.z)<.06&&Math.abs(ent.h-a.h)<.001;
  }).map(w=>({...w,lines:city.metro.stations[Number(w.id.slice(6))].lines}));
  paths.push(link);cw.tramPedAccess=true;
 }
 city.tramPedAccess=paths;
}
export function tramPedSurface(city,x,z,y=0){
 if(Math.abs(y)>.95)return null;
 for(const p of city.tramPedAccess||[]){
  if(x<p.minX||x>p.maxX||z<p.minZ||z>p.maxZ)continue;
  const fx=x-p.a.x,fz=z-p.a.z,t=(fx*p.dx+fz*p.dz)/p.len2;
  // Finite path, not round end caps or widened collision zone on the rails.
  if(t<-.003||t>1.003)continue;
  if(Math.abs(fx*p.wz-fz*p.wx)<=ACCESS_WIDTH*.5)return {kind:'walk',y:ACCESS_Y,pitch:0,e:city.edges[p.edge],tramAccess:p.station};
 }
 for(const p of city.tramPedAccess||[])for(const w of p.metroConnections||[]){
  const a=w.ent,dx=x-a.x,dz=z-a.z;
  if(Math.abs(dx)>10||Math.abs(dz)>10)continue;
  const f=dx*Math.sin(a.h)+dz*Math.cos(a.h),b=dx*Math.cos(a.h)-dz*Math.sin(a.h);
  if(metroApronRects(a).some(r=>f>=r.f0&&f<=r.f1&&b>=r.b0&&b<=r.b1))return {kind:'walk',y:METRO_ACCESS_Y,pitch:0,e:city.edges[a.edge],tramMetroApron:p.station};
 }
 return null;
}
// Someone already walking across an actual registered zebra must finish before
// the leading tram reaches it. The median refuge itself does not occupy zebra.
// Do not retroactively stop an already-committed body in the crosswalk; the
// existing trajectory collision scan still protects the person in this case.
// Same registered paths and exact previous occupancy truth test. The caller
// refreshes this array each interlocking update and never keeps actor poses.
export function occupiedTramPedCrossings(city,occ,into){
 into.length=0;
 for(const p of city.tramPedAccess||[])
  if(occ?.get(p.node+':'+p.edge))into.push(p);
 return into;
}
export function occupiedTramPedStopGap(paths,t){
 let gap=Infinity;
 for(const p of paths){
  const ahead=(p.crossS-t.s)*t.dir-15-p.crossHalf-1;
  if(ahead>=0&&ahead<gap)gap=ahead;
 }
 return gap;
}
export function tramPedStopGap(city,occ,t){
 let gap=Infinity;
 for(const p of city.tramPedAccess||[]){
  if(!occ?.get(p.node+':'+p.edge))continue;
  const ahead=(p.crossS-t.s)*t.dir-15-p.crossHalf-1;
  if(ahead>=0&&ahead<gap)gap=ahead;
 }
 return gap;
}
