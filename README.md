# 临江公共交通模拟器

**一座可以开车、乘车、换乘和漫游的虚构城市。**

*Linjiang Public Transport Simulator · 网页版 · by 恩恩hhh*

[项目特色](#项目特色) · [城市地图](#城市地图) · [地铁线网](#地铁线网) · [游戏实拍](#游戏实拍) · [运行与开发](#运行与开发) · [开发历史](#开发历史)

![临江公共交通模拟器：102 路公交驾驶舱实拍](docs/screenshots/bus-102-cockpit.png)

| 城市范围 | 公交线路 | 地铁线路 | 有轨电车 |
| :---: | :---: | :---: | :---: |
| **576 km²** | **206 条** | **13 条** | **T1** |
| 24 × 24 公里 | BRT、常规、夜班、旅游线 | 134 个独立站、45 个换乘站 | 江南文体线 |

当前公开快照 **2026122703** · [MIT（原创软件代码）](LICENSE) · 单文件离线运行 · WebGL 2

临江以虚构城市为底图，尽量呈现完整的公共交通运营体验，而不止一条能开的线路。玩家可以驾驶公交车、地铁或有轨电车，也可以作为乘客等车、换乘，或在路边观察车辆和行人。游戏将道路、轨道、车辆、场站、时刻表、动态客流和自动驾驶放在同一个模拟世界中。

## 城市地图

![临江市城市与交通总览](docs/maps/city-map-2701.png)

实际 2701 地图的地理绘制（2703 保留路网与地铁、站位坐标不变；B1/B3增加现有中途停靠、机场改进步行连接）：固定种子 20261029 生成 19,988 条道路分段。普通道路中心线约 1,732.5 km，另有快速路及高速路段约 249.7 km；含 2,821 个公交方向停靠点。图中按游戏世界坐标表现道路、水系、公园、公交与地铁站，并标注部分地标。可点击图像查看大图；它不是宣传概念图，也不代表真实临江市。

## 地铁线网

![临江地铁 13 条运营线路及 T1 有轨电车地理线网图](docs/maps/rail-map-2701.png)

地铁线网来自2701 地铁坐标文件 `docs/metro.json`（2703 未改变地铁线网），T1 采用游戏自身的中心线与车站坐标。13 条地铁线路总长约 223.58 km，T1 约 10.94 km、19 站。全部站点标有位置，名称按地图空间避让；10 号线快慢车共线绘制。

## 项目特色

- **完整的公交运营体验**：不同车型、涂装、车门、报站和仪表；选线路、选方向、接班次、按站停靠及进出场站，支持无轨电车。
- **轨道交通驾驶与乘坐**：地铁和有轨电车，车站、站台、车门、闸机、导向和换乘；10 号线有快车和普通车。
- **动态交通与客流**：公交和地铁按游戏内时刻表运行，生成出行需求，乘客候车、上下车、换乘；可在城市运营调度界面观察客流与班次。
- **拟人化 AI 驾驶**：稳定的司机风格、跟车、变道、入弯限速、路口冲突与信号控制、靠站出站。可启用驾驶诊断，观察目标速度、决策原因和预测轨迹等信息。它是游戏交通模拟，不是真实道路自动驾驶系统。
- **开放世界自由漫游**：地图选点、步行探索、自由乘车，观察桥梁、河流、商圈、校园、工业区、机场和铁路枢纽。

## 游戏实拍

<table>
<tr><td width="50%"><img src="docs/screenshots/airport-stop.png" alt="机场公交站台实拍" width="100%"></td><td width="50%"><img src="docs/screenshots/bus-102-passenger-2701.png" alt="2701版102路模拟乘坐入口实拍" width="100%"></td></tr>
<tr><td>机场站台与城市漫游入口（2603）</td><td>102 路模拟乘坐入口（2701）</td></tr>
</table>

上图来自对应版本的真实游戏运行。截图设备为云端浏览器，不代表手机实机帧率。

![2702真实社区7乘坐前视](docs/screenshots/community-7-2702.jpg)

2702 社区7的真实乘车画面。云端软件GPU、非手机实机测帧。

<table>
<tr><td width="50%"><img src="docs/screenshots/brt-b1-new-stop-2703.jpg" alt="B1新增站真实候车" width="100%"></td><td width="50%"><img src="docs/screenshots/brt-b1-config-2703.jpg" alt="2703B1模拟乘坐20站" width="100%"></td></tr>
<tr><td>B1新增李庄路天顺巷口实景（2703）</td><td>B1新20站与原4分钟班距（2703）</td></tr>
</table>

## 2703 BRT 客流专项

同一生产后台引擎两天固定出行需求（1857526），原需求逐小时哈希完全一致；五条BRT登车106,033→126,742（+19.5%）。

| 线路 | 2702 | 2703 | 变化 |
| --- | ---: | ---: | ---: |
| B1 | 16,582 | 22,017 | +32.8% |
| B2 | 52,005 | 51,754 | −0.48% |
| B3 | 32,947 | 48,207 | +46.3% |
| B4 | 4,499 | 4,764 | +5.9% |
| B5 | 0 | 0 | 保留原版 |

原车辆及班表不变。B3首次拒乘仍由946升至3059，B5改线配车候选因实际场站安全验收未过而未入版。更多结果、适用条件和真实安全遗留见[2703 BRT专项](docs/BRT-2026122703.md)。以上是模拟账本，不是实际全城两日逐车准点验证。

## 运行与开发

游戏支持桌面和手机浏览器横屏游玩，需要 WebGL 2。单文件 HTML 无需服务器：构建后直接打开；若发布区已有离线包，也可按对应版本下载。手机建议使用浏览器打开实际文件，而不是网盘文本预览。中文报站依赖浏览器可用的中文语音，语音不可用时以字幕显示。

### 本地运行源码

安装 Node.js 24，进入仓库目录：

```sh
npm ci
npm run dev
```

终端会显示本地预览地址。若要生成完全可离线运行的单文件：

```sh
npm run build:single
```

输出文件在 `dist_single/index.html`。安装依赖需要联网，构建后的游戏主体不依赖游戏服务器。

### 测试与贡献

```sh
node tests/release-version.test.mjs
npm run test:2701
npm run test:2702
npm run test:2703
npm test
```

2701 的靠站专项独立复跑 9/9 通过。2702 继续保留安全规则，针对同等车辆、客流、画质减少重复逻辑计算。

| 同条件云端同步逻辑对照 | 平均计算耗时 | 仅纯逻辑理想吞吐 |
| --- | ---: | ---: |
| 社区7·雾天 | 37.12 → 35.09 ms | +5.8% |
| 102路·高密度 | 73.12 → 61.66 ms | +18.6% |

每场景双方各1500个物理步全状态相同；102两种子14832条真实交通采样一致。最终同状态画质读回0像素差异。**整帧软件GPU测试未见提帧，手机实际FPS待复测。** 既有部分路口拥堵仍有待修复。详见[2702性能实测](docs/PERFORMANCE-2026122702.md)。

更多命令及环境要求见 [构建与测试](docs/BUILDING.md)。欢迎按 [贡献指南](CONTRIBUTING.md) 提交可复现问题和小范围改动。性能反馈最好同时提供设备、画质、模式和具体地点。

## 开发历史

该项目开发记录至少可追溯到 **2026 年 12 月 12 日**。在 **2026 年 12 月 27 日首次公开仓库**前，已逐步完成早期公交驾驶与报站、地铁扩建、场站调度、客流、AI 驾驶、有轨电车及多轮性能优化。

- [完整开发时间轴（82 条网页历史记录）](docs/DEVELOPMENT_TIMELINE.md)
- [可搜索的图文时间轴（HTML）](docs/development-timeline.html)
- [最新版本变更记录](CHANGELOG.md)

这些真实回顾条目包含交付、检查点和恢复记录，不代表 82 个独立公开发布，不等同于 Git 提交记录。2008 至 2103 之间缺少完整的可核实资料，按留白处理。仓库从第一次实际公开的快照开始，不伪造旧提交及日期。

## 许可

原创软件代码由恩恩hhh依法有权授权的部分以 [MIT License](LICENSE) 发布。字体、录音、第三方依赖、素材、游戏截图和项目标识不因打包而统一改为 MIT。请阅读 [许可范围](LICENSE-SCOPE.md) 与 [第三方组件与素材说明](THIRD_PARTY_NOTICES.md)。公开版以原创矢量插画替代再分发许可未确认的原开发媒体资源；游戏主体源码保持正式 2703 的已验收版本。

### English overview

Linjiang Public Transport Simulator is a browser-based open-world transit simulator set in a fictional 576 km² city. Drive or ride buses, metro trains and trams, explore on foot, or observe scheduled operations, passengers and simulated traffic. Its network includes 206 bus routes, 13 metro lines and one tram line. Use `npm ci && npm run dev` to develop, or `npm run build:single` for an offline HTML build. The [historical timeline](docs/DEVELOPMENT_TIMELINE.md) describes verified development before the first public repository snapshot and is separate from Git commit dates.
