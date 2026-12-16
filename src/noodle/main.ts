import './noodle.css';
import { Texture } from 'three';
import { BASE, json } from '../data/loaders';
import { setupThemeToggle } from '../ui/ThemeToggle';
import { fillStrokes, landLayer } from './fallback';
import {
  BOWL_R,
  ageStrokes,
  kamaboko,
  monthValue,
  noodleStrokes,
  polyLength,
  rimStroke,
  steamStrokes,
  tangleStrokes,
  type AgeLayout,
  type MigrationData,
  type Stroke,
} from './geometry';
import { NoodleStage, type Cam } from './NoodleStage';
import { Director, isNarrow, makeFrames, shiftFor, type Look } from './story';

const $ = (id: string) => document.getElementById(id)!;
const fmt = (n: number) => n.toLocaleString('ja-JP');

function webglOk(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => res(img);
    img.onerror = () => rej(new Error(url));
    img.src = url;
  });
}

/** 年齢の麺を置く場所（画面の CSS 画素）。PC は文章の左、スマホは画面の上 */
function ageLayout(): AgeLayout {
  const W = window.innerWidth, H = window.innerHeight;
  if (isNarrow(W, H)) return { x0: W * 0.07, x1: W * 0.93, yOut: H * 0.3, yIn: H * 0.3 + H * 0.12, maxHalf: H * 0.05 };
  return { x0: W * 0.07, x1: W * 0.6, yOut: H * 0.47, yIn: H * 0.47 + H * 0.19, maxHalf: H * 0.08 };
}

/** 数字と出典の欄（閉じている）を、データから埋める */
function fillNumbers(d: MigrationData): void {
  $('total-out').textContent = fmt(d.total.out);
  $('od-out').textContent = fmt(d.total.out);
  $('od-in').textContent = fmt(d.total.in);
  const rows = d.prefs
    .map((p) => `<tr><th scope="row">${p.name}</th><td>${fmt(p.out)}</td><td>${fmt(p.in)}</td></tr>`)
    .join('');
  $('od-rows').innerHTML = rows;
  const m = d.months.out;
  const share = Math.round(((m[2] + m[3]) / d.total.out) * 100);
  const a = d.ages;
  const young = d.prefs.reduce((s, p) => s + p.out15to29, 0);
  $('facts').textContent =
    `転出が多い月：3月 ${fmt(m[2])}人、4月 ${fmt(m[3])}人（年間の約${share}%）。` +
    `年齢では18歳 ${fmt(a.out[18])}人（同じ年齢で来た人 ${fmt(a.in[18])}人）、22歳 ${fmt(a.out[22])}人（同 ${fmt(a.in[22])}人）。` +
    `15〜29歳が転出の約${Math.round((young / d.total.out) * 100)}%。`;
}

