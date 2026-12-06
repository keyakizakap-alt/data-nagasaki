import { Color, MathUtils, Vector3 } from 'three';

/** 時刻ごとの光の設定。章が進むと、これらを補間して一日の光を移り変わらせる */
export interface PaletteDef {
  sunAz: number; // 方位（度, 北=0, 東=90）
  sunEl: number; // 高度（度）
  sunColor: string;
  sunIntensity: number;
  skyZenith: string;
  skyHorizon: string;
  skyGlow: string;
  ambSky: string;
  ambGround: string;
  ambIntensity: number;
  fogColor: string;
  fogDensity: number;
  waterDeep: string;
  waterShallow: string;
  night: number;
  stars: number;
  bloom: number;
  exposure: number;
}

export const PALETTES = {
  predawn: {
    sunAz: 95, sunEl: -3, sunColor: '#ff9a62', sunIntensity: 0.35,
    skyZenith: '#0a1730', skyHorizon: '#4b5874', skyGlow: '#e48a58',
    ambSky: '#33466a', ambGround: '#0c1116', ambIntensity: 0.62,
    fogColor: '#3d4a63', fogDensity: 0.00022,
    waterDeep: '#06121f', waterShallow: '#1d3d4c',
    night: 0.35, stars: 0.55, bloom: 0.55, exposure: 1.0,
  },
  dawn: {
    sunAz: 100, sunEl: 7, sunColor: '#ffb27a', sunIntensity: 2.4,
    skyZenith: '#27477a', skyHorizon: '#cfae94', skyGlow: '#ffb070',
    ambSky: '#5e7296', ambGround: '#2a2622', ambIntensity: 0.55,
    fogColor: '#b8a291', fogDensity: 0.00018,
    waterDeep: '#0d2a3f', waterShallow: '#2f6c78',
    night: 0, stars: 0.05, bloom: 0.35, exposure: 1.0,
  },
  day: {
    sunAz: 165, sunEl: 58, sunColor: '#fff4e6', sunIntensity: 3.0,
    skyZenith: '#2f6cb4', skyHorizon: '#c2d6e6', skyGlow: '#fff2d8',
    ambSky: '#a3c0e2', ambGround: '#4c4b3e', ambIntensity: 0.78,
    fogColor: '#c6d7e4', fogDensity: 0.00014,
    waterDeep: '#0a3d66', waterShallow: '#2ba4a8',
    night: 0, stars: 0, bloom: 0.12, exposure: 1.0,
  },
  afternoon: {
    sunAz: 245, sunEl: 22, sunColor: '#ffd8a6', sunIntensity: 2.7,
    skyZenith: '#3a69a6', skyHorizon: '#e6c9a0', skyGlow: '#ffd59a',
    ambSky: '#91a8c6', ambGround: '#5a4a38', ambIntensity: 0.62,
    fogColor: '#d8c4a4', fogDensity: 0.00016,
    waterDeep: '#08304f', waterShallow: '#258c90',
    night: 0, stars: 0, bloom: 0.22, exposure: 1.0,
  },
  dusk: {
    sunAz: 278, sunEl: -1.5, sunColor: '#ff7a45', sunIntensity: 0.9,
    skyZenith: '#1b2a50', skyHorizon: '#dd875e', skyGlow: '#ff8a4c',
    ambSky: '#5a5c86', ambGround: '#2a1e14', ambIntensity: 0.62,
    fogColor: '#6d5868', fogDensity: 0.0002,
    waterDeep: '#0d2033', waterShallow: '#2f5466',
    night: 0.45, stars: 0.25, bloom: 0.65, exposure: 1.0,
  },
  night: {
    sunAz: 140, sunEl: 34, sunColor: '#90a8da', sunIntensity: 0.32,
    skyZenith: '#050b16', skyHorizon: '#15243c', skyGlow: '#22365c',
    ambSky: '#1e2d4c', ambGround: '#05070a', ambIntensity: 0.34,
    fogColor: '#0f1a2b', fogDensity: 0.00018,
    waterDeep: '#06101c', waterShallow: '#10283a',
    night: 1, stars: 1, bloom: 1.0, exposure: 1.0,
  },
  deepNight: {
    sunAz: 150, sunEl: 30, sunColor: '#7184b0', sunIntensity: 0.22,
    skyZenith: '#03060c', skyHorizon: '#0c1422', skyGlow: '#18243c',
    ambSky: '#162238', ambGround: '#040507', ambIntensity: 0.3,
    fogColor: '#0a111d', fogDensity: 0.00017,
    waterDeep: '#040b14', waterShallow: '#0c1f2e',
    night: 1, stars: 1, bloom: 1.1, exposure: 1.0,
  },
  morning: {
    sunAz: 115, sunEl: 20, sunColor: '#ffe6c4', sunIntensity: 2.5,
    skyZenith: '#3c6da8', skyHorizon: '#d6dee0', skyGlow: '#ffe2b8',
    ambSky: '#a4bad6', ambGround: '#4a4436', ambIntensity: 0.72,
    fogColor: '#cdd8dd', fogDensity: 0.00014,
    waterDeep: '#0b3b5e', waterShallow: '#2e9aa0',
    night: 0, stars: 0, bloom: 0.15, exposure: 1.0,
  },
} satisfies Record<string, PaletteDef>;

