import {
  Color,
  DataTexture,
  DoubleSide,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RedFormat,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import type { RawImage } from '../data/loaders';
import type { Lighting } from './timeOfDay';
import { fogChunk, noiseChunk } from './shaders';

/**
 * 海面。海岸からの距離（coast.png）で浅瀬〜外洋の色を変え、
 * 「潮目の等距線」として海岸線に平行な帯が岸へ寄せていく。
 */
export class Ocean {
  readonly mesh: Mesh;
  readonly seabed: Mesh;
  readonly material: ShaderMaterial;
  private seabedMat: MeshBasicMaterial;

  constructor(coast: RawImage, gridW: number, gridH: number) {
    const n = coast.width * coast.height;
    const d = new Uint8Array(n);
    for (let i = 0; i < n; i++) d[i] = coast.data[i * 4];
    const tex = new DataTexture(d, coast.width, coast.height, RedFormat);
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.flipY = false;
    tex.needsUpdate = true;

    const SIZE = 16000;
    const geo = new PlaneGeometry(SIZE, SIZE, 1, 1);
    geo.rotateX(-Math.PI / 2);

    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uCoast: { value: tex },
        uGrid: { value: new Vector2(gridW, gridH) },
        uTime: { value: 0 },
        uSunDir: { value: new Vector3(0, 1, 0) },
        uSunColor: { value: new Color() },
        uSunIntensity: { value: 1 },
        uDeep: { value: new Color() },
        uShallow: { value: new Color() },
        uSkyZenith: { value: new Color() },
        uSkyHorizon: { value: new Color() },
        uFogColor: { value: new Color() },
        uFogDensity: { value: 0.0002 },
        uNight: { value: 0 },
        uRipple: { value: 0 },
        uContour: { value: new Color('#f2d29a') },
        uClarity: { value: 0.35 },
        uSeeThrough: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uCoast; uniform vec2 uGrid; uniform float uTime;
        uniform vec3 uSunDir, uSunColor; uniform float uSunIntensity;
        uniform vec3 uDeep, uShallow, uSkyZenith, uSkyHorizon, uFogColor;
        uniform float uFogDensity, uNight, uRipple, uClarity, uSeeThrough;
        uniform vec3 uContour;
        varying vec3 vWorld;
        ${fogChunk}
        ${noiseChunk}
        // coast.png の値 → 海岸からの距離（フル解像度 px）。128 が海岸線
        float seaDist(float v) {
          float s = clamp((v - 128.0) / 127.0, 0.0, 1.0);
          return s * s * 90.0;
        }
        void main() {
          vec2 uv = (vWorld.xz + uGrid * 0.5) / uGrid;
          float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
          float v = mix(255.0, texture2D(uCoast, clamp(uv, 0.0, 1.0)).r * 255.0, inside);
          float dist = seaDist(v);
          float landSide = clamp((128.0 - v) / 127.0, 0.0, 1.0);

          // 波：2 層のノイズで法線を揺らす
          vec2 p = vWorld.xz;
          float t = uTime;
          float e = 0.6;
          float n0 = snoise(p * 0.045 + vec2(t * 0.05, t * 0.03)) + 0.5 * snoise(p * 0.11 - vec2(t * 0.08, -t * 0.05));
          float nx = snoise((p + vec2(e, 0.0)) * 0.045 + vec2(t * 0.05, t * 0.03)) + 0.5 * snoise((p + vec2(e, 0.0)) * 0.11 - vec2(t * 0.08, -t * 0.05));
          float nz = snoise((p + vec2(0.0, e)) * 0.045 + vec2(t * 0.05, t * 0.03)) + 0.5 * snoise((p + vec2(0.0, e)) * 0.11 - vec2(t * 0.08, -t * 0.05));
          vec3 n = normalize(vec3(-(nx - n0) * 0.55, 1.0, -(nz - n0) * 0.55));

          vec3 V = normalize(cameraPosition - vWorld);
          float fres = pow(clamp(1.0 - dot(n, V), 0.0, 1.0), 4.0);
          float depthMix = smoothstep(0.0, 7.0, dist + n0 * 1.2);
          vec3 water = mix(mix(uDeep, uShallow, 0.62), uDeep, depthMix);
          // 浅瀬は砂地が透ける
          water = mix(water, uShallow * 1.2 + vec3(0.02, 0.03, 0.015), (1.0 - smoothstep(0.0, 3.0, dist)) * 0.4);
          vec3 sky = mix(uSkyHorizon, uSkyZenith, clamp(reflect(-V, n).y * 2.0, 0.0, 1.0));
          vec3 col = mix(water, sky, clamp(fres * 0.85 + 0.04, 0.0, 1.0));

          // 太陽・月のきらめき
          vec3 H = normalize(normalize(uSunDir) + V);
          float spec = pow(clamp(dot(n, H), 0.0, 1.0), 220.0) * step(0.0, uSunDir.y + 0.03);
          col += uSunColor * spec * uSunIntensity * (1.4 + uNight * 2.0);

          // 潮目の等距線：海岸線から沖へ向かう等間隔の帯が、ゆっくり岸へ寄せる
          float band = dist / 6.0 + t * 0.12;
          float f = fract(band);
          float w = fwidth(band) * 1.2;
          float line = 1.0 - smoothstep(0.0, w * 1.5, min(f, 1.0 - f));
          float fadeOut = 1.0 - smoothstep(30.0, 80.0, dist);
          // 線が画面上で細かくなりすぎる遠景では消す（モアレ防止）
          float lod = 1.0 - smoothstep(0.12, 0.35, fwidth(band));
          float nearShore = mix(0.55, 1.0, 1.0 - smoothstep(0.0, 24.0, dist));
          col = mix(col, uContour * (0.75 + uNight * 0.5), line * fadeOut * lod * nearShore * uRipple * 0.32);

          // 波打ち際の白波
          float foam = (1.0 - smoothstep(0.0, 1.6, dist)) * (0.55 + 0.45 * sin(t * 1.4 + dist * 3.0 + n0 * 2.0));
          col = mix(col, vec3(0.92, 0.95, 0.95) * (1.0 - uNight * 0.75), foam * 0.35 * (1.0 - landSide));

          col = applyFog(col, vWorld, uFogColor, uFogDensity);
          // 浅瀬は透けて地形の水中部分が見える
          float alpha = mix(1.0 - uClarity, 1.0, smoothstep(0.0, 14.0, dist));
          alpha = max(alpha, fres);
          alpha = mix(alpha, min(alpha, 0.42 + fres * 0.5), uSeeThrough);
          alpha *= 1.0 - landSide;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.mesh = new Mesh(geo, this.material);
    this.mesh.renderOrder = 1;
    this.mesh.frustumCulled = false;

    // 海底（遠景で空が透けないように）
    this.seabedMat = new MeshBasicMaterial({ color: '#04111a', side: DoubleSide });
    const bed = new PlaneGeometry(SIZE, SIZE, 1, 1);
    bed.rotateX(-Math.PI / 2);
    this.seabed = new Mesh(bed, this.seabedMat);
    this.seabed.position.y = -9;
    this.seabed.frustumCulled = false;
  }

  update(l: Lighting, time: number, ripple: number, seeThrough: number): void {
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uSunDir.value.copy(l.sunDir);
    u.uSunColor.value.copy(l.sunColor);
    u.uSunIntensity.value = l.sunIntensity;
    u.uDeep.value.copy(l.waterDeep);
    u.uShallow.value.copy(l.waterShallow);
    u.uSkyZenith.value.copy(l.skyZenith);
    u.uSkyHorizon.value.copy(l.skyHorizon);
    u.uFogColor.value.copy(l.fogColor);
    u.uFogDensity.value = l.fogDensity;
    u.uNight.value = l.night;
    u.uRipple.value = ripple;
    u.uSeeThrough.value = seeThrough;
    this.seabedMat.color.copy(l.waterDeep).multiplyScalar(0.6);
  }
}
