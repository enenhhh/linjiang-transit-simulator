// Exact group skip for r170's standard, already guarded point + spot loops.
// Never change lights, light counts, shader variants or renderer state.
// The getter observes the actual WebGLRenderer-bound light uniform arrays.
const FLAG = 'uAllLocalLightsActive';
const COUNT_IF = '#if ( ( NUM_POINT_LIGHTS > 0 ) || ( NUM_SPOT_LIGHTS > 0 ) )';
const POINT = '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )';
const SPOT = '#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )';
const DIR = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';
const UNROLL = '#pragma unroll_loop_start';

function zeroColor(c) {
  return c != null && c.r === 0 && c.g === 0 && c.b === 0;
}
function freshBoundZero(u, expected) {
  if (!Number.isSafeInteger(expected) || expected < 0) return false;
  // When Three does not upload the light uniforms for this material/program,
  // we cannot prove the GPU-side data from JS. Fail open: keep the old loop.
  // The original per-light guards still avoid the entire BRDF.
  if (u?.needsUpdate !== true || !Array.isArray(u.value) || u.value.length !== expected) return false;
  for (let i = 0; i < expected; ++i) {
    if (!zeroColor(u.value[i]?.color)) return false;
  }
  return true;
}

export function groupedLocalLights(shader, chunk) {
  if (!shader?.uniforms || typeof shader.fragmentShader !== 'string' ||
      typeof chunk !== 'string' || !shader.fragmentShader.includes('#include <common>') ||
      !shader.fragmentShader.includes('#include <lights_fragment_begin>')) return chunk;
  const a = chunk.indexOf(POINT), b = chunk.indexOf(SPOT), c = chunk.indexOf(DIR);
  if (!(a >= 0 && b > a && c > b) ||
      chunk.indexOf(POINT, a + POINT.length) >= 0 ||
      chunk.indexOf(SPOT, b + SPOT.length) >= 0 ||
      chunk.indexOf(DIR, c + DIR.length) >= 0) return chunk;
  const block = chunk.slice(a, c);
  if (block.split(UNROLL).length !== 3 ||
      !block.includes('pointLight.color != vec3(0.0)') ||
      !block.includes('spotLight.color != vec3(0.0)')) return chunk;
  const u = shader.uniforms, np = shader.numPointLights, ns = shader.numSpotLights;
  // Install a value for every program of this callback, even for the zero-light
  // compile. r170 may reuse a previously compiled program with the current
  // materialProperties.uniforms object, which came from a different variant.
  // Count mismatch when that happens conservatively returns 1 (old behavior).
  u[FLAG] = { get value() {
    return freshBoundZero(u.pointLights, np) && freshBoundZero(u.spotLights, ns) ? 0 : 1;
  }};
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
    '#include <common>\n'+COUNT_IF+'\nuniform int '+FLAG+';\n#endif\n');
  const guard = COUNT_IF+' && defined( RE_Direct )\n';
  return chunk.slice(0,a)+guard+'if ( '+FLAG+' != 0 ) {\n#endif\n'+
    block+guard+'}\n#endif\n'+chunk.slice(c);
}
