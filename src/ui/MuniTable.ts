import type { CensusData } from '../data/types';
import { fmtInt, fmtSigned, h } from './dom';

/** 市町別の表。行に触れると 3D の市町が光る */
export function renderMuniTable(table: HTMLTableElement, census: CensusData, ratio2050: Map<string, number>, onHover: (code: string | null) => void): Map<string, HTMLTableRowElement> {
  const tbody = table.tBodies[0];
  const rows = new Map<string, HTMLTableRowElement>();
  for (const m of census.municipalities) {
    const tr = h('tr', { attrs: { tabindex: '0' } }, tbody);
    h('th', { text: m.name, attrs: { scope: 'row' } }, tr);
    h('td', { text: fmtInt(m.pop2025) }, tr);
    h('td', { text: `${fmtSigned(m.changeRate)}%`, className: m.changeRate < 0 ? 'down' : 'up' }, tr);
    h('td', { text: `${m.r65.toFixed(1)}%` }, tr);
    const r = ratio2050.get(m.code);
    h('td', { text: r ? `${Math.round(r * 100)}` : '—' }, tr);
    const on = () => {
      tr.classList.add('is-hover');
      onHover(m.code);
    };
    const off = () => {
      tr.classList.remove('is-hover');
      onHover(null);
    };
    tr.addEventListener('pointerenter', on);
    tr.addEventListener('focus', on);
    tr.addEventListener('pointerleave', off);
    tr.addEventListener('blur', off);
    rows.set(m.code, tr);
  }
  return rows;
}
