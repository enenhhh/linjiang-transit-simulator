# 地铁核心模块 API（src/metro/）

纯 JS，无 three 依赖，node 与浏览器均可运行。检查脚本：`node test/metro_check.mjs`。

| 文件 | 内容 |
|---|---|
| `layout.js` | 双线轨道布置、终点站交叉渡线、站台/屏蔽门、车站结构布局、步行连通图、自检 |
| `train.js` | B 型车 6 辆编组参数（`CONSIST`）、纵向动力学（`TrainDynamics`）、车门（`TrainDoors`） |
| `signal.js` | 静态限速剖面、联锁（渡线进路）、ATP 防护、排图与人工驾驶参考 ATO |
| `service_ato.js` | 运营列车及玩家自动驾驶：车组风格、惰行、跟驰、停车 |
| `ops.js` | 运营：时刻表、AI 列车、客流、玩家列车、查询、线网路径规划 |

## 1. 约定

- 坐标单位为米。x 向东，z 向南，y 向上（地面 y=0）。时间单位为秒，速度为 m/s（DMI 输出为 km/h）。
- 航向 `h = atan2(dx, dz)`：h=0 朝 +z。前向 `f = (sin h, cos h)`，**右向** `r = (-cos h, sin h)`；h 增大表示左转。
- `s` 为线路中心线里程（`city.metro.lines[].track[].s`）。首站前有 120 m 尾轨，所以首站 s=120。
- 右侧行车。`dir=+1` 的列车沿 s 增大方向运行在 `'+'` 股道上（中心线右侧，`off>0`）；`dir=-1` 沿 s 减小方向运行在 `'-'` 股道上（`off<0`）。终点站站前折返时，列车会在另一股道上短距离逆向运行。
- 轨面标高 = `track[].y`。两股道标高相同，不设超高抬升，超高只体现为车体侧倾 `roll`。
- 隧道：盾构外径 6.2 m，隧道中心比轨面高 1.55 m（常量 `TUNNEL`）。
- 元素（elem）命名：正线股道为 `"1:+"`、`"1:-"`；渡线斜股为 `"1:XA:+-"`（A 端 = 首站一端，B 端 = 末站一端；`+-` 表示从站台侧的 '+' 股道接到区间侧的 '-' 股道）。

## 2. 纵断面（city_metro.js 输出，已修正）

- 车站轨面：常规 −15 m。换乘站通常有一条线深埋到 −25 m（滨江南的 5 号线为 −29 m），两线轨面差至少 10 m，形成叠层十字/T 形换乘。临河车站按河床覆土要求压低：西门 −19、南门 −17、滨江南（2 号线）−19、滨江东 −21、东江 −16。每站标高见 `station.railY[lineId]` 和 `line.stations[k].y`；`station.y` 为最浅一条线的轨面。
- 车站主体段（站中心 ±125 m）为平坡。同标高区间做 V 形排水坡（下凹 3 m）；异标高区间做单面坡（目标 ≤ 2.8%，考虑约 5 m 采样和舍入后校验上限 2.85%）。洞口坡道（地下 ↔ 高架/车辆段）沿用 35‰（GB 50157 困难地段允许值）。
- 竖曲线用 170 m 滑动平均生成，实测 R ≥ 4400 m。
- 过江段：没有水深数据，河床按主江 −8 m、支流 −6 m 估计，保证拱顶覆土 ≥ 6.2 m。
- 站台段在直线上（`R_PLAT=1000`，不足的站插入共线控制点拉直）。终点站内侧有 280 m 直线，用于布置渡线。

## 3. layout.js

```js
import { getMetroLayout, MetroLayout, PLAT, OFF, LT, XO, CONC_Y, TUNNEL } from './metro/layout.js';
const LA = getMetroLayout(city);   // 按 city 缓存，约 230 ms
```

### 3.1 线路 `LA.lines.get(lineId)` → `LL`
- `LL.tracks['+' | '-']`：`Track` 对象
  - `at(s)` → `{x,y,z,h,grade,curvature,cant,off,d,s}`，其中 h/grade/curvature 都按 +s 方向
  - `dAtS(s)`、`sAtD(d)`、`pointAtD(d)`：d 为该股道弧长
  - 原始数组 `x,y,z,s,off,d,k,cant`（与中心线点一一对应，5 m 一点），可直接用来画钢轨和道床
- `LA.trackAt(lineId, trackId, s)` 是 `LL.tracks[trackId].at(s)` 的简写。
- 横向偏移 |off|：盾构区间 7.0；敞口/高架/车辆段 2.1（与 city_metro_geo.js 的高架双轨一致）；地下岛式站台 W/2+1.6（普通站 W=12 → 7.6，换乘站 W=14 → 8.6）；高架侧式站 2.1；终点站渡线区 2.5。区段之间用余弦 S 形过渡，长 120 m，不进入站台段（±65 m）。
- `LL.switches`：每条线 2 组剪刀（交叉）渡线，A 端、B 端各一组
  ```
  { id:'1:XA', kind:'scissors', end:'A'|'B', station, s0, s1, Lx, D(线间距), frogNo:9, divergingSpeed(m/s, 35 km/h), elevated,
    sNear, sFar,                                   // 靠站台端 / 靠区间端的道岔岔尖里程
    toes:[{s,tracks}], frogs:[s,s], diamond:{x,y,z,s},   // 岔尖、辙叉（股道中心横移一个轨距处）、菱形交叉中心
    diagonals:[{id, elem, near:'+'|'-', far:'-'|'+', pts:[{x,y,z,s,lat}] /*1 m 一点，斜股中心线*/}] }
  ```
  地下渡线 D=5.0 m（Lx=67 m）；机场站在高架上，D=4.2 m（Lx=60 m）。导曲线半径 200 m。