export type PaletteName = keyof typeof PALETTES;

/** 補間済みの光の状態（シェーダーにそのまま渡す） */
export class Lighting {
  sunDir = new Vector3();
  sunColor = new Color();
  sunIntensity = 1;
  skyZenith = new Color();
  skyHorizon = new Color();
  skyGlow = new Color();
  ambSky = new Color();
  ambGround = new Color();
  ambIntensity = 1;
  fogColor = new Color();
  fogDensity = 0.0002;
  waterDeep = new Color();
  waterShallow = new Color();
  night = 0;
  stars = 0;
  bloom = 0;
  exposure = 1;

  private static tmpA = new Color();
  private static tmpB = new Color();

  static dirFrom(az: number, el: number, out: Vector3): Vector3 {
    const a = MathUtils.degToRad(az), e = MathUtils.degToRad(el);
    // ワールド: +X=東, -Z=北
    return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
  }

  blend(a: PaletteDef, b: PaletteDef, t: number): void {
    const da = Lighting.dirFrom(a.sunAz, a.sunEl, new Vector3());
    const db = Lighting.dirFrom(b.sunAz, b.sunEl, new Vector3());
    this.sunDir.copy(da).lerp(db, t).normalize();
    const col = (target: Color, ca: string, cb: string) => {
      Lighting.tmpA.set(ca);
      Lighting.tmpB.set(cb);
      target.copy(Lighting.tmpA).lerp(Lighting.tmpB, t);
    };
    col(this.sunColor, a.sunColor, b.sunColor);
    col(this.skyZenith, a.skyZenith, b.skyZenith);
    col(this.skyHorizon, a.skyHorizon, b.skyHorizon);
    col(this.skyGlow, a.skyGlow, b.skyGlow);
    col(this.ambSky, a.ambSky, b.ambSky);
    col(this.ambGround, a.ambGround, b.ambGround);
    col(this.fogColor, a.fogColor, b.fogColor);
    col(this.waterDeep, a.waterDeep, b.waterDeep);
    col(this.waterShallow, a.waterShallow, b.waterShallow);
    const n = (x: number, y: number) => x + (y - x) * t;
    this.sunIntensity = n(a.sunIntensity, b.sunIntensity);
    this.ambIntensity = n(a.ambIntensity, b.ambIntensity);
    this.fogDensity = n(a.fogDensity, b.fogDensity);
    this.night = n(a.night, b.night);
    this.stars = n(a.stars, b.stars);
    this.bloom = n(a.bloom, b.bloom);
    this.exposure = n(a.exposure, b.exposure);
  }
}
