# 第三方组件与素材说明

本项目首发源码与构建产物包含来自不同作者的内容。第三方内容保留各自的许可证，不因与项目打包而重新授权。

| 项目 | 用途 | 许可证或归属 |
| --- | --- | --- |
| [three.js](https://github.com/mrdoob/three.js) | WebGL 运行时 | MIT。仓库保留 `licenses/three-MIT.txt`；用 npm 安装，未把 `node_modules` 作为源码入库。 |
| [Vite](https://github.com/vitejs/vite) 和 [vite-plugin-singlefile](https://github.com/richardtallent/vite-plugin-singlefile) | 构建工具 | MIT，版本记录于 lockfile。 |
| [Playwright](https://github.com/microsoft/playwright) | 浏览器测试 | Apache-2.0，非游戏运行时依赖。 |
| [Inter](src/fonts/LICENSE-Inter.txt) 与 [Rajdhani](src/fonts/LICENSE-Rajdhani.txt) | 随包字体 | SIL Open Font License 1.1，许可证随字体保存。 |
| [Kokoro v1.1-zh](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh) 与 [sherpa-onnx](https://k2-fsa.github.io/sherpa/onnx/tts/all/Chinese-English/kokoro-multi-lang-v1_1.html) | 构建前合成少量普通话公交警示 | 保留上游归属与原始[语音说明](src/bus_safety_recordings/README.md)。所装载的是合成的提示录音，不包含模型权重、训练语料或合成器。 |

原开发版菜单及加载背景中没有随包附上再分发证明的照片未收入本版。公开包改用仓库内可编辑的 SVG 公交和桥梁插画，游戏逻辑不变，开场背景视觉有区别。旧版离线 HTML 因内嵌原图片，不作为公开发行物。文档截图是模拟器实拍，非设备性能证明或外部网页截图。

3107 开放六米社区公交的可选本地音色库接口。公开源码和离线构建不含该可选库的录音、录音衍生滤波器、试听页或导出音频。3107发行时默认使用3106原创实时合成音效。用户本机导入的音色并不因此转为MIT许可。

3108统一发行默认启用V4原创实时合成的动力及环境声规律，声源来自实时数学噪声、振荡器及独立解析滤波器；门机、提示与喇叭继续使用原项目原创合成。没有分发V4外部录音、录音衍生IR或预录音色，截图和测试试听均来自本项目即时合成。可选用户本机导入库的再分发和使用权限由其权利人决定，与MIT软件授权无关。
