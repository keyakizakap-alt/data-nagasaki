import type { RawImage } from '../data/loaders';
import { metersToUnits, worldToPx } from './projection';

/** 標高・陸域・市町のラスタを CPU 側で参照するためのクラス */
export class HeightField {
  readonly w: number;
  readonly h: number;
  readonly meters: Float32Array;
  readonly land: Uint8Array;
  readonly muni: Uint8Array;

  constructor(height: RawImage, muni: RawImage) {
    this.w = height.width;
    this.h = height.height;
    const n = this.w * this.h;
    this.meters = new Float32Array(n);
    this.land = new Uint8Array(n);
    this.muni = new Uint8Array(n);
    const d = height.data;
    for (let i = 0; i < n; i++) {
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      const isLand = b > 128;
      this.land[i] = isLand ? 1 : 0;
      this.meters[i] = isLand ? (r * 256 + g) / 10 - 20 : -30;
      this.muni[i] = muni.data[i * 4];
    }
  }

  /** px 座標での標高[m]（双一次補間） */
  sampleMeters(px: number, py: number): number {
    const x = Math.min(Math.max(px, 0), this.w - 1.001);
    const y = Math.min(Math.max(py, 0), this.h - 1.001);
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const i = y0 * this.w + x0;
    const m = this.meters;
    const a = m[i] * (1 - fx) + m[i + 1] * fx;
    const b = m[i + this.w] * (1 - fx) + m[i + this.w + 1] * fx;
    return a * (1 - fy) + b * fy;
  }

  /** ワールド座標での地表の高さ（ワールド単位, 海は 0 未満） */
  heightAtWorld(x: number, z: number): number {
    const [px, py] = worldToPx(x, z);
    if (px < 0 || py < 0 || px >= this.w || py >= this.h) return -1;
    return metersToUnits(this.sampleMeters(px, py));
  }

  isLandPx(px: number, py: number): boolean {
    const x = Math.round(px), y = Math.round(py);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false;
    return this.land[y * this.w + x] === 1;
  }

  muniAtPx(px: number, py: number): number {
    const x = Math.round(px), y = Math.round(py);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.muni[y * this.w + x];
  }
}