- `LL.platforms`：每站每股道一条记录
  ```
  { stationId, lineId, track, s, kind:'island'|'side', side(站台在股道 +s 右向量的哪侧 ±1), y(站台面 = 轨面+1.08), rail,
    dLo, dHi, dCenter, stop:{plus, minus}(车头停车标的股道弧长), stopPoint:{plus:{x,y,z}, minus:{x,y,z}},
    edge:[{x,y,z}](站台边缘线，10 m 一点), psd:[{car, door, idx, x,y,z,h, width:1.4, d}](24 樘屏蔽门) }
  ```
  列车居中停在 120 m 站台上，车头距出站端约 0.98 m。两个方向停车时占用同一段，车门与屏蔽门对齐。
- `LL.depotLink`（1、2 号线）：`{s0, s1, throat, speed}`。出入段线简化为双线正线一直延伸到车辆段咽喉。
- `LL.holds`：偏移保持区段（调试用）。

### 3.2 运行路径 `LA.tripPath(lineId, dir, depTrack, arrTrack, opt)` → `TrackPath`
一次单程运行的有向路径，会经过渡线。`opt`：`{toDepot, fromDepot, fromStation}`。结果有缓存。
- `length`、`pointAt(d)` → `{x,y,z,h(行进方向),pitch,grade,curvature(行进方向，>0 左转),cant,s,elem,piece}`
- `stops:[{stationId, track, d, platform, doorSide:'left'|'right'(相对行进方向), terminal, origin}]`
- `zones:[{id:'1:XB', dIn, dOut, move:'+'|'-'|'+-'|'-+'}]`：联锁区段
- `occupancy(d0,d1)` → `[{elem,sMin,sMax}]`；`distOf(elem, s, fromD)`
- 车厢位姿用两转向架法：转向架中心距 12.6 m，分别取两个转向架的 `pointAt`（见 `ops.carPose`）。

### 3.3 车站结构 `LA.stationLayout(stationId)`（或 `LA.stations[id]`）
```
{ id, name, kind, lines,
  boxes:[{lineId|null, kind:'main'|'node'|'elevated', cx, cz, h, len, wid, yTop, yBot, levels:{concourse, platform, rail}, layers}],
  concourses:[{lineId, y, u0,u1, v0,v1, paid:{u0,u1}, center, h}],         // u 沿线路 +s，v 向右（局部坐标，原点为站中心）
  platforms:[{lineId, kind, y, width?, u0,u1, v0,v1, center, h, openings:[{u0,u1,v0,v1}](楼扶梯开孔), tracks|edge/psd}],
  vertical:[{type:'stairs'|'escalator'|'elevator', purpose:'platform'|'transfer'|'entrance', lineId, toLine?, from:{x,y,z}, to:{x,y,z}, width, dir:'both'|'up'|'down', landing?, h?, track?, through?, ent?}],
  gates:[{lineId, x,y,z, h, width, count, u?, entrance?}],
  entrances:[{label, kind:'kiosk'|'tower', ground, kiosk|tower, stair:{top,bottom,stairsLen,escLen,width}, passage:[{x,y,z}], joins, groundNode, len, crossings}],
  waitPoints:[{node, lineId, track, car, door, x,y,z}], transfer?:{upper, deep, angle, node, stairsLen}, nodes:[walkGraph 节点 id] }
```
- 地下站：主体长 250 m。宽度：岛式普通站 20.8 m，换乘站 22.8 m。站厅层地坪 −8 m，顶板顶面 −2.5 m，底板为轨面以下 1.8 m。两组楼扶梯（每组 1 部楼梯 + 上/下行扶梯各 1 部）加 1 部无障碍电梯。付费区居中，两端为闸机和非付费区。若斜井正跨主闸线，用 `METRO_LINES[].minPaidHalf[站名]` 设定本站本线的付费区最小半长（米）。医科大学站为 46 m，A 口梯底另设入口闸机。
- 换乘站：浅层线站台中部有 2 组楼梯 + 扶梯直下深层站台（`purpose:'transfer'`），节点结构为 `boxes[kind='node']`。两线站厅付费区相通。
- 高架站：与 city_metro_geo.js 一致，主体 124×24 m，侧式站台 v∈±[3.7, 11.4]。站厅层在 y=6（二层）。楼梯塔出入口从地面到站厅层，再经连廊进入非付费区。
- 无障碍电梯：`type:'elevator'`，`from` 层的正门朝向为 `h`，`through` 表示 `to` 层在背面开门。站内电梯连接付费站厅和对应站台，楼梯塔电梯只连接地面和非付费连廊，地下出入口亭仍为楼梯/扶梯。漫游模式下在门前按 E 或点触呼叫，门全开后走入、选层、到站后走出；进出可用同一按键辅助对正。实际门、楼层、轿厢高度和移动碰撞共用 `StationWalk.lifts` 中的 `LiftCar`；井道内玩家所在单元为 `kind:'lift'`。
- 出入口通道：出入口亭（+f 端开口）→ 楼梯/扶梯向 −f 下行至站厅层标高 → 水平折线通道（避开其它车站主体）→ 主体侧墙非付费区。楼梯直接落在站厅内时，若落点在付费区，就在落点加一组闸机。
- **步行图** `LA.graph`：`nodes[{id,x,y,z,level,paid,station,line?,track?,kind?,car?,door?,label?}]`，`edges[{a,b,type:'walk'|'stairs'|'escalator'|'gate'|'elevator'|'platformEdge',len,oneway}]`（oneway 表示只能 a→b）。查询方法：`findPath(from,to,{stepFree,noElevator})` → `{nodes,edges,time}`；`reach(from)`。

