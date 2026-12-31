# 临江公共交通模拟器 · 2026123003 路口测试版

本地开发版本，基线为原仓库 enenhhh/linjiang-transit-simulator 的 2026123002，提交 489a8cc87dad35a5f395a28ebdd76e359fe54499。原版源码、分阶段源码和离线版分包保存。没有发布到线上，也没有替换原版。线路、车型、地铁、T1、公交、出租、网约和漫游入口随完整工程保留。保留功能不代表逐项完成各运营模式全流程回归。

## 修改清单

- **道路冲突**　`motion_zones.js` 对平移和转动中的矩形做包络，使用四条分离轴判断重叠。`junction_paths.js` 按真实车道连接的弧长保存可能相交的里程区间。机动车按能包住实际车身的车型上界计算，另留横向余量。已确认路线的车辆用实驶进度判断尾部释放，保留 2 米清空余量。更换车道、出口或实际轨迹不符时取消提前释放资格。无稳定轨迹、跨层、环岛等仍有独立的保守规则。
- **通过顺序**　`traffic.js` 在普通交叉口用到达和离开时间筛选让行对象。只有还有重新制动空间才可按预测分离。占用中的冲突不能靠超时释放。直行和转弯车队使用真实前进距离并保留跟驰、出口储车、过街和紧急制动检查。沿用原预约器的优先级、等待加权、有限成组放行和停滞重试。短连接段提前查下一进口的箭头，保留打灯时间，等待并线空隙，无法安全并线时走合法替代出口。`lane_rules.js` 直接查询目标车道标线。
- **T1**　`tram/priority.js`、`tram/network.js`、`signals.js` 分别计算双方向、分节车身、轨迹弦段、合法转向与斑马线的重合。每列车独立续约，最晚冲突区按车尾进度释放。预约只限制原相位，受影响的通行方向经过黄灯转红，保留既有红灯和清空保护。站台通道使用实际过街停止目标。长公交和偏置的非机动车另按自身轨迹让行。普通机动车同一转向箭头下的各合法车道共同取保守上界，个别车道可能多等。
- **显示与判定**　`world.js` 在转向相位分离时复用灯杆旁的箭头面板。`game.js`、`explore/state_bus.js`、`explore/state_drive.js` 对线路灯色、自由驾驶和出租车闯红灯提示按方向取值。驶出后确认转向时使用越线时记录的灯色。
- **公交和骑手**　`bus_conflicts.js` 将公交线路、实际转弯曲线和长车后部与直行非机动车偏置轨迹放在同一坐标系，计算每段同时到达的可能性。公交在线前优先礼让，公交已占用时骑手要保留制动距离。确认公交仍直行、能停在线前、车身投影已有横向净空时，骑手不再把公交穿过自身停车目标的预测转弯当作真实占用。当前车身、侧向运动和已入弯保护仍生效。`driving_observer.js` 记录骑手冲突限速来源。
- **公交低速根因**　50 km/h 为 13.89 m/s。10 处纯空口均未出现接近停车。5 处无灯支路口在侧方静止车辆距支路停止位置很近时复现。原 `approachingSide` 的近口条件直接返回风险，反复续期 `junction-preview` 的低速观察。最低 4.722 km/h 约为 1.31 m/s。5.5 m/s 等于 19.8 km/h。新逻辑对未启动且车身与公交扫掠分离的侧车采用随附着力调整的观察速度目标，仍逐步重查，目标不是速度下限。仅凭本组不能认定所有低速反馈都由这一条路径造成。

## 复现

使用 Node.js 24.22.3、npm 和 Python 3。分别解压两版源码并在各自含 package.json 的目录运行 npm ci。以下命令在新版工程根目录执行，BASE 指向解压后原版的工程根目录，R 指向数据目录。使用随测试数据提供的 plan.json，或者通过第一条 Node 命令重新记录。日常重新构建运行 npm run build:single，输出 dist_single/index.html。离线游玩不需要 Node。

```bash
export BASE=/path/to/original/bussim
export R=/path/to/results
mkdir -p "$R"
node tools/record-startup.mjs > "$R/plan.json"
export PLAN="$R/plan.json"
node tests/build-with-plan.mjs "$PLAN"
WRONG_TRACE=1 node --v8-pool-size=1 tests/compare-flow.mjs "$BASE" > "$R/final-baseline.jsonl" 2> "$R/final-baseline.err"
WRONG_TRACE=1 node --v8-pool-size=1 tests/compare-flow.mjs . > "$R/final-roads.jsonl" 2> "$R/final-roads.err"
node tests/compare-flow.mjs --compare "$R/final-baseline.jsonl" "$R/final-roads.jsonl" > "$R/flow.csv"
node tests/compare-bus.mjs "$BASE" > "$R/bus-3002.jsonl"
node tests/compare-bus.mjs . > "$R/bus-new.jsonl"
node tests/compare-tram.mjs "$BASE" > "$R/tram-base.json"
node tests/compare-tram.mjs . > "$R/tram-new.json"
node --v8-pool-size=1 --expose-gc tests/merge3002-source-trace.mjs "$BASE" 7331 30 600 180 plain 8 > "$R/perf-base.json"
node --v8-pool-size=1 --expose-gc tests/merge3002-source-trace.mjs . 7331 30 600 180 plain 8 > "$R/perf-new.json"
python3 tests/summarize-intersections.py "$R" > "$R/measurements.md"
for t in motion-zones intersection-throughput merge3002-traffic-safety release-version tram-conflicts tram-body-2909 tram-ped-access; do node "tests/$t.test.mjs"; done
CHROMIUM_PATH=/usr/bin/chromium node tests/capture-intersections.mjs dist_single/index.html "$R/screens"
```

