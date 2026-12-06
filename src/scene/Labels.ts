import { PerspectiveCamera, Vector3 } from 'three';
import type { HeightField } from '../geo/heightfield';
import { lonLatToPx, metersToUnits, pxToWorld } from '../geo/projection';
import type { GeoData } from '../data/types';

export type LabelGroup = 'place' | 'sea' | 'muni' | 'peak' | 'island';

interface LabelDef {
  text: string;
  sub?: string;
  group: LabelGroup;
  pos: Vector3;
  el: HTMLElement;
  opacity: number;
}

const PLACES: { text: string; sub?: string; lon: number; lat: number; group: LabelGroup }[] = [
  { text: '対馬', lon: 129.33, lat: 34.4, group: 'island' },
  { text: '壱岐', lon: 129.72, lat: 33.79, group: 'island' },
  { text: '五島列島', lon: 128.85, lat: 32.85, group: 'island' },
  { text: '平戸島', lon: 129.48, lat: 33.3, group: 'island' },
  { text: '九十九島', lon: 129.65, lat: 33.18, group: 'island' },
  { text: '長崎市', lon: 129.877, lat: 32.75, group: 'place' },
  { text: '佐世保市', lon: 129.72, lat: 33.18, group: 'place' },
  { text: '諫早市', lon: 130.05, lat: 32.84, group: 'place' },
  { text: '大村市', lon: 129.96, lat: 32.9, group: 'place' },
  { text: '島原半島', lon: 130.25, lat: 32.7, group: 'place' },
  { text: '平成新山', sub: '1,483m', lon: 130.299, lat: 32.761, group: 'peak' },
  { text: '大村湾', lon: 129.85, lat: 32.98, group: 'sea' },
  { text: '有明海', lon: 130.35, lat: 32.95, group: 'sea' },
  { text: '橘湾', lon: 130.1, lat: 32.65, group: 'sea' },
  { text: '東シナ海', lon: 128.55, lat: 32.62, group: 'sea' },
  { text: '対馬海峡', lon: 129.55, lat: 34.05, group: 'sea' },
  { text: '玄界灘', lon: 130.05, lat: 33.95, group: 'sea' },
  { text: '五島灘', lon: 129.4, lat: 32.95, group: 'sea' },
];

/** HTML のラベルを 3D 位置に追従させる（文字はブラウザの描画で常に鮮明） */
export class Labels {
  private items: LabelDef[] = [];
  private v = new Vector3();
  private visible = new Set<LabelGroup>();

  constructor(private root: HTMLElement, hf: HeightField, geo: GeoData) {
    const add = (text: string, group: LabelGroup, pos: Vector3, sub?: string) => {
      const el = document.createElement('div');
      el.className = `label label--${group}`;
      el.innerHTML = sub ? `<span>${text}</span><small>${sub}</small>` : `<span>${text}</span>`;
      root.appendChild(el);
      this.items.push({ text, sub, group, pos, el, opacity: 0 });
    };
    for (const p of PLACES) {
      const [px, py] = lonLatToPx(p.lon, p.lat);
      const [x, z] = pxToWorld(px, py);
      const y = p.group === 'sea' ? 0.5 : Math.max(metersToUnits(hf.sampleMeters(px, py)), 0) + (p.group === 'peak' ? 6 : 3);
      add(p.text, p.group, new Vector3(x, y, z), p.sub);
    }
    for (const m of geo.municipalities) {
      const [x, z] = pxToWorld(m.label[0], m.label[1]);
      const y = Math.max(metersToUnits(hf.sampleMeters(m.label[0], m.label[1])), 0) + 3;
      add(m.name.replace(/^.+郡/, ''), 'muni', new Vector3(x, y, z));
    }
  }

  private blocked: DOMRect[] = [];

  setGroups(groups: LabelGroup[]): void {
    this.visible = new Set(groups);
  }

  /** 文章パネルや固定 UI の領域。ここに入る地名は薄く透けて読みにくいので隠す */
  setBlocked(rects: DOMRect[]): void {
    this.blocked = rects;
  }

  private isBlocked(x: number, y: number): boolean {
    for (const r of this.blocked) {
      if (r.width === 0) continue;
      if (x > r.left - 24 && x < r.right + 8 && y > r.top - 14 && y < r.bottom + 14) return true;
    }
    return false;
  }

  update(camera: PerspectiveCamera, dt: number): void {
    const w = this.root.clientWidth, h = this.root.clientHeight;
    const k = 1 - Math.exp(-dt * 6);
    for (const it of this.items) {
      this.v.copy(it.pos).project(camera);
      const onScreen = this.v.z < 1 && Math.abs(this.v.x) < 1.05 && Math.abs(this.v.y) < 1.05;
      const dist = camera.position.distanceTo(it.pos);
      const tooFar = it.group === 'muni' ? dist > 2600 : dist > 5200;
      const x = (this.v.x * 0.5 + 0.5) * w;
      const y = (-this.v.y * 0.5 + 0.5) * h;
      const target = this.visible.has(it.group) && onScreen && !tooFar && !this.isBlocked(x, y) ? 1 : 0;
      it.opacity += (target - it.opacity) * k;
      if (it.opacity < 0.01) {
        if (it.el.style.visibility !== 'hidden') it.el.style.visibility = 'hidden';
        continue;
      }
      it.el.style.visibility = 'visible';
      const anchor = it.group === 'muni' || it.group === 'peak' ? 'translate(9px, -50%)' : 'translate(-50%, -50%)';
      it.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) ${anchor}`;
      it.el.style.opacity = it.opacity.toFixed(3);
    }
  }
}