### 3.4 自检 `LA.checks`
`{platformsOnStraight, minPlatformRadius, platformOffsetVar, tunnelConflicts, transferMinDist, boxTunnelConflicts, passageConflicts, entrancesMismatch, passageMaxSlope, walkPairs, walkPairsOk, unreachable, issues, ok}`

## 4. train.js

- `CONSIST`：`{order, cars:[{idx,type,len,width,height,floor,massT,motor,cab:'front'|'rear'|null,panto,front,center,bogies:[fromA,fromA],doors:[fromA×4]}], length:118.04, gap:0.6, bogieSpacing:12.6, doorsPerSide:4, doorWidth:1.3, doorOffsets:[{car,door,fromHead}]}`。所有距离都从 A 端（车 0 前端）量起。编组对称：Tc 19.52 m，Mp/M 19.0 m，两 Tc 的车门各向远离司机室一侧偏 0.26 m。
- `trainSpec(vmaxKmh)`：80 km/h（1–3、5–9 号线）或 100 km/h（4 号线站站停；10 号线普通车与大站快车）。AW0 204 t，定员（AW2）1240 人，超员（AW3）1440 人≈290 t。牵引 310 kN 恒力到 36 km/h，之后 3.1 MW 恒功率到 60 km/h（100 km/h 车为 70 km/h），再往上为自然特性。电制动 300 kN / 4.2 MW，在 8→3 km/h 之间淡出。常用制动 1.0、快速 1.2、紧急 1.3 m/s²。冲击率 0.75 m/s³。Davis 阻力 w0 = 2.25 + 0.019V + 0.00032V²（N/kN），隧道内空气阻力项 ×1.3。曲线阻力 600/R。黏着系数：干轨 0.20，湿轨 0.12。
- `new TrainDynamics(spec)`：
  - `step(dt, cmd, env)` 返回本步走行距离，可按 120 Hz 子步调用。
  - `cmd = {traction 0..1, brake 0..1, fast, emergency, hold, reverse}`；`env = {grade, radius, tunnel, wet, tractionCut}`。
  - 状态：`v, a, aCmd, Ftr, Fe, Fair, Fres, slip, slide, current(A), kWh{traction,regen,aux,net}, pax, mass, loadRatio`；`setPax(n)`。
- `TrainDoors`：每侧整体动作，状态 `closed → opening(2.5 s) → open → warning(3 s 蜂鸣) → closing(3 s)`。属性/方法：`closedLocked`、`buzzer`、`open(side)`、`close()`。

## 5. signal.js

- `speedProfile(path, LL)` → `{step:2.5, v(车头处限速，已考虑整列通过), raw, targets:[{d,v}]}`。限速来源：线路最高速度、曲线 √(0.6R) 向下取整到 5 km/h、渡线侧向 35、终点站进站 45 / 尾轨 10、出入段线 45 / 车辆段 25（km/h）。
- `atpSupervise({d, v, grade, mode, ma, doorsLocked, nextStop, prof})` → `{vCeil, vPerm, vEBI, vTarget, dTarget, targetKind, warn, sbi, ebTrip, ebReason, tractionCut, preview}`。超过允许速度 +1 km/h 报警，+3 km/h 常用制动干预，超过 EBI（顶棚 +5 km/h 或按 1.0 m/s² 保证减速度算出的曲线）紧急制动；越过 MA 紧急制动；车门未锁闭时封锁牵引，行车中门开紧急制动。RM 模式限速 25 km/h，EUM 不防护。
- `Interlocking`：渡线区进路。两条直股之间相容，其余进路互相冲突，先到先得。
- `ATO`：固定的参考运行曲线（排图、初始布车、路径时间估算、人工驾驶推荐速度），不用它覆盖实际列车的操纵风格。
- `service_ato.js` 中的 `ServiceATO` 控制实际运营列车与玩家 ATO。每列车持有不可变的 `atoStyle={power,brake,coast,code}`，牵引、常用制动、惰行各 1–10 档。换站、换端、切换模式均不重抽。在线分配避免重复，1000 种可能组合不代表同屏有 1000 列车。
- 每列车另有独立的效率 `atoEfficiency`：1 低、2 中低、3 中、4 中高、5 高。3 档保留 2026121401 的实际 ATO；高档在畅通区间增加牵引，略提高巡航速度、缩短惰行提前量，仍受原有冲击率、牵引特性、ATP、限速和闭塞约束。默认按线网种子分组打乱，连续分配的每组 5 列都覆盖五档；同列换端、过站不重抽。调试可向 `new MetroOps(city,{atoSeed,atoEfficiency})` 传固定种子或全网档位；`DriveSession` 的同名档位仅传给玩家列车，0 为随机，不改手动驾驶能力。
- 运行时根据坡度、载重、曲线和阻力提前收力，在限速前惰行或进入常用制动；停车标前 7–10.5 m 渐缓制动。同向同轨的实际前车车尾可传递速度 `maV`，使追踪控制补偿相对速度，不把移动目标按静止障碍处理。MA 仍由实际占用和联锁决定，未开放进路不蠕行。10 号线按前后顺序申请越行区及终点渡线，汇入区解锁不释放终点站台。
- `train.summary()` 及 `ops.getTrains()` 提供 `atoStyle`、`atoEfficiency` 和 `atoPhase`（`traction`、`coast`、`brake`、`ease`、`hold`；人工行驶为 `null`）。`atoPhase` 是控制意图，传动滞后和受力请看 `train.dyn.Ftr`、`Fe`、`Fair` 及 `train.a`。
- `CBTC` 常量：防护距离 40 m，停车窗 ±0.5 m，退行 ≤5 m / ≤5 km/h 等。

