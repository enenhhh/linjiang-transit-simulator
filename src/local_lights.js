// 公交驾驶时车内灯、远光与倒车灯会随时开关。不能靠切换 Light.visible
// 减灯（会使 NUM_*_LIGHTS 变化并重编全场着色器）。对 three r170 的标准
// 物理材质，在同一着色器中跳过颜色为全零的灯，或已在照明范围外的 BRDF。
// 保留三维阴影、照度、反射、色调映射；不修改 Three 全局 ShaderChunk。
import { MOBILE_BOOST } from './settings.js';
import * as THREE from 'three';

const source = THREE.ShaderChunk.lights_fragment_begin;
const loops = /((pointLight|spotLight) = (?:pointLights|spotLights)\[ i \];)([\s\S]*?)(RE_Direct\( directLight,[^;]+;)/g;
// MeshStandard's direct Lambert and GGX terms both multiply the incident
// irradiance by max(dot(N,L),0). On its dark hemisphere the exact result is
// zero, even with shadows, specular environment, wet roads and normal maps.
// Do not evaluate shadow sampling / BRDF there. Physical clearcoat can have
// an independent normal, so keep its full direct-light path.
const normalGate = `#if defined( USE_CLEARCOAT )
  if (directLight.visible) {
  #else
  if (directLight.visible && dot(geometryNormal, directLight.direction) > 0.0) {
  #endif`;
function guardLocal(_all, assign, light, body, direct) {
  const infoStart=body.indexOf('get'+(light==='pointLight'?'Point':'Spot')+'LightInfo(');
  if(infoStart<0)return _all;
  const infoEnd=body.indexOf(');',infoStart)+2;
  if(infoEnd<2)return _all;
  return assign+'\n if ('+light+'.color != vec3(0.0)) {'+body.slice(0,infoEnd)+'\n'+normalGate+
    body.slice(infoEnd)+' if (directLight.visible) '+direct+'\n }\n }';
}
const sunLoop = /(getDirectionalLightInfo\( directionalLight, directLight \);)([\s\S]*?)(RE_Direct\( directLight,[^;]+;)/;
const guarded = THREE.REVISION === '170' && source.match(loops)?.length === 2 && sunLoop.test(source) ?
  source.replace(loops, guardLocal).replace(sunLoop, '$1\n'+normalGate+'$2$3\n }') : null;
const revisionOK=THREE.REVISION==='170';
const envPhysical=THREE.ShaderChunk.envmap_physical_pars_fragment;
// Early zero returns before world-space transform / cubemap selection / texture
// sampling. The HDR environment and its intensity remain exactly as before.
const envZero=revisionOK && envPhysical.match(/#ifdef ENVMAP_TYPE_CUBE_UV/g)?.length===3
  ? envPhysical.replace(/#ifdef ENVMAP_TYPE_CUBE_UV/g,
      '#ifdef ENVMAP_TYPE_CUBE_UV\n if (envMapIntensity == 0.0) return vec3(0.0);')
  : null;
const indirect=THREE.ShaderChunk.lights_fragment_end;
const indirectZero=revisionOK&&indirect.includes('RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance,')
  ? indirect.replace('#if defined( RE_IndirectSpecular )','#if defined( RE_IndirectSpecular ) && defined( USE_ENVMAP )')
      .replace('RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance,',
        'if (envMapIntensity != 0.0) RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance,')
  : null;
const emissiveSrc=THREE.ShaderChunk.emissivemap_fragment;
const emissiveZero=revisionOK&&emissiveSrc.includes('totalEmissiveRadiance *= emissiveColor.rgb;')
  ? emissiveSrc.replace('#ifdef USE_EMISSIVEMAP','#ifdef USE_EMISSIVEMAP\n if (totalEmissiveRadiance != vec3(0.0)) {')
      .replace('totalEmissiveRadiance *= emissiveColor.rgb;','totalEmissiveRadiance *= emissiveColor.rgb;\n }')
  : null;
// A custom material may opt in AFTER completing its own shader replacements.
// This routine never wraps or replaces callbacks, and does not apply the
// historical approximate mobile shadow/environment profile. Custom callers
// must retain Three's standard physical direct/indirect light accumulation.
// Only opt into emissiveGuard at the final compile step: a later callback
// may still need the original #include <emissivemap_fragment> anchor.
export function exactZeroPBR(shader,{emissiveGuard=false}={}){
  if(!revisionOK)return;
  let frag=shader.fragmentShader;
  if(guarded)frag=frag.replace('#include <lights_fragment_begin>',guarded);
  if(envZero)frag=frag.replace('#include <envmap_physical_pars_fragment>',envZero);
  if(indirectZero)frag=frag.replace('#include <lights_fragment_end>',indirectZero);
  if(emissiveGuard&&emissiveZero)frag=frag.replace('#include <emissivemap_fragment>',emissiveZero);
  shader.fragmentShader=frag;
}

// r170 PCF_SOFT does 16 depth comparisons per lit fragment. Blend
// the four adjacent comparison results at the same texel centers. Leave
// point shadows and all third-party material callbacks alone.
const soft = THREE.ShaderChunk.shadowmap_pars_fragment;
const start = soft.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )');
const end = soft.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )',start);
const mobileShadow = MOBILE_BOOST && start>0 && end>start
  && soft.slice(start,end).split('texture2DCompare(').length===17
  ? soft.slice(0,start) + `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
      vec2 t = vec2(1.0) / shadowMapSize;
      vec2 f = fract(shadowCoord.xy * shadowMapSize + 0.5);
      vec2 uv = shadowCoord.xy - f * t;
      shadow = mix(
        mix(texture2DCompare(shadowMap,uv,shadowCoord.z),
            texture2DCompare(shadowMap,uv+vec2(t.x,0.0),shadowCoord.z), f.x),
        mix(texture2DCompare(shadowMap,uv+vec2(0.0,t.y),shadowCoord.z),
            texture2DCompare(shadowMap,uv+t,shadowCoord.z), f.x), f.y);
      ` + soft.slice(end)
  : null;
// For ground/standard materials keep the shipping shader. Extra branches
// increased bus GPU time on the same road, even when every pixel matched.
const oldGuarded = THREE.REVISION === '170' && source.match(loops)?.length === 2 ?
  source.replace(loops, '$1\n if ($2.color != vec3(0.0)) { $3 if (directLight.visible) $4\n }') : null;
export function guardedLights(shader) {
  if(oldGuarded)shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>',oldGuarded);
  // For matte paint/asphalt near the coarsest PMREM mip, reuse the diffuse
  // environment lookup. Preserve full radiance on wet roads, windows and metals.
  if(MOBILE_BOOST){
    if(mobileShadow)shader.fragmentShader=shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',mobileShadow);
    const maps=THREE.ShaderChunk.lights_fragment_maps.replace(
      'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );',
      `#if defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV ) && defined( RE_IndirectDiffuse )
        if(roughness >= 0.84 && metalness < 0.12) radiance += iblIrradiance * RECIPROCAL_PI;
        else
       #endif
        radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_maps>',maps);
  }
}

export function saveUnlitWork(material) {
  if (!guarded || !material?.isMeshStandardMaterial ||
      material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile ||
      material.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey) return;
  material.onBeforeCompile = guardedLights;
  material.needsUpdate = true;
}
