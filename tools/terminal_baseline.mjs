// 仅供历史版本指纹和覆盖对照组使用。剥离本期明确新增的首末段，
// 逐条确认两侧接缝，再用 1603（或更早）完整哈希验证内部站序、站位及道路。
import assert from 'node:assert/strict';
import { TERMINAL_LINKS } from '../src/bus_terminal_hubs.js';

export function withoutTerminalLinks(line) {
  let l = line.shortExtensionOriginal ? {...line,...line.shortExtensionOriginal} : line;
  for (const [name, reverse, anchor, links, extra] of TERMINAL_LINKS) {
    if (name !== l.name) continue;
    const f = reverse?'legsBack':'legs', b = reverse?'legs':'legsBack';
    const a = reverse?'stopsBack':'stops', z = reverse?'stops':'stopsBack';
    const n = links.length, m = extra.length;
    assert.deepEqual(l[a].slice(-m-1),[anchor,...extra],name+' 延伸站点不符');
    assert.deepEqual(l[f].slice(l[f].length-n).map(p=>p.edge*p.dirSign),links);
    assert.deepEqual(l[b].slice(0,n).map(p=>p.edge*p.dirSign),links.slice().reverse().map(id=>-id));
    l={...l, [f]:l[f].slice(0,l[f].length-n), [b]:l[b].slice(n), [a]:l[a].slice(0,-m), [z]:l[z].slice(m)};
  }
  return l;
}