### 5.1 实车控制回归

- `node tests/metro-ato-curves.test.mjs --levels [output.json]`：1 号线王家镇→西环路，固定 620 人、每 0.1 秒采集速度/加速度/牵引/制动等，同 10 组操纵风格分别跑 5 档；不传 `--levels` 仅测中档。
- `node tests/metro-ato-follow.test.mjs --levels [output.json]`：给定 18/36/54 km/h 三种前车速度，实际 ATO、ATP 和动力学跟驰 240 秒，比较后 120 秒强牵引与制动反复切换；另测临时红灯下停车和信号恢复后起步。
- `node tests/metro-ato-service.test.mjs [--far] [output.json]`：默认早高峰随机混跑 1 小时，`--far` 改为湿轨并按焦点远近降频；`METRO_SEED` 指定效率种子，`METRO_TIER=1…5` 固定全网档位。
- `METRO_ATO_LEVEL=5 node tests/metro-ato-browser.mjs`：离线触摸模式通过地铁驾驶菜单选档，完成出车、发车、停车及开门；`BUSSIM_HTML` 与 `CHROMIUM_PATH` 可分别指定单文件版和浏览器。

## 6. ops.js

```js
import { MetroOps, headwayAt } from './metro/ops.js';
const ops = new MetroOps(city, { timeOfDay: 8, onEvent: (type, e) => {} });
ops.update(dt, { timeOfDay, focus: {x, z}, wet });   // 每帧调用；dt 上限 0.25 s；离 focus 超过 2.5 km 的列车降频更新
```
- 发车间隔 `headwayAt(hour, lineId)`：早高峰 1、2 号线 3.5 分钟，3、6 号线 4 分钟，10 号线两种停站模式各 6 分钟，其余线路 5 分钟。7–9 号线平峰 7 分钟，早晚过渡期 8 分钟，深夜 10 分钟。`ops.headway(lineId)` 是测算配车后的计划间隔，实测到发受行车风格、客流与联锁影响。默认上限 `METRO_MAX_TRAINS` 按全网早高峰需求加 4 列生成（当前 140 + 4）；显式降低 `maxTrains` 才会因车底不足放大间隔。
- AI 列车：ATO 驾驶，移动闭塞跟驰，按客流决定站停时间（中间站目标 14–28 s，另计关门等耗时）。1–9 号线终点站走剪刀渡线站前折返，10 号线终到清客后返回车底池，按两种停站模式分别发车。1、2 号线可从车辆段出段、回段；其他线在终点站存车线补车/收车（简化）。
- `ops.trains`：`MetroTrain` 列表。字段：`id, lineId, dir, path, d, v, a, state('run'|'dwell'|'layover'), stationId, doors(TrainDoors), doorState{left,right,kLeft,kRight}(物理左右), load, loadRatio, carLoad[6](满载率), aEnd(true = 车 0 在前), mode, isPlayer, atp, dmi, ma`。`summary()` 返回可序列化的摘要；`ops.getTrains()` 返回全部摘要。
- `ops.carPose(train|id, carIdx)` → `{x,y,z(轨面), heading(指向车 0 一端), pitch, roll(右侧下沉为正), bogies, type, cab, len}`。车体底面高度 = 轨面 + 地板高 1.10 − 车厢自身尺寸，由渲染侧处理。
- `ops.doorWorldPos(train, carIdx, doorIdx, side='platform'|'left'|'right')` → `{x,y(地板面),z,h(朝外),open(0..1)}`
- `ops.nextArrivals(stationId, lineId?, dir?)` → `[{trainId, line, dir, eta, arriving, atPlatform, dest, load, track}]`
- `ops.stationPlatformInfo(stationId, lineId?)` → `[{lineId, track, dir, toward, side, y, waiting, train, next, stopPoint, psd}]`
- `ops.waiting[stationId][lineId][dir]`：站台候车人数。
- `ops.metroRoute(fromId, toId)` → `{time, segments:[{type:'ride', lineId, dir, from, to, stations, time, toward} | {type:'transfer', station, fromLine, toLine, time}]}`
- 事件 `onEvent(type, e)`：`arrive{train,station,err,terminal}`、`depart`、`doorsOpen/doorsClose{side}`、`terminal`、`turnback{depTime}`、`skip`、`atpEB{reason}`、`ebRelease`、`doorReject{reason}`、`modeChange`、`inject`、`withdraw`、`toDepot`、`playerSpawn`。最近 200 条保存在 `ops.events`。

