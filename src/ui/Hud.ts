import { fmtInt } from './dom';

/** 未来の章で画面隅に出す「年・推計人口・消えた灯り」 */
export class Hud {
  private el = document.getElementById('hud')!;
  private year = document.getElementById('hud-year')!;
  private pop = document.getElementById('hud-pop')!;
  private dark = document.getElementById('hud-dark')!;
  private last = '';

  update(visible: boolean, yearIdx: number, total: number, darkCount: number): void {
    this.el.classList.toggle('is-visible', visible);
    if (!visible) return;
    const y = Math.round(2020 + yearIdx * 5);
    const key = `${y}|${total}|${darkCount}`;
    if (key === this.last) return;
    this.last = key;
    this.year.textContent = `${y}`;
    this.pop.textContent = fmtInt(total);
    this.dark.textContent = fmtInt(darkCount);
  }
}
