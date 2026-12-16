import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  DoubleSide,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Texture,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
  WebGLRenderer,
  ZeroFactor,
} from 'three';
import { toStrips, type Stroke } from './geometry';

/*
 * 描き方：麺・縁・陸地を「墨の量」として浮動小数のバッファに足し合わせ、
 * 最後に和紙の上で墨（R）と朱（G）に変える。重なった麺は濃くなる。
 * 筆の擦れ・縁の崩れ・紙の繊維は表現で、データは線の太さにだけ使う。
 */

const NOISE = /* glsl */ `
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
`;

const strokeVert = /* glsl */ `
  attribute vec2 aCenter;
  attribute vec2 aNormal;
  attribute float aSide;
  attribute float aS;
  attribute float aLen;
  attribute float aHalf;
  attribute float aSeed;
  attribute float aDens;
  attribute float aWave;
  uniform float uPxPerUnit; // 描画 1 単位あたりの描画画素
  uniform float uMinPx;     // これより細い線は、太さを保ったまま淡くする
  uniform float uTime;
  varying float vS;
  varying float vV;
  varying float vLen;
  varying float vHalf;
  varying float vCover;
  varying float vSeed;
  varying float vDens;
  varying float vWave;
  void main() {
    vWave = aWave;
    float minHalf = uMinPx / uPxPerUnit;
    float drawHalf = max(aHalf, minHalf);
    vCover = aHalf / max(drawHalf, 1e-6);
    vec2 c = aCenter;
    if (aWave > 0.0) {
      float rise = smoothstep(0.0, 0.35, aS / aLen);
      c += aNormal * sin(aS * 0.16 - uTime * 0.9 + aSeed * 6.2831) * aWave * rise;
    }
    vec2 p = c + aNormal * aSide * drawHalf * 1.4;
    vS = aS;
    vV = aSide * 1.4;
    vLen = aLen;
    vHalf = drawHalf;
    vSeed = aSeed;
    vDens = aDens;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
  }
`;

const strokeFrag = /* glsl */ `
  precision highp float;
  uniform float uGrow;      // のびた長さ（単位は線と同じ）
  uniform float uOpacity;
  uniform vec2 uChan;       // (墨, 朱)
  uniform float uPxPerUnit;
  uniform float uTaper;     // 1: 起筆と収筆を細める / 0: 閉じた輪
  varying float vS;
  varying float vV;
  varying float vLen;
  varying float vHalf;
  varying float vCover;
  varying float vSeed;
  varying float vDens;
  varying float vWave;
  ${NOISE}
  void main() {
    float g = uGrow - vS;
    if (g <= 0.0 || uOpacity <= 0.0) discard;
    float h = max(vHalf, 1e-4);
    // 起筆（押さえ）・収筆（抜き）・のびている先
    float prof = 1.0;
    prof *= mix(1.0, sqrt(clamp(vS / (h * 2.2), 0.0, 1.0)), uTaper);
    prof *= mix(1.0, pow(clamp((vLen - vS) / (h * 4.0), 0.0, 1.0), 0.6), uTaper);
    prof *= sqrt(clamp(g / (h * 3.0), 0.0, 1.0));
    // 筆圧のゆれ（太さの数パーセント以内）
    prof *= 1.0 + (noise(vec2(vS / (h * 6.0) + vSeed * 13.0, 0.5)) - 0.5) * 0.08;
    float d = abs(vV);
    float en = (fbm(vec2(vS / (h * 1.3) + vSeed * 7.0, vV * 1.2)) - 0.5) * 0.24;
    float aa = max(fwidth(vV), 0.004);
    float body = 1.0 - smoothstep(prof - aa, prof + aa, d + en * min(prof, 1.0));
    if (body <= 0.0) discard;
    // 擦れ：毛先の筋が線の向きに走る。太く見えるときだけ
    float px = h * uPxPerUnit;
    float hair = noise(vec2(vS / (h * 9.0) + vSeed * 3.0, vV * 5.5 + vSeed * 17.0));
    float dry = (0.1 + 0.5 * smoothstep(0.55, 1.0, vS / vLen) * uTaper) * smoothstep(2.5, 8.0, px);
    float ink = body * mix(1.0, smoothstep(0.28, 0.62, hair), dry);
    // 墨の縁は乾いて少し濃い
    ink *= 0.84 + 0.22 * smoothstep(0.45 * prof, prof, d);
    float dens = ink * vDens * vCover * uOpacity;
    // 湯気：立ちのぼるほど消える
    if (vWave > 0.0) {
      float u = vS / vLen;
      dens *= smoothstep(0.0, 0.18, u) * (1.0 - smoothstep(0.35, 1.0, u)) * (0.6 + 0.8 * fbm(vec2(vS * 0.08, vV * 0.7 + vSeed * 9.0)));
    }
    gl_FragColor = vec4(dens * uChan.x, dens * uChan.y, 0.0, dens);
  }
`;

