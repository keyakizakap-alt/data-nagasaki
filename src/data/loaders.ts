import { setTerrainMeta, type TerrainMeta } from '../geo/projection';
import type { CensusData, FisheriesData, GeoData, PopulationMeta } from './types';

export const BASE = `${import.meta.env.BASE_URL}data/`;

type Progress = (loaded: number, label: string) => void;

export interface RawImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface AppData {
  meta: TerrainMeta;
  height: RawImage;
  coast: RawImage;
  muni: RawImage;
  photo: HTMLImageElement;
  population: Float32Array;
  populationMeta: PopulationMeta;
  geo: GeoData;
  census: CensusData;
  fisheries: FisheriesData;
}

async function fetchBlob(url: string): Promise<Blob> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.blob();
}

/** PNG を色変換なしで画素値のまま読む（標高などの数値を埋め込んだ画像用） */
export async function loadRaw(url: string): Promise<RawImage> {
  const blob = await fetchBlob(url);
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const img = ctx.getImageData(0, 0, bmp.width, bmp.height);
  bmp.close();
  return { width: img.width, height: img.height, data: img.data };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(url));
    img.src = url;
  });
}

export async function json<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json() as Promise<T>;
}

export async function loadAll(onProgress: Progress, lowRes: boolean): Promise<AppData> {
  const tasks: [string, () => Promise<unknown>][] = [
    ['地形の座標系', () => json<TerrainMeta>(`${BASE}terrain/meta.json`)],
    ['国土地理院の標高データ', () => loadRaw(`${BASE}terrain/height.png`)],
    ['海岸からの距離', () => loadRaw(`${BASE}terrain/coast.png`)],
    ['市町の境界（国土数値情報）', () => loadRaw(`${BASE}terrain/muni.png`)],
    ['航空写真（地理院タイル）', () => loadImage(`${BASE}terrain/${lowRes ? 'photo_half' : 'photo'}.jpg`)],
    ['500mメッシュ人口', () => fetch(`${BASE}population/mesh.bin`).then((r) => r.arrayBuffer()).then((b) => new Float32Array(b))],
    ['将来推計の集計', () => json<PopulationMeta>(`${BASE}population/meta.json`)],
    ['航路と市町', () => json<GeoData>(`${BASE}geo.json`)],
    ['国勢調査', () => json<CensusData>(`${BASE}census.json`)],
    ['海面漁業生産統計', () => json<FisheriesData>(`${BASE}fisheries.json`)],
  ];
  let done = 0;
  const results = await Promise.all(
    tasks.map(([label, fn]) =>
      fn().then((v) => {
        done += 1;
        onProgress(done / tasks.length, label);
        return v;
      }),
    ),
  );
  const [meta, height, coast, muni, photo, population, populationMeta, geo, census, fisheries] = results as [
    TerrainMeta, RawImage, RawImage, RawImage, HTMLImageElement, Float32Array, PopulationMeta, GeoData, CensusData, FisheriesData,
  ];
  setTerrainMeta(meta);
  return { meta, height, coast, muni, photo, population, populationMeta, geo, census, fisheries };
}
