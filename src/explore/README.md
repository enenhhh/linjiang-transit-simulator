# 游览模式（src/explore/）

`src/explore.js` 的 `ExploreGame` 是总控（对 main.js 的接口不变：`constructor / frame / resize / applyRenderSettings / onSettingsChanged / dispose / exit`）。玩法拆在本目录：

| 文件 | 内容 |
| --- | --- |
| `states.js` | 状态基类 `PlayerState` |
| `state_foot.js` | 步行 `onFoot`：加减速、转身、走/跑/慢走、台阶、碰撞、斑马线占用、站台候车、互动扫描 |
| `state_bike.js` | 共享单车 `cycling`：扫码解锁 → 上车 → `BikePhysics` → 还车/路边停放 |
| `state_drive.js` | 驾驶 `driving`：上下车过渡、`BusPhysics` + `CAR_TYPES`、P/R/N/D、灯光、碰撞、闯红灯提示、三种视角 |
| `state_bus.js` | 乘公交 `busPassenger`：前门刷卡、车内走动/坐下、惯性晃动、按铃、后门下车、报站、车内 LED |
| `state_metro.js` | 乘地铁 `metroPassenger`：薄壳，逻辑委托给 `G.metroHook`（= `MetroRide`） |
| `metro_ride.js` | `MetroRide`：步行乘地铁全过程（站内步行、闸机计费、候车、上下车、车内走动/坐下、报站、快进、导航指引、室内相机） |
| `camera.js` | `ExploreCamera`：第三人称（建筑遮挡拉近）、第一人称、追尾、车上固定点；切换时 `blend()` 平滑过渡 |
| `input.js` | `ExploreInput`：键盘、拖动/滚轮、触屏摇杆/按住按钮、手柄（`readGamepad`，在 `../input.js`） |
| `hud.js` / `explore.css` / `panels.js` | HUD、小地图、提示、站台面板、帮助、暂停、手机“出行”页 |
| `world_query.js` | `WorldQuery`：地面类型与高度、静态碰撞、相机射线、斑马线/站点/地铁出入口查询（纯 JS） |
| `docks.js` | `ShareBikeDocks`：共享单车停放点生成、取还车、实例化渲染 |
| `summon.js` | `findSummonSpot()`：召唤车辆的路边停车点（纯 JS） |
| `quality.js` | `AutoQuality`：与 Game 相同的自动画质规则 |

## 状态机

`G.setState(name, args)` 依次调用 `prev.exit(next, args)`、`next.enter(prev, args)`。每帧顺序：

```
input.poll → state.look(dx, dy, wheel) → state.update(dt, phoneOpen)
→ signals / world → traffic.update({player: state.playerObstacle()}) → passengers.update
→ state.updateAudio(dt) → state.updateCamera(dt)
HUD（每 0.12 s）：hudStatus() prompts() rightPanel() topPanel() pedSignal() driveHud()
```

离散动作（按键 / 触屏按钮 / 手柄）都走 `G.action(name, payload)`，先处理全局动作（pause / phone / help / summon），其余交给 `state.action()`。动作名见 `input.js` 的 `KEY_ACTIONS`。

`playerObstacle()` 返回交给 traffic 的玩家描述 `{x, z, h, speed, len, wid, ped?, noHash?, indicator?}`：
- `ped: true` 时 AI 把玩家当行人处理（横向容差更大、迎面也停车，见 `traffic.probe`）。
- `noHash: true` 时玩家不进入 AI 的空间哈希（在车厢/站厅内）。

共享数据：`G.player {x, z, y, h, v, kx, kz, stagger, phase}`、`G.avatar`（`createPlayerAvatar`，`userData.animate({mode:'walk'|'ride'|'sit'|'idle', ...})`）、`G.xcam`、`G.wq`、`G.hud`、`G.traffic`、`G.passengers`、`G.signals`、`G.world`、`G.scene`。

## 步行乘地铁（MetroRide，src/explore/metro_ride.js）

