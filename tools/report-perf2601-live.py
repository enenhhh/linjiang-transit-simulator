"""Build an offline companion receipt from *one final campaign*.
No placeholder stats. Never compare separate ordinary trajectories as equal loads.
python3 tools/report-perf2601-live.py CAMPAIGN_DIR OUT.html
"""
from pathlib import Path
from html import escape
import sys,json,hashlib,base64,statistics,math
p=Path(sys.argv[1]).resolve();out=Path(sys.argv[2]).resolve()
r=lambda f:json.loads(f.read_text());campaign=r(p/'campaign.json');sha=campaign['candidateSHA256']
def tx(a):return escape(str(a)) if a is not None else '—'
def table(names,rows):return '<div class="scroll"><table><thead><tr>'+''.join('<th>'+tx(h)+'</th>' for h in names)+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+tx(v)+'</td>' for v in row)+'</tr>' for row in rows)+'</tbody></table></div>'
def num(v):return f'{v:.2f}' if isinstance(v,(float,int)) and math.isfinite(v) else '—'
def snap(f,caption):
 if not f.is_file() or f.stat().st_size>2_000_000:return ''
 return '<figure><img loading="lazy" alt="'+tx(caption)+'" src="data:image/png;base64,'+base64.b64encode(f.read_bytes()).decode()+'"><figcaption>'+tx(caption)+'</figcaption></figure>'
doc=['''<!doctype html><html lang=zh><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><title>2601 实际玩法与运行账本</title><style>
html{background:#edf2ef;color:#172d30;font:16px/1.6 system-ui,sans-serif}body{max-width:900px;margin:auto;padding:20px 14px}header{border-top:6px solid #136e65}h1{font-size:clamp(26px,5.9vw,46px);line-height:1.11}h2{line-height:1.25}section,header,footer{background:#fff;margin-bottom:12px;padding:15px;border-radius:4px}.scroll{overflow-x:auto}table{border-collapse:collapse;text-align:left;width:100%;font-variant-numeric:tabular-nums;font-size:14px}th,td{padding:8px 6px;border-bottom:1px solid #ced9d7;white-space:nowrap}th{color:#116456}small,figcaption{color:#465861}p{max-width:70ch}.warn{border-left:3px solid #cf9a39;padding-left:9px}figure{margin:12px 0}img{width:100%;border-radius:3px}code{overflow-wrap:anywhere}</style><header><small>临江公共交通模拟器 · 离线工程回执</small><h1>开着游戏，<br>一帧花在哪儿？</h1><p>从 file:// 普通入口，通过菜单、踏板和实际驾驶联锁进入游戏。在原生无图形硬件的云机上测，窗口模拟手机；这些帧率不代表华为 Mate 60。</p></header>''']
chosen=p/'final-lighting/actual-build.json'
normal=p/'final-normal'
if chosen.is_file() and '--first-candidate' not in sys.argv[3:]:
    sha=r(chosen)['sha256'];normal=p/'final-lighting/selected-normal'
scenes={'bus-moving':'公交挂挡起步','roam-walk':'地面步行','metro':'地铁司机室站停','tram-auto':'T1 有轨自动','ride102':'102 路乘坐模式入口'};rows=[];first=None
for key,label in scenes.items():
 f=normal/key/(key+'-low.json')
 if not f.is_file():rows.append([label,'未实测完成']+['—']*6);continue
 a=r(f);assert a['sha256']==sha and a['mode']==key and not a['errors'] and not a['network'] and not a['pre']['debug']
 d=a['deviceReceipt'];assert d['version']=='2026122601'
 fr=d['frame'];assert fr['seconds']>=30
 rows.append([label,fr['intervals'],fr['observedRafHz'],fr['p50Ms'],fr['p95Ms'],str(fr['over100ms'])+'/'+str(fr['longestRunOver100']),num(d['simSeconds']),num(d['end']['pending'])])
 if key=='bus-moving':first=(f.parent/a['screenshot'],a)
doc+=['<section><h2>五种正常玩法</h2><p>每项独立开局。右侧是30秒本地采样里真正推进的模拟秒数与结束时待追赶的时钟债务。不同玩法与不同自然驾驶轨迹不能拿来算提速百分比。</p>',table(['场景','区间数','实收 rAF Hz','中位 ms','P95 ms','>100ms/最长连续','模拟推进 s','结束待补 s'],rows)]
if first:doc+=[snap(first[0],'本版普通入口：实际驾驶，采样结束后截屏。')]
doc+=['</section>']
control=p/'normal-control-moving/bus-moving-low.json'
if control.is_file() and first:
 a=r(control);b=first[1];assert a['sha256']==campaign['controlSHA256'] and a['probeMode']==b['probeMode'];doc+=['<section><h2>同车型普通起步：操作路径复核</h2><p class=warn>两次均按真实时间驶行，机器调度与模拟实际进度可能不同。这里列原始观测，不把它当作逐像素配对性能结论。</p>',table(['诊断版本','实际画布','实际 AA','模拟推进 s','rAF Hz','P95 ms'],[[v['deviceReceipt']['version'],v['deviceReceipt']['start']['size'],v['deviceReceipt']['start']['aa'],v['deviceReceipt']['simSeconds'],v['deviceReceipt']['frame']['observedRafHz'],v['deviceReceipt']['frame']['p95Ms']] for v in [a,b]]),'</section>']
f=p/'flow48-final/comparison.json'
if f.is_file():
 c=r(f);doc+=['<section><h2>48小时远处全城客流</h2><p>同一城市、发班、种子、日期。逐小时比较所有站、线路、方向、在途运力及上下客台账。两次全程各跑一次，不代表玩家在3D中运行了48小时，也不是单个乘客轨迹逐点比对。</p>',table(['版本','模拟小时','全程 wall s','堆第1小时 MiB','末小时 MiB','最高小时堆 MiB','最高小时候车'],[[v['version'],v['simHours'],v['wallSeconds'],v['firstHeapMiB'],v['lastHeapMiB'],v['peakHeapMiB'],v['peakWaiting']] for v in [c['before'],c['after']]]),'<p>小时与日运营台账一致：<strong>'+('是' if c['equal'] else '否，查看差异')+'</strong>。每小时主动GC的数值并非堆分配瞬时极值。</p></section>']
rr=p/'regress-final/report.json'
if rr.is_file():
 b=r(rr);doc+=['<section><h2>核心功能回归</h2><p>本次已实际执行 '+str(len(b['results']))+' 项；通过 '+str(sum(x['code']==0 for x in b['results']))+' 项。失败或超时原样列出；“原版已失败”需要相同用例另行跑原版确认。</p>']
 fail=[x for x in b['results'] if x['code']!=0]
 if fail:doc.append(table(['用例','退出码/信号','秒'],[[x['f'],x['code'] if x['code'] is not None else x['signal'],x['wallSeconds']] for x in fail]))
 doc.append('</section>')
doc+=['<footer><small>本轮实测网页 SHA-256（与最终交付指纹分开列示）：<code>'+sha+'</code>。逐像素成对比较、冷热切换和手持机复测说明见同一交付包；不要从软件渲染器推算手机速度。</small></footer></html>']
out.parent.mkdir(parents=True,exist_ok=True);out.write_text(''.join(doc));print('Actual recorded ordinary gameplay modes:',sum(r[1]!='未实测完成' for r in rows),'of',len(rows))
