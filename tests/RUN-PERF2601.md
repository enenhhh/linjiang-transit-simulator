# 2026122601：复测（网页版）
所有图形对照都要用本地的完整 HTML。准备 **2026122401 离线 HTML / 完整源码** 及本版本源码；不要将旧版结果复制到新版报告。安装依赖后在项目目录执行。部分差分测试需要原版源码解包在与本目录同级的 `baseline/`；源码版本见 package.json。正式版与实验包分开。
   
1. **手机上体验**：打开 HTML，使用本人常用的浏览器、最低画质、相同分辨率/视距、场景和车辆。设置 → 画质 → 本机帧耗 →「采样 30 秒」再开始驾驶，在目标现场不暂停驾驶至采样完成，回设置看「上次结果」。采样不上传，不需要开启 AI 调试；转发结果前可自行选择要保留的字段。每次采样只保留最近一份，可先截图。P95 是最慢 5% 的门槛，不是最差帧。模拟推进的秒数不能用墙钟直接替代。
2. **真实入口对照**（真实 rAF，无手动时钟或 GPU 同步）。`CHROMIUM_PATH=/path/to/chromium node tests/perf2601-live-entry.mjs /path/to/index.html /path/to/output bus low 35 --device-sample`。`--device-sample` 只给2601版使用；2401不带该选项。模式有 bus、metro、roam、ride102、tram-auto；为避免顺序偏差，至少 AB/BA。云上 SwiftShader 是 CPU 软件渲染的 WebGL 实现，不是手机 GPU。输出宿主动图回调间隔、实际画布尺寸、JS 堆、原始每帧队列和截图；该测试在浏览器外捕捉截图发生在测量之后。
3. **可重复的同画面对照**。`CHROMIUM_PATH=/path/to/chromium node tests/perf-benchmark.mjs 2401.html 2601.html --phone --quality low --scenes metro,bus,roam --frames 20 --warmup 6 --rounds 2 --gpu-timer --actor-trace --out ../evidence/ab-low`。可另测 `--quality high --native-preset --hour 21 --weather rain`，请不要把夜雨和晴天混算。1/30s 为渲染调用，交通物理按正式60Hz时钟；同步读回得到的工时与投屏 FPS 是不同指标。单独列出 draw calls、三角形、相机/车辆轨迹哈希、原生画布逐像素原始差异。可用 `--profile-phases` 记录嵌套的墙钟阶段，不能相加成「CPU总耗时」，也不要与未带该选项的试验比较绝对数值。GPU 计时不支持、disjoint 或为零时报告为缺测，不用估值当实测。
4. **内存与回归**。对两版分别运行 `node tests/perf2601-mode-cycle.mjs 2401.html results-2401 3`、`node tests/perf2601-mode-cycle.mjs 2601.html results-2601 3 --require-release`，再用 `npm test`、`npm run test:flow`、`FLOW_DAYS=2 npm run test:flow-day` 测真实城市客流账本守恒。持续两日客流不等同于全城车辆物理长时间全帧实跑；云端堆占用不等同于手机显存。
   
冻结设置对比：同路线车辆和乘客量、物理步长、时间/天气、图形选项、DPR、镜头。不要调低分辨率、开动态降档、关闭灯光、删车删人或加速计游戏时间来取得“更快”的结果。选择保留的生产版本、实测机器、修改清单和已知限制见本版本发布记录。