### 6.1 玩家列车
```js
const t = ops.addPlayerTrain({ lineId: 1, dir: 1, startStationId, mode: 'CM', atoEfficiency: 0 });   // 停在该站，车门关闭，同股道前后 900 m 内的 AI 列车会被移除
t.ctrl = { lever /* -1..1：负为常用制动比例（B7=-1），正为牵引比例（P4=1）*/, fastBrake, emergency, reverse /* 退行 */,
           doorOpen: 'left'|'right' /* 一次性：相对行进方向 */, doorClose /* 一次性 */, mode: 'ATO'|'CM'|'RM'|'EUM' /* 一次性 */,
           ack /* 一次性：紧急制动缓解（需停车）*/, atoStart /* 一次性：ATO 发车 */, turnback /* 一次性：终点站换端 */ };
t.dmi  // { v, vPermit, vEBI, vCeil, vTarget, dTarget, targetKind, mode, warn, sbi, eb, ebReason, tractionCut, doorEnable{left,right}, doors, inWindow, stopErr,
       //   nextStation, dest, preview('前方限速 45 km/h · 820 m'), ma, maReason, state, depIn, traction/brakeE/brakeAir(kN), current, energy, load, slip, slide, backAllowed }
ops.removePlayerTrain();
```
- CM 模式：车门关闭后推牵引手柄即发车。停在窗口内（±0.5 m）才给门使能，开错侧会被拒绝。越过停车点 25 m 视为跳站。
- ATO 模式：自动开门、按站停时间自动关门，关门后按 `atoStart` 发车。终点站需要发 `turnback` 换端。
- AI 列车会按移动闭塞跟随玩家列车。玩家冒进 MA、超速或行车中开门时 ATP 紧急制动，停车后发 `ack` 缓解。

## 7. 给渲染子代理：要画什么，数据在哪

| 要画的东西 | 数据来源 |
|---|---|
| 隧道（盾构圆形） | `LL.tracks[±]` 中 `y ≤ −6` 且不在车站主体内的点；隧道中心 = 轨面 + 1.55，外径 6.2（内径约 5.5）。车站主体两端到渡线区之间为明挖矩形段：`switches[].s0..s1` 前后，以及 `holds` 中 off < 7 的区段 |
| 钢轨 / 道床 | 股道中心 ±0.7175（轨距 1.435）。地下道床顶面约在轨面 −0.2 |
| 道岔 | `LL.switches[].diagonals[].pts`（斜股中心线）、`toes`、`frogs`、`diamond` |
| 地下车站 | `stationLayout(id).boxes / concourses / platforms(openings) / vertical / gates / entrances.passage`；屏蔽门 `platforms[].psd`（每节 4 门，门宽 1.4）；站台边缘 `edge` |
| 高架站 | city_metro_geo.js 已画站台（v∈±[3.7, 11.4]，站台面高于轨面 1.08）。站厅层在 y=6，楼梯塔连廊见 `entrances[kind='tower'].bridge` |
| 列车 | `ops.trains` + `carPose`（每节车）+ `doorState` / `doorWorldPos` + `carLoad`（车内乘客密度）；`aEnd` 决定哪端 Tc 的司机室在前 |
| PIS 屏 / 手机 | `nextArrivals`、`stationPlatformInfo`、`metroRoute` |
| DMI | `train.dmi` |

## 8. 已知简化
- 中间站没有单渡线 / 存车线。3、4、5 号线没有车辆段，在终点站直接补车、收车。
- 出入段线为双线正线延伸，车辆段内只有咽喉，不建模股道和调车。
- 河床深度为估计值，city 数据中没有水深。
- 站台、楼扶梯为结构化示意数据：尺寸符合规范量级，但不是施工级排布。换乘节点结构 `kind:'node'` 只给包络盒。
- ATP 计算用的保证减速度只计当前坡度，不做前方坡度积分。

## 9. 渲染（render_*.js，B1）

