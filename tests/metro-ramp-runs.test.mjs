// node tests/metro-ramp-runs.test.mjs [--baseline]
// 沿每一部站内楼梯双向、扶梯顺向连续行走，验证中途未换错楼面。
// 首次前后多走 85cm，遇闸机等实物时重测至上平台 40cm（超过梯面外延 35cm）。
import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {getMetroLayout} from '../src/metro/layout.js';
import {stationWalk} from '../src/metro/walk.js';
const city=buildCity(), LA=getMetroLayout(city), baseline=process.argv.includes('--baseline');
const failures=[], short=[], counts={};
function walk(sw,c,dir,margin) {
  const u0=dir===1?-margin:c.Lr+.85, [x,z]=c.F.P(u0,0), y=dir===1?c.yTop:c.yTop-c.H;
  const init=sw.stand(x,z,y);
  if(!init)return '起点受阻';
  let pos={x,z,y,cell:init.cell};
  const n=Math.ceil((c.Lr+.85+margin)/.08);
  for(let i=1;i<=n;i++){
    const u=u0+dir*i*(c.Lr+.85+margin)/n;
    const q=c.F.P(u,0);
    pos=sw.move(pos.x,pos.z,pos.y,...q,pos.cell);
    if(pos.blocked||Math.hypot(q[0]-pos.x,q[1]-pos.z)>.001)return '遇阻 '+u.toFixed(2);
    if(u>2&&u<c.Lr-2&&pos.cell!==c)return '中途换层 '+u.toFixed(2)+' → '+[pos.cell?.lineId,pos.cell?.area,pos.cell?.kind].join('/');
  }
  if(Math.abs(pos.y-(dir===1?c.yTop-c.H:c.yTop))>.01||pos.cell.kind!=='floor')return '终点不在目标楼面';
}
for (const st of LA.stations) {
  const sw=stationWalk(LA,st.id,city);
  for(const c of sw.ramps.filter(c=>c.purpose==='platform'||c.purpose==='transfer')) {
    for(const dir of c.esc?[c.esc.dirU]:[1,-1]) {
      const key=[c.purpose,c.kind,dir].join('/'), tag=[st.name,c.lineId,key].join('/');
      const err=walk(sw,c,dir,.85);
      if(err){
        const err2=walk(sw,c,dir,.4);
        if(err2) {failures.push([tag,err,err2]);continue;}
        short.push([tag,err]);
      }
      counts[key]=(counts[key]||0)+1;
    }
  }
}
const n=Object.values(counts).reduce((a,b)=>a+b,0);
console.log({passed:n,failed:failures.length,short,counts,failures:failures.slice(0,30)});
if (!baseline) {
  assert.deepEqual(failures,[]);
  assert(n>=1374);
}
