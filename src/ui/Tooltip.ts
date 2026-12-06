import type { CensusMuni } from '../data/types';
import { fmtInt, fmtSigned, h } from './dom';

/** 地形にカーソルを置いたときの市町の情報 */
export class Tooltip {
  private current = '';
  constructor(private el: HTMLElement) {}

  show(m: CensusMuni, ratio2050: number | undefined, x: number, y: number): void {
    if (this.current !== m.code) {
      this.current = m.code;
      this.el.replaceChildren();
      h('div', { className: 'tooltip__name', text: m.name }, this.el);
      const dl = h('dl', {}, this.el);
      const row = (k: string, v: string) => {
        h('dt', { text: k }, dl);
        h('dd', { text: v }, dl);
      };
      row('人口（2025年）', `${fmtInt(m.pop2025)}人`);
      row('5年間の増減', `${fmtSigned(m.changeRate)}%`);
      row('65歳以上', `${m.r65.toFixed(1)}%`);
      if (ratio2050) row('2050年推計', `2020年の${Math.round(ratio2050 * 100)}%`);
    }
    this.el.hidden = false;
    const w = this.el.offsetWidth, hh = this.el.offsetHeight;
    const left = x + 18 + w > window.innerWidth ? x - w - 18 : x + 18;
    const top = Math.min(Math.max(y - hh / 2, 8), window.innerHeight - hh - 8);
    this.el.style.transform = `translate(${left}px, ${top}px)`;
  }

  hide(): void {
    this.el.hidden = true;
    this.current = '';
  }
}
