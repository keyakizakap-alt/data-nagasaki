import { BOWL_R } from './geometry';
import type { Cam } from './NoodleStage';

/** 凡例の出し分け */
export type LegendMode = 'none' | 'map' | 'back' | 'age' | 'rim';

/** 章ごとの絵の状態。値は章の間でなめらかに補間する */
export interface Look {
  grow: number; // 濃い麺ののびた割合（いちばん遠い行き先までを 1）
  noodles: number; // 濃い麺の濃さ
  back: number; // 淡い麺ののびた割合と濃さ
  land: number; // 日本列島
  bowl: number; // 丼の中（スープ・麺・かまぼこ）
  steam: number;
  age: number; // 年齢の麺
  places: number; // 行き先の名前
  marks: number; // 丼の縁の目印（年のはじめ・春）
}

/** 見せたい範囲（地図の画素）。画面の空いているところ（文章の反対側）に収める */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Frame {
  step: string;
  fit?: Box;
  cam?: Cam; // fit がないときの固定のカメラ（PC）
  mobile?: Cam; // 同（狭い画面：isNarrow）
  look: Look;
  narrowLook?: Partial<Look>; // 狭い画面だけ変える見た目
  track?: boolean; // 章の文字と一緒に絵もスクロールさせる（最後の円相）
  legend: LegendMode;
}

/** スマホ配置（文章が下、絵が上）にする画面か。縦長のタブレットもこちらに入れる。noodle.css の @media と揃える */
export function isNarrow(W = window.innerWidth, H = window.innerHeight): boolean {
  return W < 768 || (W < 1024 && H >= W);
}

/** 文章の側を空けるずらし（画面の幅・高さに対する割合） */
export function shiftFor(W: number, H: number): [number, number] {
  return isNarrow(W, H) ? [0, 0.17] : [0.12, 0];
}

/** 画面のうち、絵を置ける場所（CSS 画素）。PC は文章の左、スマホは文章の上 */
function freeArea(W: number, H: number) {
  return isNarrow(W, H) ? { cx: W / 2, cy: H * 0.32, w: W * 0.9, h: H * 0.5 } : { cx: W * 0.36, cy: H * 0.52, w: W * 0.62, h: H * 0.86 };
}

export function fitCam(b: Box, W: number, H: number): Cam {
  const f = freeArea(W, H);
  const s = Math.max((b.x1 - b.x0) / f.w, (b.y1 - b.y0) / f.h);
  const [sx, sy] = shiftFor(W, H);
  const bx = (b.x0 + b.x1) / 2, by = (b.y0 + b.y1) / 2;
  return {
    x: bx - (f.cx - W / 2) * s - sx * W * s,
    y: by - (f.cy - H / 2) * s - sy * H * s,
    span: s / Math.max(1 / H, 0.72 / W),
  };
}

const LOOK0: Look = { grow: 0, noodles: 0, back: 0, land: 0, bowl: 1, steam: 1, age: 0, places: 0, marks: 0 };

