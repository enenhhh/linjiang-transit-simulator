// Operations observatory. Draw only when the reader opens the tab. All amounts,
// including an empty day, are read from the one CityFlow used by gameplay.
import { getCityFlow } from './flow_system.js';
import {loopDirection} from './bus_directions.js';

const number = new Intl.NumberFormat('zh-CN');
const fmt = n => number.format(Math.max(0, Math.round(Number(n) || 0)));
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const pct = x => !Number.isFinite(x)?'—':x>0&&x<.001?'<0.1%':(100*x).toFixed(1)+'%';
const hr = i => String(i).padStart(2,'0')+':00';
const minTime = n => Math.floor(n/60)+'分'+Math.floor(n%60)+'秒';
const modeName = m => m==='metro'?'地铁':m==='bus'?'公交':m==='tram'?'有轨电车':'';
const segmentRanges = {'全天':[0,24], '早高峰':[5,11], '晚高峰':[15,21], '夜间':[18,24]};
const opsRanks = ['线路','站点','车辆'];
const measure = [
  ['waiting','全市候车','人','站台即时'],
  ['onboardBus','公交在乘','人','车上即时'],
  ['onboardMetro','地铁在乘','人','列车即时'],
  ['onboardTram','有轨电车在乘','人','T1 车上即时'],
  ['boardings','今日累计客运量','人次','换乘后再次上车另计'],
  ['meanWait','平均候车','', '已上车乘客的实际等待'],
  ['denied','满载未能上车','人','本日受阻人数，重复受阻不另计'],
  ['loadFactor','全市车辆满载率','','在乘人数 ÷ 统计车辆总容量'],
  ['transferStarts','今日开始换乘','人次','已下车，进入下一段换乘'],
];
const opt = (value,label)=>'<option value="'+esc(value)+'">'+esc(label)+'</option>';
const hourIndex = now => (Math.floor(now / 3600) % 24 + 24)%24;
function buttons(vals, selected, field) {
  return vals.map(v=>'<button type="button" data-'+field+'="'+esc(v)+'" aria-pressed="'+(v===selected)+'">'+esc(v)+'</button>').join('');
}
function svgLine(pts, style) {
  return pts.length ? '<path fill="none" '+style+' d="'+pts.map(([x,y],i)=>(i?'L':'M')+x.toFixed(1)+' '+y.toFixed(1)).join('')+'"/>' : '';
}
function drawCurve(snapshot, range) {
  const hours = Array(24).fill(0);
  for(const h of snapshot.hours||[]) if (Number.isInteger(+h.hour) && +h.hour>=0 && +h.hour<24) hours[h.hour] += +h.boardings||0;
  const [first,end]=segmentRanges[range], last=end-1, measured=snapshot.now!=null;
  // Time before the simulation's first observation and after the snapshot are
  // not observations of zero traffic. Clip the trace rather than extrapolate.
  const start=snapshot.sampledSince ?? snapshot.sampleStart ?? null;
  const firstRecorded=hours.findIndex(n=>n>0);
  const lower=start==null?(firstRecorded>=0?firstRecorded:measured?hourIndex(snapshot.now):0):(Math.floor(start/86400)===Math.floor(snapshot.now/86400)?hourIndex(start):0);
  const upper=measured?hourIndex(snapshot.now):-1;
  const ids=hours.map((_,i)=>i).filter(i=>i>=first&&i<=last&&i>=lower&&i<=upper);
  const top=Math.max(2,...ids.map(i=>hours[i])),nice=10**Math.floor(Math.log10(top)), max=Math.ceil(top/nice)*nice;
  const x=i=>47+(i-first)/(last-first)*515, y=v=>103-78*v/max;
  const pts=ids.map(i=>[x(i),y(hours[i])]);
  const grids=[0,.5,1].map(f=>'<line x1="47" x2="562" y1="'+y(max*f)+'" y2="'+y(max*f)+'"/><text x="39" y="'+(y(max*f)+3)+'" text-anchor="end">'+fmt(max*f)+'</text>').join('');
  const ticks=[first,Math.round(first+(last-first)/3),Math.round(first+2*(last-first)/3),last].map(i=>'<text x="'+x(i)+'" y="122" text-anchor="middle">'+hr(i)+'</text>').join('');
  const shade=pts.length>1?'<path fill="url(#of-cfill)" d="M'+pts[0][0]+' 103 L'+pts.map(p=>p.join(' ')).join(' L')+' L'+pts.at(-1)[0]+' 103 Z"/>':'';
  const dots=pts.map(([u,v],j)=>'<circle cx="'+u+'" cy="'+v+'" r="3" fill="#79e8d6"><title>'+hr(ids[j])+' · '+fmt(hours[ids[j]])+' 人次</title></circle>').join('');
  return '<svg viewBox="0 0 592 130" role="img" aria-label="选定时段客流曲线，单位人次"><defs><linearGradient id="of-cfill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#4ae8cd" stop-opacity=".28"/><stop offset="1" stop-color="#4ae8cd" stop-opacity=".02"/></linearGradient></defs><g class="of-grid">'+grids+ticks+'</g>'+shade+svgLine(pts,'stroke="#7aeed9" stroke-linejoin="round" stroke-width="2.8"')+dots+'</svg>';
}
function makeBase(city) {
  const b=city.bounds || {};
  if (![b.minX,b.maxX,b.minZ,b.maxZ].every(Number.isFinite)) return null;
  const k=Math.min(588/Math.max(1,b.maxX-b.minX),310/Math.max(1,b.maxZ-b.minZ));
  const px=x=>309+(x-(b.minX+b.maxX)/2)*k,pz=z=>169+(z-(b.minZ+b.maxZ)/2)*k;
  let rivers='', roads=['',''];
  for(const r of city.water?.rivers||[]) rivers+=svgLine((r.pts||[]).map(p=>[px(p.x),pz(p.z)]),'stroke="#214c60" stroke-width="'+Math.max(2,2*r.half*k).toFixed(1)+'" stroke-linecap="round" stroke-linejoin="round"');
  for (const e of city.edges||[]) {
    if (e.closed || e.cls==='branch') continue;
    const a=city.nodes?.[e.a],b=city.nodes?.[e.b]; if(!a||!b) continue;
    roads[+(e.cls==='highway'||e.cls==='expressway')]+='M'+px(a.x).toFixed(1)+' '+pz(a.z).toFixed(1)+'L'+px(b.x).toFixed(1)+' '+pz(b.z).toFixed(1);
  }
  return {px,pz, markup:'<rect width="618" height="338" rx="8" fill="#0b1d28"/>'+rivers+'<path d="'+roads[0]+'" stroke="#294151" fill="none" stroke-width=".7"/><path d="'+roads[1]+'" stroke="#416176" fill="none" stroke-width="1.1"/>'};
}
const bins = [[1,'#65d7cc'],[10,'#b6eb9b'],[30,'#ffd06f'],[100,'#ff805f']];
function drawMap(base, snapshot, by) {
  if (!base) return {image:'<p>本地图没有可用坐标。</p>',summary:''};
  // Same x,z projection/orientation as CityMapView. Each cell is a geographical
  // tile in this projection, not a random patch or a repeated vehicle count.
  const field=by==='上车人次'?'boardings':'waiting', cells=new Map();
  for (const s of snapshot.stops || []) {
    const n=Number(s[field]);
    if(!(n>0 && Number.isFinite(s.x)&&Number.isFinite(s.z))) continue;
    const u=base.px(s.x),v=base.pz(s.z),cx=Math.floor(u/13),cy=Math.floor(v/13),id=cx+':'+cy;
    const cell=cells.get(id)||{cnt:0,x:0,y:0,top:0,name:''}; cell.cnt+=n;cell.x+=u*n;cell.y+=v*n;
    if(n>cell.top){cell.top=n;cell.name=s.name||s.id;}cells.set(id,cell);
  }
  const sorted=[...cells.values()].sort((a,b)=>a.cnt-b.cnt);
  const marks=sorted.map(c=>{
    let bin=bins[0][1]; for(const [min,col] of bins) if(c.cnt>=min) bin=col;
    return '<circle data-station="'+esc(c.name)+'" data-count="'+c.cnt+'" cx="'+(c.x/c.cnt).toFixed(1)+'" cy="'+(c.y/c.cnt).toFixed(1)+'" r="'+Math.min(10,2+Math.log2(1+c.cnt)).toFixed(1)+'" fill="'+bin+'" fill-opacity=".78" stroke="#0a2835" stroke-width="1"><title>'+esc(c.name)+' 一带 · '+fmt(c.cnt)+'</title></circle>';
  }).join('');
  const top=sorted.at(-1);
  return {image:'<svg viewBox="0 0 618 338" role="img" aria-label="真实城市路网和站点客流热力图，北向上">'+base.markup+marks+'<g transform="translate(588 24)" fill="#dbe9f3"><path d="M0 -8l-4 12 4-2 4 2z"/><text x="0" y="19" text-anchor="middle" font-size="11">N</text></g></svg>',summary:top?'最高：'+esc(top.name)+'一带 · '+fmt(top.cnt)+(field==='waiting'?' 人':' 人次'):'所选指标暂无热区'};
}

