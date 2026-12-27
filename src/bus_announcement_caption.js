// Broadcast subtitles have their own lane, independent from warnings, gameplay toasts and driver navigation.
const PHASE = Object.freeze({
  welcome: '发车', depart: '出站', approach: '即将到站', arrive: '到站',
  exterior: '线路', terminal: '终点', closing: '关门',
});

export class BusAnnouncementCaption {
  constructor(parent) {
    this.el = document.createElement('section');
    this.el.className = 'bus-pa-caption';
    this.el.hidden = true;
    this.el.setAttribute('aria-label', '公交报站字幕');
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-atomic', 'true');
    this.head = document.createElement('div');
    this.head.className = 'bus-pa-head';
    this.body = document.createElement('div');
    this.body.className = 'bus-pa-copy';
    this.el.append(this.head, this.body);
    parent.appendChild(this.el);
  }

  set(text, meta = {}) {
    const copy = String(text ?? '').trim();
    if (!copy) {
      if (!this.el.hidden) {
        this.el.hidden = true;
        this.head.textContent = '';
        this.body.textContent = '';
      }
      return;
    }
    const outside = meta.channel === 'exterior';
    const phase = Object.hasOwn(PHASE, meta.kind) ? PHASE[meta.kind] : '';
    const guide = meta.kind === 'guide';
    const head = guide ? meta.lineName + ' 沿途导览 · ' + meta.title :
      (outside ? '站外广播' : '车内广播') + (phase ? ' · ' + phase : '');
    this.el.classList.toggle('tour-guide', guide);
    if (head !== this.head.textContent) this.head.textContent = head;
    if (copy !== this.body.textContent) this.body.textContent = copy;
    this.el.classList.toggle('exterior', outside);
    this.el.classList.toggle('alert', meta.kind === 'closing' || meta.kind === 'terminal');
    this.el.hidden = false;
  }
}
