# 城市公交模拟 — 模块契约 (所有子代理必须严格遵守)

技术栈：Vite + three@0.170 (ES modules, `import * as THREE from 'three'`)，纯原生 JS，无其他依赖。
不得下载任何音频/模型/纹理资源；一切几何体、纹理(CanvasTexture)、声音(WebAudio 合成)、语音(Web Speech API speechSynthesis, zh-CN) 均程序化生成。
文件全部放在 `src/`。每个模块只写自己负责的文件。代码注释中文/英文均可。

## 坐标系与约定（极其重要）
- Three.js，y 轴向上，地面为 x-z 平面，单位米。
- 朝向角 `h`（弧度）：前向 `f = (sin h, 0, cos h)`；右向 `r = (-cos h, 0, sin h)`。
  对于方向向量 d=(dx,dz)，右法线为 `(-dz, dx)`。
- 中国规则：靠右行驶，左舵（驾驶座在车辆左前方），**车门在车辆右侧**。
- 车辆模型局部坐标：车头朝 **+z**，车辆右侧为 **局部 -x**，左侧为 +x。驾驶座位于 +x 侧前部，车门位于 -x 侧。
- 物体 `rotation.y = h` 时局部 +z 与前向 f 一致（Three.js 绕 y 旋转 h：+z→(sin h,0,cos h)，正确）。
- 地图不得镜像：渲染时不要对任何 scale 取负值。城市 x 向东，z 向南 (相机俯视小地图时 x 向右，z 向下)。
- 速度单位：内部 m/s；显示 km/h。

## 1. src/city.js （城市数据，纯数据+几何辅助，不依赖 three）
```js
export function buildCity(seed = 20261029) -> City
```
City:
- `nodes[]`: `{id, x, z, signal:boolean, edges:[edgeId...]}` 路口。地图约 1600m×1600m，不规则（非对称、非镜像），有主干道/次干道/支路层次，部分支路断头/错位。
- `edges[]`: `{id, a, b, cls:'arterial'|'secondary'|'branch', lanes, laneWidth, median, speedLimit, busLane, name, length, dir:{x,z}}`
  - arterial 主干道：每向 3 车道，laneWidth 3.5，median 2（有绿化隔离带），限速 60，busLane=true（最外侧车道为公交专用道），车流大。
  - secondary 次干道：每向 2 车道，3.25，median 0.3（双黄实线），限速 50。
  - branch 支路：每向 1 车道，3.0，median 0.15（单黄虚线），限速 30，可能有路边停车、坑洼标记 `rough:true`。
  - `dir` 为 a→b 单位方向。双向通行。
- `laneCenter(edge, dirSign, laneIdx, s)` → `{x, z, h}`；dirSign=+1 表示 a→b，-1 表示 b→a；laneIdx 0 = 最内侧(靠中线)，lanes-1 = 最外侧(靠路边)；s 为沿行驶方向自路段起点(含路口退让距离)的距离。
  横向偏移 = median/2 + (laneIdx+0.5)*laneWidth，沿行驶方向的右法线。
- `edgeHalfWidth(edge)` = median/2 + lanes*laneWidth（单侧）。
- `nodeRadius(node)`：路口退让距离（停止线距路口中心的距离）。路段可用长度为 length - 两端 nodeRadius；`laneCenter` 的 s 从停止线后算起，范围 [0, usableLength(edge)]。
- `usableLength(edge)`。
- `turnCurve(nodeId, inEdge, inDir, inLane, outEdge, outDir, outLane)` → 点数组 `[{x,z,h}]`（二次贝塞尔，约 12 点），以及 `turnType(...)` → 'straight'|'left'|'right'|'uturn'。
- `stops[]`: `{id, name, edge, dirSign, s, x, z, h, lines:[lineId], bay:boolean}`；站点位于最外侧车道之外的路边，x/z 为站台中心（车辆停靠点为最外侧车道中心，s 处）。站名为中文（如“人民广场”“市第一医院”“科技园东门”）。
  每站 `zone`: 'cbd'|'residential'|'school'|'hospital'|'station'|'park'|'industrial'|'mall'，用于客流。
