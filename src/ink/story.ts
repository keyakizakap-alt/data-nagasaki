import type { View } from './InkMap';

/** 章ごとの地図の範囲（元画像の画素）と時。year: 0=いま, 1=いま生まれた子が大人になるころ, 2=その子どもが大人になるころ */
export interface InkFrame {
  step: string;
  view: View;
  /** 縦長の画面（幅 768px 未満）での範囲。文章が下に来るので、見せたい場所を上に寄せる */
  mobile?: View;
  year: number;
}

// 長崎県の陸地の外接枠は x 195〜1507, y 139〜2047（市町境界データから算出）
const FULL: View = { x: 851, y: 1093, span: 2060 };

export const FRAMES: InkFrame[] = [
  { step: 'hero', view: FULL, mobile: { x: 851, y: 1211, span: 2200 }, year: 0 },
  { step: 'now', view: { x: 1060, y: 1600, span: 900 }, mobile: { x: 1100, y: 1640, span: 1000 }, year: 0 }, // 長崎市〜西彼杵半島
  { step: 'grown', view: { x: 930, y: 1640, span: 1080 }, mobile: { x: 1000, y: 1640, span: 1500 }, year: 1 }, // 本土と五島の一部
  { step: 'next', view: { x: 430, y: 1815, span: 560 }, mobile: { x: 410, y: 1830, span: 660 }, year: 2 }, // 五島列島
  { step: 'remain', view: FULL, mobile: { x: 1150, y: 1916, span: 1300 }, year: 2 }, // スマホでは本土の港町に寄る
];

export const WHEN = ['いま', 'いま生まれた子が、大人になるころ', 'その子どもが、大人になるころ'];

export function whenLabel(year: number): string {
  return WHEN[Math.min(2, Math.max(0, Math.round(year)))];
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export interface InkState {
  view: View;
  year: number;
  index: number; // いちばん近い章
}

export class InkDirector {
  readonly els: HTMLElement[] = [];
  private frames: InkFrame[] = [];
  private centers: number[] = [];
  readonly state: InkState = { view: { ...FULL }, year: 0, index: 0 };

  constructor() {
    for (const f of FRAMES) {
      const el = document.querySelector<HTMLElement>(`[data-step="${f.step}"]`);
      if (!el) continue;
      this.els.push(el);
      this.frames.push(f);
    }
    this.measure();
    window.addEventListener('resize', () => this.measure());
  }

  measure(): void {
    const sy = window.scrollY;
    this.centers = this.els.map((el) => {
      const r = el.getBoundingClientRect();
      return r.top + sy + r.height / 2;
    });
  }

  update(): InkState {
    const c = window.scrollY + window.innerHeight * 0.5;
    const n = this.centers.length;
    let i = 0, t = 0;
    if (c <= this.centers[0]) t = 0;
    else if (c >= this.centers[n - 1]) {
      i = n - 2;
      t = 1;
    } else {
      while (i < n - 2 && c >= this.centers[i + 1]) i++;
      t = (c - this.centers[i]) / (this.centers[i + 1] - this.centers[i]);
    }
    const narrow = window.innerWidth < 768;
    const A = this.frames[i], B = this.frames[i + 1];
    const va = (narrow && A.mobile) || A.view, vb = (narrow && B.mobile) || B.view;
    const k = smooth(0.15, 0.85, t);
    const s = this.state;
    s.view.x = va.x + (vb.x - va.x) * k;
    s.view.y = va.y + (vb.y - va.y) * k;
    s.view.span = Math.exp(Math.log(va.span) + (Math.log(vb.span) - Math.log(va.span)) * k);
    s.year = A.year + (B.year - A.year) * smooth(0.2, 0.8, t);
    s.index = t < 0.5 ? i : i + 1;
    return s;
  }

  isLast(index: number): boolean {
    return index === this.frames.length - 1;
  }
}
