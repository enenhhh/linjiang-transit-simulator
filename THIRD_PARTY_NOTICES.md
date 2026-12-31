# 第三方组件与素材说明

本项目首发源码与构建产物包含来自不同作者的内容。第三方内容保留各自的许可证，不因与项目打包而重新授权。

| 项目 | 用途 | 许可证或归属 |
| --- | --- | --- |
| [three.js](https://github.com/mrdoob/three.js) | WebGL 运行时 | MIT。仓库保留 `licenses/three-MIT.txt`；用 npm 安装，未把 `node_modules` 作为源码入库。 |
| [Vite](https://github.com/vitejs/vite) 和 [vite-plugin-singlefile](https://github.com/richardtallent/vite-plugin-singlefile) | 构建工具 | MIT，版本记录于 lockfile。 |
| [Playwright](https://github.com/microsoft/playwright) | 浏览器测试 | Apache-2.0，非游戏运行时依赖。 |
| [Inter](src/fonts/LICENSE-Inter.txt) 与 [Rajdhani](src/fonts/LICENSE-Rajdhani.txt) | 随包字体 | SIL Open Font License 1.1，许可证随字体保存。 |
| [Kokoro v1.1-zh](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh) 与 [sherpa-onnx](https://k2-fsa.github.io/sherpa/onnx/tts/all/Chinese-English/kokoro-multi-lang-v1_1.html) | 构建前合成少量普通话公交警示 | 保留上游归属与原始[语音说明](src/bus_safety_recordings/README.md)。所装载的是合成的提示录音，不包含模型权重、训练语料或合成器。 |

3110 重新核对历史素材：人民大桥桥面与江面两张 WebP、五张加载轮播 WebP 均为本模拟器自身 3D 场景实拍，历史开发源码清单七图 SHA-256 逐项一致；此前把它们保守替换成 SVG 插画并非运行环境的技术要求。本版经项目方要求恢复此七张原创游戏截图，保留 SVG 作为背景出错的备用资源。没有采用外部摄影作品。文档截图是模拟器实拍，不是设备性能证明。

3107 开放六米社区公交的可选本地音色库接口。公开源码和离线构建不含该可选库的录音、录音衍生滤波器、试听页或导出音频。3107发行时默认使用3106原创实时合成音效。用户本机导入的音色并不因此转为MIT许可。

3108统一发行默认启用V4原创实时合成的动力及环境声规律，声源来自实时数学噪声、振荡器及独立解析滤波器；门机、提示与喇叭继续使用原项目原创合成。没有分发V4外部录音、录音衍生IR或预录音色，截图和测试试听均来自本项目即时合成。可选用户本机导入库的再分发和使用权限由其权利人决定，与MIT软件授权无关。

3110 音频恢复：公开仓库的音色库仍为空，不提供原录音、录音衍生 IR 或内嵌原录音。公开默认实时合成及合法本地音色导入不变。用户个人拥有的音色库只在个人可玩构建中使用，不因其私下使用而取得公开再分发许可。

3111 根据项目方提供的 EV6-V5 纯程序声效源代码升级六米公交默认声场。27个内存声源包括五组解析滤波器和周期振荡器、伪随机噪声、扫频及机械瞬态公式；无音频解码、原录音、提取代码、外部媒体下载或实测IR样本。测试目录只保存可编辑的原V5公式代码作为数学对照（非运行依赖）。当前3111统一源码和单文件，没有不同的个人内嵌录音发行物；本地合法导入仍由用户自行提供，版权归权利者。