- `lines[]`: `{id, name, type, color, legs:[{edge, dirSign}], stops:[stopId], loop:boolean, headway}`
  - type: 'normal'(≥15 条，如 "1路"…"28路")，'express'(快线 如 "快1""快2"，只停大站，多走主干道)，'night'(夜班 "N1")，'tourist'(旅游观光 "游1")，'community'(社区微循环 "社区3"，走支路，适合8m车)，'bridge'(高峰专线 "高峰快线")。
  - legs 为连续路段序列（首尾相连），线路往返：除 loop 外，回程为 legs 反向。
  - `routeGeometry(line, reverse=false)` → `{points:[{x,z,h,s,edge,dirSign,lane,node?}], stopAt:[{stopId, s}], length}`：沿最外侧车道的整条线路折线（含路口转弯曲线），用于 AI 公交、导航、玩家路线引导。
- `zones[]`: `{x,z,r,type}`；`buildingLots[]`: `{x,z,w,d,h,type,rot}`（沿街不与道路重叠的建筑地块，含高层/住宅/商铺/学校/医院等）；`crosswalks[]`: `{node, edge, x,z,h,width,len}`；`parks[]`。
- `nearestLane(x, z)` → `{edge, dirSign, laneIdx, s, lateral, dist, onRoad:boolean, inJunction:nodeId|null, crossedSolid:boolean(是否位于实线/隔离带区域), busLane:boolean}` —— 用于违章判定和 AI。需要网格空间索引保证快速。
- `findPath(fromNode, toNode)` A* → edge 序列 `[{edge, dirSign}]`（AI 社会车辆随机路线用）。

## 2. src/world.js （城市渲染）
```js
export class World { constructor(scene, city, quality); update(dt, env); setQuality(q); }
```
- 渲染道路（沥青纹理、车道线：白虚线、实线、双黄线、停止线、斑马线、公交专用道黄色“公交专用”文字与黄色实/虚线、导向箭头），人行道路缘石、隔离带绿化、行道树、路灯（夜晚亮）、建筑（窗户纹理，夜晚窗户发光 emissive）、公园、站台（雨棚、站牌：显示站名+途经线路，CanvasTexture）、红绿灯杆（每个 signal 路口每个进口方向一组：红/黄/绿灯 + 数字倒计时屏 CanvasTexture）。
- 必须用 InstancedMesh/合并几何保证手机性能。quality: 'low'|'medium'|'high'（影响阴影、建筑细节、树数量、像素比由 main 控制）。
- `env = {timeOfDay(0-24), weather:'clear'|'cloudy'|'rain'|'fog', signals: SignalSystem}`：控制天空色、雾、太阳/月光、路灯、窗灯、雨（粒子，跟随相机，`world.setCameraTarget(vec3)`）、湿地面（roughness/反光）。
- 每帧根据 `signals.getState(nodeId, edgeId)` 更新灯色与倒计时。

## 3. src/signals.js （信号灯，属于 traffic 模块作者）
```js
export class SignalSystem { constructor(city); update(dt); getState(nodeId, inEdgeId) -> {color:'green'|'yellow'|'red', remain:秒(整数显示用), leftArrow?} }
```
两相位（按进口道方向分组：与节点第一条边近似平行的为 A 组，其余 B 组），绿 25-40s（主干道更长）、黄 3s、全红 2s；各路口偏移不同。非 signal 路口返回 null（让行规则）。

## 4. src/vehicles.js （车辆建模，Bus 模型 + 社会车辆模型）
```js
export const BUS_TYPES = { b12:{name:'12米纯电动', length:12, width:2.55, height:3.2, wheelbase:5.9, mass:12500, maxPassengers:90, seats:30, doors:2, maxPower:200kW...}, b10:{...10.5m, doors 2}, b8:{...8m, doors 1 or 2, 社区巴士} }
export function createBusMesh(typeKey, livery:{color, lineName}) -> THREE.Group
```
返回 group.userData:
- `doors: [{mesh(或两扇), side:'right', localZ, open(t 0..1) 函数}]` → 实现 `group.userData.setDoor(i, t)`（0 关 1 开，折叠/外摆塞拉门动画）。
- `setWheels(steerAngle, rollDist)`；`setLights({head, brake, turnL, turnR, hazard, interior, reverse})`；`setDisplay(text)`（前/侧/后 LED 线路牌 CanvasTexture，橙色点阵风格）。
- `driverEye: Vector3`（局部坐标，驾驶员眼点，在 +x 侧前部）；`steeringWheel` 对象(可转动)；`dashboard` 区域。
- 精细建模：低地板车身、大面积车窗、前挡、后视镜(外后视镜伸出)、车顶电池仓、空调、充电口、轮拱与轮毂、车灯；**内饰**：座椅(蓝/灰排列)、扶手杆(黄色竖杆+横杆)、拉环、地板、方向盘、仪表台、投币箱/刷卡机、驾驶舱隔离门、前门后门台阶、下车铃按钮、车内LED屏、顶灯。
- 社会车辆：`createCarMesh(kind)` kind: 'sedan'|'suv'|'taxi'|'van'|'truck'|'mpv'，随机颜色，带车灯接口同上 `setLights`；`createBikeMesh(kind)` 'bicycle'|'ebike'（含骑手）；`createPedestrianMesh(seed)` 简易人形（头/躯干/四肢，可做行走摆臂 `userData.walk(phase)`，携带物品/雨伞随机）。全部低多边形但比例真实。

