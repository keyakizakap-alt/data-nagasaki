import type { Stroke } from './geometry';

/*
 * WebGL が使えないとき：同じ線（太さ＝人の多さ）を Canvas 2D の塗りで描く。
 * 筆の擦れ・紙の繊維はなく、のびる途中の形だけを再現する。
 */

export type Project = (x: number, y: number) => [number, number];

export interface Fill2D {
  ink: string;
  shu: string;
}

/** 太さ付きの中心線を、のびた長さ grow までの多角形にして塗る */
export function fillStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
  project: Project,
  unitPx: number, // 1 単位あたりの CSS 画素
  color: string,
  alpha: number,
  grow = Infinity,
): void {
  if (alpha <= 0.002) return;
  ctx.fillStyle = color;
  for (const st of strokes) {
    const p = st.pts;
    const m = p.length / 2;
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    let s = 0;
    for (let i = 0; i < m; i++) {
      if (i > 0) s += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
      if (s > grow) break;
      const i0 = Math.max(0, i - 1), i1 = Math.min(m - 1, i + 1);
      const tx = p[i1 * 2] - p[i0 * 2], ty = p[i1 * 2 + 1] - p[i0 * 2 + 1];
      const tl = Math.hypot(tx, ty) || 1;
      const nx = -ty / tl, ny = tx / tl;
      const real = st.half[Math.min(i, st.half.length - 1)];
      const h = Math.max(real, 0.5 / unitPx);
      const [ax, ay] = project(p[i * 2] + nx * h, p[i * 2 + 1] + ny * h);
      const [bx, by] = project(p[i * 2] - nx * h, p[i * 2 + 1] - ny * h);
      left.push([ax, ay]);
      right.push([bx, by]);
    }
    if (left.length < 2) continue;
    // 見えないほど細い線は、太さを保ったまま淡くする（WebGL 版と同じ決まり）
    const real = st.half[0];
    const cover = Math.min(1, real / Math.max(real, 0.5 / unitPx));
    ctx.globalAlpha = Math.min(1, alpha * st.dens * cover);
    ctx.beginPath();
    ctx.moveTo(left[0][0], left[0][1]);
    for (const q of left) ctx.lineTo(q[0], q[1]);
    for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** 陸地マスク（R チャンネル）を、墨の色の半透明画像にする */
export function landLayer(img: HTMLImageElement | ImageBitmap, ink: string): HTMLCanvasElement {
  const w = img.width, h = img.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, w, h);
  const rgb = ink.match(/[0-9a-f]{2}/gi)?.map((x) => parseInt(x, 16)) ?? [27, 25, 22];
  for (let i = 0; i < w * h; i++) {
    const a = d.data[i * 4];
    d.data[i * 4] = rgb[0];
    d.data[i * 4 + 1] = rgb[1];
    d.data[i * 4 + 2] = rgb[2];
    d.data[i * 4 + 3] = a;
  }
  ctx.putImageData(d, 0, 0);
  return c;
}
