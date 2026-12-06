import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';

import { loadAll } from './data/loaders';
import { HeightField } from './geo/heightfield';
import { CameraRig } from './scene/CameraRig';
import { Ferries } from './scene/Ferries';
import { FishSchools } from './scene/FishSchools';
import { Labels } from './scene/Labels';
import { Ocean } from './scene/Ocean';
import { Picker } from './scene/Picker';
import { PopulationLights } from './scene/PopulationLights';
import { Sky } from './scene/Sky';
import { detectQuality, Stage } from './scene/Stage';
import { Terrain } from './scene/Terrain';
import { Lighting } from './scene/timeOfDay';
import { Director } from './story/Director';
import { renderCatchChart } from './ui/CatchChart';
import { ChapterNav } from './ui/ChapterNav';
import { setupCounters } from './ui/Counter';
import { renderFishLegend } from './ui/FishLegend';
import { Hud } from './ui/Hud';
import { renderMuniStrip } from './ui/MuniStrip';
import { renderMuniTable } from './ui/MuniTable';
import { PopulationChart } from './ui/PopulationChart';
import { renderSources } from './ui/Sources';
import { setupThemeToggle } from './ui/ThemeToggle';
import { Tooltip } from './ui/Tooltip';
import { YearScrubber } from './ui/YearScrubber';

const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
const loader = document.getElementById('loader')!;
const loaderBar = document.getElementById('loader-bar')!;
const loaderNote = document.getElementById('loader-note')!;

setupThemeToggle();
renderSources(document.getElementById('sources-list') as HTMLOListElement);

