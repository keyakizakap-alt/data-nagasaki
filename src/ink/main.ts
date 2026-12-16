import './ink.css';
import { BASE, json, loadRaw, type RawImage } from '../data/loaders';
import type { GeoData } from '../data/types';
import { setupThemeToggle } from '../ui/ThemeToggle';
import { buildInkGrids, type InkGrids } from './grid';
import { InkMap, type View } from './InkMap';
import { InkDirector, WHEN, whenLabel } from './story';

const $ = (id: string) => document.getElementById(id)!;

interface Meta {
  size: [number, number];
}

function webglOk(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

/** WebGL が使えないとき：同じ墨の格子を Canvas 2D でそのまま描く（にじみと紙の表現なし） */
function fallback2d(
  canvas: HTMLCanvasElement,
  grids: InkGrids,
  grid: [number, number],
): (year: number, view: View, shiftX: number, shiftY: number) => void {
  const { data, w, h } = grids.sharp;
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const octx = off.getContext('2d')!;
  const img = octx.createImageData(w, h);
  const ctx = canvas.getContext('2d')!;
  return (year: number, view: View, shiftX: number, shiftY: number) => {
    const cs = getComputedStyle(document.documentElement);
    const ink = cs.getPropertyValue('--ink').trim();
    const rgb = ink.match(/[0-9a-f]{2}/gi)?.map((x) => parseInt(x, 16)) ?? [27, 25, 22];
    for (let i = 0; i < w * h; i++) {
      const a = data[i * 4], b = data[i * 4 + 1], c = data[i * 4 + 2];
      const v = year < 1 ? a + (b - a) * year : b + (c - b) * (year - 1);
      img.data[i * 4] = rgb[0];
      img.data[i * 4 + 1] = rgb[1];
      img.data[i * 4 + 2] = rgb[2];
      img.data[i * 4 + 3] = v;
    }
    octx.putImageData(img, 0, 0);
    const W = (canvas.width = window.innerWidth), H = (canvas.height = window.innerHeight);
    ctx.clearRect(0, 0, W, H);
    const s = Math.max(view.span / H, (view.span * 0.72) / W);
    const dw = grid[0] / s, dh = grid[1] / s;
    // WebGL 版と同じく、文章の側を空けるように地図をずらす
    ctx.drawImage(off, W / 2 - view.x / s - shiftX * W, H / 2 - view.y / s - shiftY * H, dw, dh);
  };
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
      bar.style.setProperty('--p', String(done / 5));
      return v;
    });
  const [meta, height, muni, mesh, geo] = await Promise.all([
    step(json<Meta>(`${BASE}terrain/meta.json`)),
    step(loadRaw(`${BASE}terrain/height.png`)),
    step(loadRaw(`${BASE}terrain/muni.png`)),
    step(fetch(`${BASE}population/mesh.bin`).then((r) => r.arrayBuffer()).then((b) => new Float32Array(b))),
    step(json<GeoData>(`${BASE}geo.json`)),
  ]);
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  const grid = meta.size;
  const grids = buildInkGrids(mesh, grid, height as RawImage, muni as RawImage);
  const names = new Map(geo.municipalities.map((m) => [m.index, m.name.replace(/^.+郡/, '')]));

  const canvas = $('stage') as HTMLCanvasElement;
  const director = new InkDirector();
  const when = $('when');
  const timeInput = $('time') as HTMLInputElement;
  const pin = $('pin');
  const pinName = $('pin-name');
  const mobile = () => window.innerWidth < 768;

  let map: InkMap | null = null;
  let draw2d: ReturnType<typeof fallback2d> | null = null;
  if (webglOk()) {
    try {
      map = new InkMap(canvas, grids, grid);
    } catch (e) {
      console.warn(e);
    }
  }
  if (!map) {
    document.body.classList.add('no-webgl');
    draw2d = fallback2d(canvas, grids, grid);
  }

  const applyTheme = () => {
    const cs = getComputedStyle(document.documentElement);
    const paper = cs.getPropertyValue('--paper').trim();
    map?.setTheme(paper, cs.getPropertyValue('--ink').trim(), paper.toLowerCase() === '#121211');
    lastDrawn = '';
  };
  let lastDrawn = '';
  applyTheme();
  new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  window.addEventListener('resize', () => {
    map?.resize();
    lastDrawn = '';
  });

  // ---- 時を動かす（最後の章だけ）----
  let userYear: number | null = null;
  timeInput.addEventListener('input', () => {
    userYear = Number(timeInput.value);
    timeInput.setAttribute('aria-valuetext', whenLabel(userYear));
  });

  // ---- 指した場所の町名 ----
  let pinAt: [number, number] | null = null;
  let pinTimer = 0;
  const hidePin = () => {
    pinAt = null;
    pin.classList.remove('is-on');
    map?.setPin(null);
  };
  const showPin = (cx: number, cy: number) => {
    if (!map) return;
    const [mx, my] = map.toMap(cx, cy);
    const ix = Math.round(mx), iy = Math.round(my);
    const idx = ix >= 0 && iy >= 0 && ix < muni.width && iy < muni.height ? muni.data[(iy * muni.width + ix) * 4] : 0;
    const name = idx ? names.get(idx) : undefined;
    if (!name) return hidePin();
    pinAt = [mx, my];
    pinName.textContent = name;
    pin.style.transform = `translate(${cx + 14}px, ${cy - 8}px)`;
    pin.classList.add('is-on');
    map.setPin(pinAt);
  };
  const blocked = (t: EventTarget | null) => t instanceof Element && !!t.closest('.ink-copy, .ink-top, .ink-legend, .ink-time, .ink-notes');
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (blocked(e.target)) return hidePin();
    showPin(e.clientX, e.clientY);
  });
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || blocked(e.target)) return;
    showPin(e.clientX, e.clientY);
    clearTimeout(pinTimer);
    pinTimer = window.setTimeout(hidePin, 2600);
  });
  document.addEventListener('pointerleave', hidePin);
  window.addEventListener('scroll', () => pinAt && hidePin(), { passive: true });

  // ---- 開幕：濃いところから墨がにじみ出る ----
  // 最初の描画（シェーダーの準備）が済んでから数える。遅い端末でも開幕を見逃さない
  let revealStart = -1;
  const revealDur = reduced.matches ? 0 : 3200;

  const cur: View = { ...director.state.view };
  let curYear = 0;
  let last = performance.now();
  let first = true;

  const frame = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const s = director.update();
    const lastStep = director.isLast(s.index);
    const targetYear = lastStep && userYear !== null ? userYear : s.year;
    if (!lastStep) userYear = null;
    if (!lastStep && Math.abs(Number(timeInput.value) - 2) > 0.001) timeInput.value = '2';

    // 地図はスクロールに少し遅れてついていく（動きを減らす設定では即座に）
    const k = reduced.matches ? 1 : 1 - Math.exp(-dt * 6);
    cur.x += (s.view.x - cur.x) * k;
    cur.y += (s.view.y - cur.y) * k;
    cur.span = Math.exp(Math.log(cur.span) + (Math.log(s.view.span) - Math.log(cur.span)) * k);
    curYear += (targetYear - curYear) * (reduced.matches ? 1 : 1 - Math.exp(-dt * 5));

    if (revealStart < 0) revealStart = now + 250;
    const r = revealDur ? Math.min(Math.max(now - revealStart, 0) / revealDur, 1) : 1;
    const reveal = 1 - Math.pow(1 - r, 2.2);
    when.textContent = whenLabel(curYear);

    if (map) {
      map.setView(cur, mobile() ? 0 : 0.13, mobile() ? 0.14 : 0);
      map.set('uYear', curYear);
      map.set('uReveal', reveal);
      map.set('uGhost', Math.min(curYear, 1));
      if (pinAt) map.setPin(pinAt);
      map.render();
    } else if (draw2d) {
      const key = `${Math.round(curYear * 50)}|${Math.round(cur.x)}|${Math.round(cur.y)}|${Math.round(cur.span)}|${innerWidth}x${innerHeight}`;
      if (key !== lastDrawn) {
        draw2d(curYear, cur, mobile() ? 0 : 0.13, mobile() ? 0.14 : 0);
        lastDrawn = key;
      }
    }

    if (first) {
      first = false;
      loader.classList.add('is-done');
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // 読み方と出典の区間では凡例を下げる（重なりを避ける）
  const legend = document.querySelector<HTMLElement>('.ink-legend');
  const notes = document.getElementById('notes');
  if (legend && notes && 'IntersectionObserver' in window) {
    new IntersectionObserver(([en]) => legend.classList.toggle('is-quiet', en.isIntersecting), {
      rootMargin: '0px 0px -12% 0px',
    }).observe(notes);
  }

  if (new URLSearchParams(location.search).has('debug')) (window as unknown as { __ink: unknown }).__ink = { map, director, WHEN };
}

main().catch((e) => {
  console.error(e);
  const note = document.getElementById('loader-note');
  if (note) note.textContent = '読み込みに失敗しました。再読み込みしてください';
});
