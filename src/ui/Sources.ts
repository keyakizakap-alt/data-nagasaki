import { ACCESSED, SOURCES } from '../data/sources';
import { h } from './dom';

export function renderSources(list: HTMLOListElement): void {
  for (const s of SOURCES) {
    const li = h('li', {}, list);
    const body = h('div', {}, li);
    const t = h('p', { className: 'title' }, body);
    t.textContent = `${s.org}「${s.title}」`;
    const a = h('a', { text: s.url, attrs: { href: s.url, rel: 'noopener', target: '_blank' } }, h('p', { className: 'meta' }, body));
    a.className = 'url';
    h('p', { className: 'meta', text: `使用箇所：${s.use}／取得日：${ACCESSED}${s.note ? `／注：${s.note}` : ''}` }, body);
    h('span', { className: `tag${s.official ? '' : ' tag--unofficial'}`, text: s.official ? '公式' : '非公式' }, li);
  }
}
