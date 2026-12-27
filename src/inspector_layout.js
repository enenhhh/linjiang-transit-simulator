export const layout=`
<header>
 <strong><i>⠿</i> 驾驶监控</strong>
 <span data-i="status"></span>
 <button data-i="run">继续</button>
 <button data-i="smaller" aria-label="缩小面板">−</button><button data-i="larger" aria-label="放大面板">＋</button>
 <button data-i="expand" aria-label="最大化或还原">⛶</button><button data-i="collapse">收起</button><button data-i="close" aria-label="关闭监控">×</button>
</header>
<main>
 <nav>
  <button data-i="change">换车</button><b data-i="title">选择车辆</b>
  <button data-i="tabTrend" aria-pressed="true">实时曲线</button><button data-i="tabData">决策详情</button><button data-i="events">事件</button><button data-i="tools">工具</button>
 </nav>
 <section class="picker" data-i="picker">
   <input data-i="filter" aria-label="筛选" placeholder="线路 / 编号" autocomplete="off"><select data-i="vehicle" aria-label="车辆"></select>
   <button data-i="aim">准星</button><button data-i="refresh">刷新</button>
 </section>
 <section class="visual">
  <div class="scope">
   <canvas data-i="route" width="660" height="356" aria-label="车辆轨迹，滚轮或双指缩放，点选邻车"></canvas>
   <div class="speed"><b data-i="speed">—</b> km/h<small>巡航 <span data-i="target"></span>　限 <span data-i="posted"></span></small></div>
   <div data-i="signal" hidden></div><div data-i="hazard" hidden></div>
   <div class="scale"><button data-i="spatial" title="切换 3D 和俯视" aria-label="切换 3D 和俯视" aria-pressed="true">3D</button><button data-i="zin" aria-label="放大地图">＋</button><button data-i="zout" aria-label="缩小地图">−</button></div>
  </div>
  <canvas data-i="trend" width="325" height="306" aria-label="最近12秒速度、加速度、加速度变化率。虚线代表目标或请求"></canvas>
  <article data-i="detailPane" hidden><dl class="inspector-metrics"></dl></article>
  <article data-i="eventPane" hidden>
    <div class="bar"><label><input type="checkbox" data-i="auto">异常暂停</label><select data-i="rule"><option value="">所有异常</option><option>碰撞</option><option>急刹</option><option>闯红灯</option><option>超速</option><option>短 TTC</option><option>侧方占用</option><option>横穿预警</option><option>长停</option><option>错过站点</option><option>紧急制动</option><option>常用制动介入</option></select><button data-i="report">导出摘要</button></div>
    <p data-i="stats"></p><div data-i="log"></div>
  </article>
  <article data-i="toolPane" hidden>
   <div class="bar"><b>观察组</b><select data-i="group"></select><button data-i="drop">移除</button><button data-i="follow">跟拍</button><button data-i="ride">所乘车辆</button></div>
   <p data-i="groupState"></p>
   <div class="bar"><b>回放</b><button data-i="importer">导入 JSON</button><input hidden type="file" accept=".json,application/json" data-i="file"><button data-i="reset">复位窗口</button><label>采样 <select data-i="hz"><option>4</option><option selected>8</option><option>12</option></select> Hz</label></div>
   <div class="bar"><b>图层</b><label><input checked type="checkbox" data-layer="traffic">周边</label><label><input checked type="checkbox" data-layer="labels">标签</label><label><input checked type="checkbox" data-layer="signals">信号</label><label><input checked type="checkbox" data-layer="trail">轨迹</label></div>
   <div class="bar"><b>道路实验</b><label>巡航系数 <input type="range" data-i="pace" min="65" max="110" value="100" step="5"></label><span data-i="factor">100%</span><button data-i="normal">恢复默认</button></div>
   <div class="bar"><b>制动试算</b><label>初速 <input type="number" data-i="trialSpeed" min="1" max="120" value="35"> km/h</label>
   <label>可用 <input type="number" data-i="trialRoom" min="1" max="300" value="40"> m</label><button data-i="trial">干湿对比</button></div>
   <p data-i="trialResult">使用所选道路司机和载荷，在平路独立试算。无前车、无油门、无停车线强制截停。</p>
   <p>换车保留最近 4 辆，满组后替换最早的记录。退出前请导出。巡航系数仅影响当前道路 AI，移除或关闭时恢复，仍受限速和安全约束。跟拍只切换主镜头，玩家操控对象不变。</p>
   <p>琥珀色虚线区表示车侧存在目标。蓝框为邻车，紫框为骑行者，橙框为前车，红色提示风险。实线为当前运动预测，灰虚线为参考路线。曲线横轴 12 秒，虚线代表目标或请求。图上方为行进方向。再点一次实时曲线可切换纯地图。双指或滚轮缩放地图，拖动标题栏移窗，右下角调尺寸。</p>
  </article>
 </section>
 <div class="summary"><b data-i="summary"></b><small data-i="location"></small></div>
 <footer>
  <select aria-label="仿真速度" data-i="rate"><option value="0.1">0.1×</option><option value="0.25">¼×</option><option value="0.5">½×</option><option value="1" selected>1×</option></select>
  <button data-i="step" title="暂停后前进一个仿真步">单步</button><button data-i="play" title="自动回放记录" aria-label="自动回放">▷</button><button data-i="prev" aria-label="上一帧">‹</button><input type="range" data-i="seek" aria-label="回看采样" min="0" max="0" value="0"><button data-i="next" aria-label="下一帧">›</button><button data-i="live">实时</button>
  <small data-i="count"></small><button data-i="csv">CSV</button><button data-i="json">JSON</button><span data-i="grip" title="调整窗口大小">◢</span>
 </footer>
</main>`;