浏览器测试默认关闭网络，用 Playwright 将单文件的原始字节作为首页响应。支持 file 协议的环境可加 FILE_URL=1。截图通过原游戏的调试句柄定格实景和调整外部相机。网页构建复用同地图的选址记录，规划算法或地图数据有变化时必须重新记录。

## 测量范围

道路、公交、T1 对照均为地图 20261029，驾驶与信号种子 7331，原有信号周期，1 倍信号时钟。两侧场景注入相同需求，关闭随机背景生产以隔离变量。道路设置密度 1，固定 60 Hz，每个场景从无排队开始发车。没有空位时留在场外排队。按指定路径驶入目标出口 15 米才计入完成，短出口取一半长度。等待为场外排队时间加场内速度低于 0.35 m/s 的时间。时距按相同进口、车道、计划转向的连续入弯计，连续车队限定不超过 8 秒，另报全样本。道路闯灯计数只覆盖脚本抽查的首次进口，短链上游、环岛及所有后续出口不能由此判定。封堵 60 秒后恢复，记录首辆完成时间。高密度供给 90 秒后继续运行至 210 秒。没有无限时长的无死锁证明。

公交场景使用真实 12 米车、原线路几何，不安排停站或额外班次。输入单位为 m/s，表中输出速度为 km/h。右转试验取节点 1100、1344、268，骑手速度 4.5、6.5、8 m/s，距连接点 16、27、35、43、55 米，另在各点做突然加减速。横向槽位固定，场景关闭公交信号延长。公交和 T1 按 0.05 秒步长采样。道路按加速度低于 −5 m/s² 开始计急刹，公交与 T1 并行车辆按速度差对应减速度至少 4 m/s² 计，回到小于 2 m/s² 后重新计数。不同试验组不直接相加。空口等无风险组可以识别非必要急刹，混行急刹只报总数。

每步根据实际物理姿态进行矩形分离轴检测。道路与 T1 并行试验按不同接触对数，公交按由分离变为重叠的次数计数。另报侵入超过 3 厘米，普通道路还报超过 30 厘米。此指标可能漏掉两次采样之间的瞬时接触，无法验证所有美术网格。T1 走廊单列试验量的是预约期间合法转向绿灯与行人可起步秒数。道路有实车并行的代表点为 1005，不能把转向秒数当成全城交通量。

性能以主线程 CPU 为主，测试机存在并发负载。混合运行从 102 路起点开始，早 8 时，晴，交通与客流密度均为 1，运营时钟 4 倍，两侧每秒 30 个更新步，预热 180 步再记录 600 步。包含道路、地铁和客流逻辑，不包含 WebGL 和场景内 T1 绘制。wallUpdate 是受调度影响的经过时间。没有手机实测 FPS。

## 测试维护与已知限制

旧的 tests/tram-2007.test.mjs 保持原样。在 3002 和本版都因 lim[60] 断言失败。只更新限速和动力参数的诊断副本也在手动驾驶不得有任何超速的旧假设上失败。现行手动模式允许短时超速，超出 5 km/h 持续 0.8 秒或超出 10 km/h 立即触发制停。可用 node tests/tram-current-check.mjs 验证 20、50、100 毫秒步长下的双向自动运行、50 km/h 最高限速和双向手动超速制停。没有为通过旧测试改动电车动力参数。tests/tram-ped-access.test.mjs 改用真正的人行灯判断封闭，允许不冲突的直行灯保留原相位。

测试结果见独立交付的报告和数据包。同一轮的路口脚本可以在项目目录运行。完整城市日周期、不同天气和多种设备性能尚未覆盖。原有环岛入口让行和特殊路段专用保护仍在，不能把局部样本外推为所有路口已达到目标速度或全城无碰撞。

## 控制性能测试的先后顺序

同核串行复测在两条性能命令前加 taskset -c 0，先跑新版再跑原版。交替复测使用下列命令。每版独立进程，从相同种子和地图启动，预热与采样阶段都以 15 次物理更新为一组交替运行，组间轮换首发版本。阻塞等候时间不计入更新，帧内不更改模型。输出 paired-base.json、paired-new.json。可以将其中的 trace 与对应单独运行的文件对照，检查物理结果是否一致。

```bash
PLAN="$R/plan.json" taskset -c 0 node tests/paired-traffic-perf.mjs "$BASE" . "$R"
```

最后一轮在相同基础高度且净空垫大于零时使用高度区间必定相交的充分条件，坡度只会扩大车身高度区间。不同层仍做全投影。公交与骑手互查只请求空间索引中原本就属于车辆的候选，未改变行人检测，保持查询范围和遍历顺序。对不能建立受控路线的并线车辆，时间分离判断立即返回否，仍需按旧有规则让行。对应回归为 tests/height-filter.test.mjs 和 tests/merge3002-perf2601-traffic-spatial.test.mjs。
