/*
 * 麺・丼の縁・湯気などの「筆の線」を、太さ付きの中心線として作る。
 * 座標は land.png の画素（Web メルカトル z7）。年齢の麺だけは画面の CSS 画素。
 * データの値は太さ（half）にだけ使う。曲がり方・波打ち・丼の中の麺は表現。
 */

export interface Pref {
  code: string;
  name: string;
  capital: string;
  xy: [number, number];
  out: number;
  in: number;
  out15to29: number;
}

export interface MigrationData {
  year: number;
  total: { out: number; in: number };
  origin: { xy: [number, number] };
  prefs: Pref[];
  ages: { out: number[]; in: number[] };
  months: { out: number[]; in: number[] };
  map: { width: number; height: number };
}

/** 筆の線ひとつ。pts は中心線、half はその点での太さの半分 */
export interface Stroke {
  pts: number[]; // x0, y0, x1, y1, ...
  half: number[];
  dens: number; // 墨の量（1 で濃い墨）
  seed: number;
  wave?: number; // 湯気のゆらぎ幅（0 で動かない）
  closed?: boolean;
}

/** 決まった順に同じ値を返す乱数（見た目を毎回そろえる） */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

export const BOWL_R = 30; // 丼の半径（地図の画素）。演出上の大きさ

/** 丼の縁：上から時計まわりに 1月→12月。太さは月ごとの転出者数に比例（月の間は周期的になめらかに補間） */
export function rimStroke(o: [number, number], months: number[]): Stroke {
  const max = Math.max(...months);
  const kHalf = (BOWL_R * 0.06) / max;
  const n = 480;
  const pts: number[] = [];
  const half: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n; // 0..1 で一年
    const th = t * Math.PI * 2;
    pts.push(o[0] + BOWL_R * Math.sin(th), o[1] - BOWL_R * Math.cos(th));
    half.push(kHalf * monthValue(months, t));
  }
  return { pts, half, dens: 0.95, seed: 0.37, closed: true };
}

/** 一年の位置 t（0..1、上が年のはじめ）での月の値。月の中央を通る周期 Catmull-Rom */
export function monthValue(months: number[], t: number): number {
  const x = t * 12 - 0.5;
  const i = Math.floor(x);
  const f = x - i;
  const at = (k: number) => months[((k % 12) + 12) % 12];
  return catmull(at(i - 1), at(i), at(i + 1), at(i + 2), f);
}

export function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t, t3 = t2 * t;
  const v = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  return Math.max(0, v);
}

/** 丼の中の麺のからまり（演出。データではない） */
export function tangleStrokes(o: [number, number]): Stroke[] {
  const r = rng(20250203);
  const out: Stroke[] = [];
  const lim = BOWL_R * 0.8;
  for (let k = 0; k < 36; k++) {
    const rad = Math.sqrt(r()) * lim * 0.85;
    const a0 = r() * Math.PI * 2;
    let x = o[0] + Math.cos(a0) * rad, y = o[1] + Math.sin(a0) * rad;
    let h = r() * Math.PI * 2;
    let turn = (r() - 0.5) * 0.1;
    const len = 12 + r() * 16;
    const step = 0.25;
    const pts = [x, y];
    for (let s = 0; s < len; s += step) {
      turn += (r() - 0.5) * 0.035;
      turn = Math.max(-0.085, Math.min(0.085, turn));
      const dx = x - o[0], dy = y - o[1];
      const d = Math.hypot(dx, dy);
      if (d > lim * 0.92) {
        // 丼の縁に近づいたら内側へ曲げる
        const inward = Math.atan2(-dy, -dx);
        let diff = inward - h;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        h += Math.sign(diff) * Math.min(Math.abs(diff), 0.08);
      } else h += turn;
      x += Math.cos(h) * step;
      y += Math.sin(h) * step;
      pts.push(x, y);
    }
    // 麺ごとに墨の濃さと太さを少し変える（筆で描いた揺らぎ）
    const w = 0.5 + r() * 0.16;
    out.push({ pts, half: pts.filter((_, i) => i % 2 === 0).map(() => w), dens: 0.36 + r() * 0.42, seed: r() });
  }
  return out;
}

