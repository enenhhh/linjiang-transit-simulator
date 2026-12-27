// A single leg cannot define a phase axis at an irregular four-arm junction.
// Keep regular/opposed and pedestrian-only junctions untouched. At a 3+1 split,
// minimise the weaker opposition angle and require BOTH pairs to face each other.
const cache=new WeakMap();
export function skewOpposite(n,edges) {
  if(!n?.signal || n.grade || n.edges?.length!==4 || n.roundaboutId) return -1;
  if(cache.has(n)) return cache.get(n);
  const legs=n.edges.map(id=>edges[id]);
  if(legs.some(e=>!e?.dir || e.ramp || e.gradeSep || e.roundaboutRole)) return -1;
  const dirs=legs.map(e=>{const sign=e.a===n.id?1:-1;return [e.dir.x*sign,e.dir.z*sign]});
  const dot=(i,j)=>dirs[i][0]*dirs[j][0]+dirs[i][1]*dirs[j][1];
  const peers=dirs.reduce((s,_,i)=>s+(Math.abs(dot(0,i))>.7),0);
  let best=-1,worst=0,sum=0;
  if(peers===1||peers===3) for(const [i,j,k] of [[1,2,3],[2,1,3],[3,1,2]]) {
    const u=dot(0,i),v=dot(j,k),w=Math.max(u,v);
    if(w<-.25 && (best<0||w<worst||w===worst&&u+v<sum)) { best=i;worst=w;sum=u+v; }
  }
  cache.set(n,best);return best;
}
