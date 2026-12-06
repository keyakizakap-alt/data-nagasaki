import { PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three';
import type { HeightField } from '../geo/heightfield';
import { metersToUnits, worldToPx } from '../geo/projection';

/** 画面上の点 → 地表の市町（標高フィールドに沿ってレイを進める） */
export class Picker {
  private ray = new Raycaster();
  private ndc = new Vector2();
  private p = new Vector3();
  private top: number;

  constructor(private hf: HeightField, private camera: PerspectiveCamera) {
    this.top = metersToUnits(1500);
  }

  pick(clientX: number, clientY: number): number {
    this.ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    if (d.y >= -0.001) return 0;
    let t = o.y > this.top ? (o.y - this.top) / -d.y : 0;
    const tEnd = o.y / -d.y + 1; // 海面に届く距離
    const surface = (x: number, z: number) => Math.max(this.hf.heightAtWorld(x, z), 0);
    let prev = t;
    while (t <= tEnd) {
      this.p.copy(o).addScaledVector(d, t);
      if (this.p.y <= surface(this.p.x, this.p.z)) {
        let lo = prev, hi = t;
        for (let k = 0; k < 8; k++) {
          const m = (lo + hi) / 2;
          this.p.copy(o).addScaledVector(d, m);
          if (this.p.y <= surface(this.p.x, this.p.z)) hi = m;
          else lo = m;
        }
        this.p.copy(o).addScaledVector(d, hi);
        break;
      }
      prev = t;
      t += Math.max(0.8, t * 0.002);
    }
    if (t > tEnd) this.p.copy(o).addScaledVector(d, tEnd);
    const [px, py] = worldToPx(this.p.x, this.p.z);
    if (!this.hf.isLandPx(px, py)) return 0;
    return this.hf.muniAtPx(px, py);
  }
}
