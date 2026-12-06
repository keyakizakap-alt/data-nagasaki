import type { FisheriesData } from '../data/types';
import { ChartTip, fmtInt, fmtMan, responsive, svg, tableView } from './dom';

/** 長崎県の海面漁獲量の推移（面グラフ・1 系列） */
export function renderCatchChart(fig: HTMLElement, data: FisheriesData): void {
  const s = data.series;
  let animated = false;
  const table = document.createElement('div');
  fig.after(table);
  tableView(table, '長崎県の海面漁獲量（t）', ['年', '漁獲量（t）'], s.map((d) => [d.year, fmtInt(d.tons)]));
  responsive(fig, (W) => draw(W));

  function draw(W: number): void {
  const H = 220, L = 46, R = 14, T = 26, B = 26;
  const x0 = s[0].year, x1 = s[s.length - 1].year;
  const yMax = 1000000;
  const X = (y: number) => L + ((y - x0) / (x1 - x0)) * (W - L - R);
  const Y = (v: number) => T + (1 - v / yMax) * (H - T - B);
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': fig.getAttribute('aria-label') ?? '' }, fig);

  for (let v = 0; v <= yMax; v += 250000) {
    svg('line', { class: v === 0 ? 'axis' : 'grid', x1: L, x2: W - R, y1: Y(v), y2: Y(v) }, root);
    svg('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end' }, root).textContent = v === 0 ? '0' : `${v / 10000}万t`;
  }
  for (const yr of W < 360 ? [1960, 1990, 2020] : [1960, 1980, 2000, 2020]) {
    svg('text', { x: X(yr), y: H - 8, 'text-anchor': 'middle' }, root).textContent = `${yr}`;
  }
  const pts = s.map((d) => `${X(d.year).toFixed(1)},${Y(d.tons).toFixed(1)}`);
  svg('path', { class: 'area', d: `M${X(x0)},${Y(0)}L${pts.join('L')}L${X(x1)},${Y(0)}Z` }, root);
  const line = svg('path', { class: 'line line--sea draw', d: `M${pts.join('L')}` }, root);

  const peak = s.reduce((a, b) => (b.tons > a.tons ? b : a));
  const last = s[s.length - 1];
  svg('circle', { class: 'dot dot--sea', cx: X(peak.year), cy: Y(peak.tons), r: 4.5 }, root);
  svg('circle', { class: 'dot dot--sea', cx: X(last.year), cy: Y(last.tons), r: 4.5 }, root);
  const tp = svg('text', { x: X(peak.year) + 8, y: Y(peak.tons) - 4 }, root);
  tp.appendChild(document.createTextNode(`${peak.year}年 `));
  const tps = svg('tspan', { class: 'num' }, tp);
  tps.textContent = `${fmtMan(peak.tons)}t`;
  const tl = svg('text', { x: X(last.year), y: Y(last.tons) - 12, 'text-anchor': 'end' }, root);
  tl.appendChild(document.createTextNode(`${last.year}年 `));
  svg('tspan', { class: 'num' }, tl).textContent = `${fmtMan(last.tons)}t`;

  // 線を描く演出
  if (!animated) {
    const len = (line as SVGPathElement).getTotalLength?.() ?? 2000;
    line.style.strokeDasharray = `${len}`;
    line.style.strokeDashoffset = `${len}`;
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) {
        animated = true;
        line.style.strokeDashoffset = '0';
        io.disconnect();
      }
    });
    io.observe(fig);
  }

  // ホバー：十字線が最も近い年に吸着
  const cursor = svg('line', { class: 'cursor', y1: T, y2: H - B, x1: -10, x2: -10, visibility: 'hidden' }, root);
  const hit = svg('rect', { class: 'hit', x: L, y: T - 10, width: W - L - R, height: H - T - B + 10 }, root);
  const tip = new ChartTip(fig);
  const move = (ev: PointerEvent) => {
    const r = root.getBoundingClientRect();
    const sx = ((ev.clientX - r.left) / r.width) * W;
    const yr = Math.round(x0 + ((sx - L) / (W - L - R)) * (x1 - x0));
    const d = s.find((p) => p.year === Math.min(Math.max(yr, x0), x1));
    if (!d) return;
    cursor.setAttribute('x1', String(X(d.year)));
    cursor.setAttribute('x2', String(X(d.year)));
    cursor.setAttribute('visibility', 'visible');
    const k = r.width / W;
    tip.show(X(d.year) * k, Y(d.tons) * k, `${d.year}年`, [{ value: `${fmtInt(d.tons)}t`, label: '漁獲量', key: 'key-line' }]);
  };
  hit.addEventListener('pointermove', move);
  hit.addEventListener('pointerdown', move);
  hit.addEventListener('pointerleave', () => {
    cursor.setAttribute('visibility', 'hidden');
    tip.hide();
  });

  }
}
