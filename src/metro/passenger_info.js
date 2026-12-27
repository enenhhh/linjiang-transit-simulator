// One onboard announcement clock for PIS and both sound modes. Simulation time
// pauses and fast-forwards with the train and keeps running outside render LOD.
export const METRO_NOTICE_SECONDS = { depart: 6, approach: 7 };
export const METRO_PA_APPROACH_METRES = 380;

function setNotice(t, kind, st, now) {
  t.pis = { kind, stop:st, index:t.stopIdx, path:t.path, start:now, end:now+METRO_NOTICE_SECONDS[kind] };
}
export function startMetroDepartureNotice(t, now) {
  const st=t.path.stops[t.stopIdx];
  if (st && !t.withdraw) setNotice(t,'depart',st,now);
  else t.pis=null;
}
export function updateMetroPassengerInfo(t, now) {
  const st=t.path.stops[t.stopIdx];
  const same=t.pis?.path===t.path && t.pis?.index===t.stopIdx;
  if (!same && t.pis) t.pis=null;
  if (!st || t.withdraw || t.state!=='run' || t.approachNoticeStop===st) return;
  const toGo=st.d-t.d;
  if (toGo>0 && toGo<=METRO_PA_APPROACH_METRES && t.v>.4) {
    t.approachNoticeStop=st;
    setNotice(t,'approach',st,now);
  }
}
export function activeMetroNotice(t, now) {
  const p=t.pis;
  if (!p || now<p.start || now>=p.end || p.path!==t.path || p.index!==t.stopIdx ||
      p.stop!==t.path.stops[t.stopIdx] || t.withdraw || t.closingService ||
      (p.kind==='depart' && t.state!=='run')) return null;
  return p;
}
