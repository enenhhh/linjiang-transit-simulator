// The passenger screens are canvas textures: CSS on the DOM cannot change
// their typeface. Let the font's unicode range select just the numbers.
export const BUS_TEXT_FONT = '"Bus Display Numbers","Noto Sans SC Variable","HarmonyOS Sans SC","PingFang SC","Microsoft YaHei UI","Microsoft YaHei",sans-serif';
export const BUS_NUMBER_FONT = '"Rajdhani","Bahnschrift","DIN Alternate","Roboto Condensed","Segoe UI",sans-serif';

let pending, settled = false;
export const busDisplayFontsSettled = () => settled;

// Only for the bus sign and LCD contexts (default kerning, spacing and scale).
// Never keep a native TextMetrics object, canvas or vehicle alive. A new
// FontFaceSet loading cycle replaces ready, even if it finished between draws.
const textMetrics = new Map();
let measuredFonts, measuredFontSet;
export function measureBusText(g, text) {
  const fonts = globalThis.document?.fonts;
  if (!settled || fonts?.status !== 'loaded') return g.measureText(text);
  const ready = fonts.ready;
  if (fonts !== measuredFontSet || ready !== measuredFonts) { textMetrics.clear(); measuredFontSet = fonts; measuredFonts = ready; }
  const key = JSON.stringify([g.font,g.textBaseline,g.textAlign,g.direction,g.fontKerning,g.letterSpacing,g.wordSpacing,g.fontStretch,g.fontVariantCaps,g.textRendering,String(text)]);
  const hit = textMetrics.get(key);
  if (hit) return hit;
  const m = g.measureText(text);
  const metrics = {width:m.width, actualBoundingBoxLeft:m.actualBoundingBoxLeft,
    actualBoundingBoxRight:m.actualBoundingBoxRight, actualBoundingBoxAscent:m.actualBoundingBoxAscent,
    actualBoundingBoxDescent:m.actualBoundingBoxDescent};
  if (textMetrics.size >= 512) textMetrics.delete(textMetrics.keys().next().value);
  textMetrics.set(key, metrics);
  return metrics;
}

export function prepareBusDisplayFonts() {
  const fonts = globalThis.document?.fonts;
  if (!fonts?.load) return Promise.resolve();
  return pending ||= Promise.allSettled([
    fonts.load('700 24px "Bus Display Numbers"', '0123456789 12:00 2026-12-16'),
    fonts.load('700 24px Rajdhani', '0123456789 12:00'),
    fonts.load('600 24px Rajdhani', '0123456789 12:00'),
  ]).then(() => { settled = true; });
}