/** かまぼこ：輪郭（墨）、朱の縁、紙の色で抜く面。いずれも演出 */
export function kamaboko(o: [number, number], ang: number, dist: number, rot: number, size: number) {
  const cx = o[0] + Math.sin(ang) * dist, cy = o[1] - Math.cos(ang) * dist;
  const tr = (x: number, y: number): [number, number] => [
    cx + x * Math.cos(rot) - y * Math.sin(rot),
    cy + x * Math.sin(rot) + y * Math.cos(rot),
  ];
  // 上が弧、下がわずかに反った弦の、薄切りの断面
  const outline: [number, number][] = [];
  const n = 40;
  for (let i = 0; i <= n; i++) {
    const a = Math.PI + (i / n) * Math.PI; // 左 → 上 → 右
    outline.push(tr(Math.cos(a) * size, Math.sin(a) * size * 0.78));
  }
  for (let i = 1; i < 16; i++) {
    const u = 1 - i / 16;
    const x = (u * 2 - 1) * size;
    outline.push(tr(x, size * 0.08 * (1 - (x / size) ** 2)));
  }
  const fill = outline.slice();
  outline.push(outline[0]);
  const line: Stroke = { pts: outline.flat(), half: outline.map(() => size * 0.035), dens: 0.75, seed: rot };
  // 朱の縁：弧の内側に沿う帯
  const shuPts: number[] = [];
  for (let i = 2; i <= n - 2; i++) {
    const a = Math.PI + (i / n) * Math.PI;
    const [x, y] = tr(Math.cos(a) * size * 0.93, Math.sin(a) * size * 0.78 * 0.91);
    shuPts.push(x, y);
  }
  const shu: Stroke = { pts: shuPts, half: shuPts.filter((_, i) => i % 2 === 0).map(() => size * 0.05), dens: 0.95, seed: rot + 1 };
  return { fill, line, shu };
}

/** 湯気（演出）。時間でゆらぎ、立ちのぼるほど消える */
export function steamStrokes(o: [number, number]): Stroke[] {
  const out: Stroke[] = [];
  const xs = [-0.22, 0.2];
  xs.forEach((dx, k) => {
    const pts: number[] = [];
    const n = 120;
    const top = BOWL_R * (1.5 + k * 0.25);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const y = o[1] + BOWL_R * 0.1 - t * top;
      const x = o[0] + dx * BOWL_R + Math.sin(t * 6.5 + k * 2.1) * BOWL_R * (0.05 + t * 0.12);
      pts.push(x, y);
    }
    out.push({ pts, half: pts.filter((_, i) => i % 2 === 0).map(() => BOWL_R * 0.075), dens: 0.085, seed: k * 0.31 + 0.1, wave: BOWL_R * 0.05 });
  });
  return out;
}