- **进站无传送**：`WorldQuery` 给每个出入口亭 / 高架站楼梯塔建了碰撞体（`pushOutMetro`）和入口触发区（`metroEntryAt`）。步行走进亭子开口（或塔门）时 `OnFootState` 调 `G.enterMetroStation(sid, idx, {walk:true})` 切到 `metroPassenger`，位置不变；从出入口走回街面（`exit` 单元）时 `leave()` 回到 `onFoot`。
- **可行走区域**：`src/metro/walk.js` 的 `StationWalk`（每站缓存）。由“地面单元（矩形，可带楼梯踏步 / 扶梯纵断面）+ 障碍（立柱、座椅、闸机机柜/扇门、楼扶梯开孔与侧板、斜井外壁、站厅外墙…）”组成，尺寸与 `render_station.js` 一致。角色是半径 0.22 m 的圆，圆心与圆周 8 点都要落在同一高度附近的单元上（`stand`），移动用 `move()`（不通过时沿轴向 / 斜向滑动）。扶梯单元自动运送；楼梯按踏步高度逐级变化。屏蔽门门洞单元 `portal` 只在列车停稳且该侧车门全开时启用。
- **列车内**：位置存为车厢坐标 `ta`（距 A 端车头）/ `tx`（横向，+ 为物理左侧），每帧用 `ops.carPose` 换算世界坐标（`carToWorld`）。可走到其他车厢（贯通道宽 ±0.76 m）、坐空座位（与 render.js 的乘客实例同一伪随机序列避开已坐座位）、靠近扶杆自动扶稳，否则加减速时有惯性漂移。开门后横向走出车门即回到站台。终点站清客时自动走到最近车门下车。
- **闸机**：站厅闸机线 + 楼梯直落付费区时的入口闸机（4 通道，`entranceGateGeom()`）。E 刷卡 → `metroView.setGateOpen` 打开扇门、扇门碰撞取消，通过后关闭；未穿闸不计费，实际出站时按 `fareBetween`（线网最短里程，北京地铁式计程：6 km 2 元…）扣费。
- **时间**：`G.metroTimeScale`（MetroRide 设置）：站台按住 T（或触屏“快速等待”）×30 推进运营，列车接近时自动恢复；车内按住 T 快进到下一站（进站前 150 m 降到 ×4）。`ExploreGame.update` 先按 ≤0.2 s 子步更新 `metroOps`，再更新玩家（车内位姿与列车同帧）。
- **导航**：城市通选中含地铁的方案后，地面 HUD 按实际上下车顺序指向公交站、进站口和出站后的接驳点；站内用 `walkSearch` / 步行图给出方向箭头（闸机 / 楼扶梯 / 站台方向 / 换乘 / 出口），车内显示“还有 N 站”和下车提示。坐过站后从实际下车站重算地铁段，保留出站接驳。
- **相机**：站内第三人称沿视线反向步进，离开室内体积（`StationWalk.inside`）或进入亭体/楼梯塔/高架站体就拉近，<0.9 m 自动切第一人称；车内默认第一人称（V 切换），第三人称相机限制在车厢内。
- **自动行走**（测试 / 截图，也可作寻路）：`G.metroHook.autoTo({kind:'platform', lineId, dir} | {kind:'exit', label} | {kind:'board', dir} | {kind:'alight'}, {done})`。
- **测试**：`node test/metro_ride_check.mjs`（全站连通性 + 不刷卡无法进入付费区、票价、错过关门、换乘、终点清客、高架站）；截图 `node tools/metro_ride_shoot.mjs [outDir] [ride|elevated|passage]`。

### 城市通 / 小地图
`TransitPhone` 已传 `getMetro` / `getTimeOfDay`；HUD 小地图传 `metro: true`（线路 + 出入口 M 图标由 Minimap 绘制，HUD 自绘的 M 已移除）。

## 与其他模块的改动点

- `traffic.js`：`probe` 把 `ped:true` 的玩家当行人；`extraObstacles`（玩家停放的车）；`setPlayerCrosswalk(key)`；`noHash`。
- `passengers.js`：玩家乘客 `setPlayerWait / playerWaitsFor / setPlayerHold / playerBoard / playerAlight / playerBell / nearPeds`，`waitingAt` 计入玩家，`busDwellDone` 在玩家走向车门或按铃下车时等待。
- `vehicles.js`：`CAR_TYPES`、`createPlayerAvatar`、`createShareBikeMesh`、`shareBikeInstGeometry`、`createPlayerCarMesh`、`bakeVertexColorGeometry`；AI 行人 `walk()` 摆幅随步速变化（不增加网格数）。
- `physics.js`：追加 `BikePhysics`（公交物理未改）。
- `transit_phone.js`：`opts.services {render(), onAction(name, dataset)}` 注入“出行”页；`openTab(tab)`。
- `input.js`：追加 `readGamepad()`。
- `main.js`：设置变更转发给 `explore.onSettingsChanged`。

## 城市通（手机）接入地铁（给下一轮）

`TransitPhone` 新增两个可选构造参数，不传时只显示静态地铁线网（来自 `city.metro`），导航按估算时间出方案：

```js
this.phone = new TransitPhone(this.ui.root, this.city, {
  ...原有参数,
  getMetro: () => (this.metroOps ? { ops: this.metroOps, layout: this.metroOps.layout } : null),  // 每次刷新（1.5 s）调用
  getTimeOfDay: () => this.tod,     // 可选：游戏时钟小时；缺省用 ops.hour，再缺省用系统时间
});
```

- 手机只读 `ops.trains`（`path.pointAt(d)` 取位置/朝向）、`ops.nextArrivals`、`ops.metroRoute`、`ops.headway`、`ops.lines.get(id).ref[dir].stopArr`（首末班推算），不调用 `update`，也不自己创建 MetroOps。
- “出行”页最上面的“附近地铁站”卡片由手机自己生成（拼在 `services.render()` 前面），`servicesHTML` 不需要改。
- 地图、规划用的纯数据在 `src/transit_plan.js`（`metroNet / planTrips / stationInfo / nearestEntrances / firstLastAt`），node 可测：`node test/phone_route_check.mjs`。
- 城市通和实际运营共用始发时段 06:00–23:00（`METRO_SERVICE`）。停运后不再始发或折返，已开出的末班车继续到终点，手机按实际在途车显示和规划。

小地图：`Minimap.draw(ctx, w, h, big, opt)` 新增可选参数 `opt.metro`，取值为 `true` 或 `{lines, entrances, alpha}`，用来淡显地铁线和出入口“M”图标。不传时画面与原来一致。`hud.drawMap` 自己已经画了 `opt.ents`；接线时传 `metro: { entrances: false }` 只画线，或者传 `metro: true`，同时去掉 hud 里画 `ents` 的那段，避免画两遍。
