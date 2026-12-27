import assert from 'node:assert/strict';
import { deviceCode } from '../src/launch_device.js';

// 可识别的型号留简码，不认识的字符串（厂商/构建号等）一概不原样显示。
const gpu = value => ({
  getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 0x9246 }),
  getParameter: p => p === 0x9246 ? value : 'WebGL Renderer',
});
const phone = 'Mozilla/5.0 (Linux; Android 12; TEST-SERIAL Build/X; wv) Version/4.0 Chrome/150.0.0.0 Mobile Safari/537.36';
assert.equal(deviceCode(phone, gpu('ANGLE (HUAWEI, Maleoon 910, OpenGL ES 3.2)')), 'C150MALEOON910A12');
assert.equal(deviceCode(phone, gpu('Adreno (TM) 730')), 'C150ADRENO730A12');
assert.equal(deviceCode(phone, gpu('Mali-G78 MC24')), 'C150MALIG78A12');
assert.equal(deviceCode('Mozilla/5.0 (Linux; Android 10; K) Chrome/151.0.0.0'), 'C151A');
assert.equal(deviceCode(phone, gpu('blocked serial ED3AB-C1832')), 'C150A12');
assert.equal(deviceCode(phone, { getExtension() { throw Error(); } }), 'C150A12');
assert.equal(deviceCode('iPhone; CPU iPhone OS 17_3 Version/17.0 Mobile Safari', gpu('Apple GPU')), 'S17APPLEi17');
assert.equal(deviceCode('X11; Linux x86_64; HeadlessChrome/150.0', gpu('ANGLE (Google, SwiftShader Device (Subzero))')), 'C150SWL');
assert.equal(deviceCode('Windows NT 10.0; Firefox/139.1', gpu('NVIDIA GeForce RTX')), 'F139NVW');
assert.equal(deviceCode(''), '');
console.log('启动短码：系统与 GPU 的 10 个样例及隐私降级通过。');