## 5. src/physics.js （玩家公交物理，属于 vehicles 作者）
```js
export class BusPhysics { constructor(typeDef); reset(x,z,h); step(dt, input, env) ; }
```
- input: `{throttle 0..1, brake 0..1, steer -1..1 (负=左, 正=右), handbrake:bool, gear:'D'|'N'|'R'}`
- env: `{grip(干1.0/湿0.7), slope?, loadMass(kg 乘客总重), rough:boolean}`
- 状态：`x,z,h, speed(m/s，带符号), yawRate, steerAngle(真实前轮角，带转向速率限制), lateralVel, accel(纵向加速度, 给乘客舒适度评分), motorRpm, motorLoad(-1..1, 负为能量回收), regen`
- 自行车模型（动力学：轮胎侧偏刚度、低速运动学融合，防止低速抖动），电机扭矩曲线（恒扭矩→恒功率），能量回收（松油门减速）、空气阻力、滚阻、质量随载客变化、雨天抓地降低、ABS 简化、驻车。手感：12m 车转弯半径约 11m，慢而稳；8m 灵活。
- 碰撞：`collideWith(obbList)` 给出简单 OBB 碰撞响应（用于与车辆/建筑/路缘），返回碰撞强度。

## 6. src/audio.js
```js
export class BusAudio { constructor(); unlock() (用户手势后调用); setMaster(v); setEnabled(cat, bool);
  update({speed, motorLoad, motorRpm, regen, doorsMoving, indicator:bool, raining, inside:boolean, wind});
  playDoorOpen(); playDoorClose(); playBell(); playHorn(on:boolean) (按住持续); playIndicatorTick(); playCollision(strength); playBrakeHiss(); playChime(); hornAt(x,z, listenerPos) (AI 鸣笛，带衰减); playRain(on) ;
}
export class Announcer { constructor(); say(text, {priority}); announceArrive(stopName, lineName, nextStop, transfers:[...]); announceNext(stopName); announceDepart(); announceTerminal(); announceDoorClosing(); setVoice(enabled) }
```
- 全部 WebAudio 合成：永磁同步电机高频啸叫（随转速升高的多谐音 + 逆变器载波开关噪声/PWM 音调，加速时有特征"呜"声，能量回收时音色变化），风噪（带通滤波噪声随速度²），胎噪，路面颠簸，转向灯“嗒嗒”，开关门气泵“嘶—”+ 门铃“嘀嘀嘀”警示音，下车铃“叮咚”，电喇叭（双音调 420/500Hz 方波失真），雨声，碰撞声，刷卡“嘀”声。车内/车外视角不同滤波。
- 报站：先播一段合成提示音（chime），再用 speechSynthesis(zh-CN) 播报，格式例：“乘客您好，XX路，开往YY方向，前方到站：ZZ，下车的乘客请做好准备，请从后门下车”；到站：“ZZ站到了，请您从后门下车，上车的乘客请往里走”；起步：“车辆起步，请站稳扶好”；关门：“车门即将关闭”。无语音引擎时降级为屏幕字幕（通过回调 `onSubtitle(text)`）。

