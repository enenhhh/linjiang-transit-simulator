// The passenger screens are canvas textures: CSS on the DOM cannot change
// their typeface. Let the font's unicode range select just the numbers.
export const BUS_TEXT_FONT = '"Bus Display Numbers","Noto Sans SC Variable","HarmonyOS Sans SC","PingFang SC","Microsoft YaHei UI","Microsoft YaHei",sans-serif';
export const BUS_NUMBER_FONT = '"Rajdhani","Bahnschrift","DIN Alternate","Roboto Condensed","Segoe UI",sans-serif';

let pending, settled = false;
export const busDisplayFontsSettled = () => settled;
export function prepareBusDisplayFonts() {
  const fonts = globalThis.document?.fonts;
  if (!fonts?.load) return Promise.resolve();
  return pending ||= Promise.allSettled([
    fonts.load('700 24px "Bus Display Numbers"', '0123456789 12:00 2026-12-16'),
    fonts.load('700 24px Rajdhani', '0123456789 12:00'),
    fonts.load('600 24px Rajdhani', '0123456789 12:00'),
  ]).then(() => { settled = true; });
}