const washVert = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vW;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xy;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

/** 日本列島の淡い墨（陸地マスク）と海岸の細い線 */
const landFrag = /* glsl */ `
  precision highp float;
  uniform sampler2D uLand;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec2 vW;
  ${NOISE}
  void main() {
    if (uOpacity <= 0.0) discard;
    vec4 t = texture2D(uLand, vUv);
    float n = fbm(vW * 0.035);
    float wash = smoothstep(0.2, 0.9, t.g + (n - 0.5) * 0.3) * 0.026 + t.r * 0.012;
    float e = t.b - 0.5;
    float coast = (1.0 - smoothstep(0.0, 1.2, abs(e) / max(fwidth(e), 1e-4))) * 0.2;
    float dens = (wash + coast) * uOpacity;
    gl_FragColor = vec4(dens, 0.0, 0.0, dens);
  }
`;

/** 丼の中のスープ（淡い墨）と内側の縁（演出） */
const soupFrag = /* glsl */ `
  precision highp float;
  uniform vec2 uO;
  uniform float uR;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec2 vW;
  ${NOISE}
  void main() {
    if (uOpacity <= 0.0) discard;
    float r = length(vW - uO) / uR;
    float n = fbm(vW * 0.22);
    float soup = (1.0 - smoothstep(0.8, 0.88, r + (n - 0.5) * 0.05)) * (0.05 + 0.07 * n);
    float ring = exp(-pow((r - 0.885) / 0.014, 2.0)) * 0.28 * (0.7 + 0.6 * noise(vW * 0.6));
    float dens = (soup + ring) * uOpacity;
    gl_FragColor = vec4(dens, 0.0, 0.0, dens);
  }
`;

const eraseFrag = /* glsl */ `
  precision highp float;
  uniform float uOpacity;
  void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, uOpacity); }
`;

