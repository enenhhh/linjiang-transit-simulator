"""python3 tests/summarize-intersections.py path/to/results > measurements.md"""
import json, math, pathlib, statistics as st, sys
root=pathlib.Path(sys.argv[1])
def load(name):
    s=(root/name).read_text(encoding='utf-8')
    return [json.loads(x) for x in s.splitlines()] if name.endswith('.jsonl') else json.loads(s)
def fmt(x):
    return '—' if x is None else ('%.2f'%x if isinstance(x,float) else str(x))
def pair(data,func):
    return ' → '.join(fmt(func(row)) for row in data)
def emit(*entries):
    print('| '+' | '.join(map(str,entries))+' |')
def table(*head):
    print()
    emit(*head)
    emit(*(['---']*len(head)))
def p95(v):
    return sorted(v)[math.ceil(.95*len(v))-1] if v else None
def total(rows,k):
    return sum(row[k] for row in rows)
def weighted(rows,k):
    return sum(row[k]*row['requested'] for row in rows)/total(rows,'requested')
def allvals(rows,k):
    return [n for row in rows for n in row[k]]
flow=[load('final-'+k+'.jsonl') for k in ['baseline','roads']]
names=['同向车队','并行直行','普通十字','无灯斜交','T 字','南郊环岛','左右转及掉头','短连接','出口封堵','高密度混行']
assert len(flow[0])==len(flow[1])==len(names)
print('## 道路实测\n\n每对数值均按 3002 → 3003 排列。时间单位为秒，流量单位为辆/分钟。')
table('场景','时长','需求','完成','流量','平均等待','P95 等待','连续车头时距','急刹')
for name,rows in zip(names,zip(*flow)):
    for k in ['seed','mapSeed','dt','name','mode','site','cycle','gap','seconds','pulseSec','requested','closed']:
        assert rows[0][k]==rows[1][k],(name,k)
    emit(name,rows[0]['seconds'],rows[0]['requested'],*(pair(rows,lambda r:r[k]) for k in
        ['exits','exitsPerMinute','completedQueueWaitMean','completedQueueWaitP95','rollingHeadway','hardEvents']))
emit('合计',total(flow[0],'seconds'),total(flow[0],'requested'),pair(flow,lambda r:total(r,'exits')),
     pair(flow,lambda r:60*total(r,'exits')/total(r,'seconds')),pair(flow,lambda r:st.mean(allvals(r,'waitsSec'))),
     pair(flow,lambda r:p95(allvals(r,'waitsSec'))),pair(flow,lambda r:st.mean([h for h in allvals(r,'headways') if h<=8])),pair(flow,lambda r:total(r,'hardEvents')))
table('场景','截尾均等候','截止未完成¹','错路','全部时距','最大优先年龄²','接触对','侵入超 3 cm','侵入超 30 cm','物理线程 CPU 毫秒')
for name,rows in zip(names,zip(*flow)):
    emit(name,*(pair(rows,lambda r:r[k]) for k in ['censoredQueueWaitPerDemand','pending','wrongRoutes','meanHeadway','maxPriorityAge','contacts','overlapPairs','deepPairs','physicsThreadMs']))
emit('合计',pair(flow,lambda r:weighted(r,'censoredQueueWaitPerDemand')),*(pair(flow,lambda r:total(r,k)) for k in ['pending','wrongRoutes']),
     pair(flow,lambda r:st.mean(allvals(r,'headways'))),'—',*(pair(flow,lambda r:total(r,k)) for k in ['contacts','overlapPairs','deepPairs','physicsThreadMs']))