| 文件 | 内容 |
|---|---|
| `render_util.js` | `MB` 合并几何构建器（position/normal/uv/color/emit）、`emitMat()` 发光类别材质、凸多边形裁剪 `convexMinus/polyMinusMany`、程序化纹理（花岗岩/墙板/吊顶/管片/混凝土/扶梯踏步/盲道）、`pinyin()`、`toLayers()`、`LAYER_UG=1` |
| `render_track.js` | 区间：`prepLine()` 断面分类（SURF/TRENCH/BOX/TUBE/HALL/SBOX/ELST），`buildSegment()` 每 250 m 一段：盾构圆隧道（内径 5.5、疏散平台、电缆支架、照明、刚性接触网）、明挖矩形断面、车站端部轨行区、敞口段、钢轨/轨枕/扣件、剪刀渡线、车挡、柔性接触网（地面/高架）、信号机/计轴/应答器、里程标；`metroGroundHoles()` 地面挖洞多边形 |
| `render_station.js` | 地下站（站台层大厅、全高屏蔽门、立柱、吊顶灯带、站名/广告灯箱、PIS、吊牌；站厅并集房间 + 闸机/客服/售票机/安检/栏杆；竖井；换乘斜井；出入口斜井 + 通道），高架站（半高站台门、站名牌、PIS、桥下站厅、闸机、楼扶梯） |
| `render_train.js` | B 型车 6 辆编组几何（车体/前脸/门/内饰/司机室/受电弓/车底设备）、`Gangways` 动态折棚、转向架/轮对/远景车厢/乘客实例几何、列车画布（目的地屏/LCD/LED/广告） |
| `render.js` | `MetroView` 总控、`metroMats()` 共享材质、`metroPermanent()`（World 常驻部分） |

### 9.1 MetroView
```js
import { MetroView } from './metro/render.js';
const view = new MetroView(scene, city, getMetroLayout(city), ops, world, { surfaceOnly: false, maxViews: 6 });
view.update(dt, camera, timeOfDay);     // 每帧，在相机就位之后、render 之前调用
view.dispose();
```
- 流式：地面可见区段（高架/路堤/敞口）相机 650 m 内构建；地下区段仅在地下/过渡模式 420 m 内（或 140 m 内）构建；地下站 340 m、高架站 700 m 内构建；每帧构建预算约 26 ms。敞口段及其相邻区段、出入口亭内开口段为常驻（World 构建）。
- 列车 LOD：270 m 内最多 `maxViews` 列完整外观（每节车 shell+glass 2 次 draw call，门扇/折棚每列 1–2 次）；70 m 内、车内或停站 120 m 内启用内饰（透明车窗、客室、司机室、乘客）；其余 3.2 km 内用全网一个 InstancedMesh 远景车厢。转向架/轮对/乘客为全局 InstancedMesh。
- `surfaceOnly: true`（公交驾驶模式）：不判定地下、不建地下区段/地下站，盖板不丢弃。
- 查询/接口：
  - `trainMesh(train|id)` → `TrainView`（或 null）：`cars[i].grp`（车体组，矩阵 = carPose）、`setHandle(-1..1)` 主控手柄、`setReverser(-1|0|1)`、`setButtonLit(name, on)`（`BUTTONS`：doorOpenL/doorCloseL/doorOpenR/doorCloseR/atoStart/modeSel/vigilance/horn/eb/ack/lights/pantoUp）、`setDMICanvasDrawer(fn(ctx, w=1024, h=384, dmi, train))`（左 56% 为 DMI 屏，右侧为 TCMS 屏；不设则画默认 DMI）、`dmiCanvas`、`cabEye(lead=true)` → `{pos, fwd, car}` 司机视点世界坐标。
  - `stationMesh(id)` → THREE.Group；`setGateOpen(stationId, gateIdx, open)`（`info.gates` 下标，扇门滑入机柜）；`setPISText(stationId, lineId, track, rows=[{dest,text}], toward)`（不调用则每秒按 `ops.stationPlatformInfo` 自动刷新）。
  - 屏蔽门由站台股道上停站列车的车门开度（`ops.doorWorldPos(...).open`）驱动，门头灯在开关门过程中闪烁；车门门灯同理。
  - `debugView({stationId, lineId, where, ...})` → `{pos, look}`；where：platform / concourse / passage / stairsTop / stairsBottom / tunnel / crossover / portal / elevatedTrack / transfer / depot / cabin / cab。
  - `classify(pos)` → `{mode:'surface'|'transition'|'under', k}`；`isUnderground`。

### 9.2 地下模式（World）
- `MetroView.update` 每帧判定相机：地下车站/通道/区间 → `under`；出入口斜井内、区间距洞口 220 m 内 → `transition`；其余 `surface`。
- 相机层：`under` 时 `camera.layers.mask = 2`（只看地下层：区间/车站/列车/玩家化身/地下照明）；`transition` 为 3（两层都看，可从斜井看到天空）；`surface` 为 1。所有地下几何同时在层 0 与层 1。
- `world.setUnderground(info|null)`；`world.isUnderground`：`under` 时雾改为近 40/远 420 的暗雾、背景近黑、暂停地表区块流式加载（不释放已加载区块）、不下雨；`transition` 时雾部分混合、背景保持天空。
- 地下照明：层 1 上的 Hemisphere + Ambient + 一盏无阴影平行光（只在非地面模式开启）；灯带/灯具为自发光（emit），隧道照明亮度烘焙进顶点色。
- 地面挖洞：`World._ground` 用 `metroGroundHoles` 精确裁剪四叉树地面（敞口段外墙外缘、出入口亭楼梯开口）。出入口亭地坪改为环形；亭内开口段（楼梯上半段、侧墙、端面）常驻，斜井深处有盖板，相机 300 m 内由着色器丢弃（此范围内车站已流式构建）。

