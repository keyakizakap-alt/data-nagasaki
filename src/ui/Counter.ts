/** パネルが現れたとき、大きな数字を 0 から数え上げる（一度だけ） */
export function setupCounters(reduced: boolean): (stepEl: HTMLElement) => void {
  const done = new WeakSet<HTMLElement>();
  return (stepEl) => {
    if (reduced) return;
    for (const el of stepEl.querySelectorAll<HTMLElement>('[data-count]')) {
      if (done.has(el)) continue;
      done.add(el);
      const target = Number(el.dataset.count);
      const dec = Number(el.dataset.decimals ?? 0);
      const t0 = performance.now();
      const dur = 1400;
      const fmt = (v: number) => v.toLocaleString('ja-JP', { minimumFractionDigits: dec, maximumFractionDigits: dec });
      const tick = (now: number) => {
        const t = Math.min((now - t0) / dur, 1);
        const e = 1 - Math.pow(1 - t, 4);
        el.textContent = fmt(target * e);
        if (t < 1) requestAnimationFrame(tick);
        else el.textContent = fmt(target);
      };
      requestAnimationFrame(tick);
    }
  };
}