export function mountFlowTab(board,city) {
  const q=s=>board.querySelector(s), toggle=q('.ops-flow-toggle'), panel=q('.ops-flow'), title=q('#ops-heading');
  const mode=q('.ops-mode'), rosterMode=mode.textContent;
  let base, snap=null, range='全天', heat='当前候车', ranking='线路', search='', limit=8, dirLine='', dirHour='', active=false;
  const show = sel => panel.querySelector(sel);
  function getSnap() {
    return getCityFlow(city).snapshot();
  }
  panel.innerHTML='<div class="of-top"><div><span class="of-kicker">LINJIANG / PASSENGER OBSERVATORY</span><h3>全城客流</h3></div><span class="of-stamp"></span></div><p class="of-note"></p><div class="of-metrics"></div>'+
    '<div class="of-pair"><section class="of-section"><header><div><span class="of-eyebrow">01 / TREND</span><h4>分时客运量</h4></div><span>人次 / 小时</span></header><div class="of-segments of-ranges"></div><div class="of-chart"></div><p class="of-caption">当日分时上车人次</p></section>'+
    '<section class="of-section"><header><div><span class="of-eyebrow">02 / DENSITY</span><h4>城市客流热力图</h4></div></header><div class="of-map-actions"><div class="of-segments of-heat"></div><div class="of-legend">'+bins.map(([n,c])=>'<i style="--cf:'+c+'">'+n+'+</i>').join('')+'</div></div><div class="of-map"></div><p class="of-caption of-map-info"></p></section></div>'+
    '<div class="of-pair"><section class="of-section"><header><div><span class="of-eyebrow">03 / RANKING</span><h4>客流排行</h4></div></header><div class="of-rank-tools"><div class="of-segments of-types"></div><input type="search" class="of-find" aria-label="搜索客流排行榜" placeholder="搜索线路 / 站点 / 车号"></div><div class="of-rank"></div><button type="button" class="of-more" hidden>再看 12 条</button></section>'+
    '<section class="of-section"><header><div><span class="of-eyebrow">04 / SERVICE DETAIL</span><h4>线路分向明细</h4></div><span>上车人次</span></header><div class="of-selects"><select class="of-dline" aria-label="分向线路"></select><select class="of-dhour" aria-label="统计时段">'+opt('','全天合计')+Array.from({length:24},(_,h)=>opt(h,hr(h)+'–'+hr(h+1))).join('')+'</select></div><div class="of-directions"></div><p class="of-caption">各方向上车人次</p><h5>全市今日换乘动向</h5><div class="of-transfers"></div><p class="of-caption">各交通方式间的换乘人次</p></section></div>';
  function metrics() {
    show('.of-metrics').innerHTML=measure.map(([key,label,unit,tip])=>{
      let val=fmt(key==='transferStarts'?Object.values(snap.transfers||{}).reduce((a,b)=>a+b,0):snap[key]); if(key==='meanWait')val=snap.boardings?minTime(snap[key]||0):'—';
      if(key==='loadFactor')val=(snap.vehicles||[]).some(v=>v.capacity>0)?pct(snap[key]):'—';
      return '<div class="of-metric" data-measure="'+key+'"><span>'+label+'</span><strong>'+esc(val)+(unit?'<small>'+unit+'</small>':'')+'</strong><em>'+tip+(key==='denied'?' · 共 '+fmt(snap.deniedEvents)+' 人次':'')+'</em></div>';
    }).join('');
  }
  function curve(){show('.of-ranges').innerHTML=buttons(Object.keys(segmentRanges),range,'range');show('.of-chart').innerHTML=drawCurve(snap,range);}
  function map(){
    base??=makeBase(city);
    show('.of-heat').innerHTML=buttons(['当前候车','上车人次'],heat,'heat');
    const m=drawMap(base,snap,heat);show('.of-map').innerHTML=m.image;show('.of-map-info').innerHTML=m.summary+'。邻近站台按地理位置聚合，颜色与圆点大小随人数变化。';
  }
  function rankings(){
    show('.of-types').innerHTML=buttons(opsRanks,ranking,'rank');
    const list=ranking==='线路'?snap.lines:ranking==='站点'?snap.stops:snap.vehicles, isV=ranking==='车辆', isS=ranking==='站点';
    const value=o=>isV?((o.capacity>0)?o.onboard/o.capacity:0):o.boardings||0;
    const key=search.trim().toLocaleLowerCase();const sorted=(list||[]).filter(o=>String((o.name||'')+' '+o.id+' '+(o.line||'')).toLocaleLowerCase().includes(key)&&(isV?o.capacity>0:value(o)>0)).sort((a,b)=>value(b)-value(a)||String(a.id).localeCompare(String(b.id),'zh-CN'));
    show('.of-rank').innerHTML='<p class="of-subtitle">'+(isV?'按实时满载率排序 · 在乘 / 可载':isS?'按今日上车人次排序 · 同名不同站台分开统计':'按今日上车人次排序')+'</p>'+(sorted.length?'<ol>'+sorted.slice(0,limit).map((o,i)=>{
      const trip = isV && /^(bus|metro|tram):.+@(-?\d+(?:\.\d+)?)$/.exec(o.id);
      const name=isV?(trip?'时刻表班次 '+hr(hourIndex(+trip[2])).slice(0,3)+String(Math.floor(+trip[2]/60)%60).padStart(2,'0'):String(o.id).replace(/^(?:train|bus):/,'车组 ')):o.name||String(o.id);
      const vehicleLine=isV?((snap.lines||[]).find(v=>String(v.id)===String(o.line))?.name||String(o.line)):'';
      return '<li><span class="of-pos">'+String(i+1).padStart(2,'0')+'</span><span class="of-ident">'+esc(name)+(isV?'<small>'+esc((modeName(o.mode)+' '+vehicleLine).trim())+' · '+fmt(o.onboard)+' / '+fmt(o.capacity)+(Number.isFinite(o.seats)?' · 座 '+fmt(Math.min(o.onboard,o.seats))+' / '+fmt(o.seats)+'，站 '+fmt(Math.max(0,o.onboard-o.seats)):'')+'</small>':isS?'<small>'+esc(String(o.id).replace(/^bus:/,'公交站台 ').replace(/^metro:/,'地铁站 ').replace(/^tram:/,'有轨电车站 '))+' · 候车 '+fmt(o.waiting)+' 人</small>':'')+'</span><b>'+esc(isV?pct(value(o)):fmt(value(o)))+'</b></li>';
    }).join('')+'</ol>':'<p class="of-empty">没有符合条件的'+ranking+'记录</p>');
    show('.of-more').hidden=sorted.length<=limit;
  }
  function prepDirections(){
    const all=snap.directions||[], names=new Map((snap.lines||[]).map(l=>[String(l.id), l.name || l.id]));
    const ids=[...new Set([...names.keys(),...all.map(r=>String(r.line))])].sort((a,b)=>String(names.get(a)||a).localeCompare(String(names.get(b)||b),'zh-CN',{numeric:true}));
    if(!ids.includes(dirLine))dirLine=String((snap.lines||[])[0]?.id ?? ids[0] ?? '');
    show('.of-dline').innerHTML=ids.length?ids.map(k=>opt(k,names.get(k)||k)).join(''):opt('','暂无线路记录');show('.of-dline').value=dirLine;
    show('.of-dhour').value=dirHour;
  }
  function directions(){
    const entries=new Map();for(const row of snap.directions||[]){
      if(String(row.line)!==dirLine || (dirHour!==''&&+row.hour!==+dirHour))continue;
      const d=row.directionName??row.dir;entries.set(d,(entries.get(d)||0)+(row.boardings||0));
    }
    const label=d=>{
      if(d!==1&&d!==-1)return String(d??'未标注方向');
      const [mode,k]=dirLine.split(':'), rev=d===-1;
      if(mode==='tram')return '往'+(rev?'欢乐谷北':'奥体中心');
      const line=(mode==='metro'?city.metro?.lines:city.lines)?.find(l=>String(l.id)===k);
      const end=mode==='metro'?city.metro?.stations?.[line?.stations?.at(rev?0:-1)?.station]?.name:
        city.stops?.[(rev?line?.stopsBack:line?.stops)?.at(-1)]?.name;
      return (mode==='bus'&&line?.loop?loopDirection(line,rev):rev?'下行':'上行')+(end?' · 往'+end:'');
    };
    show('.of-directions').innerHTML=entries.size?'<ul>'+[...entries].map(([d,n])=>'<li><span>'+esc(label(d))+'</span><b>'+fmt(n)+'</b></li>').join('')+'</ul>':'<p class="of-empty">此线路、时段暂无上车记录</p>';
  }
  function update(){
    snap=getSnap();const running=Number.isFinite(snap.now);
    mode.textContent=running?'实况快照':'未采样';
    show('.of-stamp').textContent=running?'第 '+(1+Math.floor(snap.now/86400))+' 天 · '+hr(hourIndex(snap.now)).slice(0,3)+String(Math.floor(snap.now/60)%60).padStart(2,'0'):'尚未进入运营';
    show('.of-note').textContent=running?'统计截至上次运营时刻 · 换乘另计上车人次。':'进入城市后开始统计客流。';
    if(running && (snap.behind>5 || snap.planner?.backlog>0)){
      const pending=[];if(snap.behind>5)pending.push('统计延迟 '+fmt(snap.behind)+' 秒');if(snap.planner?.backlog>0)pending.push(fmt(snap.planner.backlog)+' 组行程正在规划');
      show('.of-note').append('（'+pending.join('；')+'）');
    }
    metrics();curve();map();rankings();prepDirections();directions();
    const xfers=snap.transfers||{};
    show('.of-transfers').innerHTML=['bus→bus','bus→metro','metro→bus','metro→metro','tram→bus','bus→tram','tram→metro','metro→tram','tram→tram'].map(k=>'<div><span>'+k.split('→').map(modeName).join(' → ')+'</span><b>'+fmt(xfers[k])+'</b></div>').join('');
  }
  panel.addEventListener('click',e=>{
    const cell=e.target.closest('[data-station]');if(cell){show('.of-map-info').textContent=cell.dataset.station+'一带 · '+fmt(cell.dataset.count)+(heat==='上车人次'?' 人次上车':' 人候车')+'。可点其他热区查看。';return;}
    const b=e.target.closest('button');if(!b||!snap)return;
    if(b.dataset.range){range=b.dataset.range;curve();}
    else if(b.dataset.heat){heat=b.dataset.heat;map();}
    else if(b.dataset.rank){ranking=b.dataset.rank;limit=8;search='';show('.of-find').value='';rankings();}
    else if(b.classList.contains('of-more')){limit+=12;rankings();}
  });
  show('.of-find').oninput=e=>{search=e.target.value;limit=8;rankings();};
  show('.of-dline').onchange=e=>{dirLine=e.target.value;directions();};
  show('.of-dhour').onchange=e=>{dirHour=e.target.value;directions();};
  toggle.onclick=()=>{
    active=!active;board.classList.toggle('ops-flow-open',active);board.classList.remove('ops-reading');
    toggle.setAttribute('aria-pressed',String(active));toggle.textContent=active?'车队排班':'客流观测';
    panel.hidden=!active;title.textContent=active?'客流观测':'运营调度';mode.textContent=rosterMode;
    if(active){update();panel.scrollTop=0;}
  };
}
