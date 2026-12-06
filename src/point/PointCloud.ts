import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  NormalBlending,
  Points,
  ShaderMaterial,
  Vector3,
  Vector4,
} from 'three';
import type { BuildOutput } from './build';

/** 形の番号。0=球, 1=地形, 2=魚群, 3=漁獲量グラフ, 4〜6=人口の柱（5・6 は年が進むと消える） */
export const FORMS = 7;

const vertexShader = /* glsl */ `
  attribute vec3 aTerrain;
  attribute vec3 aChart;
  attribute vec4 aMeta; // 乱数, 魚種, 消える年, 乱数2

  uniform float uForm;      // 0..6 の連続値
  uniform float uTime;
  uniform float uTurb;      // 変形中の渦の強さ（reduced-motion で 0）
  uniform float uYear;
  uniform float uScan;      // 走査線の Z 位置
  uniform float uScanOn;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform vec3 uSphereC;
  uniform float uSphereR;
  uniform float uCount;
  uniform vec4 uSchool[10]; // 中心 x, z, 半径, 泳ぎ方
  uniform vec3 uInk;
  uniform vec3 uAccent;
  uniform float uAlpha;
  uniform float uDust;
  uniform float uDisc;
  uniform float uPaper;     // 1=紙の地。明るさを濃さとして使う      // 表紙の円盤だけの濃さ（紙の地では点が薄く見えるので上げる）

  varying vec3 vColor;
  varying float vAlpha;

  const float PI = 3.14159265;

  // 表紙：全点を黄金角の螺旋（ひまわりの種の並び）で円盤に並べる。i 番目の点は半径 √(i/N)
  vec3 sphere(float r1, float r2) {
    // i × 黄金角を float32 のまま掛けると 100 万番台で角度が粗くなり放射状の筋が出るため、
    // i = hi·1024 + lo に分けて「回転数の端数」だけを足し合わせる
    float i = float(gl_VertexID);
    float hi = floor(i / 1024.0);
    float lo = i - hi * 1024.0;
    float turn = fract(fract(hi * 0.13319552) + lo * 0.38196601);
    float th = turn * 6.2831853 + uTime * 0.02;
    float r = uSphereR * sqrt((i + 0.5) / uCount);
    // 中心から外へ、ゆっくり同心円の波が抜けていく（計測のパルスのように）
    float k = r / uSphereR;
    float wave = sin(r * 0.03 - uTime * 0.9) * 7.0 * k * (1.0 - k * 0.6);
    return uSphereC + vec3(cos(th) * r, wave, sin(th) * r);
  }

  vec3 fish(float r1, float r2, float sp) {
    vec4 sc = uSchool[int(sp + 0.5)];
    float mode = sc.w;
    float a = r1 * 6.2831853;
    float k = fract(r2 * 7.31);
    vec3 p;
    if (mode < 0.5) {
      // 帯になって回遊（サバ・アジ）
      float ang = a + uTime * (0.16 + 0.05 * k);
      float rr = sc.z * (0.7 + 0.3 * fract(r2 * 3.17));
      p = vec3(cos(ang) * rr * 1.9, -3.0 - 7.0 * k + sin(ang * 3.0 + r2 * 6.0) * 1.6, sin(ang) * rr * 0.55);
    } else if (mode < 1.5) {
      // 球になって渦を巻く（イワシ）
      float ang = a + uTime * (0.34 + 0.1 * k);
      float ph = acos(2.0 * fract(r2 * 17.13) - 1.0);
      float rr = sc.z * (0.55 + 0.45 * pow(fract(r2 * 5.71), 0.5));
      p = vec3(sin(ph) * cos(ang), cos(ph) * 0.6 - 1.2, sin(ph) * sin(ang)) * rr;
      p.y -= 6.0;
    } else if (mode < 2.5) {
      // 広くゆっくり（ブリ・カツオ・マグロ）
      float ang = a + uTime * (0.07 + 0.03 * k);
      float rr = sc.z * (0.25 + 0.75 * sqrt(fract(r2 * 5.13)));
      p = vec3(cos(ang) * rr, -2.0 - 10.0 * k, sin(ang) * rr * 0.8);
    } else {
      // 岸近くの底でただよう（タイ・イサキ・その他）
      float rr = sc.z * sqrt(fract(r2 * 9.7));
      p = vec3(cos(a) * rr + sin(uTime * 0.3 + r2 * 20.0) * 1.5, -9.0 - 4.0 * k, sin(a) * rr + cos(uTime * 0.25 + r1 * 20.0) * 1.5);
    }
    return vec3(sc.x, 0.0, sc.y) + p;
  }

  vec3 formPos(float f, float r1, float r2) {
    if (f < 0.5) return sphere(r1, r2);
    if (f < 1.5) return aTerrain;
    if (f < 2.5) return fish(r1, r2, aMeta.y);
    if (f < 3.5) return aChart;
    return position;
  }

  float shade(float f, vec3 p, float r2) {
    if (f < 0.5) return 0.55 + 0.75 * r2 * r2 + 0.5 * smoothstep(0.6, 1.0, sin(length(p.xz - uSphereC.xz) * 0.03 - uTime * 0.9));
    if (f < 1.5) return 0.42 + 0.58 * clamp(p.y / 26.0, 0.0, 1.0);
    if (f < 2.5) return 0.5 + 0.5 * fract(aMeta.y * 0.37 + 0.2);
    if (f < 3.5) return 0.8;
    // 柱は点が縦に重なるので、1 点を暗くして白飛びを防ぐ
    return 0.34 + 0.2 * r2;
  }

  void main() {
    float r1 = aMeta.x, r2 = aMeta.w;
    float fa = floor(uForm);
    float fb = min(fa + 1.0, ${FORMS - 1}.0);
    float t = uForm - fa;
    // 点ごとに出発を遅らせ、波のように形が移る
    float delay = r1 * 0.5;
    float ti = smoothstep(delay, delay + 0.5, t);
    ti = ti * ti * (3.0 - 2.0 * ti);

    vec3 pa = formPos(fa, r1, r2);
    vec3 pb = formPos(fb, r1, r2);
    vec3 p = mix(pa, pb, ti);

    // 移動中は舞い上がって渦を巻く
    float lift = sin(PI * ti) * uTurb;
    p += lift * vec3(
      sin(r1 * 41.0 + uTime * 0.6) * (40.0 + 60.0 * r2),
      (0.6 + 0.8 * r2) * 70.0,
      cos(r2 * 37.0 + uTime * 0.5) * (40.0 + 60.0 * r1)
    );

    float b = mix(shade(fa, pa, r2), shade(fb, pb, r2), ti);

    // 地形の章：走査線が通ったところを明るく
    float wT = (fa == 1.0 ? 1.0 - ti : 0.0) + (fb == 1.0 ? ti : 0.0);
    float scan = exp(-pow((p.z - uScan) / 10.0, 2.0)) * uScanOn * wT;
    b += scan * 1.6;

    // 未来の章：消える年を過ぎた点は赤くなって海へ沈む
    float wH = (fa >= 4.0 ? 1.0 - ti : 0.0) + (fb >= 4.0 ? ti : 0.0);
    float vy = aMeta.z;
    float red = smoothstep(vy, vy + 1.2, uYear) * wH;
    float fall = smoothstep(vy + 0.5, vy + 7.0, uYear) * wH;
    p.y = mix(p.y, -18.0 - 6.0 * r2, fall * fall);
    float alpha = uAlpha * mix(1.0, uDust, smoothstep(vy + 3.0, vy + 8.0, uYear) * wH);

    float wD = (fa == 0.0 ? 1.0 - ti : 0.0);
    alpha *= mix(1.0, uDisc, wD);
    alpha *= mix(1.0, clamp(b, 0.25, 1.8), uPaper);

    vColor = mix(uInk * b, uAccent * 1.25, red);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float size = uSize * uPixelRatio * (380.0 / max(-mv.z, 1.0));
    float fishSmall = (fa == 2.0 ? 1.0 - ti : 0.0) + (fb == 2.0 ? ti : 0.0);
    size *= 1.0 - 0.3 * fishSmall;
    gl_PointSize = clamp(size, 0.8, 4.5 * uPixelRatio);
    // 近づいて点が大きくなっても、画面に乗る光の量がほぼ変わらないようにする
    float energy = clamp(1.8 / max(size, 1.0), 0.3, 1.0);
    vAlpha = alpha * min(size, 1.0) * energy * (1.0 + scan);
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = dot(c, c);
    if (d > 0.25) discard;
    float a = vAlpha * (1.0 - smoothstep(0.08, 0.25, d));
    gl_FragColor = vec4(vColor, a);
  }
`;

