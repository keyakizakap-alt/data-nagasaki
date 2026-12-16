import {
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderer,
} from 'three';
import type { InkGrids } from './grid';

const vertexShader = /* glsl */ `
  void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/*
 * 和紙ににじむ墨。データの値は墨の濃さだけに使い、紙の繊維・粒・にじみの形・淡い跡は表現。
 * 地図の座標は「元画像の画素」（Web メルカトル z10、1 画素 ≒ 127m）。
 */
const fragmentShader = /* glsl */ `
  precision highp float;
  uniform sampler2D uSharp;
  uniform sampler2D uSoft;
  uniform sampler2D uTerr;
  uniform vec2 uRes;      // 描画バッファの画素数
  uniform vec2 uCenter;   // 画面中央に来る地図の画素
  uniform float uScale;   // 描画 1 画素あたりの地図の画素
  uniform vec2 uGrid;     // 地図の大きさ（画素）
  uniform vec2 uSharpSize; // 細かい墨の格子の大きさ
  uniform vec2 uSoftSize;  // 粗い墨の格子の大きさ
  uniform float uYear;    // 0=いま, 1=いま生まれた子が大人になるころ, 2=その子どもが大人になるころ
  uniform float uReveal;  // 開幕のにじみ出し 0..1
  uniform float uGhost;   // 淡い跡の強さ
  uniform float uPx;      // CSS 1px あたりの描画画素（線の太さをそろえる）
  uniform vec3 uPaper;
  uniform vec3 uInk;
  uniform float uDark;
  uniform vec2 uPin;      // 指している地図の画素（なければ負）

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return v;
  }
  // 段差の出ない3次Bスプライン補間（4回の線形補間で求める）。格子の階段を消す
  vec4 cubicW(float v) {
    vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
    vec4 s = n * n * n;
    float x = s.x, y = s.y - 4.0 * s.x, z = s.z - 4.0 * s.y + 6.0 * s.x;
    return vec4(x, y, z, 6.0 - x - y - z) * (1.0 / 6.0);
  }
  vec4 smoothTex(sampler2D tex, vec2 uv, vec2 size) {
    uv = uv * size - 0.5;
    vec2 f = fract(uv);
    uv -= f;
    vec4 xc = cubicW(f.x), yc = cubicW(f.y);
    vec4 c = uv.xxyy + vec2(-0.5, 1.5).xyxy;
    vec4 s = vec4(xc.xz + xc.yw, yc.xz + yc.yw);
    vec4 o = (c + vec4(xc.yw, yc.yw) / s) / size.xxyy;
    vec4 s0 = texture2D(tex, o.xz), s1 = texture2D(tex, o.yz), s2 = texture2D(tex, o.xw), s3 = texture2D(tex, o.yw);
    float sx = s.x / (s.x + s.y), sy = s.z / (s.z + s.w);
    return mix(mix(s3, s2, sx), mix(s1, s0, sx), sy);
  }
  float strand(vec2 q, float ang) {
    float c = cos(ang), s = sin(ang);
    vec2 r = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
    return smoothstep(0.8, 0.98, noise(vec2(r.x * 0.03, r.y * 0.8)));
  }
  float pick(vec3 c, float t) {
    return t < 1.0 ? mix(c.r, c.g, t) : mix(c.g, c.b, t - 1.0);
  }

  void main() {
    vec2 frag = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
    vec2 css = frag / uPx;                         // 紙の模様は画面（紙）に固定
    vec2 p = uCenter + (frag - 0.5 * uRes) * uScale; // 地図の画素
    vec2 uv = p / uGrid;

    // ---- 紙 ----
    float tone = fbm(css * 0.006) - 0.5;
    // 和紙の繊維：向きの違う細長い筋を三方向に散らす（格子にならないように）
    float fiber = strand(css, 0.35) + strand(css + 57.0, 1.92) + strand(css + 131.0, -0.83);
    float tooth = noise(css * 0.8) - 0.5;
    vec3 paper = uPaper * (1.0 + tone * 0.045 + tooth * 0.016) + fiber * 0.014 * (uDark > 0.5 ? 0.7 : -1.0);

    // ---- 墨（にじみの縁は地図に付いた揺らぎで崩す）----
    vec2 warp = (vec2(fbm(p * 0.045), fbm(p * 0.045 + 31.7)) - 0.5) * 5.0;
    vec2 uvw = (p + warp) / uGrid;
    vec4 sh = smoothTex(uSharp, uvw, uSharpSize);
    vec4 so = smoothTex(uSoft, uvw, uSoftSize);
    float a = pick(sh.rgb, uYear);
    float b = pick(so.rgb, uYear);

    // 開幕：粗い墨の濃いところから順ににじみ出る（濃い順に現れる＝規則の説明）
    float th = mix(1.02, -0.08, uReveal);
    float seep = so.r * 1.1 + (fbm(css * 0.012) - 0.5) * 0.16;
    float vis = smoothstep(th, th + 0.14, seep);

    float body = a * 0.78 + b * 0.32;
    float pool = clamp(a - b * 0.9, 0.0, 1.0) * 0.35;     // 墨だまりの縁
    float v = clamp(body + pool, 0.0, 1.0);

    // 薄墨を五度重ねる：濃さは段ごとに増え、乾いた縁が少し濃く残る（段の形と縁は表現）
    vec2 rc = mat2(0.82, -0.57, 0.57, 0.82) * css;
    float feather = (fbm(rc * 0.06) - 0.5) * 0.08 + (noise(rc * 0.21) - 0.5) * 0.025 + fiber * 0.04;
    float keep = 1.0, edge = 0.0;
    for (int k = 0; k < 5; k++) {
      float fk = float(k);
      float tk = 0.06 + fk * 0.185;
      float w = 0.012 + fk * 0.006;
      float al = smoothstep(tk - w, tk + w, v + feather);
      keep *= 1.0 - al * (0.12 + fk * 0.11);
      edge += al * (1.0 - al) * (0.5 + fk * 0.1);
    }
    float layered = 1.0 - keep;
    float grain = fbm(css * 0.45 + 3.3);
    float ink = (mix(v * 0.9, layered, 0.72) + edge * 0.1) * (0.84 + 0.32 * grain) * vis;
    ink = clamp(ink, 0.0, 0.94);

    // 淡い跡：いまは墨があり、その後に消える場所（表現）
    float lost = clamp(sh.a - a * 6.0, 0.0, 1.0);
    float ghost = lost * 0.06 * uGhost;
    float e = so.a - 0.5;
    float rimLine = 1.0 - smoothstep(0.0, 1.6, abs(e) / max(fwidth(e), 1e-4));
    float rim = rimLine * (1.0 - smoothstep(0.02, 0.1, b)) * 0.16 * uGhost;

    // ---- 海岸と等高線 ----
    vec4 t = smoothTex(uTerr, uv, uGrid);
    float inUv = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    float land = t.g * inUv;
    float wl = fwidth(land);
    float coast = 1.0 - smoothstep(0.0, 1.0, abs(land - 0.5) / max(wl * 1.3, 1e-4));
    float home = t.b;
    float elev = t.r * 1500.0;
    float c = elev / 100.0;
    float fc = fwidth(c);
    float contour = 1.0 - smoothstep(0.0, 1.0, abs(fract(c + 0.5) - 0.5) / max(fc * 1.1, 1e-4));
    contour *= step(0.5, land) * smoothstep(40.0, 90.0, elev) * (1.0 - smoothstep(0.25, 0.6, fc));

    vec3 col = paper;
    col = mix(col, uInk, contour * mix(0.05, 0.11, home));
    col = mix(col, uInk, coast * mix(0.16, 0.42, home));
    col = mix(col, uInk * 0.9 + uPaper * 0.1, ghost + rim);
    col = mix(col, uInk, ink);

    // 指している場所：小さな十字（墨の上でも見えるよう、紙の色で縁取り）
    if (uPin.x >= 0.0) {
      vec2 d = (p - uPin) / uScale / uPx;
      float cross = (step(abs(d.x), 0.6) * step(abs(d.y), 7.0) + step(abs(d.y), 0.6) * step(abs(d.x), 7.0)) * (1.0 - step(length(d), 2.5));
      col = mix(col, uInk, clamp(cross, 0.0, 1.0) * 0.9);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

function tex(g: { data: Uint8Array; w: number; h: number }, mip = false): DataTexture {
  const t = new DataTexture(g.data, g.w, g.h, RGBAFormat, UnsignedByteType);
  t.magFilter = LinearFilter;
  // 縮小表示の多い地形はミップマップで海岸線のちらつきを抑える
  t.minFilter = mip ? LinearMipmapLinearFilter : LinearFilter;
  t.generateMipmaps = mip;
  t.needsUpdate = true;
  return t;
}

export interface View {
  x: number;
  y: number;
  span: number; // 画面に収める地図の高さ（画素）。横長の画面では幅も見る
}

export class InkMap {
  readonly renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: ShaderMaterial;
  private dpr = 1;
  private dirty = true;

  constructor(canvas: HTMLCanvasElement, grids: InkGrids, grid: [number, number]) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.mat = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uSharp: { value: tex(grids.sharp) },
        uSoft: { value: tex(grids.soft) },
        uTerr: { value: tex(grids.terrain, true) },
        uRes: { value: new Vector2(1, 1) },
        uCenter: { value: new Vector2(grid[0] / 2, grid[1] / 2) },
        uScale: { value: 2 },
        uGrid: { value: new Vector2(grid[0], grid[1]) },
        uSharpSize: { value: new Vector2(grids.sharp.w, grids.sharp.h) },
        uSoftSize: { value: new Vector2(grids.soft.w, grids.soft.h) },
        uYear: { value: 0 },
        uReveal: { value: 0 },
        uGhost: { value: 1 },
        uPx: { value: 1 },
        uPaper: { value: new Color('#f2eee4') },
        uInk: { value: new Color('#1b1916') },
        uDark: { value: 0 },
        uPin: { value: new Vector2(-1, -1) },
      },
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), this.mat);
    quad.frustumCulled = false;
    this.scene.add(quad);
    this.resize();
  }

  resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    const s = this.renderer.getDrawingBufferSize(new Vector2());
    this.mat.uniforms.uRes.value.copy(s);
    this.mat.uniforms.uPx.value = this.dpr;
    this.dirty = true;
  }

  /** 地図の画素 → 描画位置。CSS 画素で返す（ラベル用） */
  scaleFor(v: View, w: number, h: number): number {
    // 縦横どちらにも収まる倍率（CSS 1px あたりの地図の画素）
    return Math.max(v.span / h, (v.span * 0.72) / w);
  }

  setView(v: View, shiftX: number, shiftY: number): void {
    const w = window.innerWidth, h = window.innerHeight;
    const s = this.scaleFor(v, w, h);
    const u = this.mat.uniforms;
    // 文章の側を空けるため、地図の中心を画面の中心からずらす
    u.uCenter.value.set(v.x + shiftX * w * s, v.y + shiftY * h * s);
    u.uScale.value = s / this.dpr;
    this.dirty = true;
  }

  /** CSS 画素 → 地図の画素 */
  toMap(cx: number, cy: number): [number, number] {
    const u = this.mat.uniforms;
    const s = u.uScale.value * this.dpr;
    return [u.uCenter.value.x + (cx - window.innerWidth / 2) * s, u.uCenter.value.y + (cy - window.innerHeight / 2) * s];
  }

  set(name: 'uYear' | 'uReveal' | 'uGhost', v: number): void {
    if (this.mat.uniforms[name].value !== v) {
      this.mat.uniforms[name].value = v;
      this.dirty = true;
    }
  }

  setPin(p: [number, number] | null): void {
    if (p) this.mat.uniforms.uPin.value.set(p[0], p[1]);
    else this.mat.uniforms.uPin.value.set(-1, -1);
    this.dirty = true;
  }

  setTheme(paper: string, ink: string, dark: boolean): void {
    const u = this.mat.uniforms;
    u.uPaper.value.set(paper).convertLinearToSRGB();
    u.uInk.value.set(ink).convertLinearToSRGB();
    u.uDark.value = dark ? 1 : 0;
    this.dirty = true;
  }

  render(force = false): void {
    if (!this.dirty && !force) return;
    this.renderer.render(this.scene, this.camera);
    this.dirty = false;
  }
}
