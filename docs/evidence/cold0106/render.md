# 开局显示专项：净减量验收
## 实际首帧
原始固定步记录不含 WebGL 提交（测试将 renderer.render 替换 no-op），不能把逻辑额外耗时称为镜面渲染。原始合并前/后首帧：JS 767.1→901.9ms，交通 588.7→422.1ms，Game.update 包含子项 708.7→860.7ms，TramView 64.4→132.5ms。独立首帧探针（同样真实社区7游戏入口、6物理步、无WebGL提交；同一会话的3开局帧）得到首帧1424.2ms，总交通1006.9ms、其中TramView246.3ms；独立Audio.update241.8ms、Cabin45.5ms、HUD32.8ms、其中UI HUD13.7ms、地图20.6ms而Canvas绘图3.3ms、World finish10.3ms、MetroView5.7ms、镜面控制0.3ms。多进程云CPU波动明显，时序定位不是手机FPS。音频/轨道和交通根因已分别交相关代理。原镜面+主画面已复用本帧 scene.matrixWorld 与符合层条件的阴影；不改提交频率、镜面分辨率、阴影或shader质量。
## 选中净减量
仅改变 src/vehicles.js。字模未滚动/车牌未进入转向时的重复栅格：同尺寸、同完整cfg、同文档方向和语言、同FontFaceSet及字体ready generation才借用原样像素ImageData；每辆车仍按自己的时间更新、每次上传原纹理，文字、色值、滚动相位、LOD及模型不变。缓存总2MiB，字体不稳、缺ImageData或已滚动/转向时保留原始路径。无需预热、无额外请求、无渲染延期。原始图像本身由现有程序绘制。
## 实测
实际 Chrome Canvas2D 74状态、296块屏、12,484,608像素逐字节RGBA、UV及显示节目状态相同。包含5种公交、铰接两段、未完成字体加载/完成字体加载、池重用、环线双向、停靠与转向。原生文字测量1118→1118（原版本已有文字宽度缓存），原生LED getImageData 768→228（−70.31%），769→769 putImageData，说明原更新次数未减。每轮40次不同/相同线路切换共80次真实写入：第一冷轮40.0→22.1ms（读回80→4）；其余5轮9.9–15.4ms→0.7–1.0ms（读回80→0），原像素、状态完全相同。完整模型构建与首次车内绘制的计时有波动，不称同等开局整帧收益。旧3150逻辑等未修改。
证据：evidence/fixed-probe.json、evidence/cold-sign-pair-final.json；复现脚本 tests/cold-sign-pair.browser.mjs 和 probe.mjs/page.mjs。源补丁 cold-render.patch。未增加对游戏真实开局大型浏览器争用，不以其他组件微测替代手机帧率。
