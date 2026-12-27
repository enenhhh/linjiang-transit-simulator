import {stops,T1} from './ops.js';
export function tramSetup(ui){
 const el=document.createElement('div');el.className='t1-setup';
 el.innerHTML='<section role="dialog" aria-label="有轨电车设置"><header><strong>T1</strong><div><h2>江南文体线</h2><small>临江有轨　/　双向 19 站　·　10.94 km</small></div><button class="back">返回</button></header>'+
 '<div class="t1-choices"><button data-role="manual">手动驾驶</button><button data-role="auto">AI 自动驾驶</button></div>'+
 '<div class="fields"><label>行驶方向<select class="direction"><option value="1">往 奥体中心</option><option value="-1">往 欢乐谷北</option></select></label><label>始发站台<select class="board"></select></label><label>出发时刻<select class="hour">'+[6,8,10,12,15,17,18,20,22].map(i=>'<option value="'+i+'">'+String(i).padStart(2,'0')+':00</option>').join('')+'</select></label></div>'+
 '<div class="strip"></div><div class="tip"></div><footer><div>限速　<b>50</b> 路段　<b>40</b> 路口　<b>20</b> 弯道 <small>km/h</small></div><button class="launch">开始驾驶　→</button></footer></section>';
 const $=s=>el.querySelector(s),dir=$('.direction'),st=$('.board'),hour=$('.hour');
 let role='manual';hour.value=8;
 function render(){
  for(const b of el.querySelectorAll('[data-role]'))b.classList.toggle('active',role===b.dataset.role);
  const i=+st.value;
  $('.strip').innerHTML=stops.map((s,j)=>'<button data-index="'+j+'" '+(j===(+dir.value>0?18:0)?'disabled':'')+' class="'+(i===j?'active':'')+'"><i></i>'+s.name+'</button>').join('');
  $('.strip').style.flexDirection=+dir.value>0?'row':'row-reverse';
  $('.tip').textContent=role==='auto'?'自动牵引、限速、停站和折返。随时可接管或切换至车厢。':'上推牵引，下拉制动，回 0 惰行。超速 5 km/h 持续 0.8 秒制停，超速 10 km/h 立即制停。'
 }
 function rebuild(){
  const a=stops.map((s,i)=>({s,i}));if(+dir.value<0)a.reverse();
  st.innerHTML=a.slice(0,-1).map(({s,i})=>'<option value="'+i+'">'+String(i+1).padStart(2,'0')+'　'+s.name+'</option>').join('');render()
 }
 dir.onchange=rebuild;st.onchange=render;
 $('.strip').onclick=e=>{const n=e.target.closest('button');if(n&&!n.disabled){st.value=n.dataset.index;render()}};
 for(const b of el.querySelectorAll('[data-role]'))b.onclick=()=>{role=b.dataset.role;render()};
 const close=()=>{el.remove();window.removeEventListener('keydown',esc,true)};
 function esc(e){if(e.code==='Escape'){e.stopPropagation();close()}}
 window.addEventListener('keydown',esc,true);
 $('.back').onclick=close;
 $('.launch').onclick=()=>{close();ui.cb.onRide({mode:'tram',role,index:+st.value,dir:+dir.value,hour:+hour.value})};
 rebuild();ui.root.append(el)
}
