/**
 * 点群の生成。1 点 = ratio 人（既定 1）。同じ点に、章ごとの「行き先」をすべて持たせる。
 *
 *   home    500m メッシュの人口の柱の中（人口に比例した体積に、点を一様に詰める）
 *   terrain 長崎県の陸地に一様に散らした点（国土地理院の標高）
 *   chart   1957〜2024 年の漁獲量の面グラフ（年ごとの点の数 ∝ 漁獲量）
 *   meta    [乱数, 魚種, 消える年, 乱数2]
 *
 * home と terrain は Z 字曲線（Morton 順）で並べてから順位どうしを対応させるので、
 * 変形のとき点は近くの場所へ移る（地形の点がそのまま近くの町の人になる）。
 */

export interface BuildInput {
  ratio: number; // 1 点あたりの人数
  seed: number;
  size: [number, number]; // 地形グリッド [W, H]
  metersPerPx: number;
  exaggeration: number;
  height: Uint8ClampedArray; // RGBA。R*256+G = 標高*10+200, B=陸
  muni: Uint8ClampedArray; // RGBA。R=市町番号（0=県外）
  mesh: Float32Array;
  meshStride: number;
  years: number[]; // mesh の pop 列の年（2020, 2025, …, 2070）
  catchSeries: { year: number; tons: number }[];
  speciesTons: number[]; // 魚種ごとの漁獲量（最後の要素は「その他」）
  chart: { cx: number; cz: number; width: number; height: number; depth: number };
}

export interface BuildOutput {
  count: number;
  home: Float32Array;
  terrain: Float32Array;
  chart: Float32Array;
  meta: Float32Array;
  /** 年ごとに残っている点の数（years の 2025 以降） */
  remaining: number[];
  /** 陸地 1 点あたりの面積[m²] */
  landM2PerPoint: number;
  /** 漁獲量グラフ 1 点あたりのトン数 */
  tonsPerChartPoint: number;
  /** 魚群 1 点あたりのトン数（2024 年） */
  tonsPerFishPoint: number;
  maxColumn: number;
}

/** 32bit の軽い疑似乱数（再現性のため） */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function part1by1(n: number): number {
  n &= 0xffff;
  n = (n | (n << 8)) & 0x00ff00ff;
  n = (n | (n << 4)) & 0x0f0f0f0f;
  n = (n | (n << 2)) & 0x33333333;
  n = (n | (n << 1)) & 0x55555555;
  return n >>> 0;
}

/** Uint32 のキーで添字を並べ替える（基数ソート 8bit × 4） */
function sortByKey(keys: Uint32Array): Uint32Array {
  const n = keys.length;
  let idx = new Uint32Array(n);
  let tmp = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  const count = new Uint32Array(256);
  for (let shift = 0; shift < 32; shift += 8) {
    count.fill(0);
    for (let i = 0; i < n; i++) count[(keys[idx[i]] >>> shift) & 255]++;
    let sum = 0;
    for (let b = 0; b < 256; b++) {
      const c = count[b];
      count[b] = sum;
      sum += c;
    }
    for (let i = 0; i < n; i++) {
      const k = (keys[idx[i]] >>> shift) & 255;
      tmp[count[k]++] = idx[i];
    }
    const t = idx;
    idx = tmp;
    tmp = t;
  }
  return idx;
}