## 7. src/traffic.js + src/passengers.js
```js
export class Traffic { constructor(scene, city, signals, settings); update(dt, ctx); getObstacles() -> [{x,z,h,len,wid,speed,kind}]; setDensity(0..2); }
// ctx = {player:{x,z,h,speed,len,wid, lights}, timeOfDay, weather, grip, audio(BusAudio), passengers(PassengerSystem), onEvent(e)}
export class PassengerSystem { constructor(scene, city, settings); update(dt, ctx); boardAt(stop, bus) ; ... }
```
Traffic:
- 社会车辆（数量随时段/设置/道路等级：主干道多），沿 lane 行驶，路口按 findPath 转弯，IDM 跟车模型，MOBIL 式变道（受实线约束：路口前 30m 禁止变道；变道需打灯 1.5s 并平滑横移 3s），不进入公交专用道（出租车除外偶尔），遵守信号（停止线停车、排队），无信号路口让行，礼让斑马线行人。
- 性格 `personality`: 'aggressive'(期望速度 +15%、小车距、抢黄灯、偶尔冲刚变红的灯、频繁变道、急加速)，'calm'(-10%、大车距、黄灯必停、礼让)，'normal'。
- 对玩家反应：玩家挡道/绿灯不走 >3s 时鸣笛(`audio.hornAt`)，闪远光；被玩家加塞时急刹+鸣笛。
- AI 公交车：使用 vehicles.createBusMesh，按 `routeGeometry` 沿线路行驶，到站减速停靠最外侧车道/港湾，开门（动画）上下客（调用 passengers），关门起步，打转向灯出站；遵守信号；与玩家同线路或不同线路；按 headway 发车。
- 非机动车：在最外侧车道右缘/非机动车道行驶的自行车、电动车（电动车性格可能闯灯）。
- 行人：人行道上行走，在路口斑马线按信号过街（行人绿灯=该方向车辆绿灯时平行方向可走），雨天打伞。
- 所有障碍物通过 getObstacles() 提供给玩家碰撞与违章判定（如撞人）。
PassengerSystem:
- 每站候车人群（在站台上排队排列的行人模型，数量受 LOD 限制），到达率 = 基础 × zone 时段曲线(早高峰 7-9 居民区→CBD，晚高峰 17-19 反向，学校 7:30/16:30，医院上午，商场晚上/周末，夜间极少) × 设置“客流倍率”。
- 每位乘客有目标线路集合（站点 lines 的子集，等待特定线路，**不是所有人都上同一辆车**），目的站；车到站时只有乘该线路的人上车；赶车：车辆停靠时部分乘客从附近奔跑过来；车满(超载)则剩余乘客不上；开走后错过的乘客继续等或离开（等待过久离开）。
- 车上乘客：到目的站前一站按铃（`onEvent({type:'bell'})`），车停靠开门后下车（从后门 -x 侧走出），上车从前门。上下客按人数耗时（每人约 1.2-2s，前后门并行）。
- 接口：`PassengerSystem.waitingAt(stopId, lineId)`、`busArrive(bus, stopId, lineId)`、`busDoors(bus, open:boolean)`、`busDepart(bus)`，`bus` 对象需提供 `{id, lineId, passengers:[], capacity, x,z,h, doorWorldPos(i)}`。
- `onboardStats(bus)` → `{count, wantStop:boolean(有人按铃或下站有人下)}`。