/** 長崎から各都道府県への麺（濃い＝出ていく）と、戻る麺（淡い）。太さは人数に比例 */
export function noodleStrokes(data: MigrationData): { out: Stroke[]; back: Stroke[]; maxLen: number; kHalf: number } {
  const o = data.origin.xy;
  const maxOut = Math.max(...data.prefs.map((p) => p.out));
  const kHalf = 8 / maxOut; // 福岡県の麺の太さの半分を 8 画素に
  // data.prefs と同じ並びで返す
  const out: Stroke[] = new Array(data.prefs.length);
  const back: Stroke[] = new Array(data.prefs.length);
  let maxLen = 0;
  // 角度の順に並べ、隣り合う麺は反対側へふくらませる
  const sorted = data.prefs
    .map((p, i) => ({ p, i, ang: Math.atan2(p.xy[1] - o[1], p.xy[0] - o[0]) }))
    .sort((a, b) => a.ang - b.ang);
  sorted.forEach(({ p, i }, rank) => {
    const r = rng(1000 + i * 7919);
    const sign = rank % 2 === 0 ? 1 : -1;
    const bulge = 0.06 + r() * 0.1;
    const phase = r() * Math.PI * 2;
    const a = path(o, p.xy, sign * bulge, phase, kHalf * p.out);
    const b = path(o, p.xy, -sign * (bulge * 0.8 + 0.04), phase + 1.3, kHalf * p.in);
    out[i] = { pts: a, half: a.filter((_, j) => j % 2 === 0).map(() => kHalf * p.out), dens: 0.92, seed: r() };
    // 戻る麺は行き先の側から丼へ向かって描く
    const rev: number[] = [];
    for (let j = b.length - 2; j >= 0; j -= 2) rev.push(b[j], b[j + 1]);
    back[i] = { pts: rev, half: rev.filter((_, j) => j % 2 === 0).map(() => kHalf * p.in), dens: 0.42, seed: r() };
    maxLen = Math.max(maxLen, polyLength(a));
  });
  return { out, back, maxLen, kHalf };
}

function path(o: [number, number], d: [number, number], bulge: number, phase: number, half: number): number[] {
  const dx0 = d[0] - o[0], dy0 = d[1] - o[1];
  const L0 = Math.hypot(dx0, dy0);
  const ux = dx0 / L0, uy = dy0 / L0;
  const sx = o[0] + ux * BOWL_R * 0.22, sy = o[1] + uy * BOWL_R * 0.22;
  const dist = Math.hypot(d[0] - sx, d[1] - sy);
  const px = -uy, py = ux;
  const b = Math.min(dist * bulge, 170);
  const cx = (sx + d[0]) / 2 + px * b, cy = (sy + d[1]) / 2 + py * b;
  const n = Math.max(48, Math.round(dist / 1.5));
  const raw: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const it = 1 - t;
    raw.push(it * it * sx + 2 * it * t * cx + t * t * d[0], it * it * sy + 2 * it * t * cy + t * t * d[1]);
  }
  // 麺のちぢれ：中心線に沿って波打たせる（表現）
  const amp = 0.9 + half * 0.35;
  const lambda = 26 + half * 2;
  const out: number[] = [];
  let s = 0;
  const total = polyLength(raw);
  for (let i = 0; i <= n; i++) {
    const x = raw[i * 2], y = raw[i * 2 + 1];
    if (i > 0) s += Math.hypot(x - raw[i * 2 - 2], y - raw[i * 2 - 1]);
    const i0 = Math.max(0, i - 1), i1 = Math.min(n, i + 1);
    const tx = raw[i1 * 2] - raw[i0 * 2], ty = raw[i1 * 2 + 1] - raw[i0 * 2 + 1];
    const tl = Math.hypot(tx, ty) || 1;
    const env = Math.pow(Math.sin(Math.PI * Math.min(1, s / total)), 0.6);
    const w = Math.sin((s / lambda) * Math.PI * 2 + phase) * amp * env;
    out.push(x - (ty / tl) * w, y + (tx / tl) * w);
  }
  return out;
}

export function polyLength(p: number[]): number {
  let s = 0;
  for (let i = 2; i < p.length; i += 2) s += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  return s;
}

/** 年齢の麺（画面の CSS 画素）。左が生まれたとき、右へ年を重ねる。太さは各歳の人数に比例 */
export interface AgeLayout {
  x0: number;
  x1: number;
  yOut: number;
  yIn: number;
  maxHalf: number;
}