async function main(): Promise<void> {
  setupThemeToggle();
  const loader = $('loader');
  const bar = $('loader-bar');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  let done = 0;
  const step = <T,>(p: Promise<T>) =>
    p.then((v) => {
      done += 1;
      bar.style.setProperty('--p', String(done / 2));
      return v;
    });
  const [data, landImg] = await Promise.all([
    step(json<MigrationData>(`${BASE}migration/migration.json`)),
    step(loadImage(`${BASE}migration/land.png`)),
  ]);
  fillNumbers(data);

  // ---- 線を作る ----
  const O = data.origin.xy;
  const rim = rimStroke(O, data.months.out);
  const rimLen = polyLength(rim.pts);
  const tangle = tangleStrokes(O);
  const k1 = kamaboko(O, 3.95, BOWL_R * 0.42, 0.45, BOWL_R * 0.2);
  const k2 = kamaboko(O, 1.05, BOWL_R * 0.5, -0.9, BOWL_R * 0.17);
  const steam = steamStrokes(O);
  const nood = noodleStrokes(data);
  const reach = new Map(data.prefs.map((p, i) => [p.name, polyLength(nood.out[i].pts)]));
  const backMax = Math.max(...nood.back.map((s) => polyLength(s.pts)));
  let age = ageStrokes(data.ages, ageLayout());
  let ageLen = polyLength(age.out.pts);

  const canvas = $('stage') as HTMLCanvasElement;
  const director = new Director(makeFrames(O, [data.map.width, data.map.height]));
  const mobile = () => isNarrow();
  const shift = () => shiftFor(window.innerWidth, window.innerHeight);

  // 最後の章：丼の縁（円相）を「ちゃんと、食べてる？」のまわりに置く。章の中心が画面の中心に来たときの文字の位置から求める
  const endFrame = director.frames.find((f) => f.step === 'end');
  const placeEnd = () => {
    const ask = document.querySelector<HTMLElement>('.nd-end__ask');
    const sec = document.querySelector<HTMLElement>('[data-step="end"]');
    if (!endFrame || !ask || !sec) return;
    // 文字そのものの外接枠（段落の幅ではなく）
    const range = document.createRange();
    range.selectNodeContents(ask);
    const ra = range.getBoundingClientRect(), rs = sec.getBoundingClientRect();
    const off = rs.top + rs.height / 2 - window.innerHeight / 2;
    const rx = ra.left + ra.width / 2, ry = ra.top + ra.height / 2 - off;
    const W = window.innerWidth, H = window.innerHeight;
    const rPx = Math.max(ra.width, ra.height) * (mobile() ? 0.56 : 0.55) + (mobile() ? 10 : 24);
    const sc = BOWL_R / rPx;
    const cam = mobile() ? endFrame.mobile : endFrame.cam;
    if (!cam) return;
    cam.span = sc / Math.max(1 / H, 0.72 / W);
    const [sx, sy] = shift();
    cam.x = O[0] - (rx - W / 2) * sc - sx * W * sc;
    cam.y = O[1] - (ry - H / 2) * sc - sy * H * sc;
  };
  placeEnd();
  document.fonts?.ready.then(() => {
    director.measure();
    placeEnd();
  });

  let stage: NoodleStage | null = null;
  if (webglOk()) {
    try {
      const tex = new Texture(landImg);
      stage = new NoodleStage(canvas, tex, [data.map.width, data.map.height], O, BOWL_R);
      // 丼の中の麺は端を細めすぎない（麺の切れ端に見えるように）
      stage.setStrokes('tangle', tangle, 2, { taper: 0.3 });
      stage.addEraser(k1.fill, 3);
      stage.addEraser(k2.fill, 3);
      stage.setStrokes('kama', [k1.line, k2.line], 4);
      stage.setStrokes('shu', [k1.shu, k2.shu], 4, { shu: true });
      stage.setStrokes('rim', [rim], 5, { closed: true });
      stage.setStrokes('steam', steam, 6);
      stage.setStrokes('back', nood.back, 7);
      stage.setStrokes('out', nood.out, 8);
      stage.setStrokes('ageBack', [age.back], 9, { screen: true });
      stage.setStrokes('ageOut', [age.out], 10, { screen: true });
    } catch (e) {
      console.warn(e);
      stage = null;
    }
  }
  if (!stage) document.body.classList.add('no-webgl');
  const ctx2d = stage ? null : canvas.getContext('2d');
  let landInk: HTMLCanvasElement | null = null;

  // ---- テーマ ----
  const colors = { paper: '#f2eee4', ink: '#1b1916', shu: '#c8341a' };
  const applyTheme = () => {
    const cs = getComputedStyle(document.documentElement);
    colors.paper = cs.getPropertyValue('--paper').trim();
    colors.ink = cs.getPropertyValue('--ink').trim();
    colors.shu = cs.getPropertyValue('--accent').trim();
    stage?.setTheme(colors.paper, colors.ink, colors.shu, colors.paper.toLowerCase() === '#121211');
    if (!stage) landInk = landLayer(landImg, colors.ink);
    lastKey = '';
  };
  let lastKey = '';
  applyTheme();
  new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  window.addEventListener('resize', () => {
    placeEnd();
    age = ageStrokes(data.ages, ageLayout());
    ageLen = polyLength(age.out.pts);
    if (stage) {
      stage.resize();
      stage.setStrokes('ageBack', [age.back], 9, { screen: true });
      stage.setStrokes('ageOut', [age.out], 10, { screen: true });
    }
    lastKey = '';
  });

  // ---- 絵の上の名前 ----
  const places = [...document.querySelectorAll<HTMLElement>('.nd-place')].map((el) => {
    const p = data.prefs.find((q) => q.name === el.dataset.pref)!;
    return { el, p, len: reach.get(p.name) ?? Infinity };
  });
  const ageMarks = [...document.querySelectorAll<HTMLElement>('.nd-age')];
  const ageEnds = [...document.querySelectorAll<HTMLElement>('.nd-age-end')];
  const ageRows = [...document.querySelectorAll<HTMLElement>('.nd-age-row')];
  const rimMarks = [...document.querySelectorAll<HTMLElement>('.nd-rim')];
  const legend = $('legend');
  const place = (el: HTMLElement, x: number, y: number, on: boolean) => {
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    el.classList.toggle('is-on', on);
  };

  // ---- 開幕：筆が丼の縁を、上から時計まわりに描く（＝暦の順）----
  let t0 = -1;
  const look: Look = { ...director.state.look };
  const cur: Cam = { ...director.state.cam };
  let last = performance.now();
  let lastSteam = 0;
  let first = true;

  const frame = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const s = director.update();
    const k = reduced.matches ? 1 : 1 - Math.exp(-dt * 6);
    cur.x += (s.cam.x - cur.x) * k;
    cur.y += (s.cam.y - cur.y) * k;
    cur.span = Math.exp(Math.log(cur.span) + (Math.log(s.cam.span) - Math.log(cur.span)) * k);
    for (const key of Object.keys(look) as (keyof Look)[]) look[key] += (s.look[key] - look[key]) * k;

    if (t0 < 0) t0 = now + 300;
    const rimGrow = reduced.matches ? 1 : Math.min(Math.max((now - t0) / 1900, 0), 1);
    const intro = reduced.matches ? 1 : Math.min(Math.max((now - t0 - 1500) / 900, 0), 1);
    const ease = (x: number) => 1 - Math.pow(1 - x, 2.2);
    const bowl = look.bowl * intro;
    const [sx, sy] = shift();

    if (stage) {
      stage.setCamera(cur, sx, sy);
      // 描き終えたら継ぎ目を残さない（のびている先の細りを外す）
      stage.set('rim', 1 - look.age * 0.95, rimGrow >= 1 ? 1e9 : ease(rimGrow) * rimLen + 0.01);
      stage.set('tangle', bowl);
      stage.set('kama', bowl);
      stage.set('shu', bowl);
      stage.setWash(look.land, bowl, bowl);
      stage.set('steam', look.steam * intro);
      stage.set('out', look.noodles, look.grow * nood.maxLen);
      stage.set('back', look.back, look.back * backMax);
      stage.set('ageOut', look.age, look.age * ageLen * 1.02);
      stage.set('ageBack', look.age, look.age * ageLen * 1.02);
      // 湯気だけは時間で動く（動きを減らす設定では止める）。毎秒 30 回まで
      if (look.steam * intro > 0.01 && !reduced.matches && now - lastSteam > 33) {
        stage.setTime(now / 1000);
        lastSteam = now;
      }
      stage.render();
    } else if (ctx2d) {
      const key = [cur.x, cur.y, cur.span, ...Object.values(look), rimGrow, intro, innerWidth, innerHeight].map((v) => v.toFixed(2)).join('|');
      if (key !== lastKey) {
        draw2d(ctx2d, cur, sx, sy, look, bowl, ease(rimGrow) * rimLen + 0.01);
        lastKey = key;
      }
    }

    // 名前と目印
    const toScreen = stage ? (x: number, y: number) => stage!.toScreen(x, y) : (x: number, y: number) => project2d(cur, sx, sy, x, y);
    const grown = look.grow * nood.maxLen;
    for (const q of places) {
      const [x, y] = toScreen(q.p.xy[0], q.p.xy[1]);
      place(q.el, x, y, look.places > 0.5 && look.noodles > 0.5 && grown >= q.len * 0.98);
    }
    const L = ageLayout();
    const ageOn = look.age > 0.6;
    // とても狭い画面では、高校を出るころの名前も右に出し、一段上に置く（左にはみ出さないように）
    const narrowest = window.innerWidth < 360;
    for (const el of ageMarks) {
      const a = Number(el.dataset.age);
      const top = L.yOut - age.halfAt(data.ages.out[a]);
      const up = a === 18 && narrowest ? 24 : 0;
      if (a === 18) el.dataset.side = narrowest ? 'right' : 'left';
      el.style.setProperty('--lead', `${Math.round(Math.max(28, top - (L.yOut - L.maxHalf) + 30) + up)}px`);
      place(el, age.xAt(a), top - 4, ageOn);
    }
    for (const el of ageEnds) place(el, el.dataset.end === 'start' ? L.x0 : L.x1, L.yIn + L.maxHalf * 0.55 + 6, ageOn);
    // 行の名前は右端（年を重ねた側は麺が細く、上が空いている）
    for (const el of ageRows) place(el, L.x1, (el.dataset.row === 'out' ? L.yOut : L.yIn) - 28, ageOn);
    const rimOn = look.marks > 0.75;
    for (const el of rimMarks) {
      if (el.dataset.rim === 'start') {
        const [x, y] = toScreen(O[0], O[1] - BOWL_R);
        place(el, x, y, rimOn);
      } else {
        const hw = (BOWL_R * 0.06 * monthValue(data.months.out, 0.25)) / Math.max(...data.months.out);
        const [x, y] = toScreen(O[0] + BOWL_R + hw, O[1]);
        place(el, x, y, rimOn);
      }
    }
    if (legend.dataset.mode !== s.legend) legend.dataset.mode = s.legend;

    if (first) {
      first = false;
      loader.classList.add('is-done');
    }
    requestAnimationFrame(frame);
  };

  // ---- WebGL が使えないときの 2D 描画 ----
  const project2d = (c: Cam, sx: number, sy: number, x: number, y: number): [number, number] => {
    const W = window.innerWidth, H = window.innerHeight;
    const sc = NoodleStage.scaleFor(c, W, H);
    const cx = c.x + sx * W * sc, cy = c.y + sy * H * sc;
    return [(x - cx) / sc + W / 2, (y - cy) / sc + H / 2];
  };
  const draw2d = (ctx: CanvasRenderingContext2D, c: Cam, sx: number, sy: number, lk: Look, bowl: number, rimGrow: number) => {
    const W = window.innerWidth, H = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const sc = NoodleStage.scaleFor(c, W, H);
    const pr = (x: number, y: number) => project2d(c, sx, sy, x, y);
    const unit = 1 / sc;
    if (landInk && lk.land > 0.01) {
      const [x0, y0] = pr(0, 0);
      ctx.globalAlpha = 0.12 * lk.land;
      ctx.drawImage(landInk, x0, y0, data.map.width * unit, data.map.height * unit);
      ctx.globalAlpha = 1;
    }
    fillStrokes(ctx, tangle, pr, unit, colors.ink, 0.55 * bowl);
    // かまぼこの面は紙の色で抜く
    if (bowl > 0.01) {
      ctx.fillStyle = colors.paper;
      ctx.globalAlpha = bowl;
      for (const poly of [k1.fill, k2.fill]) {
        ctx.beginPath();
        poly.forEach(([x, y], i) => {
          const [px, py] = pr(x, y);
          if (i) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        });
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    fillStrokes(ctx, [k1.line, k2.line], pr, unit, colors.ink, bowl);
    fillStrokes(ctx, [k1.shu, k2.shu], pr, unit, colors.shu, bowl);
    fillStrokes(ctx, [rim], pr, unit, colors.ink, 1 - lk.age * 0.95, rimGrow);
    fillStrokes(ctx, steam, pr, unit, colors.ink, lk.steam * 0.8 * bowl);
    fillStrokes(ctx, nood.back, pr, unit, colors.ink, lk.back, lk.back * backMax);
    fillStrokes(ctx, nood.out, pr, unit, colors.ink, lk.noodles, lk.grow * nood.maxLen);
    const id = (x: number, y: number): [number, number] => [x, y];
    fillStrokes(ctx, [age.back as Stroke], id, 1, colors.ink, lk.age, lk.age * ageLen * 1.02);
    fillStrokes(ctx, [age.out as Stroke], id, 1, colors.ink, lk.age, lk.age * ageLen * 1.02);
  };

  requestAnimationFrame(frame);

  // 読み方と出典の区間では凡例を下げる（重なりを避ける）
  const notes = document.getElementById('notes');
  if (notes && 'IntersectionObserver' in window) {
    new IntersectionObserver(([en]) => legend.classList.toggle('is-quiet', en.isIntersecting), {
      rootMargin: '0px 0px -12% 0px',
    }).observe(notes);
  }

  if (new URLSearchParams(location.search).has('debug')) (window as unknown as { __nd: unknown }).__nd = { stage, director, data, look };
}

main().catch((e) => {
  console.error(e);
  const note = document.getElementById('loader-note');
  if (note) note.textContent = '読み込みに失敗しました。再読み込みしてください';
});
