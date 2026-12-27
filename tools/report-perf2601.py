"""Make an offline, phone-readable receipt from real QA results.
python3 tools/report-perf2601.py PATH_TO_SHARED_EVIDENCE OUTPUT_HTML [FINAL_RUN/REPORT.JSON ...]
The graphs show absolute measurements, not model estimates or phone FPS.
"""
from pathlib import Path
from html import escape
import sys, json, statistics, math, base64, hashlib
root = Path(sys.argv[1]).resolve()
out = Path(sys.argv[2])
def read(p):
    return json.loads(Path(p).read_text())
def fmt(v):
    return '—' if v is None else f'{v:,.1f}'
def buildlabel(h):
    return 'F1（首轮综合候选）' if h=='8bdbe576687c608c9d93e11d1c5a2f9123e07d33f31801f2e483d46455fabf91' else '2401 原版' if h=='7251167ce17fba1af5a6c636af9eabd87bfe860274ac37ed0ee12a43c6816f81' else '候选 '+h[:12]
def q(a,p):
    return sorted(a)[max(0,math.ceil(len(a)*p)-1)] if a else None
def pic(p,cap):
    if not p.is_file():return ''
    return '<figure><img loading="lazy" alt="'+escape(cap)+'" src="data:image/png;base64,'+base64.b64encode(p.read_bytes()).decode()+'"><figcaption>'+escape(cap)+'</figcaption></figure>'
