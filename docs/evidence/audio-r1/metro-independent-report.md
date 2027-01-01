# AUDIO-R1 · 地铁V1列车优先（独立子系统）
 
基线：正式2027010105。未占用Work额度，不发布独立正式版本。已实际读取用户提供ZIP内 START.txt 与 metro/INTEGRATION.txt、traction.mjs；ZIP SHA256 `9c36b9532088cf4af740034371b5685af9d4f148cf14af7cbfb2a10de33d0172`，未使用原录音或任何新外部音频资产。全部运行时声源为代数式、参数化振荡器和原游戏程序噪声。

## 代码与适用范围

- 新 `src/metro/traction.js`：移植V1原公式、原高速电驱阶次、牵引力/机械功率、回收力/功率、车内外位置、隧道气流与轮轨色彩；接原 motorPan/spatial 和分类滑杆。保留旧电机低速约800 Hz双音，不混入离线录音。共新增22持久节点（53→75），一个MetroAudio实例一次安装。
- 驾驶 `src/metro_drive.js` 与探索 `src/explore/metro_ride.js` 均显式调用 `MetroAudio(...,{trainFirst:true})`；列车真实 `dyn.Ftr/Fe/Fair`、车速m/s和乘坐位置沿旧接口，原AI MetroTrain本就有真实动力学状态，无需伪造推力或修改物理。站台切换最近列车复用一个图，声像、距离、车厢类型保持。
- `src/metro/drive_audio.js`：旧stock接口仍可独立回归；V1初始化失败先释放部分图再以旧图降级，context更换后只重建一次，原暂停/总静音/分类静音仍走全局AudioContext。门机、车门提示、警惕/紧急制动、风笛和TTS走原线路；地铁实例的短促振荡器、气声、冲击节点随播放结束/退出断开，不让切场遗留。
- `src/metro/sound.js`：只新增一次性冲击的实例生命周期登记。原轮轨、气流、旧电机参数原样；不改BusAudio/V5、驾驶操作、画质、物理步长、交通或公交地铁班次。

## 可复现WebAudio实测

以实际Chromium OfflineAudioContext渲染生产图（BusAudio旧分类/总线和新MetroAudio实例；满总音量，固定种子；48kHz及44.1kHz）。稳态统计最后2.8秒；每一整段同时检查峰值；4倍插值是Catmull-Rom近似，不是标准真峰仪。独立声部以原分类滑杆静音隔离。第一轮固定0.70余量在120 km/h隧道整体浮点峰值1.324、试听轨迹1.020，**验收失败未发布**。正式固定局部余量0.43（−7.33dB）保留相对动力/轮轨比例，并避免数学峰值溢出，无实时自动归一化，语音/警报设备本身未削弱。下列为最终实际数据：

| 工况 | 结果 |
|---|---|
|75km/h满级牵引动力相对环境RMS|−1.745dB（旧−19.357dB，目标约−1.6dB）|
|75km/h收电动力RMS变化|−21.064dB|
|120km/h收电动力RMS变化|−18.192dB（目标约−18dB）|
|120km/h收电轮轨环境RMS变化|近0dB（−2.6e−9dB）|
|10km/h满油门/轻油门的电驱RMS|0.01805 / 0.00660|
|75km/h牵引/回收/滑行电驱RMS|0.10692 / 0.09330 / 0.00946|
|75km/h动车/司机室/拖车电驱RMS|0.10692 / 0.09334 / 0.08407|
|120km/h站台近处/远处k=.01全混RMS|0.11297 / 0.00114|
|75km/h正常/播报时/警报时RMS|0.16835 / 0.16835 / 0.06885（全局播报设备不改）|
|停车电驱RMS|0；保留低量静止辅助/地铁内部环境|
|全部受测最终V1最大整段峰值|0.818（−1.75dBFS，120km/h隧道牵引）|
|同时高速EB、风笛、拒绝提示、门机、气声最大峰值|0.734（−2.69dBFS）|
|18秒实际WebAudio加速/收电/再生停车序列峰值|0.627（−4.06dBFS，无削波）|
|总音量静音、站台无源、实例释放后尾段RMS|0 / 0 / 0|

固定局部余量适用于已经进入地铁图的运行声；系统TTS在WebAudio图外，真实手机设备同时播放时仍需按体验调整设备音量。不能由浮点峰值保证第三方系统混音不削波。

