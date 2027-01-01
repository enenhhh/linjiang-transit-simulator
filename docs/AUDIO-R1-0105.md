# AUDIO-R1 音效集成候选 · 0105 基线

这是正式2027010105的独立音频增量，尚未另定正式版本号。未启动Work或消耗Work额度。用户提供的0104-audio-agent.zip（347187字节，SHA256 9c36b9532088cf4af740034371b5685af9d4f148cf14af7cbfb2a10de33d0172）包含合成算法、参数、仿真数值轨迹；已按 START.txt 和 metro/INTEGRATION.txt 接入。运行时无Python、历史WAV/录音、网络音源或新增第三方依赖。既有项目素材及全局广播保持。本候选没有合入或覆盖独立性能分支。

## 公交 · 11种V3实际实时声学

- bus_v3_profiles.js 按原VOICES、DRIVES表移植11车型阶次、牵引/回收权重、响应时间、三阶段膝点、车身/胎噪/风机/摩擦等参数。使用真实车轮/轴转速、实际牵引力÷车型力上限、实际回收和空气制动/压力输入；踏板按下无动力时不产生深油门声。AI乘坐无独立轴力字段，以实际速度、加速度及停靠/行驶状态估计，不虚构测量。
- bus_v3_audio.js 使用原生WebAudio持续振荡器、成对侧带、共同轴阶次、原生相位调制；原V3快/慢负载平滑42/235ms、loaded/bite、3阶段等功率交接、力矩软压缩和再收电规律实际生效。离线滤波、漂移及辅助层改为因果实时原生滤波与生成噪声近似，并非逐采样复刻Python PCM。声学参数为音色设计，不冒称真实车型测量。
- 直接替换普通车型旧motor/woo/PWM和重复滚动床；既有车辆门机、门铃、喇叭、转向、播报、气路、旧混动发动机/氢辅机/接触网保留，不叠两套电机。近场仍原三车声源池，使用相应V3主导阶次、真实速度与距离/声像，不为全城建立完整图。6m V5不进入V3。真实制动释放条件含曾经行驶、空气压力建立、至少0.08秒稳定停稳、解除压力，仅一次排气；不在速度降到零时放冲击，也不因蠕动/单纯收电反复响。
- 车身五反射路径、35Hz高通/车型截止及室内外滤波为实时合成，不读取IR或录音；固定输出增益，无运行时归一化。复用原分类音量、全局混音与TTS避让。功率关闭、退出、切换、暂停沿原音频生命周期处理。
- 一台玩家所乘/驾车辆最多一个完整图（156–177个持久WebAudio节点含滤波、混合、振荡器，创建一次、非逐帧生成），参数音频时间间隔≥0.04秒，释放全部节点。无全城音频DSP/扫描。

### 真实 WebAudio 数据

Chromium生产BusAudio图（主/电机/环境音量1，用户真实60Hz踏板轨迹+游戏物理停车/保持/松刹/门/喇叭，26秒×11车型，48kHz）。合计13,728,000点，浮点与PCM均0削波。4倍sinc重采样近似真峰最大0.630（约−4.02dBFS）。另以44.1kHz隔离动力/环境，在相同9.5m/s车速比较22%与92%牵引、收电/回收及车型最高速度满力保守包络，11车型通过。

|游戏车型键|同速深／浅油门电机RMS差(dB)|同速收电vs深油门(dB)|26秒4倍近似峰|排气事件|
|---|---:|---:|---:|---:|
|b12|+9.76|-28.45|0.566|1|
|e12|+10.91|-30.46|0.417|1|
|b8|+8.41|-25.64|0.424|1|
|e10|+9.85|-27.98|0.441|1|
|b18|+10.19|-27.86|0.593|1|
|b10|+12.67|-32.10|0.616|1|
|t12|+10.18|-27.99|0.563|1|
|h12|+12.37|-32.47|0.478|1|
|d11|+10.18|-29.59|0.475|1|
|c12|+12.27|-30.52|0.630|1|
|r10|+12.14|-29.88|0.485|1|

原6m V5 27声源与0105基线44.1kHz/3秒132300点对照最大差7.45e−8（浮点误差级），普通轿车同点数差3.73e−8，均未进入V3。真实AudioContext12次选车/退出图谱全释放（0留下），零牵引深踩active=0，等功率阶段平方和1、停稳制动解除仅1次。原公交运营音频、V5参数、V4公式、60Hz时钟、驾驶控制5项旧回归全部通过。

**性能边界**：26秒控制调度墙钟48–172ms（包括旧更新、测试物理及参数）、520次V3重调，即固定60Hz采样约20Hz。完整离线渲染3.35–5.31秒/26秒；原0105三个同源对照1.30–1.49秒，V3确实增加了音频DSP计算，不能误称无成本。但不是每步执行Python/JS音频采样或全城重复图谱，新增软件运算由浏览器原生音频线程实时完成。手机长时热负载、系统TTS外部输出和整机FPS仍待真机验证。

