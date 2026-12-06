import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  Points,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import type { Lighting } from './timeOfDay';

/** 空のドーム（時刻に応じたグラデーションと太陽の光暈）と星 */
export class Sky {
  readonly group = new Group();
  private mat: ShaderMaterial;
  private starMat: ShaderMaterial;

  constructor() {
    this.mat = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new Color() },
        uHorizon: { value: new Color() },
        uGlow: { value: new Color() },
        uSunColor: { value: new Color() },
        uSunDir: { value: new Vector3(0, 1, 0) },
        uNight: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith, uHorizon, uGlow, uSunColor, uSunDir; uniform float uNight;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uZenith, sqrt(h));
          col = mix(col, uHorizon * 0.55, smoothstep(0.0, -0.25, d.y));
          float s = clamp(dot(d, normalize(uSunDir)), 0.0, 1.0);
          float sunUp = smoothstep(-0.12, 0.05, uSunDir.y);
          col += uGlow * pow(s, 5.0) * 0.55 * (1.0 - h * 0.7) * (1.0 - uNight * 0.6);
          col += uGlow * pow(s, 40.0) * 0.5 * sunUp;
          col += uSunColor * smoothstep(0.9993, 0.9997, s) * 6.0 * sunUp * (1.0 - uNight);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new Mesh(new SphereGeometry(9000, 48, 24), this.mat);
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    this.group.add(dome);

    // 星（上半球にランダム配置）
    const n = 2200;
    const pos = new Float32Array(n * 3);
    const mag = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = Math.random(), v = Math.random() * 0.95 + 0.02;
      const th = u * Math.PI * 2, y = v;
      const r = Math.sqrt(1 - y * y);
      pos.set([Math.cos(th) * r * 8500, y * 8500, Math.sin(th) * r * 8500], i * 3);
      mag[i] = Math.pow(Math.random(), 3);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aMag', new BufferAttribute(mag, 1));
    this.starMat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uAlpha: { value: 0 }, uTime: { value: 0 }, uScale: { value: window.devicePixelRatio || 1 } },
      vertexShader: /* glsl */ `
        attribute float aMag; varying float vA; uniform float uTime; uniform float uScale;
        void main() {
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
          float tw = 0.75 + 0.25 * sin(uTime * (1.0 + aMag * 3.0) + position.x);
          vA = (0.25 + aMag * 0.9) * tw;
          gl_PointSize = (1.0 + aMag * 2.2) * uScale;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uAlpha; varying float vA;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.0, length(c));
          gl_FragColor = vec4(vec3(0.85, 0.9, 1.0), a * vA * uAlpha);
        }
      `,
    });
    const stars = new Points(g, this.starMat);
    stars.frustumCulled = false;
    stars.renderOrder = -9;
    this.group.add(stars);
  }

  update(l: Lighting, camPos: Vector3, time: number): void {
    this.group.position.copy(camPos);
    const u = this.mat.uniforms;
    u.uZenith.value.copy(l.skyZenith);
    u.uHorizon.value.copy(l.skyHorizon);
    u.uGlow.value.copy(l.skyGlow);
    u.uSunColor.value.copy(l.sunColor);
    u.uSunDir.value.copy(l.sunDir);
    u.uNight.value = l.night;
    this.starMat.uniforms.uAlpha.value = l.stars;
    this.starMat.uniforms.uTime.value = time;
  }
}
