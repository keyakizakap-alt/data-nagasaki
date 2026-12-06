/** 章レール（PC は左端の縦ナビ、スマホは上端の進捗線）と、右端の縦書き章名 */
export class ChapterNav {
  private buttons: HTMLButtonElement[];
  private progress: HTMLElement;
  private markNo: HTMLElement;
  private markName: HTMLElement;
  private markTime: HTMLElement;
  private mark: HTMLElement;
  private lastKey = '';

  constructor(reduced: boolean) {
    this.buttons = [...document.querySelectorAll<HTMLButtonElement>('#rail [data-goto]')];
    this.progress = document.getElementById('rail-progress')!;
    this.mark = document.getElementById('chapter-mark')!;
    this.markNo = document.getElementById('mark-no')!;
    this.markName = document.getElementById('mark-name')!;
    this.markTime = document.getElementById('mark-time')!;
    for (const b of this.buttons) {
      b.addEventListener('click', () => {
        const sec = document.getElementById(b.dataset.goto!);
        const first = sec?.querySelector<HTMLElement>('.step');
        (first ?? sec)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
        first?.querySelector<HTMLElement>('.panel__title')?.focus({ preventScroll: true });
      });
    }
  }

  update(stepEl: HTMLElement, progress01: number): void {
    const vertical = matchMedia('(min-width: 768px)').matches;
    this.progress.style.transform = vertical ? `scaleY(${progress01})` : `scaleX(${progress01})`;
    const chapter = stepEl.closest<HTMLElement>('.chapter');
    const key = chapter?.id ?? 'top';
    if (key === this.lastKey) return;
    this.lastKey = key;
    for (const b of this.buttons) {
      if (b.dataset.goto === key) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    }
    const no = chapter?.dataset.chapter ?? '00';
    const name = chapter?.dataset.name ?? '長崎県';
    const time = chapter?.dataset.time ?? '夜明け前';
    this.mark.classList.add('is-changing');
    window.setTimeout(() => {
      this.markNo.textContent = no;
      this.markName.textContent = name;
      this.markTime.textContent = time;
      this.mark.classList.remove('is-changing');
    }, 260);
  }
}
