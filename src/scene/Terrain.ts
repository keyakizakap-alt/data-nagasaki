import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NearestFilter,
  RedFormat,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  Vector2,
  Vector3,
} from 'three';
import type { HeightField } from '../geo/heightfield';
import { metersToUnits } from '../geo/projection';
import type { Lighting } from './timeOfDay';
import { fogChunk } from './shaders';

const SEA_FLOOR_M = -30;

/** 標高ラスタから陸地（と海岸の斜面）だけのメッシュを作る。海しかないセルは作らない */
function buildGeometry(hf: HeightField, stride: number): BufferGeometry {
  const W = hf.w, H = hf.h;
  const gw = Math.floor((W - 1) / stride) + 1;
  const gh = Math.floor((H - 1) / stride) + 1;
  const vh = new Float32Array(gw * gh);
  const vf = new Float32Array(gw * gh);
  const r = Math.max(1, Math.floor(stride / 2));
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const px = i * stride, py = j * stride;
      let sum = 0, cnt = 0, tot = 0;
      for (let dy = -r; dy <= r; dy++) {
        const y = py + dy;
        if (y < 0 || y >= H) continue;
        for (let dx = -r; dx <= r; dx++) {
          const x = px + dx;
          if (x < 0 || x >= W) continue;
          tot++;
          const k = y * W + x;
          if (hf.land[k]) {
            sum += hf.meters[k];
            cnt++;
          }
        }
      }
      const frac = tot ? cnt / tot : 0;
      const mean = cnt ? sum / cnt : 0;
      const s = Math.min(1, frac / 0.5);
      const t = s * s * (3 - 2 * s);
      vh[j * gw + i] = cnt ? SEA_FLOOR_M + (Math.max(mean, 0.5) - SEA_FLOOR_M) * t : SEA_FLOOR_M;
      vf[j * gw + i] = frac;
    }
  }
  const map = new Int32Array(gw * gh).fill(-1);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const vid = (i: number, j: number) => {
    const k = j * gw + i;
    if (map[k] < 0) {
      map[k] = pos.length / 3;
      const px = i * stride, py = j * stride;
      pos.push(px - W / 2, metersToUnits(vh[k]), py - H / 2);
      uv.push(px / W, py / H);
    }
    return map[k];
  };
  for (let j = 0; j < gh - 1; j++) {
    for (let i = 0; i < gw - 1; i++) {
      const a = j * gw + i;
      if (vf[a] + vf[a + 1] + vf[a + gw] + vf[a + gw + 1] <= 0) continue;
      const v00 = vid(i, j), v10 = vid(i + 1, j), v01 = vid(i, j + 1), v11 = vid(i + 1, j + 1);
      idx.push(v00, v01, v10, v10, v01, v11);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(pos.length / 3 > 65535 ? new BufferAttribute(new Uint32Array(idx), 1) : new BufferAttribute(new Uint16Array(idx), 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export class Terrain {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  readonly muniTex: DataTexture;

  constructor(hf: HeightField, photo: HTMLImageElement, stride: number, anisotropy: number) {
    const geo = buildGeometry(hf, stride);
    const photoTex = new Texture(photo);
    photoTex.colorSpace = SRGBColorSpace;
    photoTex.flipY = false;
    photoTex.anisotropy = anisotropy;
    photoTex.minFilter = LinearMipmapLinearFilter;
    photoTex.magFilter = LinearFilter;
    photoTex.needsUpdate = true;

    this.muniTex = new DataTexture(hf.muni, hf.w, hf.h, RedFormat);
    this.muniTex.minFilter = NearestFilter;
    this.muniTex.magFilter = NearestFilter;
    this.muniTex.flipY = false;
    this.muniTex.needsUpdate = true;

    this.material = new ShaderMaterial({
      uniforms: {
        uPhoto: { value: photoTex },
        uMuni: { value: this.muniTex },
        uTexel: { value: new Vector2(1 / hf.w, 1 / hf.h) },
        uSunDir: { value: new Vector3(0, 1, 0) },
        uSunColor: { value: new Color() },
        uSunIntensity: { value: 1 },
        uAmbSky: { value: new Color() },
        uAmbGround: { value: new Color() },
        uAmbIntensity: { value: 1 },
        uFogColor: { value: new Color() },
        uFogDensity: { value: 0.0002 },
        uWaterShallow: { value: new Color() },
        uSeabed: { value: new Color() },
        uNight: { value: 0 },
        uFocus: { value: 0 },
        uBoundary: { value: 0 },
        uHover: { value: -1 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vNormal; varying vec3 vWorld;
        void main() {
          vUv = uv;
          vNormal = normalize(normal);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uPhoto; uniform sampler2D uMuni; uniform vec2 uTexel;
        uniform vec3 uSunDir, uSunColor; uniform float uSunIntensity;
        uniform vec3 uAmbSky, uAmbGround; uniform float uAmbIntensity;
        uniform vec3 uFogColor; uniform float uFogDensity; uniform vec3 uWaterShallow, uSeabed;
        uniform float uNight, uFocus, uBoundary, uHover, uTime;
        varying vec2 vUv; varying vec3 vNormal; varying vec3 vWorld;
        ${fogChunk}
        float muniAt(vec2 uv) { return floor(texture2D(uMuni, uv).r * 255.0 + 0.5); }
        void main() {
          vec3 n = normalize(vNormal);
          vec3 albedo = texture2D(uPhoto, vUv).rgb;
          // Landsat 由来の青みと霞を補正（コントラスト・暖色・彩度）
          albedo = pow(max(albedo, vec3(0.0)), vec3(1.1)) * vec3(1.1, 1.03, 0.9);
          float lum = dot(albedo, vec3(0.299, 0.587, 0.114));
          albedo = max(mix(vec3(lum), albedo, 1.3), 0.0);

          float m = muniAt(vUv);
          float inPref = step(0.5, m);
          float dim = uFocus * (1.0 - inPref);
          albedo = mix(albedo, vec3(lum) * 0.5, dim * 0.8);

          float ndl = max(dot(n, normalize(uSunDir)), 0.0);
          // 斜面の陰影を少し強調（朝夕の斜光で起伏が立つ）
          float relief = mix(1.0, smoothstep(-0.2, 1.0, ndl), 0.35);
          vec3 amb = mix(uAmbGround, uAmbSky, n.y * 0.5 + 0.5) * uAmbIntensity;
          vec3 col = albedo * (amb + uSunColor * uSunIntensity * ndl * relief);

          // 夜：地表は月明かりの青に沈める
          float nl = dot(albedo, vec3(0.33));
          col = mix(col, vec3(0.025, 0.035, 0.06) * (0.6 + nl * 2.0) + uSunColor * uSunIntensity * ndl * nl * 0.5, uNight * 0.85);
          col *= 1.0 - dim * 0.35;

          // 市町の境界線
          float e = 0.0;
          e += step(0.5, abs(muniAt(vUv + vec2(uTexel.x, 0.0)) - m));
          e += step(0.5, abs(muniAt(vUv + vec2(0.0, uTexel.y)) - m));
          e = clamp(e, 0.0, 1.0) * step(0.5, m + muniAt(vUv + vec2(uTexel.x, 0.0)));
          vec3 lineCol = mix(vec3(1.0, 0.92, 0.78), vec3(1.0, 0.78, 0.42), uNight);
          col = mix(col, lineCol * (0.6 + uNight * 0.6), e * uBoundary * 0.55);

          // ホバー中の市町を照らす
          float hov = 1.0 - step(0.5, abs(m - uHover));
          float pulse = 0.75 + 0.25 * sin(uTime * 3.0);
          col += vec3(0.95, 0.68, 0.28) * hov * (0.07 + 0.05 * uNight) * pulse;
          col = mix(col, vec3(1.0, 0.75, 0.35), e * hov * 0.9);

          // 水面下は海の色に沈める
          // 水面下は海底と同じ色に沈める（写真の海域は陸の色で埋めてあるため）
          float depth = smoothstep(0.0, 0.25, -vWorld.y);
          col = mix(col, uSeabed, depth);

          col = applyFog(col, vWorld, uFogColor, uFogDensity);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.mesh = new Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
  }

  update(l: Lighting, time: number, s: { focus: number; boundary: number; hover: number }): void {
    const u = this.material.uniforms;
    u.uSunDir.value.copy(l.sunDir);
    u.uSunColor.value.copy(l.sunColor);
    u.uSunIntensity.value = l.sunIntensity;
    u.uAmbSky.value.copy(l.ambSky);
    u.uAmbGround.value.copy(l.ambGround);
    u.uAmbIntensity.value = l.ambIntensity;
    u.uFogColor.value.copy(l.fogColor);
    u.uFogDensity.value = l.fogDensity;
    u.uWaterShallow.value.copy(l.waterShallow);
    u.uSeabed.value.copy(l.waterDeep).multiplyScalar(0.6);
    u.uNight.value = l.night;
    u.uFocus.value = s.focus;
    u.uBoundary.value = s.boundary;
    u.uHover.value = s.hover;
    u.uTime.value = time;
  }
}
