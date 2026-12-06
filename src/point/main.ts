import './point.css';
import { Color, Mesh, NoToneMapping, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import { BASE, json, loadRaw, type RawImage } from '../data/loaders';
import type { CensusData, FisheriesData, PopulationMeta } from '../data/types';
import { HeightField } from '../geo/heightfield';
import { EXAGGERATION, getMeta, lonLatToWorld, metersToUnits, setTerrainMeta, type TerrainMeta } from '../geo/projection';
import { CameraRig } from '../scene/CameraRig';
import { SPECIES } from '../scene/FishSchools';
import { Stage, detectQuality } from '../scene/Stage';
import { setupThemeToggle } from '../ui/ThemeToggle';
import type { BuildInput, BuildOutput } from './build';
import { PointCloud, type SchoolDef } from './PointCloud';
import { PointLabels } from './PointLabels';
import { PointDirector, SEA_CENTER } from './story';

const fmt = (n: number) => Math.round(n).toLocaleString('ja-JP');
const $ = (id: string) => document.getElementById(id)!;

/** ワールド座標 → 経緯度（ログ表示用） */
function worldToLonLat(x: number, z: number): [number, number] {
  const m = getMeta();
  const n = 256 * 2 ** m.zoom;
  const px = x + m.size[0] / 2 + m.originPx[0];
  const py = z + m.size[1] / 2 + m.originPx[1];
  const lon = (px / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / n))) * 180) / Math.PI;
  return [lon, lat];
}

function buildInWorker(input: BuildInput): Promise<BuildOutput> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./build.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<BuildOutput>) => {
      resolve(e.data);
      w.terminate();
    };
    w.onerror = (e) => reject(e);
    w.postMessage(input, [input.height.buffer, input.muni.buffer]);
  });
}

