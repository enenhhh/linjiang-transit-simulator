# 开局音频与轨道专项复核

以 audio-perf-merge/candidate 为合并后基线。独立 Chromium 原生 WebAudio 冷初始化、Node 真实城轨道构造以及实际社区7坐标的 Three 场景CPU；非手机帧率测试。未动交通、世界、主游戏循环、画质、6米V5及地铁V1。

## 实际定位
* 4次独立 AudioContext 旧基础图22–28ms量级，合并后21–26ms；普通8m V3首帧原声图170节点需76.8–92.2ms，立即再次更新同一声源0–0.3ms。原生逐API归因30次createPeriodicWave约78/89ms；createGain93、Biquad23、Delay10、Oscillator42这些方法合计仅数ms。初次普通公交不创建MetroAudio，独立V1构建约38–62ms。无靠近车辆的初次StreetSound约0.1–0.8ms。此负担确实存在但不是秒级全部开局卡顿。
* V3 waveform offset是固定的；同一AudioContext、相同offset产生相同的不可变PeriodicWave，不涉及 oscillator 时间相位、频率调度或混音系数。只缓存这些波表（WeakMap context，所有11车型共16种），不移动成本到菜单、不更换音色、不断开任何运行音频节点。音效输出参数和节点数原样。
* 交错4轮新鲜AudioContext配对，8m创建30→16波表，总首更新均值33.975→25.8ms（−24.1%），中位32.35→23.35ms；同Context余下22轮车型无新增波表，所有退出原声图均释放。云负载波动明显；不把毫秒收益外推手机帧率。
* 生产WebAudio渲染11车型×44.1/48kHz，共3,039,300个单声道样本，0削波，原/新节点和控制更新数同；样本最大绝对差1.39438e−5、差RMS最大3.3113e−6、最大相对差RMS0.005914%（−84.56dB）。原未改版本重复自身A/A差RMS2.25818e−6（同一运行条件下原生DSP非逐点位级确定），因此不声称完整音频逐样本完全相等。波表是同一数学表达，且上下文内独立振荡器不共享其动态状态。最终复现脚本另测相同Context共享/独立表的输出。
* 正式0105→已合并轨道的真实城167列MetroOps冷构造719.528→353.924线程CPU毫秒，复入16.024→15.902ms；构造参考、列车ID、随机种子、运行状态与事件trace完全一致，参考哈希71e4396…；已合入的轨道逻辑不是回归。
* 真实社区7坐标(2896,3155)运行TramView独立冷构建实景CPU：5轨道tile、1站、1信号、2列车，MB顶点174516→156552，首次CPU91.271→55.402ms；同一几何属性字节SHA036344…，全部模型/站数一致。真实游戏云代理记录TramView首帧246ms操作区段包含原有的首次完整轨站建模和并行负载；隔离配对表明已合并的缓存净减量，不建议撤销缓存或为压初始时延隐藏可见列车、站台和轨道。此次不追加未证明的轨道修改。

## 交付
* phase-cache.patch：唯一一生产文件src/bus_v3_audio.js，git apply --check通过。
* candidate/tests/bus-v3-phase-cache.browser.mjs：复现相同WebAudio输出、波表计数和调度、22个车型生命周期。
* audio-cold.json / audio-cold-methods.json、audio-cold.mjs / audio-cold-methods.mjs：本轮原生冷测。
* rail-cold.log：真实MetroOps两轮完整参考轨迹与首步；tram-cold.mjs / tram-cold.log：实景Three轨道构造。

最终PASS复验：22组共3,039,300样本，最大差幅1.476705e-05，差RMS3.017764e-06，最大相对差0.006224%，A/A原生差RMS2.354793e-06；同一OfflineAudioContext共享/独立原生波表3声道4410点最大差0（精确相等），22次换车资源释放True。最新原始数据phase-cache-result-final.json和phase-cache-final.log。