export function ageStrokes(ages: { out: number[]; in: number[] }, L: AgeLayout): { out: Stroke; back: Stroke; xAt: (age: number) => number; halfAt: (v: number) => number } {
  const max = Math.max(...ages.out);
  const k = L.maxHalf / max;
  const n = ages.out.length; // 91
  const xAt = (a: number) => L.x0 + ((a + 0.5) / n) * (L.x1 - L.x0);
  // 細いところだけ麺らしく波打たせ、太いところはまっすぐにする（波打ちは表現。太さが折り返さないように）
  const wave = (x: number, h: number, ph: number) => Math.sin(((x - L.x0) / 70) * Math.PI * 2 + ph) * 5 * Math.max(0, 1 - h / 14);
  const build = (vals: number[], y: number, dens: number, seed: number, ph: number): Stroke => {
    const pts: number[] = [];
    const half: number[] = [];
    const per = 6;
    const add = (x: number, v: number) => {
      pts.push(x, y + wave(x, k * v, ph));
      half.push(k * v);
    };
    // 左端は生まれた年の少し手前から、右端は最後の区分の少し先まで
    add(L.x0, vals[0]);
    for (let a = 0; a < n; a++) {
      for (let j = 0; j < per; j++) {
        const f = j / per;
        const v = catmull(vals[Math.max(0, a - 1)], vals[a], vals[Math.min(n - 1, a + 1)], vals[Math.min(n - 1, a + 2)], f);
        const x = xAt(a + f);
        if (x >= L.x1) break;
        add(x, v);
      }
    }
    add(L.x1, vals[n - 1]);
    return { pts, half, dens, seed };
  };
  return { out: build(ages.out, L.yOut, 0.92, 0.71, 0), back: build(ages.in, L.yIn, 0.42, 0.29, 1.7), xAt, halfAt: (v) => k * v };
}

/** 線の集まりを、三角形の帯の頂点データにする */
export interface StripData {
  center: Float32Array;
  normal: Float32Array;
  side: Float32Array;
  s: Float32Array;
  len: Float32Array;
  half: Float32Array;
  seed: Float32Array;
  dens: Float32Array;
  wave: Float32Array;
  index: Uint32Array;
}

export function toStrips(strokes: Stroke[]): StripData {
  let nv = 0, ni = 0;
  for (const st of strokes) {
    const m = st.pts.length / 2;
    nv += m * 2;
    ni += (m - 1) * 6;
  }
  const d: StripData = {
    center: new Float32Array(nv * 2),
    normal: new Float32Array(nv * 2),
    side: new Float32Array(nv),
    s: new Float32Array(nv),
    len: new Float32Array(nv),
    half: new Float32Array(nv),
    seed: new Float32Array(nv),
    dens: new Float32Array(nv),
    wave: new Float32Array(nv),
    index: new Uint32Array(ni),
  };
  let v = 0, ix = 0;
  for (const st of strokes) {
    const p = st.pts;
    const m = p.length / 2;
    const L = polyLength(p);
    let s = 0;
    for (let i = 0; i < m; i++) {
      if (i > 0) s += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
      let i0 = i - 1, i1 = i + 1;
      if (st.closed) {
        // 閉じた輪（最後の点＝最初の点）は継ぎ目でも向きをそろえる
        if (i0 < 0) i0 = m - 2;
        if (i1 > m - 1) i1 = 1;
      } else {
        i0 = Math.max(0, i0);
        i1 = Math.min(m - 1, i1);
      }
      const tx = p[i1 * 2] - p[i0 * 2], ty = p[i1 * 2 + 1] - p[i0 * 2 + 1];
      const tl = Math.hypot(tx, ty) || 1;
      const nx = -ty / tl, ny = tx / tl;
      for (const sd of [-1, 1]) {
        d.center[v * 2] = p[i * 2];
        d.center[v * 2 + 1] = p[i * 2 + 1];
        d.normal[v * 2] = nx;
        d.normal[v * 2 + 1] = ny;
        d.side[v] = sd;
        d.s[v] = s;
        d.len[v] = L;
        d.half[v] = st.half[Math.min(i, st.half.length - 1)];
        d.seed[v] = st.seed;
        d.dens[v] = st.dens;
        d.wave[v] = st.wave ?? 0;
        v++;
      }
      if (i < m - 1) {
        const a = v - 2;
        d.index.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], ix);
        ix += 6;
      }
    }
  }
  return d;
}
