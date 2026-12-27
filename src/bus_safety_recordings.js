// Pre-rendered recordings are embedded. This never invokes speech synthesis.
let assets = {};
try {
  assets = import.meta.glob('./bus_safety_recordings/*.mp3', { eager: true, import: 'default', query: '?inline' });
} catch { /* Node tests do not transform the Vite asset glob. */ }
export function busSafetyMp3Bytes(uri) {
  if (!/^data:audio\/(?:mpeg|mp3);base64,/i.test(uri || '')) return null;
  try { return Uint8Array.from(atob(uri.slice(uri.indexOf(',') + 1)), c => c.charCodeAt(0)).buffer; }
  catch { return null; }
}
export async function decodeBusSafetyRecordings(context, urls = assets) {
  const kinds = ['left','right','left-short','right-short','left-safe','right-safe','moving','reverse','yard-in','yard-out','gap','overspeed'];
  const pairs = await Promise.all(kinds.map(async k => {
    const uri = urls['./bus_safety_recordings/' + k + '.mp3'];
    let data = busSafetyMp3Bytes(uri);
    try {
      if (!data && import.meta.env?.DEV && typeof location !== 'undefined' && typeof uri === 'string') {
        const url = new URL(uri, location.href);
        if (url.origin === location.origin && url.pathname.endsWith('/bus_safety_recordings/' + k + '.mp3')) {
          const response = await fetch(url);
          if (response.ok) data = await response.arrayBuffer();
        }
      }
      if (!data) return [k, null];
      const clip = await context.decodeAudioData(data);
      return [k, clip.duration > 0 && clip.duration <= 12 ? clip : null];
    } catch { return [k, null]; }
  }));
  return Object.fromEntries(pairs.filter(([,v])=>v));
}