export function buildCloud(inp: BuildInput): BuildOutput {
  const rand = rng(inp.seed);
  const [W, H] = inp.size;
  const toUnits = (m: number) => (m / inp.metersPerPx) * inp.exaggeration;
  const elev = (px: number, py: number): number => {
    const x = Math.min(Math.max(Math.round(px), 0), W - 1);
    const y = Math.min(Math.max(Math.round(py), 0), H - 1);
    const i = (y * W + x) * 4;
    if (inp.height[i + 2] < 128) return 0;
    return Math.max((inp.height[i] * 256 + inp.height[i + 1]) / 10 - 20, 0);
  };

  // ---- 1. 人口の柱（home）と消える年 ----
  const S = inp.meshStride;
  const cells = inp.mesh.length / S;
  const y2025 = inp.years.indexOf(2025);
  const futureYears = inp.years.slice(y2025);
  const counts = new Uint32Array(cells);
  let carry = 0;
  let total = 0;
  for (let c = 0; c < cells; c++) {
    const v = inp.mesh[c * S + 2 + y2025] / inp.ratio + carry;
    const n = Math.max(Math.round(v), 0);
    carry = v - n;
    counts[c] = n;
    total += n;
  }
  const N = total;
  const home = new Float32Array(N * 3);
  const meta = new Float32Array(N * 4);
  const remaining = futureYears.map(() => 0);
  // 1 人あたりの柱の体積を一定にする（高さ = 人数 × perPerson）
  const side = (500 / inp.metersPerPx) * 0.78;
  const perPerson = 0.055;
  let maxColumn = 0;
  let p = 0;
  for (let c = 0; c < cells; c++) {
    const n = counts[c];
    if (!n) continue;
    const o = c * S;
    const cx = inp.mesh[o] - W / 2;
    const cz = inp.mesh[o + 1] - H / 2;
    const base = toUnits(elev(inp.mesh[o], inp.mesh[o + 1]));
    const h = n * inp.ratio * perPerson;
    maxColumn = Math.max(maxColumn, h);
    const p25 = Math.max(inp.mesh[o + 2 + y2025], 1e-6);
    const ratios = futureYears.map((_, k) => inp.mesh[o + 2 + y2025 + k] / p25);
    for (let j = 0; j < n; j++, p++) {
      home[p * 3] = cx + (rand() - 0.5) * side;
      home[p * 3 + 1] = base + 0.6 + rand() * h;
      home[p * 3 + 2] = cz + (rand() - 0.5) * side;
      // 消える年：メッシュの人口比がこの点の順位を下回った年（5 年の間は線形補間）
      const u = (j + rand()) / n;
      let vy = 9999;
      for (let k = 1; k < ratios.length; k++) {
        if (ratios[k] < u) {
          const a = ratios[k - 1], b = ratios[k];
          const f = a > b ? (a - u) / (a - b) : 1;
          vy = futureYears[k - 1] + 5 * Math.min(Math.max(f, 0), 1);
          break;
        }
      }
      for (let k = 0; k < futureYears.length; k++) if (vy > futureYears[k]) remaining[k]++;
      meta[p * 4] = rand();
      meta[p * 4 + 2] = vy;
      meta[p * 4 + 3] = rand();
    }
  }

  // ---- 2. 地形（terrain）：長崎県の陸地に一様 ----
  const landPx: number[] = [];
  for (let i = 0, n = W * H; i < n; i++) {
    if (inp.height[i * 4 + 2] >= 128 && inp.muni[i * 4] > 0) landPx.push(i);
  }
  const terrainRaw = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const k = landPx[(rand() * landPx.length) | 0];
    const px = (k % W) + rand() - 0.5;
    const py = Math.floor(k / W) + rand() - 0.5;
    terrainRaw[i * 3] = px - W / 2;
    terrainRaw[i * 3 + 1] = toUnits(elev(px, py)) + 0.3;
    terrainRaw[i * 3 + 2] = py - H / 2;
  }
  // Morton 順で home と対応づける
  const key = (x: number, z: number) => {
    const qx = Math.min(Math.max(((x + W / 2) / W) * 65535, 0), 65535) | 0;
    const qz = Math.min(Math.max(((z + H / 2) / H) * 65535, 0), 65535) | 0;
    return (part1by1(qx) | (part1by1(qz) << 1)) >>> 0;
  };
  const kh = new Uint32Array(N);
  const kt = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    kh[i] = key(home[i * 3], home[i * 3 + 2]);
    kt[i] = key(terrainRaw[i * 3], terrainRaw[i * 3 + 2]);
  }
  const oh = sortByKey(kh);
  const ot = sortByKey(kt);
  const terrain = new Float32Array(N * 3);
  for (let r = 0; r < N; r++) {
    const a = oh[r] * 3, b = ot[r] * 3;
    terrain[a] = terrainRaw[b];
    terrain[a + 1] = terrainRaw[b + 1];
    terrain[a + 2] = terrainRaw[b + 2];
  }

  // ---- 3. 魚群：魚種を漁獲量の割合で割り当てる ----
  const tonsTotal = inp.speciesTons.reduce((a, b) => a + b, 0);
  const cum: number[] = [];
  let acc = 0;
  for (const t of inp.speciesTons) cum.push((acc += t) / tonsTotal);
  for (let i = 0; i < N; i++) {
    const u = rand();
    let s = 0;
    while (s < cum.length - 1 && u > cum[s]) s++;
    meta[i * 4 + 1] = s;
  }

  // ---- 4. 漁獲量の面グラフ（chart） ----
  const series = inp.catchSeries;
  const sumTons = series.reduce((a, b) => a + b.tons, 0);
  const maxTons = Math.max(...series.map((s) => s.tons));
  const chart = new Float32Array(N * 3);
  const dx = inp.chart.width / series.length;
  // 年ごとの点の数（誤差を繰り越して合計を N にそろえる）
  const perYear: number[] = [];
  carry = 0;
  let assigned = 0;
  series.forEach((s, i) => {
    const v = (s.tons / sumTons) * N + carry;
    const n = i === series.length - 1 ? N - assigned : Math.max(Math.round(v), 0);
    carry = v - n;
    perYear.push(n);
    assigned += n;
  });
  // グラフ上の点は home の並びとは無関係に、ばらばらの順で配る（変形のときに渦を巻く）
  const order = new Uint32Array(N);
  for (let i = 0; i < N; i++) order[i] = i;
  for (let i = N - 1; i > 0; i--) {
    const j = (rand() * (i + 1)) | 0;
    const t = order[i];
    order[i] = order[j];
    order[j] = t;
  }
  let q = 0;
  series.forEach((s, i) => {
    const h0 = (s.tons / maxTons) * inp.chart.height;
    const next = series[Math.min(i + 1, series.length - 1)].tons;
    const h1 = (next / maxTons) * inp.chart.height;
    for (let j = 0; j < perYear[i]; j++, q++) {
      const k = order[q] * 3;
      const f = rand();
      // 上端は隣の年との間で線形につなぐ（面グラフ）。面の中は一様
      const top = h0 + (h1 - h0) * f;
      chart[k] = inp.chart.cx - inp.chart.width / 2 + (i + f) * dx;
      chart[k + 1] = Math.sqrt(rand()) > 0.985 ? top : rand() * top;
      chart[k + 2] = inp.chart.cz + (rand() - 0.5) * inp.chart.depth;
    }
  });

  const landM2 = landPx.length * inp.metersPerPx * inp.metersPerPx;
  return {
    count: N,
    home,
    terrain,
    chart,
    meta,
    remaining,
    landM2PerPoint: landM2 / N,
    tonsPerChartPoint: sumTons / N,
    tonsPerFishPoint: tonsTotal / N,
    maxColumn,
  };
}
