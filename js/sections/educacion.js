/*
 * sections/educacion.js — Educación, a view of the Explorer window (shell/explorerWindow.js): the
 * Details table in index.html (degree, certificates, language, what is in progress) with a selectable
 * row, over a Properties box like Experiencia's.
 *
 *   Box    filled from the `ed-detail` dictionary entry, keyed by the row's data-ed:
 *          { cells: [[label, value] x4], sub?, bullets?: [html], open?: [section, folder, labelKey] }.
 *   Frame  Detalles: the selected row (institution, status, type). Status: how many items |
 *          status · type of the selection. Address: C:\Alan\Educación.
 */

import { $, $$, escapeHTML } from '../core/dom.js';
import * as bus from '../core/bus.js';
import { t, dict } from '../i18n/i18n.js';
import { play } from '../audio/sounds.js';

export function render(root, ctx) {
  const rows = $$('.edu-table tbody tr', root);
  let selected = rows[0];
  const table = $('.edu-table', root);
  const box = $('.edu-props', root);
  const legend = $('legend', box);
  const cells = $('.xp-cells', box);
  const sub = $('.xp-sub', box);
  const bullets = $('.exp-bullets', box);
  const actions = $('.xp-actions', box);

  function paintBox(row, name) {
    const info = (dict()['ed-detail'] || {})[row.dataset.ed] || { cells: [] };
    legend.textContent = name;
    // cells and bullets are our own dictionary text (bullets may hold <strong>); labels and values are escaped
    cells.innerHTML = info.cells.map(([label, value]) => `<div class="xp-cell"><dt>${escapeHTML(label)}</dt><dd>${escapeHTML(value)}</dd></div>`).join('');
    sub.hidden = !info.sub;
    sub.textContent = info.sub || '';
    bullets.hidden = !info.bullets;
    bullets.innerHTML = (info.bullets || []).map((b) => `<li>${b}</li>`).join('');
    actions.hidden = !info.open;
    actions.innerHTML = info.open
      ? `<button type="button" class="btn-xp xp-action"><img src="imgs/xp-icons/my-documents.png" alt="" aria-hidden="true" draggable="false"><span>${escapeHTML(t(info.open[2]))}</span></button>`
      : '';
    if (info.open) $('button', actions).addEventListener('click', () => ctx.navigate(info.open[0], [info.open[1]]));
  }

  function paint() {
    rows.forEach((row) => {
      const on = row === selected;
      row.classList.toggle('selected', on);
      row.setAttribute('aria-selected', String(on));
      row.tabIndex = on ? 0 : -1;
    });
    const values = $$('td', selected).map((td) => td.textContent.trim());
    const labels = $$('.edu-table th', root).map((th) => th.textContent);
    ctx.setDetails(`<b>${escapeHTML(values[0])}</b><dl class="tp-meta">`
      + values.slice(1).map((value, i) => `<dt>${escapeHTML(labels[i + 1])}</dt><dd>${escapeHTML(value)}</dd>`).join('')
      + '</dl>');
    ctx.setStatus(t('ed-count', { n: rows.length }), `${values[2]} · ${values[3]}`);
    ctx.setPath([]);
    paintBox(selected, values[0]);
  }

  function select(row, { sound = true } = {}) {
    if (row === selected) return;
    selected = row;
    paint();
    if (sound) play('menu');
  }

  table.setAttribute('role', 'grid');
  table.setAttribute('aria-readonly', 'true');
  rows.forEach((row, i) => {
    row.addEventListener('click', () => select(row));
    row.addEventListener('keydown', (e) => {
      const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      const next = rows[Math.max(0, Math.min(rows.length - 1, to))];
      select(next);
      next.focus();
    });
  });

  bus.on('lang:changed', paint);
  paint();

  return {
    show: () => select(rows[0], { sound: false }),
    reset: () => select(rows[0], { sound: false }),
  };
}
