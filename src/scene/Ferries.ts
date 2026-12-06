import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LineSegments,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from 'three';
import type { Route } from '../data/types';
import { getMeta } from '../geo/projection';

interface Boat {
  route: number;
  offset: number; // 0..1 の出発位相
  duration: number; // 片道の秒数
}

interface Poly {
  pts: [number, number][]; // ワールド xz
  cum: number[];
  length: number;
}

/** 定期旅客航路：航路線（流れる破線）と、便数に比例した船（灯り＋航跡） */
export class Ferries {
  readonly lines: LineSegments;
  readonly boats: Mesh;
  private lineMat: ShaderMaterial;
  private boatMat: ShaderMaterial;
  private polys: Poly[] = [];
  private list: Boat[] = [];
  private aBoat: InstancedBufferAttribute;

  constructor(routes: Route[]) {
    const { size } = getMeta();
    const W = size[0], H = size[1];
    const pos: number[] = [];
    const dist: number[] = [];
    const weight: number[] = [];
    routes.forEach((r, ri) => {
      const pts = r.pts.map(([x, y]) => [x - W / 2, y - H / 2] as [number, number]);
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const length = cum[cum.length - 1];
      this.polys.push({ pts, cum, length });
      const wgt = Math.min(1, 0.35 + Math.log1p(r.trips) / 3.2);
      for (let i = 1; i < pts.length; i++) {
        pos.push(pts[i - 1][0], 0.12, pts[i - 1][1], pts[i][0], 0.12, pts[i][1]);
        dist.push(cum[i - 1], cum[i]);
        weight.push(wgt, wgt);
      }
      if (length < 1) return;
      // 便数に比例した船の数。所要時間（分）を演出上の秒数へ
      const n = Math.max(1, Math.min(12, Math.round(r.trips / 2.5)));
      const minutes = r.minutes ?? length * 1.2;
      const duration = Math.max(5, Math.min(40, minutes * 0.12));
      for (let b = 0; b < n; b++) this.list.push({ route: ri, offset: (b + Math.random() * 0.4) / n, duration });
    });

    const lg = new BufferGeometry();
    lg.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    lg.setAttribute('aDist', new BufferAttribute(new Float32Array(dist), 1));
    lg.setAttribute('aWeight', new BufferAttribute(new Float32Array(weight), 1));
    this.lineMat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uColor: { value: new Color('#f6c27a') } },
      vertexShader: /* glsl */ `
        attribute float aDist; attribute float aWeight;
        varying float vDist; varying float vW;
        void main() { vDist = aDist; vW = aWeight; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uOpacity; uniform vec3 uColor;
        varying float vDist; varying float vW;
        void main() {
          float dash = fract(vDist / 5.0 - uTime * 0.35);
          float a = mix(0.18, 0.75, smoothstep(0.0, 0.5, dash) * (1.0 - smoothstep(0.5, 0.9, dash)));
          gl_FragColor = vec4(uColor * a * vW * uOpacity, 1.0);
        }
      `,
    });
    this.lines = new LineSegments(lg, this.lineMat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 2;

    // 船：航跡の V 字と船体の灯りを 1 枚の板に描く（向きは CPU 側で更新）
    const plane = new PlaneGeometry(1, 1);
    plane.rotateX(-Math.PI / 2);
    const bg = new InstancedBufferGeometry();
    bg.setAttribute('position', plane.getAttribute('position'));
    bg.setAttribute('uv', plane.getAttribute('uv'));
    bg.setIndex(plane.getIndex());
    this.aBoat = new InstancedBufferAttribute(new Float32Array(this.list.length * 4), 4);
    bg.setAttribute('aBoat', this.aBoat);
    bg.instanceCount = this.list.length;
    this.boatMat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uOpacity: { value: 0 }, uNight: { value: 0 }, uScale: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec4 aBoat; // x, z, 向き(rad), 速度係数
        uniform float uScale;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          p.x *= 3.2 * uScale;   // 幅（航跡の広がり）
          p.z *= 9.0 * uScale;   // 長さ（後ろへ伸びる航跡）
          p.z += 3.6 * uScale;   // 船体が板の前端に来るようずらす
          float c = cos(aBoat.z), s = sin(aBoat.z);
          vec2 xz = mat2(c, s, -s, c) * p.xz;
          vec3 wp = vec3(aBoat.x + xz.x, 0.18, aBoat.y + xz.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity, uNight;
        varying vec2 vUv;
        void main() {
          // vUv.y: 1=船首側, 0=航跡の末端
          float along = vUv.y;
          float x = vUv.x * 2.0 - 1.0;
          // 船体の灯り
          vec2 hp = vec2(x * 1.6, (along - 0.86) * 5.0);
          float hull = exp(-dot(hp, hp) * 3.0);
          // V 字の航跡
          float spread = (0.9 - along) * 1.1;
          float q = (abs(x) - spread) * 9.0;
          float v = exp(-q * q) * smoothstep(0.0, 0.5, along) * step(along, 0.9);
          float center = exp(-x * x * 40.0) * smoothstep(0.1, 0.85, along) * 0.5;
          vec3 wake = vec3(0.85, 0.92, 0.95) * (v * 0.5 + center * 0.6);
          vec3 light = mix(vec3(1.0, 0.98, 0.92), vec3(1.0, 0.82, 0.5), uNight) * hull * (1.4 + uNight * 1.6);
          gl_FragColor = vec4((wake * (0.6 + uNight * 0.2) + light) * uOpacity, 1.0);
        }
      `,
    });
    this.boats = new Mesh(bg, this.boatMat);
    this.boats.frustumCulled = false;
    this.boats.renderOrder = 2;
  }

  update(time: number, s: { opacity: number; night: number; scale: number }): void {
    this.lineMat.uniforms.uTime.value = time;
    this.lineMat.uniforms.uOpacity.value = s.opacity;
    this.boatMat.uniforms.uOpacity.value = s.opacity;
    this.boatMat.uniforms.uNight.value = s.night;
    this.boatMat.uniforms.uScale.value = s.scale;
    const vis = s.opacity > 0.003;
    this.lines.visible = vis;
    this.boats.visible = vis;
    if (!vis) return;
    const arr = this.aBoat.array as Float32Array;
    for (let i = 0; i < this.list.length; i++) {
      const b = this.list[i];
      const poly = this.polys[b.route];
      // 往復：0→1→0（端で少し停泊）
      const ph = (time / (b.duration * 2.3) + b.offset) % 1;
      let u = ph < 0.5 ? ph * 2 : 2 - ph * 2;
      u = Math.min(Math.max((u - 0.04) / 0.92, 0), 1);
      const dir = ph < 0.5 ? 1 : -1;
      const d = u * poly.length;
      let k = 1;
      while (k < poly.cum.length - 1 && poly.cum[k] < d) k++;
      const a = poly.pts[k - 1], c = poly.pts[k];
      const seg = poly.cum[k] - poly.cum[k - 1] || 1;
      const f = (d - poly.cum[k - 1]) / seg;
      const x = a[0] + (c[0] - a[0]) * f;
      const z = a[1] + (c[1] - a[1]) * f;
      const dx = (c[0] - a[0]) * dir, dz = (c[1] - a[1]) * dir;
      // 板の +z が船尾側。進行方向 (dx,dz) に船首を向ける
      const ang = Math.atan2(dx, -dz);
      arr[i * 4] = x;
      arr[i * 4 + 1] = z;
      arr[i * 4 + 2] = ang;
      arr[i * 4 + 3] = 1;
    }
    this.aBoat.needsUpdate = true;
  }
}
