import {
  AdditiveBlending,
  BufferAttribute,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
} from 'three';
import type { HeightField } from '../geo/heightfield';
import { metersToUnits } from '../geo/projection';
import type { PopulationMeta } from '../data/types';

/**
 * 500m メッシュ人口の「光の柱」。1 インスタンス = 1 メッシュ。
 * 柱（交差した2枚の板）と地面のにじみ（水平の板）を 1 回の描画で出す。
 * 年（0=2020 … 10=2070）はシェーダー内で補間し、無人になったメッシュは灰色の輪で残す。
 */
export class PopulationLights {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  /** 年インデックスごとの無人メッシュ数 */
  readonly darkByYear: number[];
  readonly totalsByYear: number[];

  constructor(data: Float32Array, meta: PopulationMeta, hf: HeightField, muniIndexByCode: Map<number, number>) {
    const S = meta.stride;
    const N = meta.count;
    const W = hf.w, H = hf.h;

    // 基本形状：交差する縦板 2 枚（part=0）＋地面の板（part=1）
    const pos: number[] = [];
    const uv: number[] = [];
    const part: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[], p: number) => {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
      part.push(p, p, p, p, p, p);
    };
    quad([-0.5, 0, 0], [0.5, 0, 0], [0.5, 1, 0], [-0.5, 1, 0], 0);
    quad([0, 0, -0.5], [0, 0, 0.5], [0, 1, 0.5], [0, 1, -0.5], 0);
    quad([-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 0, -0.5], [-0.5, 0, -0.5], 1);

    const geo = new InstancedBufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    geo.setAttribute('part', new BufferAttribute(new Float32Array(part), 1));