doc=['''<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>临江公共交通模拟器 · 画质不变性能验收</title><style>
*{box-sizing:border-box}body{background:#0e1b24;color:#e5f3f7;margin:auto;padding:24px 16px;max-width:870px;font:16px/1.6 system-ui,sans-serif}header,section,footer{padding:16px 4px;border-bottom:1px solid #375461} h1{font-size:clamp(26px,5.5vw,44px);line-height:1.16;letter-spacing:.02em} h2{color:#78e7da;margin:4px 0}h3{margin:15px 0 3px}small,figcaption{color:#b8cad4} .warn{border-left:3px solid #e8b36f;padding-left:12px;color:#ffdaa1}figure{margin:12px 0}img{width:100%;height:auto;border:1px solid #547487;border-radius:7px}.stats{display:grid;grid-template-columns:auto 1fr;gap:6px 10px;align-items:center}.bar{height:11px;display:inline-block;min-width:1px;background:#be9e80;border-radius:4px}.new{background:#64d1c2} table{border-collapse:collapse;width:100%;font-size:clamp(12px,2.8vw,15px);margin:9px 0}th,td{border-bottom:1px solid #32505c;text-align:left;padding:5px 4px;font-variant-numeric:tabular-nums}code{overflow-wrap:anywhere}a{color:#80d5fb}.nowrap{white-space:nowrap}
</style><header><small>ENENHHH · 临江公交工程记录</small><h1>最低画质为什么卡？<br>从原始帧耗看 2601</h1><p>只比较同一城市和同一套设置。保留车辆、客流、照明、远景、物理步长和游戏画面。</p><p class="warn">本页来自云端离线 Chromium / SwiftShader，不是 Mate 60 真机。固定步长同步耗时不换算游戏 FPS；普通入口的 rAF 另外报告。手机的持续 5 帧问题仍须实机验证。</p></header>''']
srcs=[Path(s).resolve() for s in sys.argv[3:]];count=0
for path in srcs:
    r=read(path);c=r['config']; assert path.is_relative_to(root)
    isAA=c.get('sameBuildAA',False)
    pairs=r['comparisons']; sources={x['id']:x['sha256'] for x in r['inputs']}; assert sources['before']=='7251167ce17fba1af5a6c636af9eabd87bfe860274ac37ed0ee12a43c6816f81'
    doc.append('<section><h2>'+('同一 2401：冷开低档与高切低' if isAA else escape(buildlabel(sources['after']))+' / '+escape(c['settings']['quality'])+' · '+escape(c['settings']['weather']))+'</h2>')
    doc.append('<small>每侧每轮 '+str(c['frames'])+' 个固定样本，预热 '+str(c['warmup'])+' 帧；各轮反向排序。待测 SHA-256：<code>'+escape(sources['after'])+'</code>。原始文件 '+escape(str(path.relative_to(root)))+'</small>')
    for scene in c['scenes']:
        rr={id:[run for run in r['runs'] if run['id']==id and run['scene']==scene] for id in ('before','after')}
        sec=[p for p in pairs if p['scene']==scene]
        n=c['rounds']
        complete=len(sec)==n and all(len(l)==n and all(len(t['samples'])==c['frames'] for t in l) for l in rr.values())
        comparable=complete and all(not p['issues'] and not p['populationChanges'] and not p['visual'].get('error') and (isAA or not p['visual']['changed']) for p in sec)
        strict=comparable and c.get('settled') and c.get('actorTrace') and all(t.get('actorTraceSha256') and t.get('geometryTraceSha256') for l in rr.values() for t in l)
        doc.append('<h3>'+escape({'bus':'公交驾驶室（静止）','bus-driving':'1 路公交 · 挂 D 挡起步','metro':'西江站 10 号线站台','roam':'地面漫游','heping':'4路 · 和平路'}.get(scene,scene))+'</h3>')
        if not strict:
            changes='；'.join('第'+str(p0.get('round',i+1))+'轮 '+str((p0.get('visual') or {}).get('changed','未验'))+' 个像素不同，原始整轮中位差 '+str((p0.get('delta') or {}).get('syncedMs',{}).get('medianReductionPct','—'))+'%' for i,p0 in enumerate(sec))
            doc.append('<p class="warn">未通过严格逐像素/状态门槛，不合并速度。'+escape(changes)+'。负数代表候选更慢；只披露观察，不当作同画面提速。</p>');continue
        A,B=rr.values()
        s=[v['syncedMs'] for t in A for v in t['samples']];t=[v['syncedMs'] for t0 in B for v in t0['samples']]
        a,b=statistics.median(s),statistics.median(t);mx=max(a,b,1)
        directions=[]
        for rrn in range(1,n+1):
            left=next(z for z in A if z['round']==rrn);right=next(z for z in B if z['round']==rrn)
            xs=statistics.median(z['syncedMs'] for z in left['samples']);ys=statistics.median(z['syncedMs'] for z in right['samples'])
            directions.append(100*(xs-ys)/xs)
        order='；'.join('第'+str(i+1)+'轮 '+('快 ' if v>=0 else '慢 ')+fmt(abs(v))+'%' for i,v in enumerate(directions))
        doc.append('<small>独立整轮同步中位对比（后者相对前者）：'+order+'。'+('反向复测结论相反，不能据此宣布更快。' if min(directions)<0<max(directions) else '')+'</small>')
        names=('低档冷开','高档热切低') if isAA else ('2401 原版',buildlabel(sources['after']))
        doc.append('<div class="stats">'+''.join('<span>'+nm+' '+fmt(x)+' ms</span><div><i class="bar '+cls+'" style="width:'+str(x/mx*100)+'%"></i></div>' for nm,x,cls in zip(names,(a,b),('','new')))+'</div>')
        doc.append('<table><tr><th>固定探针</th>'+''.join('<th>'+nm+'</th>' for nm in names)+'</tr>')
        for label,vals in [('同步中位（ms）',[a,b]),('同步 P95（ms）',[q(s,.95),q(t,.95)]),
            ('主线程提交中位（ms）',[statistics.median(x['submittedMs'] for z in l for x in z['samples']) for l in [A,B]]),
            ('有效 GPU 中位（ms）',[statistics.median(gg) if (gg:=[x['ms'] for z in l for x in (z['gpuTimes'] or {}).get('results',[]) if x.get('ms',0)>0 and not x.get('disjoint') and x['ordinal']>=c['warmup']]) else None for l in [A,B]])]:
            doc.append('<tr><td>'+label+'</td>'+''.join('<td>'+fmt(v)+'</td>' for v in vals)+'</tr>')
        doc.append('</table><small>模拟相机、角色、场景分块/站台状态与几何加载顺序相符。'+('AA 变量本来就应产生像素差异。' if isAA else str(n)+' 对原生截图逐像素相同。')+'图为各轮固定帧样本的汇总中位数，不是启动时长。'+('每轮少于20帧，P95接近极端样本，不作稳定性结论。' if c['frames']<20 else '')+'</small>')
        if not isAA and count<3:
            png=path.parent/B[0]['image'];doc.append(pic(png,'同一原生像素画布 · '+scene+' · 新版实际游戏帧'));count+=1
    doc.append('</section>')
doc.append('<section><h2>正常玩时怎么测</h2><p>流畅档冷开，使用同一玩法、路线、视角和天气。设置 → 画面 → 采样 30 秒，恢复游戏后正常行驶，再打开上次结果。两个版本按相反顺序各测一次；想判断是否与 GPU 有关，可另选「含 GPU 计时」。无需录屏，数据只存在本机。</p><p>高画质切回低档的当前上下文可能仍有硬件抗锯齿；菜单会明确显示。想对齐档位可先完成行程，再关闭并重开，不会强制重启。</p></section><footer>图表由本次原始 JSON 生成。完整工况、原始脚本、未通过项目和版本变化见同一交付包。</footer></html>')
out.parent.mkdir(parents=True,exist_ok=True);out.write_text(''.join(doc))
print(f'{out.name}: {len(srcs)} raw report(s); {count} in-game native screenshots; {out.stat().st_size} bytes.')