function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const quality = detectQuality();
  const data = await loadAll((p, label) => {
    loaderBar.style.transform = `scaleX(${p})`;
    loaderNote.textContent = `${label}を読み込みました`;
  }, quality.mobile);

  // ---- 市町の対応表 ----
  const codeToIndex = new Map<string, number>();
  const indexToCode = new Map<number, string>();
  for (const m of data.geo.municipalities) {
    codeToIndex.set(m.code, m.index);
    indexToCode.set(m.index, m.code);
  }
  const censusByCode = new Map(data.census.municipalities.map((m) => [m.code, m]));
  // メッシュ推計を市町ごとに集計した 2050 年の 2020 年比（境界をまたぐメッシュは先頭の市町に含める概算）
  const ratio2050 = new Map<string, number>();
  {
    const S = data.populationMeta.stride;
    const sum = new Map<string, [number, number]>();
    for (let i = 0; i < data.populationMeta.count; i++) {
      const raw = data.population[i * S + 16];
      const code = String(raw > 99999 ? Math.floor(raw / 1e5) : Math.round(raw));
      const s = sum.get(code) ?? [0, 0];
      s[0] += data.population[i * S + 2];
      s[1] += data.population[i * S + 2 + 6];
      sum.set(code, s);
    }
    for (const [code, [a, b]] of sum) if (a > 0) ratio2050.set(code, b / a);
  }

  // 出典セクションが画面上端に達したら、固定要素をテーマ色に切り替える
  const sourcesEl = document.getElementById('sources')!;
  const paper = () => document.body.classList.toggle('is-paper', sourcesEl.getBoundingClientRect().top < 72);
  window.addEventListener('scroll', paper, { passive: true });
  paper();

  // ---- 2D の UI（WebGL がなくても読める部分） ----
  let fishFocus = -1;
  let uiHoverCode: string | null = null;
  renderFishLegend(document.getElementById('fish-legend')!, data.fisheries, (i) => (fishFocus = i));
  renderCatchChart(document.getElementById("catch-chart")!, data.fisheries);
  const popChart = new PopulationChart(
    document.getElementById('pop-chart')!,
    data.census,
    data.populationMeta.years,
    data.populationMeta.years.map((y) => data.populationMeta.totals[String(y)]),
  );
  renderMuniStrip(document.getElementById('muni-strip')!, data.census, (c) => (uiHoverCode = c));
  renderMuniTable(document.getElementById('muni-table') as HTMLTableElement, data.census, ratio2050, (c) => (uiHoverCode = c));

  if (!webglAvailable()) {
    loader.classList.add('is-done');
    document.body.classList.add('no-webgl');
    return;
  }

  // ---- 3D シーン ----
  const canvas = document.getElementById('stage') as HTMLCanvasElement;
  const stage = new Stage(canvas, quality);
  const hf = new HeightField(data.height, data.muni);
  const muniIndexByCode = new Map<number, number>();
  for (const [code, idx] of codeToIndex) muniIndexByCode.set(Number(code), idx);

  const sky = new Sky();
  const terrain = new Terrain(hf, data.photo, quality.terrainStride, stage.renderer.capabilities.getMaxAnisotropy());
  const ocean = new Ocean(data.coast, hf.w, hf.h);
  const lights = new PopulationLights(data.population, data.populationMeta, hf, muniIndexByCode);
  const fish = new FishSchools(data.fisheries, hf);
  const ferries = new Ferries(data.geo.routes);
  stage.scene.add(sky.group, terrain.mesh, ocean.seabed, ocean.mesh, fish.mesh, ferries.lines, ferries.boats, lights.mesh);

  const labels = new Labels(document.getElementById('labels')!, hf, data.geo);
  const lighting = new Lighting();
  const director = new Director(hf, () => quality.mobile || window.innerWidth < 768);
  const rig = new CameraRig(stage.camera, canvas);
  rig.snap(director.firstPose());
  const picker = new Picker(hf, stage.camera);
  const tooltip = new Tooltip(document.getElementById('tooltip')!);
  const hud = new Hud();
  const mastheadEl = document.querySelector<HTMLElement>('.masthead')!;
  const markEl = document.getElementById('chapter-mark')!;
  const hudEl = document.getElementById('hud')!;
  const nav = new ChapterNav(reducedQuery.matches);
  const countUp = setupCounters(reducedQuery.matches);
  new YearScrubber((v) => (director.yearOverride = v));
  document.fonts?.ready.then(() => director.measure());
  window.setInterval(() => director.measure(), 2000);

  if (new URLSearchParams(location.search).has('debug')) {
    Object.assign(window, { __app: { stage, terrain, ocean, lights, fish, ferries, sky, lighting, director, rig } });
  }

  // ---- 地形のホバー（スマホはタップ） ----
  let pickHover = 0;
  let pointer: { x: number; y: number } | null = null;
  let pickPending = false;
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    pointer = { x: e.clientX, y: e.clientY };
    pickPending = true;
  });
  canvas.addEventListener('pointerleave', () => {
    pointer = null;
    pickHover = 0;
    tooltip.hide();
  });
  canvas.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'touch' || rig.isExploring) return;
    pointer = { x: e.clientX, y: e.clientY };
    pickPending = true;
  });

  // ---- 探索モード ----
  const exploreBtn = document.getElementById('explore-toggle')!;
  const setExplore = (on: boolean) => {
    rig.setExploring(on);
    exploreBtn.setAttribute('aria-pressed', String(on));
    exploreBtn.textContent = on ? '探索をやめてスクロールに戻る' : '地図を自由に動かす';
    document.body.classList.toggle('is-exploring', on);
  };
  exploreBtn.addEventListener('click', () => setExplore(!rig.isExploring));
  const exploreIndex = director.stepIndex('explore-1');

  // ---- 描画ループ ----
  let last = performance.now();
  let time = 0;
  let lastIndex = -1;
  let first = true;
  const frame = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const reduced = reducedQuery.matches;
    time += dt * (reduced ? 0.25 : 1);

    const s = director.update();
    const v = s.v;
    if (rig.isExploring && Math.abs(s.progress - exploreIndex) > 0.6) setExplore(false);

    const mobileLayout = window.innerWidth < 768;
    // 地名を隠す領域（レイアウトの読み取りは、このフレームで DOM に書き込む前に済ませる）
    const panelEl = director.steps[s.index].querySelector('.panel');
    labels.setBlocked([
      mastheadEl.getBoundingClientRect(),
      markEl.getBoundingClientRect(),
      hudEl.classList.contains('is-visible') ? hudEl.getBoundingClientRect() : new DOMRect(),
      panelEl ? panelEl.getBoundingClientRect() : new DOMRect(),
    ]);
    rig.setShift(mobileLayout ? 0 : 0.15, mobileLayout ? 0.2 : 0);
    lighting.blend(s.palA, s.palB, s.palT);
    rig.update(s.pose, dt, reduced);

    // ホバー判定（1 フレームに 1 回まで）
    if (pickPending && pointer) {
      pickPending = false;
      pickHover = s.hover || rig.isExploring ? picker.pick(pointer.x, pointer.y) : 0;
    }
    const uiHover = uiHoverCode ? codeToIndex.get(uiHoverCode) ?? -1 : -1;
    const hover = uiHover > 0 ? uiHover : pickHover > 0 ? pickHover : -1;
    if (pickHover > 0 && pointer && (s.hover || rig.isExploring)) {
      const m = censusByCode.get(indexToCode.get(pickHover) ?? '');
      if (m) tooltip.show(m, ratio2050.get(m.code), pointer.x, pointer.y);
    } else tooltip.hide();

    const camDist = rig.current.dist;
    sky.update(lighting, stage.camera.position, time);
    terrain.update(lighting, time, { focus: Math.max(v.focus, v.lights * 0.4), boundary: Math.max(v.boundary, hover > 0 ? 0.6 : 0), hover });
    ocean.update(lighting, time, v.ripple, v.see);
    lights.update(time, {
      year: v.year,
      grow: v.grow,
      opacity: v.lights,
      aging: v.aging,
      ghost: v.ghost,
      hover,
      scale: Math.min(Math.max(Math.sqrt(camDist / 900), 0.7), 1.6),
    });
    fish.update(lighting, time, { opacity: v.fish, focus: fishFocus, speed: 1 });
    ferries.update(time, { opacity: v.ferries, night: lighting.night, scale: Math.min(Math.max(camDist / 1300, 0.5), 2.2) });
    // スマホの表紙は見出しと重なるので地名を出さない
    labels.setGroups(mobileLayout && s.index === 0 ? [] : s.labels);
    labels.update(stage.camera, dt);

    const st = lights.statsAt(v.year);
    hud.update(v.hud > 0.5, v.year, st.total, st.dark);
    popChart.setYear(v.hud > 0.2 ? 2020 + v.year * 5 : null);

    if (s.index !== lastIndex) {
      lastIndex = s.index;
      const el = director.steps[s.index];
      nav.update(el, s.progress / (director.steps.length - 1));
      countUp(el);
    } else {
      nav.update(director.steps[s.index], s.progress / (director.steps.length - 1));
    }

    stage.render(time, lighting.bloom, lighting.exposure);
    if (first) {
      first = false;
      loader.classList.add('is-done');
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

main().catch((err) => {
  console.error(err);
  loaderNote.textContent = 'データの読み込みに失敗しました。再読み込みしてください。';
});