print('''
1. 未完成不含错路。统计在固定时间截止，已完成者的平均等待和 P95 有幸存者偏差。截尾均等候将所有请求截至截止时的场外排队和场内低速等待按需求量均摊。汇总按样本合并，原始单车等待和车头时距已舍入至百分之一秒。总流量用总完成量除以总观测分钟数。
2. 优先年龄含道路等级、直行、回堵补偿等权重，不等于实际等待。信号控制等未用此预约器的场景记 0。
''')
print('封堵期间进入量为 '+pair([r[8] for r in flow],lambda x:x['enteredWhileClosed'])+'，解除后到首车完成的时间为 '+pair([r[8] for r in flow],lambda x:x['firstRecovery'])+' 秒。')
print('普通预约失效所有者帧数为 '+pair(flow,lambda r:total(r,'invalidOwnerFrames'))+'，斜交预约失效所有者帧数为 '+pair(flow,lambda r:total(r,'invalidSkewOwnerFrames'))+'。')
print('\n## 公交实测')
buses=[load('bus-'+k+'.jsonl') for k in ['3002','new']]
assert len(buses[0])==len(buses[1])==70
for a,b in zip(*buses):
    for key in ['line','node','scenario','profile','startClock','speed','dist','posted','turn']:
        assert a.get(key)==b.get(key),key
table('场景','数量','最低 km/h','各次最低的均值 km/h','平均驶离秒','公交急刹','骑手急刹','接触事件','侵入超 3 cm')
for label,t,k in [('空口直行','straight','empty'),('侧方静止车','straight','stationary-side'),('红灯控制','straight','red'),('空口右转','right','empty'),('右转遇直行电动车','right','ebike')]:
    groups=[[r for r in data if r['turn']==t and r['scenario']==k] for data in buses]
    emit(label,len(groups[0]),pair(groups,lambda g:min(x['minKmh'] for x in g)),
        pair(groups,lambda g:st.mean(x['minKmh'] for x in g)),pair(groups,lambda g:st.mean(x['exit'] for x in g if x['exit'])),
        *(pair(groups,lambda g:sum(x['brakes'][key] for x in g)) for key in ['bus','ebike']),*(pair(groups,lambda g:total(g,key)) for key in ['hits','deep']))
print('\n## T1 实测')
trams=[load('tram-'+k+'.json') for k in ['base','new']]
table('方向','站数','预约节点','较自由运行延误秒','损失转向绿灯秒','保留人行绿灯秒','原相位外放行帧','紧急保护')
for rows in zip(*(x['corridor'] for x in trams)):
    emit(rows[0]['dir'],pair(rows,lambda x:len(x['visits'])),*(pair(rows,lambda x:x[k]) for k in ['locks','extraVsFreeS','lostMovementS','retainedZebraWalkS']),pair(rows,lambda x:x['unexpectedGreen']+x['unexpectedWalk']),pair(rows,lambda x:x['hardGuards']))
table('节点 1005 方向','40 秒完成','流量','预约中进入','平均等待','P95','平均出口时距','急刹','闯红灯','车车接触','车轨接触')
for rows in zip(*(x['parallel'] for x in trams)):
    emit(rows[0]['dir'],pair(rows,lambda x:sum(x['exits'])),pair(rows,lambda x:sum(x['exits'])*60/x['durationS']),
        *(pair(rows,lambda x:x[k]) for k in ['entriesInLock','completedMeanWaitS','completedP95WaitS','meanExitHeadwayS','hardBrakeEvents4mss','redEntries','carTouchPairs','tramCarTouchPairs']))
print('\n## 混合运行性能\n\n每次更新的主线程 CPU 毫秒，Node 源码仿真，不含绘制。')
perf=[load(('fast/paired-' if (root/'fast/paired-new.json').exists() else 'perf-')+k+'.json') for k in ['base','new']]
table('测量段','平均值','P50','P95','P99')
for k in perf[0]['stats']:
    emit(k,*(pair(perf,lambda x:x['stats'][k][key]) for key in ['mean','p50','p95','p99']))
table('平均在场数','小车','公交','非机动车','行人','地铁列车数')
emit('混合运行',*(pair(perf,lambda x:x['meanPopulation'][k]) for k in ['cars','buses','bikes','peds']),pair(perf,lambda x:x['trainCount']))