## 地铁 V1 · 列车优先

驾驶、真实站台/乘坐均由同MetroAudio实例 trainFirst:true，追加22节点（53→75），原动力学真实Ftr/Fe/Fair、m/s、车厢/位置参数，警报、门、TTS、广播保持。局部固定0.43运行声余量，保留滑杆及相对声部层级、不改全局音量。独立地铁报告与原始JSON详见 docs/evidence/audio-r1/metro-independent-report.md。

|测试|结果|
|---|---:|
|75km/h电驱相对于环境RMS|−1.745 dB（原−19.357dB，目标约−1.6dB）|
|120km/h收电牵引RMS变化|−18.192 dB，轮轨RMS近零变化|
|30种44.1/48kHz受测工况最大4倍近似峰|0.818（−1.75dBFS）|
|18s加速、滑行、回收、制动停车轨迹峰值|0.627，0削波|
|警报/车门/EB复合峰|0.734|
|停稳电驱、主静音、远距及释放后尾段|对应0或原预期|

地铁ATO/LCD/旧混音、真实声场回归通过；旧报站导向玉湖新村断言在原0105亦失败，未修改该业务，不冒称修复。系统TTS由操作系统混音，不能仅凭WebAudio峰值保证所有设备混音。

## 实际游戏入口

统一0105+AUDIO-R1单文件构建成功，6,456,428字节 SHA256 7a10fec3dc7d832256e74a22dfb6fc0554bfec64998e048aa2b80b296d351a1c，与0105原24项base64内嵌音频/图片/字体哈希完全相同，烘焙计划SHA337a0b36a982c5b67697a281bfcc158a512890c057ac444646aa8abf216230c6逐字节相同。原交通信号、V5、物理输入、画质、运营及性能优化保持。

- 实际离线触屏菜单社区24选择8m正常发车，可信控制输入和固定物理步骤得到速度2.0255m/s、牵引9309.83N；V3生产AudioContext running且实际Analyser RMS0.02911/峰0.09309，退菜单释放。随后正常菜单选择6m，V5 27声源、V3不存在，声音RMS0.01734，画面真实。再以真实模拟乘坐入口选择8m并实际门洞交互上车，真实乘客状态ride、公交id与V3音色id一致、退出无残留。0页错/互联网请求。受控停靠夹具乘坐画面尚未完成街区流式加载，仅以上车状态为验收，不把该图宣传成车厢画质证明。
- 独立相同生产地铁图实跑1号线ATO实际36.61km/h、真实160054N；暂停suspended→恢复running、退出持久/瞬态0。4号线东港站台实际近车、过门上车且同实例复用；真实5.077m/s、187289N时收到动力/动车/近转向架/车内参数；退出0持久/瞬态，0页错/外网。地铁截图来自独立0105+字节一致地铁模块构建；公交图来自最终统一候选，不是手机FPS实测。

| 8m V3实际驾驶 | 6m V5实际驾驶 |
|---|---|
|![8m](screenshots/audio-r1-v3-driver.png)|![6m](screenshots/audio-r1-v5-driver.png)|

| 地铁V1实际驾驶 | 地铁站台与车厢 |
|---|---|
|![地铁驾驶](screenshots/audio-r1-metro-driving.png)|![站台](screenshots/audio-r1-metro-platform.png) ![车厢](screenshots/audio-r1-metro-riding.png)|

## 复现、来源与移植

完整包中 docs/evidence/audio-r1/bus-pedals-fixture.json 是纯数值轨迹，并非运行资产；用户原包Python smoke.py 11车均有限且非0，日志附。试听均由真实生产WebAudio生成，MP3仅方便预听（无额外归一化），原PCM在独立验收包。

    npm ci
    npm run build:single
    PEDALS=docs/evidence/audio-r1/bus-pedals-fixture.json OUT=test-results/bus-v3 node tests/bus-v3-render.browser.mjs
    BASELINE=/path/to/0105 PEDALS=docs/evidence/audio-r1/bus-pedals-fixture.json RENDER_OLD=1 KEYS=b12,b8,b18 node tests/bus-v3-render.browser.mjs
    BASELINE=/path/to/0105 node tests/bus-v3-regression.browser.mjs
    node tests/bus-v3-headroom.browser.mjs
    CHROMIUM_PATH=/path/to/chromium node tests/bus-v3-entry.browser.mjs
    CHROMIUM_PATH=/path/to/chromium node tests/metro-v1-web-audio.browser.mjs test-results/metro

生产补丁只11个文件（新增bus_v3_audio.js、bus_v3_profiles.js、metro/traction.js，修改audio.js、street_sound.js、game.js、explore/state_bus.js、metro/drive_audio.js、metro/sound.js、metro_drive.js、explore/metro_ride.js）。在0105和外部性能R4独立源码均git apply --check通过；不覆盖其他性能增量、菜单、6m、交通与渲染文件。正式发布前由整合方统一命名、验收及Git记录。
