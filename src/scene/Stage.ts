import {
  ACESFilmicToneMapping,
  HalfFloatType,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/** 仕上げ：周辺減光とごく弱い粒子感（フィルムのような質感） */
const FinishShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 0.35 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uVignette;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = vUv - 0.5;
      float v = 1.0 - uVignette * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      float g = (hash(vUv * vec2(1920.0, 1080.0) + fract(uTime) * 100.0) - 0.5) * 0.018;
      gl_FragColor = vec4(c.rgb * v + g, c.a);
    }
  `,
};

export interface Quality {
  mobile: boolean;
  dpr: number;
  terrainStride: number;
}

export function detectQuality(): Quality {
  const mobile = matchMedia('(max-width: 767px), (pointer: coarse)').matches;
  const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.75);
  return { mobile, dpr, terrainStride: mobile ? 3 : 2 };
}

export class Stage {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  private finish: ShaderPass;

  constructor(canvas: HTMLCanvasElement, readonly quality: Quality) {
    this.renderer = new WebGLRenderer({ canvas, antialias: !quality.mobile, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(quality.dpr);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.camera = new PerspectiveCamera(38, 1, 2, 16000);

    const size = this.size();
    const rt = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: quality.mobile ? 0 : 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(quality.dpr);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new Vector2(size.x / 2, size.y / 2), 0.6, 0.55, 0.82);
    this.composer.addPass(this.bloom);
    this.finish = new ShaderPass(FinishShader);
    this.composer.addPass(this.finish);
    this.composer.addPass(new OutputPass());
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private size(): Vector2 {
    return new Vector2(window.innerWidth, window.innerHeight);
  }

  resize(): void {
    const s = this.size();
    this.camera.aspect = s.x / s.y;
    // 縦長画面では視野を広げて地形が切れすぎないようにする
    this.camera.fov = s.x / s.y < 0.8 ? 52 : 38;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(s.x, s.y, false);
    this.composer.setSize(s.x, s.y);
    this.bloom.resolution.set(s.x / 2, s.y / 2);
  }

  render(time: number, bloomStrength: number, exposure: number): void {
    this.bloom.strength = bloomStrength;
    this.renderer.toneMappingExposure = exposure;
    this.finish.uniforms.uTime.value = time;
    this.composer.render();
  }
}
