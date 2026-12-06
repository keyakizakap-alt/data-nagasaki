import type { PaletteName } from '../scene/timeOfDay';
import type { LabelGroup } from '../scene/Labels';

/** 1 ステップ（文章パネル 1 枚）ごとのシーンの状態。スクロールでこれらを補間する */
export interface Keyframe {
  step: string;
  lat: number;
  lon: number;
  dist: number;
  az: number; // カメラの方位（0=南から北を見る, +で東へ回り込む）
  el: number; // 俯角（度）
  palette: PaletteName;
  ripple?: number;
  boundary?: number;
  focus?: number;
  lights?: number;
  grow?: number;
  year?: number; // 0=2020 … 10=2070
  aging?: number;
  ghost?: number;
  fish?: number;
  see?: number;
  ferries?: number;
  hud?: number;
  labels?: LabelGroup[];
  hover?: boolean;
}

export const KEYFRAMES: Keyframe[] = [
  { step: 'hero', lat: 33.18, lon: 129.55, dist: 2900, az: 0, el: 54, palette: 'predawn', ripple: 0.25, lights: 0.55, labels: ['island'] },
  { step: 'terrain-1', lat: 32.745, lon: 130.255, dist: 330, az: -38, el: 15, palette: 'dawn', labels: ['peak'] },
  { step: 'terrain-2', lat: 32.75, lon: 129.875, dist: 250, az: 18, el: 36, palette: 'dawn', labels: ['place'] },
  { step: 'terrain-3', lat: 33.0, lon: 129.72, dist: 900, az: 8, el: 58, palette: 'morning', ripple: 0.7, labels: ['sea', 'place'] },
  { step: 'islands-1', lat: 33.6, lon: 129.35, dist: 2700, az: 0, el: 72, palette: 'day', ripple: 1, labels: ['island', 'sea'] },
  { step: 'islands-2', lat: 32.82, lon: 128.92, dist: 820, az: -18, el: 50, palette: 'day', ripple: 0.55, boundary: 1, focus: 0.5, labels: ['muni'], hover: true },
  { step: 'sea-1', lat: 32.99, lon: 129.27, dist: 300, az: 14, el: 44, palette: 'afternoon', ripple: 0.2, fish: 1, see: 1 },
  { step: 'sea-2', lat: 32.98, lon: 129.25, dist: 470, az: 64, el: 30, palette: 'afternoon', ripple: 0.2, fish: 1, see: 1 },
  { step: 'routes-1', lat: 33.12, lon: 129.42, dist: 1850, az: 0, el: 56, palette: 'dusk', ferries: 1, lights: 0.25, grow: 0, labels: ['island'] },
  { step: 'lights-1', lat: 32.98, lon: 129.82, dist: 1050, az: 12, el: 42, palette: 'night', lights: 1, grow: 1, labels: ['place'], hover: true },
  { step: 'lights-2', lat: 32.77, lon: 129.9, dist: 430, az: 26, el: 30, palette: 'night', lights: 1, grow: 1, boundary: 0.5, labels: ['muni'], hover: true },
  { step: 'future-1', lat: 33.02, lon: 129.55, dist: 1600, az: 0, el: 48, palette: 'deepNight', lights: 1, grow: 1, year: 6, aging: 1, ghost: 1, hud: 1, hover: true },
  { step: 'future-2', lat: 32.86, lon: 129.05, dist: 1150, az: -24, el: 45, palette: 'deepNight', lights: 1, grow: 1, year: 10, aging: 1, ghost: 1, hud: 1, labels: ['island'], hover: true },
  { step: 'future-3', lat: 33.2, lon: 129.55, dist: 2600, az: 0, el: 62, palette: 'deepNight', lights: 1, grow: 1, year: 10, aging: 1, ghost: 1, hud: 1, hover: true },
  { step: 'explore-1', lat: 33.2, lon: 129.6, dist: 2200, az: 0, el: 58, palette: 'morning', ripple: 0.35, boundary: 0.7, focus: 0.35, labels: ['muni'], hover: true },
];

export const NUMERIC_KEYS = ['ripple', 'boundary', 'focus', 'lights', 'grow', 'year', 'aging', 'ghost', 'fish', 'see', 'ferries', 'hud'] as const;
export type NumericKey = (typeof NUMERIC_KEYS)[number];

/** 省略時の値 */
export const DEFAULTS: Record<NumericKey, number> = {
  ripple: 0,
  boundary: 0,
  focus: 0,
  lights: 0,
  grow: 1,
  year: 0,
  aging: 0,
  ghost: 0,
  fish: 0,
  see: 0,
  ferries: 0,
  hud: 0,
};
