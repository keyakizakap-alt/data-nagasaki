import {
  BufferAttribute,
  BufferGeometry,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Vector3,
} from 'three';
import type { HeightField } from '../geo/heightfield';
import { lonLatToPx } from '../geo/projection';
import type { FisheriesData } from '../data/types';
import type { Lighting } from './timeOfDay';

type Mode = 'stream' | 'ball' | 'roam' | 'drift';

export interface SpeciesDef {
  key: string;
  label: string;
  path: string; // fisheries.json の path を / でつないだもの
  mode: Mode;
  color: string;
  size: number;
  schools: number;
}

/** 魚種ごとの泳ぎ方。1 匹 = 50t */
export const SPECIES: SpeciesDef[] = [
  { key: 'saba', label: 'サバ類', path: '魚類/さば類', mode: 'stream', color: '#8fb3c0', size: 1.0, schools: 6 },
  { key: 'maiwashi', label: 'マイワシ', path: '魚類/いわし類/まいわし', mode: 'ball', color: '#b9d0de', size: 0.72, schools: 5 },
  { key: 'maaji', label: 'マアジ', path: '魚類/あじ類/まあじ', mode: 'stream', color: '#d2c890', size: 0.9, schools: 4 },
  { key: 'urume', label: 'ウルメイワシ', path: '魚類/いわし類/うるめいわし', mode: 'ball', color: '#7fadd4', size: 0.72, schools: 3 },
  { key: 'buri', label: 'ブリ類', path: '魚類/ぶり類', mode: 'roam', color: '#e0c860', size: 2.0, schools: 3 },
  { key: 'katsuo', label: 'カツオ', path: '魚類/かつお類/かつお', mode: 'roam', color: '#6f90b8', size: 1.8, schools: 3 },
  { key: 'tai', label: 'タイ類', path: '魚類/たい類/小計', mode: 'drift', color: '#e8907f', size: 1.6, schools: 4 },
  { key: 'maguro', label: 'クロマグロ', path: '魚類/まぐろ類/くろまぐろ', mode: 'roam', color: '#5274a6', size: 3.2, schools: 2 },
  { key: 'isaki', label: 'イサキ', path: '魚類/いさき', mode: 'drift', color: '#b4b48e', size: 1.2, schools: 2 },
];

const MODE_ID: Record<Mode, number> = { stream: 0, ball: 1, roam: 2, drift: 3 };
export const TONS_PER_FISH = 50;

