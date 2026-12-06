/** 未来の章の年スライダー（0=2020 … 10=2070）。再生ボタンで 2020→2070 を流す */
export class YearScrubber {
  private range: HTMLInputElement;
  private out: HTMLOutputElement;
  private play: HTMLButtonElement;
  private raf = 0;

  constructor(onChange: (v: number) => void) {
    this.range = document.getElementById('year-range') as HTMLInputElement;
    this.out = document.getElementById('year-output') as HTMLOutputElement;
    this.play = document.getElementById('year-play') as HTMLButtonElement;
    const set = (v: number) => {
      this.range.value = String(v);
      this.render(v);
      onChange(v);
    };
    this.range.addEventListener('input', () => {
      this.stop();
      set(Number(this.range.value));
    });
    this.play.addEventListener('click', () => {
      if (this.raf) {
        this.stop();
        return;
      }
      const from = Number(this.range.value) >= 9.99 ? 0 : Number(this.range.value);
      const t0 = performance.now();
      const dur = (10 - from) * 900;
      this.play.textContent = '❚❚';
      this.play.setAttribute('aria-label', '一時停止');
      const tick = (now: number) => {
        const t = Math.min((now - t0) / dur, 1);
        set(from + (10 - from) * t);
        if (t < 1) this.raf = requestAnimationFrame(tick);
        else this.stop();
      };
      this.raf = requestAnimationFrame(tick);
    });
    this.render(Number(this.range.value));
  }

  private render(v: number): void {
    const year = Math.round(2020 + v * 5);
    this.out.textContent = `${year}`;
    this.range.setAttribute('aria-valuetext', `${year}年`);
  }

  private stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.play.textContent = '▶';
    this.play.setAttribute('aria-label', '再生');
  }
}
