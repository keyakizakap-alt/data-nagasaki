import type { CensusData } from '../data/types';
import { ChartTip, fmtInt, fmtMan, h, responsive, svg, tableView } from './dom';

/** 人口の推移（国勢調査）と将来推計（国交省メッシュ推計の合計）。同じ軸に 2 系列 */
export class PopulationChart {
  private cursor: SVGLineElement | null = null;
  private X: (y: number) => number = () => 0;
  private year: number | null = null;

  constructor(fig: HTMLElement, census: CensusData, projYears: number[], projTotals: number[]) {
    const act = census.series.map((d) => ({ year: d.year, v: d.total }));
    const proj = projYears.map((y, i) => ({ year: y, v: projTotals[i] }));
    const legend = h('ul', { className: 'chart__legend' });
    fig.before(legend);
    const li1 = h('li', {}, legend);
    h('i', { className: 'key-line' }, li1);
    li1.appendChild(document.createTextNode('国勢調査（実績）'));
    const li2 = h('li', {}, legend);
    h('i', { className: 'key-line key-line--proj' }, li2);
    li2.appendChild(document.createTextNode('国交省の推計（2020年基準）'));
    const years = [...new Set([...act.map((d) => d.year), ...proj.map((d) => d.year)])].sort((a, b) => a - b);
    const table = document.createElement('div');
    fig.after(table);
    tableView(
      table,
      '長崎県の人口（国勢調査）と将来推計',
      ['年', '国勢調査（人）', '推計（人）'],
      years.map((y) => [y, fmtInt(act.find((d) => d.year === y)?.v ?? NaN).replace('NaN', '—'), fmtInt(proj.find((d) => d.year === y)?.v ?? NaN).replace('NaN', '—')]),
    );
    responsive(fig, (W) => this.draw(fig, W, act, proj, years));
  }

  private draw(fig: HTMLElement, W: number, act: { year: number; v: number }[], proj: { year: number; v: number }[], years: number[]): void {
    const H = 230, L = 40, R = 16, T = 18, B = 26;
    const x0 = 1920, x1 = 2070, yMax = 2000000;
    const X = (y: number) => L + ((y - x0) / (x1 - x0)) * (W - L - R);
    const Y = (v: number) => T + (1 - v / yMax) * (H - T - B);
    this.X = X;

    const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': fig.getAttribute('aria-label') ?? '' }, fig);
    for (let v = 0; v <= yMax; v += 500000) {
      svg('line', { class: v === 0 ? 'axis' : 'grid', x1: L, x2: W - R, y1: Y(v), y2: Y(v) }, root);
      svg('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end' }, root).textContent = v === 0 ? '0' : `${v / 10000}万`;
    }
    for (const yr of W < 360 ? [1920, 1970, 2025, 2070] : [1920, 1960, 2000, 2025, 2070]) {
      svg('text', { x: X(yr), y: H - 8, 'text-anchor': yr === 2070 ? 'end' : yr === 1920 ? 'start' : 'middle' }, root).textContent = `${yr}`;
    }
    const path = (d: { year: number; v: number }[]) => d.map((p, i) => `${i ? 'L' : 'M'}${X(p.year).toFixed(1)},${Y(p.v).toFixed(1)}`).join('');
    svg('path', { class: 'line line--proj', d: path(proj) }, root);
    svg('path', { class: 'line line--sea', d: path(act) }, root);

    this.cursor = svg('line', { class: 'year-cursor', y1: T, y2: H - B, x1: X(2020), x2: X(2020), visibility: 'hidden' }, root);

    const peak = act.reduce((a, b) => (b.v > a.v ? b : a));
    const nowA = act[act.length - 1];
    const end = proj[proj.length - 1];
    const label = (x: number, y: number, pre: string, num: string, anchor = 'start') => {
      const t = svg('text', { x, y, 'text-anchor': anchor }, root);
      t.appendChild(document.createTextNode(pre));
      svg('tspan', { class: 'num' }, t).textContent = num;
    };
    svg('circle', { class: 'dot dot--sea', cx: X(peak.year), cy: Y(peak.v), r: 4.5 }, root);
    label(X(peak.year), Y(peak.v) - 10, `${peak.year}年 `, `${fmtMan(peak.v)}人`, 'middle');
    svg('circle', { class: 'dot dot--sea', cx: X(nowA.year), cy: Y(nowA.v), r: 4.5 }, root);
    label(X(nowA.year) + 8, Y(nowA.v) - 8, `${nowA.year}年 `, `${fmtMan(nowA.v)}人`);
    svg('circle', { class: 'dot dot--amber', cx: X(end.year), cy: Y(end.v), r: 4.5 }, root);
    label(X(end.year), Y(end.v) + 20, `${end.year}年 `, `${fmtMan(end.v)}人`, 'end');

    // ホバー：その年の実績と推計を 1 つのツールチップに
    const hover = svg('line', { class: 'cursor', y1: T, y2: H - B, x1: -10, x2: -10, visibility: 'hidden' }, root);
    const hit = svg('rect', { class: 'hit', x: L, y: T, width: W - L - R, height: H - T - B }, root);
    const tip = new ChartTip(fig);
    const move = (ev: PointerEvent) => {
      const r = root.getBoundingClientRect();
      const sx = ((ev.clientX - r.left) / r.width) * W;
      const yr = x0 + ((sx - L) / (W - L - R)) * (x1 - x0);
      const near = years.reduce((a, b) => (Math.abs(b - yr) < Math.abs(a - yr) ? b : a));
      const a = act.find((d) => d.year === near);
      const p = proj.find((d) => d.year === near);
      hover.setAttribute('x1', String(X(near)));
      hover.setAttribute('x2', String(X(near)));
      hover.setAttribute('visibility', 'visible');
      const rows = [];
      if (a) rows.push({ value: `${fmtInt(a.v)}人`, label: '国勢調査', key: 'key-line' });
      if (p) rows.push({ value: `${fmtInt(p.v)}人`, label: '推計', key: 'key-line key-line--proj' });
      const k = r.width / W;
      tip.show(X(near) * k, Y((a ?? p)!.v) * k, `${near}年`, rows);
    };
    hit.addEventListener('pointermove', move);
    hit.addEventListener('pointerdown', move);
    hit.addEventListener('pointerleave', () => {
      hover.setAttribute('visibility', 'hidden');
      tip.hide();
    });
    this.setYear(this.year);
  }

  /** 3D の年（2020〜2070）と連動するカーソル */
  setYear(year: number | null): void {
    this.year = year;
    if (!this.cursor) return;
    if (year === null) {
      this.cursor.setAttribute('visibility', 'hidden');
      return;
    }
    this.cursor.setAttribute('x1', String(this.X(year)));
    this.cursor.setAttribute('x2', String(this.X(year)));
    this.cursor.setAttribute('visibility', 'visible');
  }
}
