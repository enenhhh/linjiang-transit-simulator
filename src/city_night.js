// Street-level commercial lighting. Doesn't alter roads, traffic signals,
// occlusion, far buildings, or how many lights and materials are submitted.
const clamp=v=>Math.max(0,Math.min(1,v));
const fade=(a,b,h)=>{const t=clamp((h-a)/(b-a));return t*t*(3-2*t);};
export function commercialNightLighting(tod, nightWindows, streetOn) {
  const wrapped=((tod%24)+24)%24, hour=wrapped<6?wrapped+24:wrapped;
  const closed=fade(21.5,24.5,hour);
  const office=fade(20.5,25,hour);
  return {
    podium: nightWindows*(.64-.44*closed),
    curtain: nightWindows*(.51-.26*office),
    glass: nightWindows*(.48-.22*office),
    ads: .10+streetOn*(.44-.32*closed),
    signs: streetOn*(.41-.26*closed),
  };
}
