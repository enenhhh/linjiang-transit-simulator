// Two physically swept, short median walks to existing zebras.
// No new road node, signal, bus route, passenger ledger or direct transfer edge.
const SPEC=[{"station":7,"edge":13262,"node":1014,"fromS":4384.63,"crossS":4409.39,"a":[-279.599579,1885.430154],"b":[-255.106857,1881.804454],"cw":[-255.103245,1881.806029],"crossHalf":2.5},{"station":8,"edge":12127,"node":1019,"fromS":5228.66,"crossS":5204.0,"a":[549.158687,1834.930364],"b":[524.536441,1833.573044],"cw":[524.585673,1833.577908],"crossHalf":2.5}];
const BUS_WALKS=[{"station":7,"id":"bus:610","name":"海棠路碧云东巷口","m":80.4,"points":[{"x":-299.819,"z":1888.423},{"x":-279.6,"z":1885.43},{"x":-255.107,"z":1881.804},{"x":-252.577,"z":1898.87},{"x":-261.099,"z":1914.644}]},{"station":7,"id":"bus:201","name":"锦绣府","m":280.8,"points":[{"x":-299.819,"z":1888.423},{"x":-279.6,"z":1885.43},{"x":-255.107,"z":1881.804},{"x":-257.629,"z":1864.742},{"x":-473.973,"z":1894.596}]},{"station":7,"id":"bus:200","name":"锦绣府","m":280.9,"points":[{"x":-299.819,"z":1888.423},{"x":-279.6,"z":1885.43},{"x":-255.107,"z":1881.804},{"x":-252.577,"z":1898.87},{"x":-468.291,"z":1932.977}]},{"station":8,"id":"bus:542","name":"海棠华庭","m":204.3,"points":[{"x":569.567,"z":1836.055},{"x":549.159,"z":1834.93},{"x":524.536,"z":1833.573},{"x":525.535,"z":1816.354},{"x":667.382,"z":1822.018}]},{"station":8,"id":"bus:543","name":"海棠华庭","m":204.4,"points":[{"x":569.567,"z":1836.055},{"x":549.159,"z":1834.93},{"x":524.536,"z":1833.573},{"x":523.636,"z":1850.802},{"x":665.247,"z":1860.759}]}];
export const ACCESS_WIDTH=1.50, ACCESS_Y=.12;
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
 return null;
}
// Someone already walking across an actual registered zebra must finish before
// the leading tram reaches it. The median refuge itself does not occupy zebra.
// Do not retroactively stop an already-committed body in the crosswalk; the
// existing trajectory collision scan still protects the person in this case.
export function tramPedStopGap(city,occ,t){
 let gap=Infinity;
 for(const p of city.tramPedAccess||[]){
  if(!occ?.get(p.node+':'+p.edge))continue;
  const ahead=(p.crossS-t.s)*t.dir-15-p.crossHalf-1;
  if(ahead>=0&&ahead<gap)gap=ahead;
 }
 return gap;
}
