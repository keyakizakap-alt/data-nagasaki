import { type PerspectiveCamera, Vector3 } from 'three';

interface Item {
  group: string;
  pos: Vector3;
  el: HTMLElement;
  opacity: number;
  width: number; // 一度だけ測る
}

/** 点群の上に置く最小限の地名・数値ラベル（textContent のみ） */
export class PointLabels {
  private items: Item[] = [];
  private v = new Vector3();
  private blocked: DOMRect[] = [];

  constructor(private root: HTMLElement) {}

  add(group: string, text: string, pos: Vector3, value?: string): void {
    const el = document.createElement('div');
    el.className = 'pt-label';
    const name = document.createElement('span');
    name.textContent = text;
    el.append(name);
    if (value) {
      const b = document.createElement('b');
      b.textContent = value;
      el.append(b);
    }
    el.style.visibility = 'hidden';
    this.root.append(el);
    this.items.push({ group, pos, el, opacity: 0, width: 0 });
  }

  setBlocked(rects: DOMRect[]): void {
    this.blocked = rects;
  }

  update(camera: PerspectiveCamera, groups: string[], dt: number): void {
    const w = this.root.clientWidth, h = this.root.clientHeight;
    const k = 1 - Math.exp(-dt * 5);
    // 先に追加したラベルを優先し、重なる後のラベルは隠す
    const placed: { l: number; r: number; t: number; b: number }[] = [];
    for (const it of this.items) {
      this.v.copy(it.pos).project(camera);
      const x = (this.v.x * 0.5 + 0.5) * w;
      const y = (-this.v.y * 0.5 + 0.5) * h;
      const on = this.v.z < 1 && x > 8 && x < w - 120 && y > 60 && y < h - 50;
      const hit = this.blocked.some((r) => x > r.left - 24 && x < r.right + 8 && y > r.top - 12 && y < r.bottom + 12);
      let target = groups.includes(it.group) && on && !hit ? 1 : 0;
      if (target) {
        if (!it.width) it.width = it.el.offsetWidth || 120;
        const box = { l: x - 4, r: x + it.width + 4, t: y - 11, b: y + 11 };
        if (placed.some((p) => box.l < p.r && box.r > p.l && box.t < p.b && box.b > p.t)) target = 0;
        else placed.push(box);
      }
      it.opacity += (target - it.opacity) * k;
      if (it.opacity < 0.01) {
        if (it.el.style.visibility !== 'hidden') it.el.style.visibility = 'hidden';
        continue;
      }
      it.el.style.visibility = 'visible';
      it.el.style.opacity = it.opacity.toFixed(3);
      it.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-2px, -50%)`;
    }
  }
}
