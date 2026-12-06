import { lonLatToWorld } from '../geo/projection';
import type { HeightField } from '../geo/heightfield';
import type { CameraPose } from '../scene/CameraRig';
import type { LabelGroup } from '../scene/Labels';
import { PALETTES, type PaletteDef } from '../scene/timeOfDay';
import { DEFAULTS, KEYFRAMES, NUMERIC_KEYS, type Keyframe, type NumericKey } from './chapters';

export interface SceneState {
  pose: CameraPose;
  palA: PaletteDef;
  palB: PaletteDef;
  palT: number;
  v: Record<NumericKey, number>;
  labels: LabelGroup[];
  hover: boolean;
  index: number; // いちばん近いステップ
  progress: number; // 0..(N-1) の連続値
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** スクロール位置 → シーンの状態。ステップの中心どうしの間でキーフレームを補間する */
export class Director {
  private els: HTMLElement[] = [];
  private centers: number[] = [];
  private poses: CameraPose[] = [];
  private frames: Keyframe[] = [];
  yearOverride: number | null = null;
  readonly state: SceneState;

  constructor(hf: HeightField, private mobile: () => boolean) {
    for (const k of KEYFRAMES) {
      const el = document.querySelector<HTMLElement>(`[data-step="${k.step}"]`);
      if (!el) continue;
      this.els.push(el);
      this.frames.push(k);
      const [x, z] = lonLatToWorld(k.lon, k.lat);
      const y = Math.max(hf.heightAtWorld(x, z), 0) * 0.6;
      this.poses.push({ x, y, z, dist: k.dist, az: k.az, el: k.el });
    }
    this.state = {
      pose: { ...this.poses[0] },
      palA: PALETTES[this.frames[0].palette],
      palB: PALETTES[this.frames[0].palette],
      palT: 0,
      v: { ...DEFAULTS },
      labels: [],
      hover: false,
      index: 0,
      progress: 0,
    };
    this.measure();
    window.addEventListener('resize', () => this.measure());
  }

  get steps(): HTMLElement[] {
    return this.els;
  }

  stepIndex(name: string): number {
    return this.frames.findIndex((f) => f.step === name);
  }

  firstPose(): CameraPose {
    return { ...this.poses[0], dist: this.poses[0].dist * (this.mobile() ? 1.2 : 1) };
  }

  measure(): void {
    const sy = window.scrollY;
    this.centers = this.els.map((el) => {
      const r = el.getBoundingClientRect();
      return r.top + sy + r.height / 2;
    });
  }

  update(): SceneState {
    const c = window.scrollY + window.innerHeight * 0.5;
    const n = this.centers.length;
    let i = 0, t = 0;
    if (c <= this.centers[0]) {
      i = 0;
      t = 0;
    } else if (c >= this.centers[n - 1]) {
      i = n - 2;
      t = 1;
    } else {
      while (i < n - 2 && c >= this.centers[i + 1]) i++;
      t = (c - this.centers[i]) / (this.centers[i + 1] - this.centers[i]);
    }
    const te = smooth(0.18, 0.82, t);
    const A = this.frames[i], B = this.frames[i + 1];
    const pa = this.poses[i], pb = this.poses[i + 1];
    const s = this.state;
    const lerp = (a: number, b: number) => a + (b - a) * te;
    const zoom = this.mobile() ? 1.2 : 1;
    s.pose.x = lerp(pa.x, pb.x);
    s.pose.y = lerp(pa.y, pb.y);
    s.pose.z = lerp(pa.z, pb.z);
    s.pose.dist = Math.exp(lerp(Math.log(pa.dist), Math.log(pb.dist))) * zoom;
    s.pose.az = lerp(pa.az, pb.az);
    s.pose.el = lerp(pa.el, pb.el);
    s.palA = PALETTES[A.palette];
    s.palB = PALETTES[B.palette];
    s.palT = te;
    for (const key of NUMERIC_KEYS) s.v[key] = lerp(A[key] ?? DEFAULTS[key], B[key] ?? DEFAULTS[key]);
    s.progress = i + t;
    s.index = t < 0.5 ? i : i + 1;
    const near = this.frames[s.index];
    s.labels = near.labels ?? [];
    s.hover = !!near.hover;
    if (this.yearOverride !== null && near.step === 'future-3') s.v.year = this.yearOverride;
    return s;
  }
}
