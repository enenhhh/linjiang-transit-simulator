# 公交车外警示语音

普通话人声由 [Kokoro v1.1-zh](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh)（Apache-2.0）通过 [sherpa-onnx](https://k2-fsa.github.io/sherpa/onnx/tts/all/Chinese-English/kokoro-multi-lang-v1_1.html) 在构建前离线合成；提示铃为本项目原创合成音。打包只包含压缩后的 MP3，不含语音模型或运行时合成器。

| 文件 | 话术 | 开场铃 |
| --- | --- | --- |
| left-short.mp3 / right-short.mp3 | 左／右转弯请注意 | 否 |
| left-safe.mp3 / right-safe.mp3 | 左／右转弯，请注意安全 | 是；与人声在同一音轨 |
| left.mp3 / right.mp3 | 车辆左／右转弯，请注意安全 | 否 |
| moving.mp3 | 车辆行驶，请注意安全 | 否 |
| reverse.mp3 | 倒车，请注意 | 否；由倒挡状态控制循环 |
| yard-in.mp3 / yard-out.mp3 | 车辆进场。／车辆出场。 | 否；每次实际通过场门一次 |
| gap.mp3 | 距离前车过近，请减速。 | 否；本线同向前班车 |
| overspeed.mp3 | 车辆超速行驶，请注意行车安全。 | 否；按当前公交限速 |

文件为 24 kHz、56 kbps、单声道 MP3。已去掉首尾长静音，保留句中停顿并统一响度；玩单文件版时不需要联网。报站可与警示同时播放，重叠时警示音量约降低 3 dB。倒车时不叠播转向或前进低速警示。