    const aPos = new Float32Array(N * 3);
    const aPopA = new Float32Array(N * 4);
    const aPopB = new Float32Array(N * 4);
    const aPopC = new Float32Array(N * 4);
    const aMeta = new Float32Array(N * 4);
    const aMuni = new Float32Array(N);
    let seed = 1234567;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < N; i++) {
      const o = i * S;
      const px = data[o], py = data[o + 1];
      aPos[i * 3] = px - W / 2;
      aPos[i * 3 + 1] = Math.max(metersToUnits(hf.sampleMeters(px, py)), 0.05);
      aPos[i * 3 + 2] = py - H / 2;
      const p = (k: number) => data[o + 2 + k];
      aPopA.set([p(0), p(1), p(2), p(3)], i * 4);
      aPopB.set([p(4), p(5), p(6), p(7)], i * 4);
      aPopC.set([p(8), p(9), p(10), 0], i * 4);
      aMeta.set([data[o + 13], data[o + 14], data[o + 15], rand()], i * 4);
      aMuni[i] = muniIndexByCode.get(Math.round(data[o + 16])) ?? 0;
    }
    geo.setAttribute('aPos', new InstancedBufferAttribute(aPos, 3));
    geo.setAttribute('aPopA', new InstancedBufferAttribute(aPopA, 4));
    geo.setAttribute('aPopB', new InstancedBufferAttribute(aPopB, 4));
    geo.setAttribute('aPopC', new InstancedBufferAttribute(aPopC, 4));
    geo.setAttribute('aMeta', new InstancedBufferAttribute(aMeta, 4));
    geo.setAttribute('aMuni', new InstancedBufferAttribute(aMuni, 1));
    geo.instanceCount = N;

    this.darkByYear = [];
    this.totalsByYear = [];
    for (let k = 0; k < 11; k++) {
      let dark = 0;
      for (let i = 0; i < N; i++) if (data[i * S + 2 + k] < 0.5) dark++;
      this.darkByYear.push(dark);
      this.totalsByYear.push(meta.totals[String(meta.years[k])]);
    }

    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uYear: { value: 0 },
        uHeight: { value: 0.55 },
        uGrow: { value: 1 },
        uOpacity: { value: 0 },
        uAging: { value: 0 },
        uGhost: { value: 0 },
        uTime: { value: 0 },
        uHover: { value: -1 },
        uWarm: { value: new Color('#ffc46e') },
        uOld: { value: new Color('#e2604a') },
        uGhostColor: { value: new Color('#8d9aa6') },
        uScale: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float part;
        attribute vec3 aPos;
        attribute vec4 aPopA, aPopB, aPopC, aMeta;
        attribute float aMuni;
        uniform float uYear, uHeight, uGrow, uAging, uTime, uHover, uScale;
        uniform vec3 uWarm, uOld;
        varying vec2 vUv; varying float vPart; varying vec3 vColor; varying float vAlpha; varying float vGhost;
        float w(float k) { return max(0.0, 1.0 - abs(uYear - k)); }
        void main() {
          float pop = aPopA.x * w(0.0) + aPopA.y * w(1.0) + aPopA.z * w(2.0) + aPopA.w * w(3.0)
                    + aPopB.x * w(4.0) + aPopB.y * w(5.0) + aPopB.z * w(6.0) + aPopB.w * w(7.0)
                    + aPopC.x * w(8.0) + aPopC.y * w(9.0) + aPopC.z * w(10.0);
          // 65歳以上の割合（2025・2050・2070 の推計を年で補間）
          float r65 = uYear <= 6.0 ? mix(aMeta.x, aMeta.y, clamp((uYear - 1.0) / 5.0, 0.0, 1.0))
                                   : mix(aMeta.y, aMeta.z, (uYear - 6.0) / 4.0);
          if (aMeta.z <= 0.0 && uYear > 6.0) r65 = aMeta.y;
          float rnd = aMeta.w;
          float grow = clamp(uGrow * 1.6 - rnd * 0.6, 0.0, 1.0);
          grow = grow * grow * (3.0 - 2.0 * grow);
          float alive = smoothstep(0.2, 1.2, pop);
          float flicker = 0.9 + 0.1 * sin(uTime * (1.5 + rnd * 2.5) + rnd * 60.0);
          float hov = 1.0 - step(0.5, abs(aMuni - uHover));

          vec3 p = position;
          float h = uHeight * pow(max(pop, 0.0), 0.58) * grow + 0.4;
          if (part < 0.5) {
            // 柱：幅は人口に応じて少し太く
            float wdt = (0.9 + 0.25 * log(1.0 + pop) / 2.3) * uScale;
            p.xz *= wdt;
            p.y *= h;
          } else {
            float r = (1.1 + 0.55 * pow(max(pop, 0.0), 0.3)) * uScale;
            p.xz *= mix(4.0 * uScale, r * 2.0, alive);
            p.y = 0.05;
          }
          vec4 wp = vec4(aPos + p, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
          vUv = uv;
          vPart = part;
          vGhost = 1.0 - alive;
          vec3 c = mix(uWarm, uOld, smoothstep(0.32, 0.62, r65) * uAging);
          c = mix(c, vec3(1.0, 0.93, 0.78), hov * 0.6);
          vColor = c;
          vAlpha = alive * grow * flicker * (1.0 + hov * 0.8);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity, uGhost;
        uniform vec3 uGhostColor;
        varying vec2 vUv; varying float vPart; varying vec3 vColor; varying float vAlpha; varying float vGhost;
        void main() {
          float a;
          vec3 col = vColor;
          if (vPart < 0.5) {
            float x = clamp(abs(vUv.x * 2.0 - 1.0), 0.0, 1.0);
            float core = pow(max(1.0 - x, 0.0), 2.5);
            float fall = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.6);
            a = core * fall * vAlpha;
            col = mix(col, vec3(1.0, 0.97, 0.9), core * core * fall * 0.6);
            a *= 1.5;
          } else {
            vec2 d = vUv * 2.0 - 1.0;
            float r = length(d);
            float glow = pow(max(1.0 - r, 0.0), 2.2);
            a = glow * vAlpha * 0.45;
            // 無人になった場所：灰色の輪
            float ring = smoothstep(0.62, 0.7, r) * (1.0 - smoothstep(0.78, 0.86, r));
            col = mix(col, uGhostColor, vGhost);
            a = mix(a, ring * 0.5 * uGhost, vGhost);
          }
          if (a < 0.002) discard;
          gl_FragColor = vec4(col * a * uOpacity, 1.0);
        }
      `,
    });
    this.mesh = new Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  update(time: number, s: { year: number; grow: number; opacity: number; aging: number; ghost: number; hover: number; scale: number }): void {
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uYear.value = s.year;
    u.uGrow.value = s.grow;
    u.uOpacity.value = s.opacity;
    u.uAging.value = s.aging;
    u.uGhost.value = s.ghost;
    u.uHover.value = s.hover;
    u.uScale.value = s.scale;
    this.mesh.visible = s.opacity > 0.003;
  }

  /** 年（小数）での無人メッシュ数・推計人口 */
  statsAt(year: number): { dark: number; total: number } {
    const k = Math.min(Math.max(year, 0), 10);
    const i = Math.min(Math.floor(k), 9);
    const f = k - i;
    return {
      dark: Math.round(this.darkByYear[i] + (this.darkByYear[i + 1] - this.darkByYear[i]) * f),
      total: Math.round(this.totalsByYear[i] + (this.totalsByYear[i + 1] - this.totalsByYear[i]) * f),
    };
  }
}