const compVert = /* glsl */ `
  void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/** 和紙の上に、墨と朱を置く */
const compFrag = /* glsl */ `
  precision highp float;
  uniform sampler2D uInkTex;
  uniform vec2 uRes;
  uniform float uPx;
  uniform vec3 uPaper;
  uniform vec3 uInk;
  uniform vec3 uShu;
  uniform float uDark;
  ${NOISE}
  float strand(vec2 q, float ang) {
    float c = cos(ang), s = sin(ang);
    vec2 r = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
    return smoothstep(0.8, 0.98, noise(vec2(r.x * 0.03, r.y * 0.8)));
  }
  void main() {
    vec2 uv = gl_FragCoord.xy / uRes;
    vec2 css = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uPx;
    float tone = fbm(css * 0.006) - 0.5;
    float fiber = strand(css, 0.35) + strand(css + 57.0, 1.92) + strand(css + 131.0, -0.83);
    float tooth = noise(css * 0.8) - 0.5;
    vec3 paper = uPaper * (1.0 + tone * 0.045 + tooth * 0.016) + fiber * 0.014 * (uDark > 0.5 ? 0.7 : -1.0);

    vec4 t = texture2D(uInkTex, uv);
    float grain = fbm(css * 0.45 + 3.3);
    float a = 1.0 - exp(-max(t.r, 0.0) * 2.1);
    a = clamp(a * (0.88 + 0.24 * grain) - fiber * 0.03 * a, 0.0, 0.95);
    float sh = 1.0 - exp(-max(t.g, 0.0) * 2.4);
    sh = clamp(sh * (0.9 + 0.2 * grain), 0.0, 0.95);
    vec3 col = mix(paper, uInk, a);
    col = mix(col, uShu, sh);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export interface Cam {
  x: number;
  y: number;
  span: number;
}

type Layer = 'tangle' | 'rim' | 'kama' | 'shu' | 'steam' | 'out' | 'back' | 'ageOut' | 'ageBack';

function stripGeometry(strokes: Stroke[]): BufferGeometry {
  const d = toStrips(strokes);
  const g = new BufferGeometry();
  g.setAttribute('aCenter', new BufferAttribute(d.center, 2));
  g.setAttribute('aNormal', new BufferAttribute(d.normal, 2));
  g.setAttribute('aSide', new BufferAttribute(d.side, 1));
  g.setAttribute('aS', new BufferAttribute(d.s, 1));
  g.setAttribute('aLen', new BufferAttribute(d.len, 1));
  g.setAttribute('aHalf', new BufferAttribute(d.half, 1));
  g.setAttribute('aSeed', new BufferAttribute(d.seed, 1));
  g.setAttribute('aDens', new BufferAttribute(d.dens, 1));
  g.setAttribute('aWave', new BufferAttribute(d.wave, 1));
  // position は使わないが、three の描画に必要
  g.setAttribute('position', new BufferAttribute(new Float32Array(d.side.length * 3), 3));
  g.setIndex(new BufferAttribute(d.index, 1));
  return g;
}

function additive(mat: ShaderMaterial): ShaderMaterial {
  mat.blending = CustomBlending;
  mat.blendEquation = AddEquation;
  mat.blendSrc = OneFactor;
  mat.blendDst = OneFactor;
  mat.depthTest = false;
  mat.depthWrite = false;
  mat.side = DoubleSide;
  mat.transparent = true;
  return mat;
}

export class NoodleStage {
  readonly renderer: WebGLRenderer;
  private world = new Scene();
  private screen = new Scene();
  private comp = new Scene();
  private worldCam = new OrthographicCamera(-1, 1, -1, 1, -1, 1);
  private screenCam = new OrthographicCamera(0, 1, 0, 1, -1, 1);
  private compCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private target: WebGLRenderTarget;
  private compMat: ShaderMaterial;
  private landMat: ShaderMaterial;
  private soupMat: ShaderMaterial;
  private eraseMat: ShaderMaterial;
  private mats = new Map<Layer, ShaderMaterial>();
  private meshes = new Map<Layer, Mesh>();
  private dpr = 1;
  private scale = 1; // CSS 1px あたりの世界の単位
  private center = new Vector2();
  dirty = true;

  constructor(canvas: HTMLCanvasElement, land: Texture, mapSize: [number, number], o: [number, number], bowlR: number) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    const ext = this.renderer.extensions;
    const half = ext.has('EXT_color_buffer_half_float') || ext.has('EXT_color_buffer_float');
    this.target = new WebGLRenderTarget(4, 4, {
      type: half ? HalfFloatType : UnsignedByteType,
      depthBuffer: false,
      magFilter: LinearFilter,
      minFilter: LinearFilter,
    });

    land.minFilter = LinearMipmapLinearFilter;
    land.magFilter = LinearFilter;
    land.generateMipmaps = true;
    land.needsUpdate = true;
    this.landMat = additive(new ShaderMaterial({ vertexShader: washVert, fragmentShader: landFrag, uniforms: { uLand: { value: land }, uOpacity: { value: 0 } } }));
    const landMesh = new Mesh(new PlaneGeometry(mapSize[0], mapSize[1]), this.landMat);
    // PlaneGeometry の uv は下が 0。世界の y は下向きなので、uv を上下反転させずに済むよう面を反転して置く
    landMesh.position.set(mapSize[0] / 2, mapSize[1] / 2, 0);
    landMesh.scale.set(1, -1, 1);
    landMesh.renderOrder = 0;
    landMesh.frustumCulled = false;
    this.world.add(landMesh);

    this.soupMat = additive(new ShaderMaterial({
      vertexShader: washVert,
      fragmentShader: soupFrag,
      uniforms: { uO: { value: new Vector2(o[0], o[1]) }, uR: { value: bowlR }, uOpacity: { value: 0 } },
    }));
    const soup = new Mesh(new PlaneGeometry(bowlR * 2.2, bowlR * 2.2), this.soupMat);
    soup.position.set(o[0], o[1], 0);
    soup.renderOrder = 1;
    soup.frustumCulled = false;
    this.world.add(soup);

    // かまぼこの面：その下の墨を消して紙の色に戻す
    this.eraseMat = new ShaderMaterial({
      vertexShader: /* glsl */ `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: eraseFrag,
      uniforms: { uOpacity: { value: 0 } },
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: ZeroFactor,
      blendDst: OneMinusSrcAlphaFactor,
      depthTest: false,
      depthWrite: false,
      side: DoubleSide,
      transparent: true,
    });

    this.compMat = new ShaderMaterial({
      vertexShader: compVert,
      fragmentShader: compFrag,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uInkTex: { value: this.target.texture },
        uRes: { value: new Vector2(1, 1) },
        uPx: { value: 1 },
        uPaper: { value: new Color('#f2eee4') },
        uInk: { value: new Color('#1b1916') },
        uShu: { value: new Color('#c8341a') },
        uDark: { value: 0 },
      },
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), this.compMat);
    quad.frustumCulled = false;
    this.comp.add(quad);
    this.resize();
  }

  private strokeMaterial(chan: [number, number], taper = 1): ShaderMaterial {
    return additive(new ShaderMaterial({
      vertexShader: strokeVert,
      fragmentShader: strokeFrag,
      uniforms: {
        uPxPerUnit: { value: 1 },
        uMinPx: { value: 1.1 },
        uTime: { value: 0 },
        uGrow: { value: 1e9 },
        uOpacity: { value: 0 },
        uChan: { value: new Vector2(chan[0], chan[1]) },
        uTaper: { value: taper },
      },
    }));
  }

  /** 世界（地図）の線を置く。order が大きいほど上に重なる */
  setStrokes(layer: Layer, strokes: Stroke[], order: number, opts: { shu?: boolean; closed?: boolean; screen?: boolean; taper?: number } = {}): void {
    const old = this.meshes.get(layer);
    let mat = this.mats.get(layer);
    if (!mat) {
      mat = this.strokeMaterial(opts.shu ? [0, 1] : [1, 0], opts.closed ? 0 : opts.taper ?? 1);
      this.mats.set(layer, mat);
    }
    if (old) {
      old.geometry.dispose();
      old.removeFromParent();
    }
    const mesh = new Mesh(stripGeometry(strokes), mat);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    (opts.screen ? this.screen : this.world).add(mesh);
    this.meshes.set(layer, mesh);
    this.dirty = true;
  }

  /** かまぼこの面（凸多角形） */
  addEraser(poly: [number, number][], order: number): void {
    const pos: number[] = [];
    const c = poly.reduce((a, p) => [a[0] + p[0] / poly.length, a[1] + p[1] / poly.length], [0, 0]);
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      pos.push(c[0], c[1], 0, a[0], a[1], 0, b[0], b[1], 0);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    const m = new Mesh(g, this.eraseMat);
    m.renderOrder = order;
    m.frustumCulled = false;
    this.world.add(m);
  }

  set(layer: Layer, opacity: number, grow = 1e9): void {
    const m = this.mats.get(layer);
    if (!m) return;
    if (m.uniforms.uOpacity.value !== opacity || m.uniforms.uGrow.value !== grow) {
      m.uniforms.uOpacity.value = opacity;
      m.uniforms.uGrow.value = grow;
      this.dirty = true;
    }
  }

  setWash(land: number, soup: number, kamaFill: number): void {
    if (this.landMat.uniforms.uOpacity.value !== land || this.soupMat.uniforms.uOpacity.value !== soup || this.eraseMat.uniforms.uOpacity.value !== kamaFill) {
      this.landMat.uniforms.uOpacity.value = land;
      this.soupMat.uniforms.uOpacity.value = soup;
      this.eraseMat.uniforms.uOpacity.value = kamaFill;
      this.dirty = true;
    }
  }

  setTime(t: number): void {
    for (const m of this.mats.values()) m.uniforms.uTime.value = t;
    this.dirty = true;
  }

  resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    const s = this.renderer.getDrawingBufferSize(new Vector2());
    this.target.setSize(s.x, s.y);
    this.compMat.uniforms.uRes.value.copy(s);
    this.compMat.uniforms.uPx.value = this.dpr;
    const W = window.innerWidth, H = window.innerHeight;
    this.screenCam.left = 0;
    this.screenCam.right = W;
    this.screenCam.top = 0;
    this.screenCam.bottom = H;
    this.screenCam.updateProjectionMatrix();
    this.dirty = true;
  }

  /** 画面に収める範囲。span は見せたい高さ（横長の画面では幅も見る）。shift は文章の側を空けるずらし */
  static scaleFor(c: Cam, w: number, h: number): number {
    return Math.max(c.span / h, (c.span * 0.72) / w);
  }

  setCamera(c: Cam, shiftX: number, shiftY: number): void {
    const W = window.innerWidth, H = window.innerHeight;
    const s = NoodleStage.scaleFor(c, W, H);
    this.scale = s;
    const cx = c.x + shiftX * W * s, cy = c.y + shiftY * H * s;
    this.center.set(cx, cy);
    const cam = this.worldCam;
    cam.left = cx - (W / 2) * s;
    cam.right = cx + (W / 2) * s;
    cam.top = cy - (H / 2) * s;
    cam.bottom = cy + (H / 2) * s;
    cam.updateProjectionMatrix();
    const ppu = this.dpr / s;
    for (const [k, m] of this.mats) m.uniforms.uPxPerUnit.value = k.startsWith('age') ? this.dpr : ppu;
    this.dirty = true;
  }

  /** 世界の座標 → CSS 画素 */
  toScreen(x: number, y: number): [number, number] {
    return [(x - this.center.x) / this.scale + window.innerWidth / 2, (y - this.center.y) / this.scale + window.innerHeight / 2];
  }

  setTheme(paper: string, ink: string, shu: string, dark: boolean): void {
    const u = this.compMat.uniforms;
    u.uPaper.value.set(paper).convertLinearToSRGB();
    u.uInk.value.set(ink).convertLinearToSRGB();
    u.uShu.value.set(shu).convertLinearToSRGB();
    u.uDark.value = dark ? 1 : 0;
    this.dirty = true;
  }

  render(force = false): void {
    if (!this.dirty && !force) return;
    const r = this.renderer;
    r.setRenderTarget(this.target);
    r.setClearColor(0x000000, 0);
    r.clear(true, false, false);
    r.autoClear = false;
    r.render(this.world, this.worldCam);
    r.render(this.screen, this.screenCam);
    r.setRenderTarget(null);
    r.autoClear = true;
    r.render(this.comp, this.compCam);
    this.dirty = false;
  }
}
