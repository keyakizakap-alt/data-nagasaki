import { lonLatToWorld } from '../geo/projection';
import type { CameraPose } from '../scene/CameraRig';

/** 1 ステップごとのカメラと点群の状態 */
export interface PointFrame {
  step: string;
  lat: number;
  lon: number;
  y?: number; // 注視点の高さ
  dist: number;
  az: number;
  el: number;
  form: number; // 0=球 1=地形 2=魚群 3=漁獲量グラフ 4〜6=人口
  year?: number;
  scan?: number;
  labels?: string[];
}

/** 魚群と漁獲量グラフを置く海の中心（五島灘） */
export const SEA_CENTER = { lon: 129.45, lat: 32.95 };

export const FRAMES: PointFrame[] = [
  { step: 'hero', lat: 33.05, lon: 129.6, y: 0, dist: 2350, az: 0, el: 30, form: 0 },
  { step: 'terrain-1', lat: 33.25, lon: 129.55, dist: 2900, az: 0, el: 64, form: 1, scan: 1, labels: ['island'] },
  { step: 'terrain-2', lat: 32.77, lon: 130.2, dist: 470, az: -32, el: 22, form: 1, labels: ['peak'] },
  { step: 'sea-1', lat: SEA_CENTER.lat, lon: SEA_CENTER.lon, dist: 720, az: 18, el: 40, form: 2 },
  { step: 'sea-2', lat: SEA_CENTER.lat, lon: SEA_CENTER.lon, y: 190, dist: 1450, az: 0, el: 6, form: 3, labels: ['chart'] },
  { step: 'people-1', lat: 33.02, lon: 129.78, y: 20, dist: 1700, az: 8, el: 38, form: 4, labels: ['city'] },
  { step: 'people-2', lat: 32.76, lon: 129.87, y: 40, dist: 430, az: 24, el: 30, form: 4, labels: ['city'] },
  { step: 'future-1', lat: 32.98, lon: 129.72, y: 10, dist: 1450, az: -10, el: 34, form: 5, year: 2050, labels: ['city'] },
  { step: 'future-2', lat: 32.86, lon: 129.8, y: 10, dist: 900, az: 14, el: 30, form: 5, year: 2070, labels: ['city'] },
  { step: 'end', lat: 33.2, lon: 129.55, dist: 2700, az: 0, el: 58, form: 6, year: 2070 },
];

export interface PointState {
  pose: CameraPose;
  form: number;
  year: number;
  scan: number;
  index: number;
  t: number; // ステップ間の位置（0..1）
  progress: number;
  labels: string[];
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export class PointDirector {
  readonly els: HTMLElement[] = [];
  private frames: PointFrame[] = [];
  private poses: CameraPose[] = [];
  private centers: number[] = [];
  yearOverride: number | null = null;
  readonly state: PointState;

  constructor(private mobile: () => boolean) {
    for (const f of FRAMES) {
      const el = document.querySelector<HTMLElement>(`[data-step="${f.step}"]`);
      if (!el) continue;
      this.els.push(el);
      this.frames.push(f);
      const [x, z] = lonLatToWorld(f.lon, f.lat);
      this.poses.push({ x, y: f.y ?? 0, z, dist: f.dist, az: f.az, el: f.el });
    }
    this.state = {
      pose: { ...this.poses[0] },
      form: 0,
      year: 2025,
      scan: 0,
      index: 0,
      t: 0,
      progress: 0,
      labels: [],
    };
    this.measure();
    window.addEventListener('resize', () => this.measure());
  }

  firstPose(): CameraPose {
    return { ...this.poses[0], dist: this.poses[0].dist * this.zoom() };
  }

  private zoom(): number {
    return this.mobile() ? 1.35 : 1;
  }

  measure(): void {
    const sy = window.scrollY;
    this.centers = this.els.map((el) => {
      const r = el.getBoundingClientRect();
      return r.top + sy + r.height / 2;
    });
  }

  update(): PointState {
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
    const te = smooth(0.12, 0.88, t);
    const A = this.frames[i], B = this.frames[i + 1];
    const pa = this.poses[i], pb = this.poses[i + 1];
    const lerp = (a: number, b: number, k = te) => a + (b - a) * k;
    const s = this.state;
    s.pose.x = lerp(pa.x, pb.x);
    s.pose.y = lerp(pa.y, pb.y);
    s.pose.z = lerp(pa.z, pb.z);
    s.pose.dist = Math.exp(lerp(Math.log(pa.dist), Math.log(pb.dist))) * this.zoom();
    s.pose.az = lerp(pa.az, pb.az);
    s.pose.el = lerp(pa.el, pb.el);
    // 形はステップの間でゆっくり移る（点ごとの遅れはシェーダー側）
    s.form = lerp(A.form, B.form, smooth(0.05, 0.95, t));
    s.year = lerp(A.year ?? 2025, B.year ?? 2025, smooth(0.15, 0.85, t));
    s.scan = lerp(A.scan ?? 0, B.scan ?? 0);
    s.t = t;
    s.progress = i + t;
    s.index = t < 0.5 ? i : i + 1;
    const near = this.frames[s.index];
    s.labels = near.labels ?? [];
    if (this.yearOverride !== null && near.step === 'future-2') s.year = this.yearOverride;
    return s;
  }
}
