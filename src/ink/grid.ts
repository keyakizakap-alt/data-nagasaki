import type { RawImage } from '../data/loaders';

/**
 * 500m メッシュ人口を、墨の濃さの格子（テクスチャ用の 8bit RGBA）に変える。
 * R=2025年, G=2050年, B=2070年, A=2025年に人がいたか（淡い跡用）。
 * 濃さ = log(1 + 人/s0) / log(1 + 基準/s0)。全期間で同じ式・同じ基準を使う。
 */
export interface InkGrids {
  sharp: { data: Uint8Array; w: number; h: number };
  soft: { data: Uint8Array; w: number; h: number };
  terrain: { data: Uint8Array; w: number; h: number };
}

const YEARS = [3, 8, 12]; // mesh の列：pop2025, pop2050, pop2070
const STRIDE = 17;

function gaussKernel(sigma: number): Float32Array {
  const r = Math.ceil(sigma * 3);
  const k = new Float32Array(r * 2 + 1);
  let s = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k[i + r] = v;
    s += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  return k;
}

/** 1 チャンネルの分離ガウスぼかし（端はそのまま切る） */
function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const k = gaussKernel(sigma);
  const r = (k.length - 1) / 2;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let s = 0;
      const a = Math.max(0, x - r), b = Math.min(w - 1, x + r);
      for (let i = a; i <= b; i++) s += src[row + i] * k[i - x + r];
      tmp[row + x] = s;
    }
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      let s = 0;
      const a = Math.max(0, y - r), b = Math.min(h - 1, y + r);
      for (let i = a; i <= b; i++) s += tmp[i * w + x] * k[i - y + r];
      out[y * w + x] = s;
    }
  }
  return out;
}

/** 人口を格子へ双一次で配る（div = 元の画素何個ぶんで 1 格子にするか） */
function splat(mesh: Float32Array, col: number, w: number, h: number, div: number): Float32Array {
  const g = new Float32Array(w * h);
  const n = mesh.length / STRIDE;
  for (let i = 0; i < n; i++) {
    const v = mesh[i * STRIDE + col];
    if (!(v > 0)) continue;
    const fx = mesh[i * STRIDE] / div - 0.5;
    const fy = mesh[i * STRIDE + 1] / div - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const put = (x: number, y: number, wgt: number) => {
      if (x >= 0 && y >= 0 && x < w && y < h) g[y * w + x] += v * wgt;
    };
    put(x0, y0, (1 - tx) * (1 - ty));
    put(x0 + 1, y0, tx * (1 - ty));
    put(x0, y0 + 1, (1 - tx) * ty);
    put(x0 + 1, y0 + 1, tx * ty);
  }
  return g;
}

function toInk(field: Float32Array, ref: number, s0: number): Float32Array {
  const out = new Float32Array(field.length);
  const den = Math.log1p(ref / s0);
  for (let i = 0; i < field.length; i++) out[i] = Math.min(Math.log1p(Math.max(field[i], 0) / s0) / den, 1);
  return out;
}

function percentile(a: Float32Array, p: number): number {
  const v = Array.from(a).filter((x) => x > 0).sort((x, y) => x - y);
  return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * p))] : 1;
}

function pack(chs: Float32Array[], w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 4; c++) out[i * 4 + c] = Math.round(Math.min(Math.max(chs[c][i], 0), 1) * 255);
  }
  return out;
}

export function buildInkGrids(mesh: Float32Array, size: [number, number], height: RawImage, muni: RawImage): InkGrids {
  // 細かい墨（元の画素 2 個で 1 格子）と、にじみ用の粗い墨（8 個で 1 格子）
  const sw = Math.ceil(size[0] / 2), sh = Math.ceil(size[1] / 2);
  const cw = Math.ceil(size[0] / 8), chh = Math.ceil(size[1] / 8);

  const sharpF = YEARS.map((c) => blur(splat(mesh, c, sw, sh, 2), sw, sh, 1.1));
  const softF = YEARS.map((c) => blur(splat(mesh, c, cw, chh, 8), cw, chh, 1.6));
  // 基準は 2025 年の上位 0.5%（いちばん濃い墨）。3 つの年で共通
  const sharpRef = percentile(sharpF[0], 0.995);
  const softRef = percentile(softF[0], 0.995);
  const sharpInk = sharpF.map((f) => toInk(f, sharpRef, sharpRef / 900));
  const softInk = softF.map((f) => toInk(f, softRef, softRef / 260));
  // 2025 年に墨があった場所（淡い跡の範囲）
  const presence = sharpInk[0].map((v) => Math.min(v * 6, 1));
  const softPresence = softInk[0].map((v) => Math.min(v * 4, 1));

  // 地形：R=標高（0〜1500m を 0〜255）, G=陸, B=長崎県内
  const W = height.width, H = height.height;
  const terr = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const r = height.data[i * 4], g = height.data[i * 4 + 1], b = height.data[i * 4 + 2];
    const land = b === 255;
    const m = ((r * 256 + g) / 10 - 20) / 1500;
    terr[i * 4] = land ? Math.round(Math.min(Math.max(m, 0), 1) * 255) : 0;
    terr[i * 4 + 1] = land ? 255 : 0;
    terr[i * 4 + 2] = muni.data[i * 4] > 0 ? 255 : 0;
    terr[i * 4 + 3] = 255;
  }

  return {
    sharp: { data: pack([...sharpInk, presence], sw, sh), w: sw, h: sh },
    soft: { data: pack([...softInk, softPresence], cw, chh), w: cw, h: chh },
    terrain: { data: terr, w: W, h: H },
  };
}