### 9.3 本轮对 layout.js 的修改
- 出入口通道：楼梯落地后先延伸 6 m 落地平台；若首段折回楼梯斜井下方则从侧面绕行（`detourPassage`）。
- 换乘站：换乘楼扶梯改为沿深层站台纵向布置（顶端在上层岛式站台中部开孔，穿过上层轨行区底板下方，落在深层站台中部两侧），开孔记录增加 `poly`（世界坐标）与 `transfer:true`；`stationLayout().transferRuns` 给出斜井参数；深埋线站厅楼扶梯起点 `g0 ≥ 19.5` 以避让。
- city_metro_geo.js：高架桥面顶改为轨面 −0.55（道床由 metro 渲染）；去掉原先的钢轨条、敞口段暗色板与洞口墙；高架站站台层梁板/站台按 layout 开孔；雨棚补底面。

## 10. 地铁驾驶模式（C2）

| 文件 | 内容 |
|---|---|
| `src/metro_drive.js` | `MetroDriveGame` 模式类（main.js `startMetro(cfg)` 启动；菜单「驾驶地铁」→ `ui.showMetroSetup()`） |
| `drive_core.js` | `DriveSession`（纯逻辑）：主控手柄 P4…0…B7/FB、方向手柄、模式预选、出车检查、警惕装置、时刻表、对标/退行/跳停、终点换端、`MetroScore` 评分、`curve()` 推荐/防护速度曲线 |
| `drive_autopilot.js` | 规则型脚本司机 `scriptDriver` / `stationStep` / `prepare`（测试与截图快进用） |
| `drive_dmi.js` | `drawDMI` / `drawTCMS` / `drawCabScreens`（司机室 1024×384，内部上下翻转以匹配屏幕 UV）/ `drawCurve` |
| `drive_hud.js` + `drive.css` | HUD、触屏操作区、总结页 |
| `drive_audio.js` | `MetroAudio`（VVVF、轮轨、道岔、报警、门、风笛）与 `MetroAnn` 报站文本 |
| `drive_input.js` | 键盘 / 鼠标 / 手柄；`KEYMAP` 为帮助页按键表 |
| `drive_crowd.js` | 当前停站站台的候车/上下车乘客（1 个 InstancedMesh） |

本轮对核心模块的改动：
- `ops.js`：玩家 `ctrl.emergency` 在所有驾驶模式下都触发紧急制动（原来只在 CM 分支），`ctrl.ebReason` 可指定原因（如 `'vigilance'`）；玩家终点换端后按始发站候车人数装载（`_loadOrigin`）；导出 `demandAt(hour)`。
- `signal.js`：`ATO.control()` 记录 `this.vRef / this.binding / this.stopping`（CM 推荐速度用）。
- `render_train.js`：司机室目的地屏罩体压薄贴顶；DMI/TCMS 屏改为立式显示器（倾角 57°，DMI 0.46×0.30 m），`screens.tilt = 1.0`；司机眼点抬高到地板上 1.45 m；按钮重新布置避开屏幕。
- 已知：render.js 的 `defaultDMI`（AI 列车屏幕）没有做上下翻转，在司机室屏上是倒置的；玩家列车由 `drawCabScreens` 绘制，方向正确。

## 10. 步行乘坐（C1）

- `walk.js`（纯 JS）：`stationWalk(LA, sid, city)` → `StationWalk {cells, blockers, gates, portals, kiosks, per, stand(x,z,y,cur), move(...), sample(...), inside(x,y,z), setPortals(fn)}`；`walkSearch(sw, start, isGoal, {step, noEsc, noGates})` 栅格寻路；车厢 `trainStand(ta, tx, open)`、`carToWorld(pose, lx, ly, lz)`、`TRAIN_SEATS`、`seatTaken(train, ci)`、`standingPax(train)`；票价 `fareYuan(km)`、`routeKm(LA,a,b)`、`fareBetween(LA,a,b)`；共享几何 `entranceGateGeom()`、`TOWER`/`towerHeading(e,S)`/`towerPlan(E,e,S)`。
- `passenger_info.js`：列车发车与距下一停车点 380 m 内的车内报站，供驾驶/漫游音频和 LCD 共用。发车 6 秒、进站 7 秒后恢复线路图；按模拟时间推进，远景、静音不影响时序。
- `announce.js`：`MetroAnnouncer`（中英字幕 + Announcer TTS + audio.js 新增提示音 `playMetroChime/playMetroDoorOpen/playMetroDoorWarn/playMetroGateOk/playMetroGateErr`，环境声 `setMetroAmbience({k, speed, inside, tunnel, curve})`）。
- layout.js 本轮修改：
  - 高架站付费区半长 20 → 25（闸机线原先压在楼梯底端）。
  - 出入口通道：穿越其他出入口斜井、或非末段折回车站主体时，用 1 m 栅格 A* 重新布线（`avoidShafts`）；楼梯落在主体设备区（站厅以外）时沿主体内通道接到站厅端部。
  - `entrances[].closed`：几何上无法布置的出入口标记为暂停使用（`well` 斜井压在站台楼扶梯开孔上、`outside` 斜井口落在站厅外、`landing` 落地平台伸进站厅、`loop` 通道折回本斜井下方）。暂停的出入口不连步行图、自检跳过；渲染只保留亭内开口段 + 围栏。当前 26/173 个，每站至少 1 个开放。
