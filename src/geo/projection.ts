/**
 * 座標変換。データ加工（scripts/data/common.py）と同じ Web メルカトル z10 のピクセル座標を基準にする。
 * ワールド座標: X = px - W/2, Z = py - H/2（北が -Z）, Y = 標高（強調済みのワールド単位）。1単位 ≒ 127m。
 */
export interface TerrainMeta {
  zoom: number;
  originPx: [number, number];
  size: [number, number];
  metersPerPx: number;
  maxElevation: number;
}

export const EXAGGERATION = 2.4;

let meta: TerrainMeta = {
  zoom: 10,
  originPx: [224512, 103936],
  size: [1792, 2304],
  metersPerPx: 127.332,
  maxElevation: 1453.7,
};

export function setTerrainMeta(m: TerrainMeta): void {
  meta = m;
}

export function getMeta(): TerrainMeta {
  return meta;
}

export function lonLatToPx(lon: number, lat: number): [number, number] {
  const n = 256 * 2 ** meta.zoom;
  const x = ((lon + 180) / 360) * n;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return [x - meta.originPx[0], y - meta.originPx[1]];
}

export function pxToWorld(px: number, py: number): [number, number] {
  return [px - meta.size[0] / 2, py - meta.size[1] / 2];
}

export function worldToPx(x: number, z: number): [number, number] {
  return [x + meta.size[0] / 2, z + meta.size[1] / 2];
}

export function lonLatToWorld(lon: number, lat: number): [number, number] {
  const [px, py] = lonLatToPx(lon, lat);
  return pxToWorld(px, py);
}

export function metersToUnits(m: number): number {
  return (m / meta.metersPerPx) * EXAGGERATION;
}
