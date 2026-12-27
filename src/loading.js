import { deviceCode } from './launch_device.js';
// 首屏随页面出现；切换模式时复用并重新挂载，不让轮播和按键监听在游戏中常驻。
const layer = document.getElementById('loading');
const app = document.getElementById('app');
const stamp = document.getElementById('lj-stamp');
const title = layer.querySelector('#lj-journey');
const detail = layer.querySelector('#lj-step');
const count = layer.querySelector('.lj-count b');
const track = layer.querySelector('.lj-track');
const dots = layer.querySelectorAll('.lj-stations i');
const blockInput = e => e.stopImmediatePropagation();

// 只借用渲染器现有的 WebGL 上下文；短码全部来自白名单，不上报、不持久化。
export function setLoadingDevice(gl) {
  const code = deviceCode(navigator.userAgent, gl);
  const label = [stamp.dataset.version, code].filter(Boolean).join(' ');
  stamp.textContent = label;
  document.documentElement.style.setProperty('--lj-label', JSON.stringify(label));
}
setLoadingDevice();

// 很快的设备随真实进度提前切屏；加载从不等待开场动画或倒计时。
function advanceIntro(n) {
  const intro = layer.querySelector('#lj-intro');
  if (!intro) return;
  if (n >= 82 || (n >= 44 && intro.dataset.card === 'author')) intro.dispatchEvent(new Event('lj-next'));
}


// 每次先把进度提交给浏览器，再在下一帧之后执行实际工作；没有计时器推算的百分比。
export const painted = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));

export function showLoading(name, firstScene) {
  app.setAttribute('inert', '');
  app.setAttribute('aria-busy', 'true');
  title.textContent = name;
  layer.style.setProperty('--start', firstScene);
  setProgress(0, '正在准备本次行程…');
  document.body.appendChild(layer);
  // HUD 已创建而首帧还在渲染时，禁止空格、方向键等提前传给驾驶逻辑。
  window.addEventListener('keydown', blockInput, true);
}
export function setProgress(percent, text) {
  const n = Math.min(100, Math.max(0, Math.round(percent)));
  advanceIntro(n);
  detail.textContent = text;
  count.textContent = n;
  layer.style.setProperty('--progress', n + '%');
  track.setAttribute('aria-valuenow', n);
  dots.forEach((dot, i) => dot.classList.toggle('passed', n >= 100 * i / (dots.length - 1)));
}
export function hideLoading() {
  layer.querySelector('#lj-intro')?.dispatchEvent(new Event('lj-end'));
  layer.remove();
  app.removeAttribute('aria-busy');
  app.removeAttribute('inert');
  window.removeEventListener('keydown', blockInput, true);
}