export function makeFrames(o: [number, number], mapSize: [number, number]): Frame[] {
  const R = BOWL_R;
  const bowl = (pad: number, right = 0): Box => ({ x0: o[0] - R * pad, x1: o[0] + R * (pad + right), y0: o[1] - R * (pad + 0.1), y1: o[1] + R * pad });
  const japan: Box = { x0: 0, y0: 0, x1: mapSize[0], y1: mapSize[1] };
  return [
    { step: 'hero', fit: bowl(1.22), look: { ...LOOK0 }, legend: 'none' },
    { step: 'origin', fit: bowl(1.4), look: { ...LOOK0 }, legend: 'none' },
    {
      step: 'now',
      cam: { x: o[0] + 40, y: o[1] - 50, span: 380 },
      mobile: { x: o[0] + 30, y: o[1] - 40, span: 330 },
      look: { ...LOOK0, grow: 0.13, noodles: 1, land: 0.75, steam: 0 },
      legend: 'map',
    },
    // 長崎の丼から、東京・神奈川・千葉まで
    { step: 'where', fit: { x0: 180, y0: 1140, x1: 1180, y1: 1560 }, look: { ...LOOK0, grow: 0.72, noodles: 1, land: 1, steam: 0, places: 1 }, legend: 'map' },
    { step: 'back', fit: japan, look: { ...LOOK0, grow: 1, noodles: 1, back: 1, land: 1, steam: 0, places: 1 }, legend: 'back' },
    { step: 'age', fit: japan, look: { ...LOOK0, grow: 1, noodles: 0.05, back: 0.03, land: 0.08, bowl: 0, steam: 0, age: 1 }, legend: 'age' },
    // 右に「春」の目印を置く余白をとる
    { step: 'spring', fit: bowl(1.3, 0.5), look: { ...LOOK0, bowl: 0.28, steam: 0, marks: 1 }, legend: 'rim' },
    // 最後は丼の中を消し、縁（円相）だけを「ちゃんと、食べてる？」のまわりに置く。カメラは main で文字に合わせる
    // スマホでは円相の上に説明文が来るので、湯気は出さない
    {
      step: 'end',
      cam: { x: o[0], y: o[1], span: 104 },
      mobile: { x: o[0], y: o[1], span: 108 },
      look: { ...LOOK0, bowl: 0, steam: 0.55 },
      narrowLook: { steam: 0 },
      track: true,
      legend: 'none',
    },
  ];
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export interface StoryState {
  cam: Cam;
  look: Look;
  legend: LegendMode;
  step: string;
  index: number;
}

export class Director {
  private els: HTMLElement[] = [];
  readonly frames: Frame[] = [];
  private centers: number[] = [];
  readonly state: StoryState;

  constructor(frames: Frame[]) {
    for (const f of frames) {
      const el = document.querySelector<HTMLElement>(`[data-step="${f.step}"]`);
      if (!el) continue;
      this.els.push(el);
      this.frames.push(f);
    }
    const f0 = this.frames[0];
    this.state = { cam: this.camOf(f0), look: { ...f0.look }, legend: f0.legend, step: f0.step, index: 0 };
    this.measure();
    window.addEventListener('resize', () => this.measure());
  }

  camOf(f: Frame): Cam {
    const W = window.innerWidth, H = window.innerHeight;
    if (f.fit) return fitCam(f.fit, W, H);
    const c = (isNarrow(W, H) ? f.mobile : f.cam) ?? f.cam ?? f.mobile;
    return c ? { ...c } : { x: 0, y: 0, span: 100 };
  }

  lookOf(f: Frame): Look {
    return f.narrowLook && isNarrow() ? { ...f.look, ...f.narrowLook } : f.look;
  }

  measure(): void {
    const sy = window.scrollY;
    this.centers = this.els.map((el) => {
      const r = el.getBoundingClientRect();
      return r.top + sy + r.height / 2;
    });
  }

  update(): StoryState {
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
    const A = this.frames[i], B = this.frames[i + 1];
    const ca = this.camOf(A), cb = this.camOf(B);
    // track の章は、章の中心からずれた分だけカメラも動かし、文字と絵を離さない
    const W = window.innerWidth, H = window.innerHeight;
    const follow = (cam: Cam, j: number) => {
      cam.y += (c - this.centers[j]) * cam.span * Math.max(1 / H, 0.72 / W);
    };
    if (A.track) follow(ca, i);
    if (B.track) follow(cb, i + 1);
    const la = this.lookOf(A), lb = this.lookOf(B);
    const k = smooth(0.12, 0.88, t);
    const s = this.state;
    s.cam.x = ca.x + (cb.x - ca.x) * k;
    s.cam.y = ca.y + (cb.y - ca.y) * k;
    s.cam.span = Math.exp(Math.log(ca.span) + (Math.log(cb.span) - Math.log(ca.span)) * k);
    const kl = smooth(0.15, 0.85, t);
    for (const key of Object.keys(s.look) as (keyof Look)[]) s.look[key] = la[key] + (lb[key] - la[key]) * kl;
    const near = t < 0.5 ? A : B;
    s.legend = near.legend;
    s.step = near.step;
    s.index = t < 0.5 ? i : i + 1;
    return s;
  }
}