- 12780个不同速度/推力/回收响应数学样本均为有限值，浏览器测试时18.3ms；非整机性能。
- 连续1200次同一音频时间压力更新、每300步模拟牵引/滑行/回收切换，144.2ms、39864次AudioParam目标设置（环境并发影响墙钟，与实际整机FPS不可比）。原图保持逐游戏步，新增阶次使用至少1/30实际AudioContext秒间隔的重调，警报、TTS状态、牵引/回收状态、听点类型、隧道/高架、来源改变立即重调且连续相位。新增无每帧建节点、无全城音频遍历；75节点反复安装/更新后原样75，释放后0。
- 波形由生产WebAudio实际渲染（`metro-evidence-final/metro-v1-train-first.wav`、`metro-stock.wav`，均18秒48kHz立体声PCM）；不是实录、不是循环样本，不直接将波形嵌入游戏。原素材私敏/厂商名称均未带入。

## 兼容性

对External0104 Astra-R1源ZIP核对：旧 drive_audio.js、sound.js、explore/metro_ride.js 字节完全等同0105。metro_drive.js差异只有0105新增的信号配置与R1新增的 `cityFlow.stopSession` 清理，与V1构造和运行更新段无交叉。应以0105保留信号配置并择取R1性能补丁，不整文件覆盖。独立生产补丁 `metro-v1-AUDIO-R1.patch` 原0105 `git apply --check` 通过；另有2份复现测试。最终候选可移植。

## 复现
在完整0105 + 本补丁目录安装旧相同依赖：
```sh
node tests/metro-mix-2201.test.mjs
node tests/metro-mix-2202.test.mjs
CHROMIUM_PATH=/path/to/chromium node tests/metro-v1-web-audio.browser.mjs /output/evidence
npm run build:single
CHROMIUM_PATH=/path/to/chromium node tests/metro-v1-entry.browser.mjs dist_single/index.html /output/entry
```
 
实际手机音响、系统TTS叠加、长时间全城游戏升温后性能仍待真机验证，未将云端软件渲染FPS等同于手机性能。

## 正式实际游戏入口验收 PASS

最终编译后的单文件使用真实离线Chromium触屏菜单；普通驾驶和模拟乘坐两种真实入口。为避免几千帧软件GPU渲染耗时，以正常操作控制器、真实行车状态和权威T1乘客账本推进测试步骤，再通过生产场景渲染；不是连续手动驾驶录像、不是FPS测试。

1. 地铁驾驶1号线开往东城，实际ATO准备、站台侧开门、关门、发车。司机室生产音频update收到真实10.1701m/s（36.61km/h）、Ftr=160,054N、Fe=Fair=0，隧道、司机室。V1 train-first、75节点、AudioContext running。暂停suspended、恢复running；返回菜单实例0持续节点、0瞬态。
2. 模拟乘坐4号线东港站台实际有列车、production平台音频 source284、platform=true、75节点。随后从真实门洞上车（line4、train281、car2、board事件t=56.07），不另外建音源，平台切换后同实例；列车真实5.0769m/s、Ftr=187,289N、动车/近转向架/车内，声音收到真实参数。退出再次0持续节点、0瞬态节点。两种玩法合计0网页脚本错误、0互联网请求。试听文件另为真实WebAudio DSP渲染，不把图形截图称为声音录制。
3. 三张真实截图 `metro-evidence-final/entry/metro-driving.png`、`metro-platform.png`、`metro-riding.png`。实际乘坐图为刚出站附近车内场景，夹具单独渲染未刷新步行HUD，0km/h读数不是列车实际速度；精确状态在entry.json。

## 旧功能回归及最终试听检查

- 旧metro-mix-2201/2202、metro-ato-curves、metro-ato-follow、metro-ato-service、metro-lcd（1512个全线路LCD状态）、旧soundstage真实Chromium音频测试通过。全网ATO受测167辆、无首个运行问题（原日志保留）。旧soundstage验证隧道声>地面、远距音源和退出后0、总音量/环境静音0、公交气刹释放仅一次等。
- 旧 `metro-destination-pa.test.mjs:47` 的「玉湖新村 缺少导向」断言失败；以未修改的正式0105独立复跑完全同样错误。音频增量未改站点导向文案、数据、报站逻辑，故明确记为基线既存问题，不声称该项通过。
- 最终WAV另用4倍sinc重采样检查；V1峰0.626955、旧版峰0.695053，2文件均18秒、48kHz、双声道，绝对值>=.9999样本数均0。无归一化对比、无录音。
- 终版独立单文件 SHA256 `d163591851541117c057830525f8d3a3ea2ed0a1c40f552fbc59c0c354624efb`（0105+地铁增量，仅用于本子系统验收；普通公交V3由主整合代理另行合并后生成同一版）。
