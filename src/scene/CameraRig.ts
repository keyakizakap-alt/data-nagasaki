import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';

export interface CameraPose {
  x: number;
  z: number;
  y: number;
  dist: number;
  az: number;
  el: number;
}

/** スクロール由来の目標姿勢へ減衰しながら近づくカメラ。探索モードでは MapControls に切り替える */
export class CameraRig {
  readonly current: CameraPose = { x: 0, z: 0, y: 0, dist: 3000, az: 0, el: 55 };
  readonly controls: MapControls;
  private exploring = false;
  private shift = { x: 0, y: 0 };

  constructor(private camera: PerspectiveCamera, dom: HTMLElement) {
    this.controls = new MapControls(camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 60;
    this.controls.maxDistance = 4200;
    this.controls.maxPolarAngle = MathUtils.degToRad(80);
    this.controls.zoomToCursor = true;
    this.controls.enabled = false;
  }

  get isExploring(): boolean {
    return this.exploring;
  }

  setExploring(on: boolean): void {
    if (on === this.exploring) return;
    this.exploring = on;
    this.controls.enabled = on;
    if (on) {
      this.controls.target.set(this.current.x, this.current.y, this.current.z);
      this.controls.update();
    } else {
      // 探索後の位置から、スクロールの姿勢へなめらかに戻す
      const t = this.controls.target;
      const d = new Vector3().subVectors(this.camera.position, t);
      const dist = d.length();
      this.current.x = t.x;
      this.current.y = t.y;
      this.current.z = t.z;
      this.current.dist = dist;
      this.current.el = MathUtils.radToDeg(Math.asin(MathUtils.clamp(d.y / dist, -1, 1)));
      this.current.az = MathUtils.radToDeg(Math.atan2(d.x, d.z));
    }
  }

  /** 文章パネルを避けるため、画面上の注視点をずらす（PC は右へ、スマホは上へ） */
  setShift(x: number, y: number): void {
    this.shift.x = x;
    this.shift.y = y;
  }

  snap(p: CameraPose): void {
    Object.assign(this.current, p);
  }

  update(target: CameraPose, dt: number, reduced: boolean): void {
    const w = window.innerWidth, h = window.innerHeight;
    if (this.shift.x || this.shift.y) this.camera.setViewOffset(w, h, -this.shift.x * w, this.shift.y * h, w, h);
    else this.camera.clearViewOffset();

    if (this.exploring) {
      this.controls.update(dt);
      return;
    }
    const k = reduced ? 1 : 1 - Math.exp(-dt * 2.4);
    const c = this.current;
    c.x += (target.x - c.x) * k;
    c.y += (target.y - c.y) * k;
    c.z += (target.z - c.z) * k;
    // 距離は対数で補間（遠景⇄近景の移動速度をそろえる）
    c.dist = Math.exp(Math.log(c.dist) + (Math.log(target.dist) - Math.log(c.dist)) * k);
    c.az += (target.az - c.az) * k;
    c.el += (target.el - c.el) * k;
    const a = MathUtils.degToRad(c.az), e = MathUtils.degToRad(c.el);
    this.camera.position.set(
      c.x + c.dist * Math.sin(a) * Math.cos(e),
      c.y + c.dist * Math.sin(e),
      c.z + c.dist * Math.cos(a) * Math.cos(e),
    );
    this.camera.lookAt(c.x, c.y, c.z);
  }
}
