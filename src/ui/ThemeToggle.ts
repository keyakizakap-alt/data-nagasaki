type Mode = 'auto' | 'light' | 'dark';
const LABEL: Record<Mode, string> = { auto: '自動', light: 'ライト', dark: 'ダーク' };
const NEXT: Record<Mode, Mode> = { auto: 'light', light: 'dark', dark: 'auto' };

/** 文章パネルの表示テーマ（3D の時刻とは独立） */
export function setupThemeToggle(): void {
  const btn = document.getElementById('theme-toggle')!;
  const label = document.getElementById('theme-label')!;
  let mode = (localStorage.getItem('theme') as Mode | null) ?? 'auto';
  const apply = () => {
    if (mode === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', mode);
    label.textContent = LABEL[mode];
    btn.setAttribute('aria-label', `表示テーマ：${LABEL[mode]}（押すと${LABEL[NEXT[mode]]}に切り替え）`);
  };
  apply();
  btn.addEventListener('click', () => {
    mode = NEXT[mode];
    if (mode === 'auto') localStorage.removeItem('theme');
    else localStorage.setItem('theme', mode);
    apply();
  });
}