export interface SchoolDef {
  x: number;
  z: number;
  r: number;
  mode: number;
}

export class PointCloud {
  readonly points: Points;
  readonly material: ShaderMaterial;
  readonly count: number;

  constructor(data: BuildOutput, schools: SchoolDef[]) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(data.home, 3));
    g.setAttribute('aTerrain', new BufferAttribute(data.terrain, 3));
    g.setAttribute('aChart', new BufferAttribute(data.chart, 3));
    g.setAttribute('aMeta', new BufferAttribute(data.meta, 4));
    this.count = data.count;
    const school = Array.from({ length: 10 }, (_, i) => {
      const s = schools[i] ?? schools[schools.length - 1];
      return new Vector4(s.x, s.z, s.r, s.mode);
    });
    this.material = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
      uniforms: {
        uForm: { value: 0 },
        uTime: { value: 0 },
        uTurb: { value: 1 },
        uYear: { value: 2025 },
        uScan: { value: -2000 },
        uScanOn: { value: 0 },
        uSize: { value: 1.6 },
        uPixelRatio: { value: 1 },
        uSphereC: { value: new Vector3() },
        uSphereR: { value: 700 },
        uCount: { value: data.count },
        uSchool: { value: school },
        uInk: { value: new Color('#ecebe6') },
        uAccent: { value: new Color('#ff6a4d') },
        uAlpha: { value: 0.4 },
        uDust: { value: 0.16 },
        uDisc: { value: 1 },
        uPaper: { value: 0 },
      },
    });
    this.points = new Points(g, this.material);
    this.points.frustumCulled = false;
  }

  /** テーマに合わせて色と合成方法を切り替える（ダーク＝光の加算、ライト＝紙に墨） */
  setTheme(dark: boolean, ink: string, accent: string, density: number): void {
    const u = this.material.uniforms;
    u.uInk.value.set(ink);
    u.uAccent.value.set(accent);
    this.material.blending = dark ? AdditiveBlending : NormalBlending;
    // 点が多いほど 1 点を薄くして、密度の差が見えるようにする
    u.uAlpha.value = (dark ? 0.42 : 0.55) * density;
    u.uDisc.value = dark ? 1 : 1.8;
    u.uPaper.value = dark ? 0 : 1;
    this.material.needsUpdate = true;
  }
}
