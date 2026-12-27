// 只提取界面展示所需的少数标记；未知项省略，不保存 UA 或驱动字符串。
export function deviceCode(ua = '', gl) {
  const engine = ua.match(/(Chrome|Chromium|Firefox|FxiOS|CriOS)\/(\d{1,3})\b/i)
    || ua.match(/(Version)\/(\d{1,3})\b/i);
  const id = engine?.[1].toLowerCase();
  const tag = { chrome:'C', chromium:'C', firefox:'F', fxios:'FI', crios:'CI', version:'S' };
  const browser = engine && (id !== 'version' || /Safari/i.test(ua)) ? tag[id] + engine[2] : '';
  const android = ua.match(/Android[ /](\d{1,2})\b/i);
  // Chromium 隐私精简会把不同机型统一写成 Android 10; K，不能将它当成实测版本。
  const os = /Android/i.test(ua) ? 'A' + (android && !/Android 10; K\)/i.test(ua) ? android[1] : '') :
    /iP(?:ad|hone|od)/i.test(ua) ? 'i' + (ua.match(/OS (\d{1,2})[_ .]/)?.[1] || 'OS') :
    /Windows/i.test(ua) ? 'W' : /Macintosh/i.test(ua) ? 'M' : /Linux/i.test(ua) ? 'L' : '';
  return browser + gpuFamily(gl) + os;
}

function gpuFamily(gl) {
  if (!gl) return '';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const value = String(gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL || gl.RENDERER) || '');
    if (/SwiftShader|llvmpipe|software rasterizer/i.test(value)) return 'SW';
    const chip = value.match(/\b(Maleoon|Adreno|Mali|Xclipse|PowerVR)(?:\s*\(TM\))?[ -]*([GMT]?\d{2,4})\b/i);
    if (chip) return (chip[1] + chip[2]).toUpperCase();
    return /Apple GPU|Apple [AM]\d/i.test(value) ? 'APPLE' :
      /NVIDIA|GeForce/i.test(value) ? 'NV' : /AMD|Radeon/i.test(value) ? 'AMD' :
      /Intel/i.test(value) ? 'INTEL' : '';
  } catch { return ''; } // 某些浏览器屏蔽此扩展。
}

