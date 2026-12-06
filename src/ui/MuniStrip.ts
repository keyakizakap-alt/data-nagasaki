import type { CensusData } from '../data/types';
import { ChartTip, fmtInt, fmtSigned, h, responsive, svg, tableView } from './dom';

export const ISLAND_MUNIS = ['42211', '42209', '42210', '42411', '42383'];

/** 21 市町の人口増減率（2020→2025）を 1 本の数直線に並べる */
export function renderMuniStrip(fig: HTMLElement, census: CensusData, onHover: (code: string | null) => void): void {
  const ms = [...census.municipalities].sort((a, b) => a.changeRate - b.changeRate);
  const pref = census.prefecture2025.changeRate;

  const legend = h('ul', { className: 'chart__legend' });
  fig.before(legend);
  const items: [string, string][] = [['key-dot key-dot--island', '島だけでできた5市町'], ['key-dot key-dot--up', '増加'], ['key-dot', 'その他の市町']];
  for (const [cls, text] of items) {
    const li = h('li', {}, legend);
    h('i', { className: cls }, li);
    li.appendChild(document.createTextNode(text));
  }

  const table = document.createElement('div');
  fig.after(table);
  tableView(table, '市町別の人口増減率（2020→2025年）', ['市町', '増減率', '2025年人口'], ms.map((m) => [m.name, `${fmtSigned(m.changeRate)}%`, fmtInt(m.pop2025)]));
  responsive(fig, (W) => draw(W));

  function draw(W: number): void {
  const H = 132, L = 14, R = 14, base = 70;
  const xMin = -14, xMax = 4;
  const X = (v: number) => L + ((v - xMin) / (xMax - xMin)) * (W - L - R);
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': fig.getAttribute('aria-label') ?? '' }, fig);
  svg('line', { class: 'axis', x1: L, x2: W - R, y1: base, y2: base }, root);
  for (let v = -12; v <= 4; v += 4) {
    svg('line', { class: 'grid', x1: X(v), x2: X(v), y1: base - 46, y2: base + 6 }, root);
    svg('text', { x: X(v), y: base + 22, 'text-anchor': 'middle' }, root).textContent = v === 0 ? '0%' : `${fmtSigned(v, 0)}%`;
  }
  svg('line', { class: 'pref', x1: X(pref), x2: X(pref), y1: base - 52, y2: base + 6 }, root);
  const pt = svg('text', { x: X(pref) + 5, y: base - 44 }, root);
  pt.appendChild(document.createTextNode('県全体 '));
  svg('tspan', { class: 'num' }, pt).textContent = `${fmtSigned(pref)}%`;

  // 重なる点は上へ積む（簡易ビースウォーム）
  const placed: { x: number; y: number }[] = [];
  const tip = new ChartTip(fig);
  const dots = new Map<string, SVGCircleElement>();
  for (const m of ms) {
    const x = X(m.changeRate);
    let y = base - 8;
    while (placed.some((p) => Math.abs(p.x - x) < 11 && Math.abs(p.y - y) < 11)) y -= 11;
    placed.push({ x, y });
    const isl = ISLAND_MUNIS.includes(m.code);
    const cls = m.changeRate > 0 ? 'dot dot--up' : isl ? 'dot dot--island' : 'dot dot--base';
    const c = svg('circle', { class: cls, cx: x, cy: y, r: 5 }, root);
    dots.set(m.code, c);
    const hit = svg('circle', { class: 'hit', cx: x, cy: y, r: 12, tabindex: 0, role: 'img', 'aria-label': `${m.name} ${fmtSigned(m.changeRate)}%` }, root);
    const show = () => {
      c.classList.add('is-hover');
      const r = root.getBoundingClientRect();
      const k = r.width / W;
      tip.show(x * k, y * k, m.name, [
        { value: `${fmtSigned(m.changeRate)}%`, label: '2020→2025年' },
        { value: `${fmtInt(m.pop2025)}人`, label: '2025年' },
      ]);
      onHover(m.code);
    };
    const hide = () => {
      c.classList.remove('is-hover');
      tip.hide();
      onHover(null);
    };
    hit.addEventListener('pointerenter', show);
    hit.addEventListener('focus', show);
    hit.addEventListener('pointerleave', hide);
    hit.addEventListener('blur', hide);
  }
  // 端の 2 市町だけ名前を添える
  const lo = ms[0], hi = ms[ms.length - 1];
  const loP = placed[0], hiP = placed[placed.length - 1];
  const tlo = svg('text', { x: loP.x - 2, y: base + 40, 'text-anchor': 'start' }, root);
  tlo.textContent = `${lo.name} ${fmtSigned(lo.changeRate)}%`;
  const thi = svg('text', { x: hiP.x + 2, y: base + 40, 'text-anchor': 'end' }, root);
  thi.textContent = `${hi.name} ${fmtSigned(hi.changeRate)}%`;

  }
}