function webglOk(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  setupThemeToggle();
  const quality = detectQuality();
  const params = new URLSearchParams(location.search);
  const ratioParam = Number(params.get('ratio'));
  const ratio = ratioParam >= 1 && ratioParam <= 50 ? Math.round(ratioParam) : quality.mobile ? 4 : 1;
  document.querySelectorAll('#ratio, .js-ratio').forEach((el) => (el.textContent = String(ratio)));
  if (ratio > 1) document.querySelector<HTMLElement>('.pt-ratio-note')!.hidden = false;

  const loader = $('loader');
  const bar = $('loader-bar');
  const note = $('loader-note');
  const counter = $('loader-count');

  if (!webglOk()) {
    document.documentElement.classList.add('no-webgl');
    note.textContent = 'この端末では 3D を表示できないため、文章と数値だけを表示します';
    setTimeout(() => loader.classList.add('is-done'), 1200);
    return;
  }

  let done = 0;
  const step = <T>(p: Promise<T>, label: string): Promise<T> =>
    p.then((v) => {
      done += 1;
      bar.style.transform = `scaleX(${(done / 6) * 0.7})`;
      note.textContent = label;
      return v;
    });
  const [meta, height, muni, mesh, popMeta, fisheries, census] = await Promise.all([
    step(json<TerrainMeta>(`${BASE}terrain/meta.json`), '地形の座標系'),
    step(loadRaw(`${BASE}terrain/height.png`), '国土地理院の標高データ'),
    step(loadRaw(`${BASE}terrain/muni.png`), '市町の境界（国土数値情報）'),
    step(fetch(`${BASE}population/mesh.bin`).then((r) => r.arrayBuffer()).then((b) => new Float32Array(b)), '500mメッシュ人口'),
    step(json<PopulationMeta>(`${BASE}population/meta.json`), '将来推計の集計'),
    step(json<FisheriesData>(`${BASE}fisheries.json`), '海面漁業生産統計'),
    json<CensusData>(`${BASE}census.json`),
  ]);
  setTerrainMeta(meta);
  const hf = new HeightField(height, muni);

  // 魚群：魚種ごとの漁獲量（最後は「その他」）
  const byPath = new Map(fisheries.species.map((s) => [s.path.join('/'), s]));
  const speciesTons = SPECIES.map((s) => byPath.get(s.path)?.tons ?? 0);
  speciesTons.push(Math.max(fisheries.totalTons - speciesTons.reduce((a, b) => a + b, 0), 0));
  const [scx, scz] = lonLatToWorld(SEA_CENTER.lon, SEA_CENTER.lat);
  const share = (i: number) => speciesTons[i] / fisheries.totalTons;
  // 群れの配置（中心からのずれ・泳ぎ方）。位置は図解
  const layout: [number, number, number][] = [
    [-50, -10, 0], [80, -70, 1], [10, 80, 0], [-120, 70, 1], [120, 40, 2],
    [-140, -95, 2], [90, 135, 3], [-30, -140, 2], [150, -130, 3], [-50, 165, 3],
  ];
  const schools: SchoolDef[] = layout.map(([dx, dz, mode], i) => ({
    x: scx + dx,
    z: scz + dz,
    r: 8 + 80 * Math.sqrt(share(i)),
    mode,
  }));

  note.textContent = `${fmt(popMeta.totals['2025'] / ratio)} 個の点を並べています`;
  bar.style.transform = 'scaleX(0.8)';
  const chartCfg = { cx: scx, cz: scz, width: 1100, height: 380, depth: 26 };
  const cloudData = await buildInWorker({
    ratio,
    seed: 20251001,
    size: meta.size,
    metersPerPx: meta.metersPerPx,
    exaggeration: EXAGGERATION,
    height: new Uint8ClampedArray(height.data),
    muni: new Uint8ClampedArray((muni as RawImage).data),
    mesh,
    meshStride: popMeta.stride,
    years: popMeta.years,
    catchSeries: fisheries.series,
    speciesTons,
    chart: chartCfg,
  });
  bar.style.transform = 'scaleX(1)';

  // 章の文章に、点の数から決まる値を入れる
  $('m2-per-point').textContent = fmt(Math.round(cloudData.landM2PerPoint / 100) * 100);
  $('kg-per-point').textContent = fmt(cloudData.tonsPerFishPoint * 1000);
  $('t-per-point').textContent = fmt(cloudData.tonsPerChartPoint);

  // ---- 描画 ----
  const stage = new Stage($('stage') as HTMLCanvasElement, quality);
  stage.renderer.toneMapping = NoToneMapping;
  // 点が重なると加算で値が大きくなるので、にじみは本当に密なところだけに絞る
  stage.bloom.threshold = 1.6;
  stage.bloom.radius = 0.12;
  stage.camera.far = 20000;
  stage.camera.updateProjectionMatrix();
  const finish = (stage as unknown as { finish: { uniforms: Record<string, { value: number }> } }).finish;
  const cloud = new PointCloud(cloudData, schools);
  const [hx, hz] = lonLatToWorld(129.6, 33.05);
  cloud.material.uniforms.uSphereC.value.set(hx, 0, hz);
  cloud.material.uniforms.uSphereR.value = 760;
  cloud.material.uniforms.uPixelRatio.value = quality.dpr;
  cloud.material.uniforms.uSize.value = ratio > 1 ? 1.8 : 1.45;
  stage.scene.add(cloud.points);
  // 背景色は全画面の板で塗る（後処理を通すとクリア色に色空間の変換が二重にかかるため）
  const bgMat = new ShaderMaterial({
    uniforms: { uBg: { value: new Color() } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.9999, 1.0); }',
    fragmentShader: 'uniform vec3 uBg; void main() { gl_FragColor = vec4(uBg, 1.0); }',
    depthWrite: false,
    depthTest: false,
  });
  const bgQuad = new Mesh(new PlaneGeometry(2, 2), bgMat);
  bgQuad.frustumCulled = false;
  bgQuad.renderOrder = -1;
  stage.scene.add(bgQuad);
  stage.renderer.setClearColor('#000000', 1);

  // 点を間引いた分は 1 点を濃くするが、画面が小さいと同じ点数でも重なりが増えるので面積で割り戻す
  const densityNow = () => {
    const area = Math.sqrt((window.innerWidth * window.innerHeight) / (1440 * 900));
    return Math.min(Math.sqrt(ratio) * Math.min(area, 1), 2.2);
  };
  const applyTheme = () => {
    const density = densityNow();
    const cs = getComputedStyle(document.documentElement);
    const bg = cs.getPropertyValue('--bg').trim();
    const dark = bg.toLowerCase() === '#121211';
    bgMat.uniforms.uBg.value.set(bg);
    cloud.setTheme(dark, cs.getPropertyValue('--point').trim(), cs.getPropertyValue('--point-accent').trim(), density);
    bloomBase = dark ? 0.35 : 0;
    finish.uniforms.uVignette.value = dark ? 0.3 : 0;
  };
  let bloomBase = 0.55;
  applyTheme();
  new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  window.addEventListener('resize', applyTheme);

  // ---- ラベル ----
  const labels = new PointLabels($('labels'));
  const yAt = (lon: number, lat: number, add: number) => {
    const [x, z] = lonLatToWorld(lon, lat);
    return new Vector3(x, Math.max(hf.heightAtWorld(x, z), 0) + add, z);
  };
  const cityPop = new Map(census.municipalities.map((m) => [m.name, m.pop2025]));
  labels.add('island', '対馬', yAt(129.33, 34.4, 6));
  labels.add('island', '壱岐', yAt(129.72, 33.79, 6));
  labels.add('island', '五島列島', yAt(128.86, 32.72, 6));
  labels.add('island', '平戸島', yAt(129.47, 33.3, 6));
  labels.add('island', '島原半島', yAt(130.25, 32.72, 8));
  labels.add('peak', '平成新山', yAt(130.2989, 32.7614, 4), '1,483m');
  labels.add('peak', '島原市', yAt(130.3707, 32.7881, 3));
  const cities: [string, number, number][] = [
    ['長崎市', 129.8737, 32.7503], ['佐世保市', 129.7236, 33.1799], ['諫早市', 130.0533, 32.8443], ['大村市', 129.9578, 32.9003], ['島原市', 130.3707, 32.7881],
  ];
  for (const [name, lon, lat] of cities) {
    labels.add('city', name, yAt(lon, lat, 30), `${fmt(cityPop.get(name) ?? 0)}人`);
  }
  const ser = fisheries.series;
  const maxT = Math.max(...ser.map((s) => s.tons));
  const peak = ser.find((s) => s.tons === maxT)!;
  const xOf = (i: number) => chartCfg.cx - chartCfg.width / 2 + (i + 0.5) * (chartCfg.width / ser.length);
  const hOf = (t: number) => (t / maxT) * chartCfg.height;
  labels.add('chart', `${ser[0].year}`, new Vector3(xOf(0), hOf(ser[0].tons) + 14, chartCfg.cz), `${fmt(ser[0].tons)}t`);
  labels.add('chart', `${peak.year}`, new Vector3(xOf(ser.indexOf(peak)), hOf(peak.tons) + 14, chartCfg.cz), `${fmt(peak.tons)}t`);
  const lastYear = ser[ser.length - 1];
  labels.add('chart', `${lastYear.year}`, new Vector3(xOf(ser.length - 1), hOf(lastYear.tons) + 14, chartCfg.cz), `${fmt(lastYear.tons)}t`);

  // ---- スクロールとカメラ ----
  const mobile = () => window.innerWidth < 768;
  const director = new PointDirector(mobile);
  const rig = new CameraRig(stage.camera, $('stage'));
  rig.controls.maxDistance = 6000;
  rig.snap(director.firstPose());
  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');

  // 年の操作
  const yearInput = $('year-input') as HTMLInputElement;
  const yearOut = $('year-output');
  const futurePop = $('future-pop');
  const years = popMeta.years;
  const totalAt = (y: number) => {
    const last = years.length - 1;
    const k = Math.min(Math.max((y - years[0]) / 5, 0), last);
    const i = Math.min(Math.floor(k), last - 1), f = k - i;
    return popMeta.totals[String(years[i])] * (1 - f) + popMeta.totals[String(years[i + 1])] * f;
  };
  const setFuture = (y: number) => {
    yearOut.textContent = String(y);
    futurePop.firstChild!.textContent = fmt(totalAt(y));
  };
  yearInput.addEventListener('input', () => {
    director.yearOverride = Number(yearInput.value);
    setFuture(Number(yearInput.value));
  });

  // 自由に動かす
  const exploreBtn = $('explore-toggle');
  const setExplore = (on: boolean) => {
    rig.setExploring(on);
    document.body.classList.toggle('is-exploring', on);
    exploreBtn.setAttribute('aria-pressed', String(on));
    exploreBtn.textContent = on ? 'スクロールの物語に戻る' : '地図を自由に動かす';
  };
  exploreBtn.addEventListener('click', () => setExplore(!rig.isExploring));
  const endIndex = director.els.length - 1;

  // ---- ログ ----
  const logN = $('log-n'), logYear = $('log-year'), logLat = $('log-lat'), logLon = $('log-lon'), logTime = $('log-time');
  const logProgress = $('log-progress');
  const remainingAt = (y: number) => {
    const fy = years.slice(years.indexOf(2025));
    const last = fy.length - 1;
    const k = Math.min(Math.max((y - 2025) / 5, 0), last);
    const i = Math.min(Math.floor(k), last - 1), f = k - i;
    return (cloudData.remaining[i] * (1 - f) + cloudData.remaining[i + 1] * f);
  };
  let lastLog = 0;

  const t0 = performance.now();
  let last = t0;
  let time = 0;
  let first = true;
  const frame = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const reduced = reducedQuery.matches;
    time += dt * (reduced ? 0.25 : 1);
    const s = director.update();
    if (rig.isExploring && Math.abs(s.progress - endIndex) > 0.6) setExplore(false);
    rig.setShift(mobile() ? 0 : 0.14, mobile() ? 0.18 : 0);
    rig.update(s.pose, dt, reduced);

    const u = cloud.material.uniforms;
    u.uForm.value = s.form;
    u.uTime.value = time;
    u.uTurb.value = reduced ? 0 : 1;
    u.uYear.value = s.year;
    u.uScanOn.value = s.scan * (reduced ? 0 : 1);
    u.uScan.value = -1250 + ((time * 210) % 2700);

    // 地名ラベル（文章の上には出さない）
    const copy = director.els[s.index].querySelector('.pt-copy');
    labels.setBlocked(copy && !rig.isExploring ? [copy.getBoundingClientRect()] : []);
    labels.update(stage.camera, s.labels, dt);

    if (now - lastLog > 100) {
      lastLog = now;
      const visible = s.form >= 4 ? remainingAt(s.year) : cloudData.count;
      logN.textContent = fmt(visible);
      logYear.textContent = String(Math.round(s.year));
      const [lon, lat] = worldToLonLat(rig.current.x, rig.current.z);
      logLat.textContent = `${lat.toFixed(3)}°N`;
      logLon.textContent = `${lon.toFixed(3)}°E`;
      const el = (now - t0) / 1000;
      logTime.textContent = `${String(Math.floor(el / 60)).padStart(2, '0')}:${(el % 60).toFixed(1).padStart(4, '0')}`;
      logProgress.style.transform = `scaleX(${s.progress / endIndex})`;
    }

    stage.render(time, bloomBase, 1);
    if (first) {
      first = false;
      // 読み込み画面の数字を、点の数まで数え上げてから消す
      const target = cloudData.count;
      const start = performance.now();
      const dur = reduced ? 0 : 900;
      const tick = () => {
        const k = dur ? Math.min((performance.now() - start) / dur, 1) : 1;
        counter.textContent = fmt(target * (1 - Math.pow(1 - k, 3)));
        if (k < 1) requestAnimationFrame(tick);
        else setTimeout(() => loader.classList.add('is-done'), reduced ? 0 : 250);
      };
      tick();
    }
    requestAnimationFrame(frame);
  };
  setFuture(2070);
  requestAnimationFrame(frame);

  if (params.has('debug')) (window as unknown as { __pt: unknown }).__pt = { stage, cloud, director, rig, cloudData, metersToUnits };
}

main().catch((e) => {
  console.error(e);
  const note = document.getElementById('loader-note');
  if (note) note.textContent = '読み込みに失敗しました。再読み込みしてください';
});
