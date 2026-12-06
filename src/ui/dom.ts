const SVG_NS = 'http://www.w3.org/2000/svg';

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (parent) parent.appendChild(e);
  return e;
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: { className?: string; text?: string; attrs?: Record<string, string> } = {}, parent?: Element): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (props.className) e.className = props.className;
  if (props.text !== undefined) e.textContent = props.text;
  if (props.attrs) for (const [k, v] of Object.entries(props.attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

export const fmtInt = (n: number) => Math.round(n).toLocaleString('ja-JP');

/** 10,000 以上は「万」で表す（例：95.3万） */
export function fmtMan(n: number, digits = 1): string {
  if (Math.abs(n) < 10000) return fmtInt(n);
  return `${(n / 10000).toFixed(digits).replace(/\.0$/, '')}万`;
}

export function fmtSigned(n: number, digits = 1): string {
  const s = Math.abs(n).toFixed(digits);
  return n > 0 ? `+${s}` : n < 0 ? `−${s}` : s;
}

/** グラフの数値を表で見られるようにする（ツールチップに頼らない） */
export function tableView(parent: Element, caption: string, head: string[], rows: (string | number)[][]): void {
  const det = h('details', { className: 'chart-table' }, parent);
  h('summary', { text: '数値を表で見る' }, det);
  const wrap = h('div', { className: 'chart-table__scroll' }, det);
  const t = h('table', {}, wrap);
  h('caption', { className: 'visually-hidden', text: caption }, t);
  const tr = h('tr', {}, h('thead', {}, t));
  for (const c of head) h('th', { text: c, attrs: { scope: 'col' } }, tr);
  const tb = h('tbody', {}, t);
  for (const r of rows) {
    const row = h('tr', {}, tb);
    r.forEach((c, i) => h(i === 0 ? 'th' : 'td', { text: String(c), attrs: i === 0 ? { scope: 'row' } : {} }, row));
  }
}

/** 図の中のツールチップ（値を先に、ラベルを後に） */
export class ChartTip {
  readonly el: HTMLDivElement;
  constructor(parent: HTMLElement) {
    this.el = h('div', { className: 'chart-tip', attrs: { 'aria-hidden': 'true' } }, parent);
    this.el.hidden = true;
  }

  show(x: number, y: number, head: string, rows: { value: string; label: string; key?: string }[]): void {
    this.el.replaceChildren();
    h('div', { className: 'chart-tip__head', text: head }, this.el);
    for (const r of rows) {
      const row = h('div', { className: 'chart-tip__row' }, this.el);
      if (r.key) h('i', { className: r.key }, row);
      h('strong', { text: r.value }, row);
      h('span', { text: r.label }, row);
    }
    this.el.hidden = false;
    const pw = (this.el.parentElement as HTMLElement).clientWidth;
    const w = this.el.offsetWidth;
    const left = Math.min(Math.max(x + 12, 0), pw - w);
    this.el.style.transform = `translate(${left}px, ${Math.max(y - this.el.offsetHeight - 10, -8)}px)`;
  }

  hide(): void {
    this.el.hidden = true;
  }
}

/** 図の実際の幅に合わせて描き直す（SVG を縮小せず、文字を実寸で保つ） */
export function responsive(fig: HTMLElement, draw: (w: number) => void): void {
  let last = 0;
  const run = () => {
    const w = Math.round(fig.clientWidth);
    if (!w || Math.abs(w - last) < 4) return;
    last = w;
    fig.querySelectorAll(':scope > svg, :scope > .chart-tip').forEach((e) => e.remove());
    draw(w);
  };
  new ResizeObserver(run).observe(fig);
  run();
}
