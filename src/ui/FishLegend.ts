import type { FisheriesData } from '../data/types';
import { SPECIES, TONS_PER_FISH } from '../scene/FishSchools';
import { fmtInt, h, svg } from './dom';

/** 魚種の凡例。行にカーソル（フォーカス）を合わせると、3D の同じ魚だけが浮かび上がる */
export function renderFishLegend(root: HTMLElement, fish: FisheriesData, onFocus: (index: number) => void): void {
  const byPath = new Map(fish.species.map((s) => [s.path.join('/'), s]));
  const rows = SPECIES.map((sp, i) => ({ sp, i, d: byPath.get(sp.path) })).filter((r) => r.d?.tons);
  const max = Math.max(...rows.map((r) => r.d!.tons!));
  for (const { sp, i, d } of rows) {
    const btn = h('button', { className: 'fish-row', attrs: { type: 'button', 'aria-label': `${sp.label} ${fmtInt(d!.tons!)}トン 全国${d!.rank}位` } }, root);
    const icon = svg('svg', { viewBox: '0 0 44 20', 'aria-hidden': 'true' }, btn);
    // 魚のかたち（胴体＋尾びれ）。色は 3D の魚と同じ
    svg('path', { d: 'M40 10 C33 3.5 20 3 11 8 L3 3 L5.5 10 L3 17 L11 12 C20 17 33 16.5 40 10 Z', fill: sp.color }, icon);
    const name = h('span', { className: 'fish-row__name', text: sp.label }, btn);
    h('small', { text: `${fmtInt(Math.round(d!.tons! / TONS_PER_FISH))}匹` }, name);
    const tons = h('span', { className: 'fish-row__tons', text: fmtInt(d!.tons!) }, btn);
    h('small', { text: 't' }, tons);
    h('span', { className: `fish-row__rank${d!.rank === 1 ? ' is-top' : ''}`, text: `全国${d!.rank}位` }, btn);
    const bar = h('span', { className: 'fish-row__bar', attrs: { 'aria-hidden': 'true' } }, btn);
    h('span', { attrs: { style: `width:${((d!.tons! / max) * 100).toFixed(1)}%` } }, bar);
    const on = () => {
      root.querySelectorAll('.fish-row.is-active').forEach((e) => e.classList.remove('is-active'));
      btn.classList.add('is-active');
      onFocus(i);
    };
    const off = () => {
      btn.classList.remove('is-active');
      onFocus(-1);
    };
    btn.addEventListener('pointerenter', on);
    btn.addEventListener('focus', on);
    btn.addEventListener('pointerleave', off);
    btn.addEventListener('blur', off);
  }
}