- render_station.js：入口闸机组、斜井口在站厅墙开洞、通道贴墙段裁切（站厅墙只在通道末段接入处开洞）、客服中心标识正读、PIS 正读、楼梯/扶梯间隔板、扶梯末端地坪、高架站台花岗岩铺装 / 雨棚吊顶 / 楼梯塔内部（门厅、折返楼梯、二层楼板）与站厅玻璃幕墙门洞；city_metro_geo.js 楼梯塔改为带门洞的玻璃墙。
- render.js：`debugView('passage')` 取最长一段通道的中线（原先 E 为空时退回站台视角）；`classify` 出入口斜井判定加高度条件（深层站台在斜井投影下方时不再误判为 transition）。

## 11. 集成修整（D）

- `layout.js`：`refineEntrances(city)`（`city.js` 在 `buildBus` 之后、`buildLots` 之前调用）用 `planKiosk()`（出入口亭楼梯/通道规划的无副作用版本，`stationLayoutOf` 也改为调用它）检验出入口，替换暂停使用的出入口并补足数量（普通站 4、换乘站 6），候选点来自 `city_metro.js` 的 `S._cands`（不可枚举，用后删除）。报告在 `city.metro.entranceRefine`（不可枚举）：`{removed, added, ms}`。`stationLayout(id)._per`（不可枚举）为各线局部坐标系与站厅参数。`MetroLayout` 会接管 `refineEntrances` 已建好的线路布置（`M._laLines`）。实时统计见 `docs/METRO_NETWORK.md`。
- 分步构建：`render_track.js` 的 `buildSegmentSteps()`、`render_station.js` 的 `buildUndergroundStationSteps()` / `buildElevatedStationSteps()` 为生成器（`yield` 处可暂停，yield 值为步骤名）；原同步函数保留（`runSteps()` 包装）。`MetroView` 每帧在 `opts.buildMs`（默认 5 ms）预算内推进一个构建任务，按距离减行进方向前瞻排序；`stats.worstStep` 记录最慢一步。`update(..., force=true)` / `prime()` 仍同步建完。
- `TrainView.setDMICanvasDrawer(fn)`：`fn` 返回 `false` 表示本帧没有重绘，此时不重新上传 DMI 纹理。司机室屏幕网格的 UV 已同时做左右、上下校正，drawer 按正常方向绘制（`drawCabScreens` 去掉了上下翻转，AI 列车的 `defaultDMI` 也因此正读）。
- `render_train.js`：客室端墙 LED 条屏、门上 LCD、广告框的 u 方向改为观察者右手侧递增（原先左右镜像）。
- `render_train.js`：门上 LCD 屏改型（原版上沿穿入斜顶被遮挡，仅底部 ~1/4 可见）：整屏压到吊顶下方（下沿 y=2.97 / 外缘 x=±1.30，上沿 y=3.09 / 内缘 x=±0.93，均在斜顶之下），屏面向乘客侧下倾（法线 ≈ (∓0.31, -0.95, 0)），底板与端盖随屏面封闭；从站立/坐姿视线可见整幅线路图（渲染核查见 `tools/lcd_shoot.mjs`）。

### 2026121701：动态客流（网页）
- `MetroOps`、`DriveSession` 与漫游的 `MetroRide` 使用本场景同一个 OD 账本；`ops.waiting[stationId][lineId][dir]` 是只读查询，不能再写入虚拟候车人数。实际股道人数用 `ops.platformWaiting(stationId,lineId,track)`（终点两股道不重复计数）。
- 绑定实际车组及整趟停站表，只有正确侧车门全开才记交易。停车不开门/快车跨过不停站都不会上下客；到终点清客、换端后按下一方向重新乘车。驾驶员开错侧门不会扣站台人数。同一笔交易立即记入队列/载客/换乘；过门动画和滞站时长取其实际人数，不另算客流。车门完全开启时每4秒接受一次新到旅客，关门前3秒不再续登。
- `train.summary()` 附带 `seated`、`standing`、`capacity`；六节 B 型编组座位数为 42+48+48+48+48+42=276，AW3 物理容量 1440，AW2 额定 1240。玩家本人占位但不作为有 OD 的 NPC 加进全城经营统计。远车继续逻辑运营，不根据镜头复制乘客；近景实例与碰撞共用座位排列，站立高负载部分抽样显示。
- 全城实时物理地铁存在时，停用时刻表抽象地铁车辆，避免双计。中途撤掉车组时，未到达的旅客在当前停站（区间中则取上一服务站）重新规划；不作到达目的地统计。地铁驾驶按 1× 游戏实钟；乘坐/漫游由同场景公交运营时钟统一推进。
- 压力回归（受控 OD）: `node tests/flow-metro.test.mjs`。离线触屏实际入口: `BUSSIM_HTML=/path/to/index.html CHROMIUM_PATH=/path/to/chromium node tests/flow-metro-browser.mjs`。