## 8. UI/主程序 (index.html, src/main.js, src/ui.js, src/style.css, src/game.js)
- 游戏风格 UI：深色半透明面板、霓虹蓝/橙强调色、大按钮、主菜单（开始运营/线路选择/车型选择/难度/设置），HUD（速度表、限速牌、档位、电量、时间、天气、下一站、站牌信息、线路走向条、评分、违章提示、小地图导航+路线箭头、信号倒计时提示、乘客数/满载率），暂停菜单，结算面板。
- 设置：画质(低/中/高 + 自动)、渲染分辨率、阴影、视距、音量(主/引擎/环境/语音)、语音报站开关、客流倍率、交通密度、天气(自动/晴/阴/雨/雾)、时间(自动流逝/固定时段/流速)、难度、控制方式（键盘/触屏、灵敏度）、单位、显示 FPS。保存在 localStorage。
- 全屏按钮（Fullscreen API，iOS 降级）。
- 手机：横屏布局（竖屏提示旋转），触屏方向盘/滑杆转向、油门/刹车踏板按钮、开门/关门/转向灯/喇叭/视角按钮；使用 `pointer events`，多点触控；`viewport-fit=cover`、安全区。
- 电脑键盘：W/↑ 油门，S/↓ 刹车（停车后按住为倒档需切 R），A/D 转向，Q/E 左右转向灯，Z 双闪，O 前门/开关门，P 后门，Space 喇叭，H 远光，C 切视角（驾驶位/车外跟随/车门侧/自由），R 切换 D/R，N 空档，F 手刹，M 地图，Esc 暂停。
- 视角：驾驶员视角（看到内饰、仪表、方向盘转动）、车外跟随、俯视。
- 难度：简单（无超速罚款、转向灯不严格、红灯仅提示、碰撞宽松）、普通、困难（严格转向灯、压实线、超速 5% 即罚、舒适度严格、准点要求）。
- **飞站规则**：无论难度，若该站无人候车（等待该线路的人数为 0）且车上无人按铃/无人在该站下车，可直接通过不扣分；否则漏站扣分。
- 评分：准点、乘客舒适（纵向/横向加速度）、违章（超速、闯红灯、压实线、未打灯转弯/变道、占用对向车道、碰撞、开门行驶、停靠距站台过远）、乘客满意度，实时显示扣分弹出。正常驾驶超过停稳阈值时拒绝开门请求，不扣分，也不代替司机刹车；停稳后需要重新按键。

## 9. 游戏模式（v2）

主菜单入口与模式类（均由 `src/main.js` 创建，同一时刻只存在一个；城市数据 `buildCity()` 只生成一次，各模式复用）：

| 菜单 | 启动函数 | 模式类 | 说明 |
|---|---|---|---|
| 开始运营 | `start(cfg)` | `Game`（`src/game.js`） | 公交驾驶（第 8 节） |
| 游览城市 | `startExplore()` | `ExploreGame`（`src/explore.js` + `src/explore/`） | 步行 / 共享单车 / 召唤车辆驾驶 / 乘公交 / 乘地铁，见 `docs/EXPLORE.md` |
| 模拟乘坐 | `startExplore(rideCfg)` | `ExploreGame`（带 `ride` 配置） | 以乘客身份坐完一条公交线路 |
| 驾驶地铁 | `startMetro(cfg)` | `MetroDriveGame`（`src/metro_drive.js` + `src/metro/drive_*.js`） | 地铁驾驶（CM 默认，可切 ATO / RM），见 `docs/METRO_DRIVE.md` |

模式类约定接口：`constructor(opts)`、`frame()`（`renderer.setAnimationLoop`）、`resize()`、`applyRenderSettings()`、`onSettingsChanged(k, v)`、`dispose()`。`dispose()` 必须：停止动画循环；移除自己加到 window / document / 画布上的事件监听；释放场景内非共享的几何体、材质、贴图（模块级缓存用 `userData.shared = true` 标记，如 `vehicles.js` 的 `geo()` / `mat()`，可用 `disposeObject3D()`）；释放 World（含太阳阴影贴图）与 MetroView。`node tools/mode_cycle.mjs` 检查各模式进出后 `renderer.info.memory` 回到稳定值。

地铁核心模块（`src/metro/`：布置、动力学、信号、运营、渲染、步行、驾驶）接口见 `src/metro/API.md`；规划与实现概况见 `docs/METRO_PLAN.md`。调试入口 `window.__bussim = { game, explore, metro, start, startExplore, startMetro, quitToMenu, city, renderer, ui, THREE }`。

## 10. 第 5 轮新增字段（大都市圈扩建）

- 边：`e.urbanLink`（城内骨架联络路，公交寻路不按郊外惩罚）、`e.brt`（BRT 走廊）、`e.ramp` / `e.route`（匝道 / 高速编号）。
- 站：`stop.brt`、`stop.bay`。线路类型新增 `brt`。
- 城市：`city.interchanges[{id,x,z,y,ramps}]`、`city.motorwayNotes`、`city.buildTimes`。
- `traffic.js` 额外导出 `isMotorway(e)`；智能体新增 `_mLead`（合流虚拟前车）、`lcCarry`（跨节点换道）。`_place / _updateLaneAgent / _updateTurnAgent / _nextLeg / probe` 签名不变。
- 详见 `docs/ROUND5_METROPOLIS.md`。