/** 紡錘形の胴体＋二股の尾びれ。x が前方（+0.5 が口先） */
function fishGeometry(): BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const seg = 8, rad = 6;
  const prof = (x: number) => {
    const u = (x + 0.5); // 0=尾, 1=口
    return Math.pow(Math.sin(Math.PI * Math.min(Math.max(u, 0), 1) ** 0.8), 0.9);
  };
  const ring = (i: number) => {
    const x = -0.42 + (i / seg) * 0.92;
    const r = prof(x);
    const out: number[][] = [];
    for (let j = 0; j < rad; j++) {
      const a = (j / rad) * Math.PI * 2;
      out.push([x, Math.sin(a) * r * 0.13, Math.cos(a) * r * 0.07]);
    }
    return out;
  };
  const rings = Array.from({ length: seg + 1 }, (_, i) => ring(i));
  const push = (p: number[]) => {
    pos.push(p[0], p[1], p[2]);
    const len = Math.hypot(p[1], p[2]) || 1;
    nrm.push(0.15, p[1] / len, p[2] / len);
  };
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < rad; j++) {
      const a = rings[i][j], b = rings[i][(j + 1) % rad], c = rings[i + 1][(j + 1) % rad], d = rings[i + 1][j];
      push(a); push(d); push(c);
      push(a); push(c); push(b);
    }
  }
  // 尾びれ（縦の二股）
  const tail = [
    [-0.42, 0, 0], [-0.62, 0.17, 0], [-0.55, 0, 0],
    [-0.42, 0, 0], [-0.55, 0, 0], [-0.62, -0.17, 0],
  ];
  for (const t of tail) {
    pos.push(t[0], t[1], t[2]);
    nrm.push(0, 0, 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
  return g;
}

export interface SchoolInfo {
  species: number;
  center: Vector3;
}

export class FishSchools {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  readonly counts: number[];
  readonly schools: SchoolInfo[] = [];

  constructor(fish: FisheriesData, hf: HeightField) {
    const byPath = new Map(fish.species.map((s) => [s.path.join('/'), s]));
    this.counts = SPECIES.map((sp) => Math.round((byPath.get(sp.path)?.tons ?? 0) / TONS_PER_FISH));
    const total = this.counts.reduce((a, b) => a + b, 0);

    let seed = 20240227;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const gauss = () => {
      let s = 0;
      for (let i = 0; i < 4; i++) s += rand();
      return (s - 2) / 2;
    };

    const W = hf.w, H = hf.h;
    const [fx, fy] = lonLatToPx(129.27, 32.98); // 五島灘
    const seaOK = (px: number, py: number, margin: number) => {
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        if (hf.isLandPx(px + Math.cos(ang) * margin, py + Math.sin(ang) * margin)) return false;
      }
      return !hf.isLandPx(px, py);
    };
    const pickCenter = (radius: number, margin: number): [number, number] => {
      for (let tries = 0; tries < 400; tries++) {
        const r = Math.sqrt(rand()) * radius;
        const a = rand() * Math.PI * 2;
        const px = fx + Math.cos(a) * r, py = fy + Math.sin(a) * r * 1.2;
        const near = this.schools.some((s) => Math.hypot(s.center.x + W / 2 - px, s.center.z + H / 2 - py) < margin * 1.4);
        if (seaOK(px, py, margin) && !near) return [px, py];
      }
      return [fx + (rand() - 0.5) * 40, fy + (rand() - 0.5) * 40];
    };

    const aSchool = new Float32Array(total * 4);
    const aPath = new Float32Array(total * 4);
    const aFish = new Float32Array(total * 4);
    const aColor = new Float32Array(total * 4);
    let k = 0;
    const col = new Color();
    SPECIES.forEach((sp, si) => {
      const n = this.counts[si];
      if (!n) return;
      const nSchools = Math.min(sp.schools, Math.max(1, Math.round(n / 8)));
      const mode = MODE_ID[sp.mode];
      for (let s = 0; s < nSchools; s++) {
        const m = Math.floor(n / nSchools) + (s < n % nSchools ? 1 : 0);
        const R = sp.mode === 'stream' ? 16 + rand() * 12 : sp.mode === 'ball' ? 4 + Math.sqrt(m) * 0.45 : sp.mode === 'roam' ? 26 + rand() * 16 : 10;
        const margin = sp.mode === 'drift' ? 4 : R + 4;
        const [cx, cy] = sp.mode === 'drift' ? pickCoastal(hf, rand, fx, fy) : pickCenter(150, margin);
        const depth = sp.mode === 'drift' ? -1.6 : sp.mode === 'roam' ? -2.4 : -1.4 - rand() * 1.2;
        const angle = rand() * Math.PI;
        const center = new Vector3(cx - W / 2, depth, cy - H / 2);
        this.schools.push({ species: si, center });
        const speed = sp.mode === 'stream' ? 5.5 : sp.mode === 'ball' ? 3.6 : sp.mode === 'roam' ? 8.5 : 1.1;
        const ratio = 0.45 + rand() * 0.35;
        for (let f = 0; f < m; f++, k++) {
          let ox = center.x, oz = center.z, rx = R, rz = R * ratio;
          let phase: number, lateral: number, vertical: number;
          if (sp.mode === 'stream') {
            // 帯状の群れ：位相を一部の区間に集める
            phase = (f / m) * 2.4 + gauss() * 0.05;
            lateral = gauss() * 2.2;
            vertical = gauss() * 0.5;
          } else if (sp.mode === 'ball') {
            const rr = 0.35 + 0.65 * Math.cbrt(rand());
            rx = R * rr;
            rz = R * rr;
            phase = rand() * Math.PI * 2;
            lateral = (rand() - 0.5) * Math.PI; // 軌道の傾き
            vertical = gauss() * 0.4;
          } else if (sp.mode === 'roam') {
            phase = (f / m) * 0.9 + gauss() * 0.04;
            lateral = gauss() * 3.5;
            vertical = gauss() * 0.4;
          } else {
            ox += gauss() * 4;
            oz += gauss() * 4;
            rx = 1.5 + rand() * 2.5;
            rz = rx * (0.5 + rand() * 0.5);
            phase = rand() * Math.PI * 2;
            lateral = 0;
            vertical = gauss() * 0.3;
          }
          aSchool.set([ox, depth, oz, mode], k * 4);
          aPath.set([rx, rz, angle + (sp.mode === 'drift' ? rand() * 3 : 0), (speed * (0.92 + rand() * 0.16)) / Math.max(rx, 1)], k * 4);
          aFish.set([phase, lateral, vertical, sp.size * (0.85 + rand() * 0.3)], k * 4);
          col.set(sp.color);
          aColor.set([col.r, col.g, col.b, si], k * 4);
        }
      }
    });

    const base = fishGeometry();
    const geo = new InstancedBufferGeometry();
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('normal', base.getAttribute('normal'));
    geo.setAttribute('aSchool', new InstancedBufferAttribute(aSchool, 4));
    geo.setAttribute('aPath', new InstancedBufferAttribute(aPath, 4));
    geo.setAttribute('aFish', new InstancedBufferAttribute(aFish, 4));
    geo.setAttribute('aColor', new InstancedBufferAttribute(aColor, 4));
    geo.instanceCount = total;

    this.material = new ShaderMaterial({
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uFocus: { value: -1 },
        uSunDir: { value: new Vector3(0, 1, 0) },
        uSunColor: { value: new Color() },
        uAmb: { value: new Color() },
        uWater: { value: new Color() },
        uLength: { value: 2.3 },
        uSpeed: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aSchool, aPath, aFish, aColor;
        uniform float uTime, uLength, uFocus, uSpeed;
        varying vec3 vNormal; varying vec3 vColor; varying float vDim; varying vec3 vWorld;
        vec3 pathPos(float t) {
          float mode = aSchool.w;
          float th = aFish.x + t * aPath.w;
          vec3 p;
          if (mode < 0.5) {
            p = vec3(cos(th) * aPath.x, 0.0, sin(th) * aPath.y);
          } else if (mode < 1.5) {
            float inc = aFish.y;
            p = vec3(cos(th) * aPath.x, sin(th) * aPath.x * sin(inc) * 0.25, sin(th) * aPath.y * cos(inc));
          } else if (mode < 2.5) {
            p = vec3(sin(th) * aPath.x, 0.0, sin(th * 2.0) * aPath.y * 0.6);
          } else {
            p = vec3(cos(th) * aPath.x, sin(th * 1.7) * 0.25, sin(th) * aPath.y);
          }
          float ca = cos(aPath.z), sa = sin(aPath.z);
          p.xz = mat2(ca, -sa, sa, ca) * p.xz;
          return p;
        }
        void main() {
          float t = uTime * uSpeed;
          vec3 p0 = pathPos(t);
          vec3 p1 = pathPos(t + 0.06);
          vec3 fwd = normalize(p1 - p0 + vec3(1e-4, 0.0, 0.0));
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
          vec3 up = cross(fwd, right);
          float mode = aSchool.w;
          // 群れの中での位置（帯の幅・厚み）
          vec3 off = mode < 0.5 || (mode > 1.5 && mode < 2.5) ? right * aFish.y + up * aFish.z : up * aFish.z;
          vec3 c = aSchool.xyz + p0 + off;

          vec3 lp = position;
          float len = uLength * aFish.w;
          // 尾を振る：後ろほど大きく
          float tailW = (0.5 - lp.x);
          float wig = sin(uTime * (9.0 / sqrt(aFish.w)) + aFish.x * 13.0 - lp.x * 5.0) * 0.07 * tailW * tailW;
          lp.z += wig;
          vec3 wp = c + fwd * lp.x * len + up * lp.y * len + right * lp.z * len;
          vNormal = normalize(fwd * normal.x + up * normal.y + right * normal.z);
          vWorld = wp;
          vColor = aColor.rgb;
          vDim = uFocus < -0.5 ? 0.0 : step(0.5, abs(aColor.a - uFocus));
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir, uSunColor, uAmb, uWater; uniform float uOpacity;
        varying vec3 vNormal; varying vec3 vColor; varying float vDim; varying vec3 vWorld;
        void main() {
          vec3 n = normalize(vNormal);
          vec3 L = normalize(uSunDir);
          vec3 V = normalize(cameraPosition - vWorld);
          float ndl = max(dot(n, L), 0.0);
          // 体をひねった瞬間の銀色のきらめき
          float flash = pow(clamp(dot(reflect(-L, n), V), 0.0, 1.0), 12.0);
          float belly = smoothstep(-0.2, 0.6, n.y);
          vec3 base = mix(vColor * 1.25 + 0.08, vColor * 0.55, belly);
          vec3 col = base * (uAmb * 0.9 + uSunColor * ndl * 0.75) + vec3(0.9, 0.95, 1.0) * flash * 1.2;
          // 水中の色に少し沈める
          float d = clamp(-vWorld.y / 6.0, 0.0, 1.0);
          col = mix(col, uWater, d * 0.35);
          col = mix(col, uWater * 0.6, vDim * 0.7);
          gl_FragColor = vec4(col, uOpacity * (1.0 - vDim * 0.6));
        }
      `,
    });
    this.mesh = new Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0;
  }

  update(l: Lighting, time: number, s: { opacity: number; focus: number; speed: number }): void {
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uOpacity.value = s.opacity;
    u.uFocus.value = s.focus;
    u.uSpeed.value = s.speed;
    u.uSunDir.value.copy(l.sunDir);
    u.uSunColor.value.copy(l.sunColor).multiplyScalar(Math.min(l.sunIntensity, 2.5) / 2.5);
    u.uAmb.value.copy(l.ambSky).multiplyScalar(l.ambIntensity);
    u.uWater.value.copy(l.waterShallow);
    this.mesh.visible = s.opacity > 0.003;
  }
}

/** タイ・イサキは島の近く（岩礁）にいる：海岸から少し離れた浅い海を選ぶ */
function pickCoastal(hf: HeightField, rand: () => number, fx: number, fy: number): [number, number] {
  for (let tries = 0; tries < 2000; tries++) {
    const px = fx + (rand() - 0.5) * 300, py = fy + (rand() - 0.5) * 320;
    if (hf.isLandPx(px, py)) continue;
    let nearLand = false;
    for (let a = 0; a < 12 && !nearLand; a++) {
      const ang = (a / 12) * Math.PI * 2;
      if (hf.isLandPx(px + Math.cos(ang) * 13, py + Math.sin(ang) * 13)) nearLand = true;
    }
    let clear = true;
    for (let a = 0; a < 8 && clear; a++) {
      const ang = (a / 8) * Math.PI * 2;
      if (hf.isLandPx(px + Math.cos(ang) * 6, py + Math.sin(ang) * 6)) clear = false;
    }
    if (nearLand && clear) return [px, py];
  }
  return [fx, fy];
}
