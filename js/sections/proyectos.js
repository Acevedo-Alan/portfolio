/*
 * sections/proyectos.js — Proyectos, a view of the Explorer window (shell/explorerWindow.js), in
 * Details view:
 *
 *   Table    one row per project (Nombre, Tipo, Año, Contexto). Selecting a row shows its sheet
 *            below (architecture, key decisions, stack, links); Pijama Party starts selected.
 *            "all" (the folder itself: Secciones > Proyectos while on it, or C:\Alan\Proyectos)
 *            lists every sheet.
 *   Frame    Detalles: the selection's short metadata. Status: how many projects | one concrete
 *            fact. Address: C:\Alan\Proyectos\<folder>.
 */

import { $, $$ } from '../core/dom.js';
import * as bus from '../core/bus.js';
import { t } from '../i18n/i18n.js';
import { play } from '../audio/sounds.js';
import { enhanceCards } from '../ui/projectMedia.js';

const DEFAULT = 'pijama';
const fold = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9+]/g, '');

export function render(root, ctx) {
  const rows = $$('.ex-table tbody tr', root);
  const cards = $$('.ex-detail [data-proj]', root);
  const detail = $('.ex-detail', root);
  const hint = $('.ex-folder-hint', root);
  let selected = DEFAULT;
  enhanceCards(cards);              // optional demo link and screenshot (data-demo / data-shot on each card)

  const rowOf = (proj) => rows.find((row) => row.dataset.proj === proj);

  /** A typed name ("hexa", "Pijama-Party", "domus+") -> project id, or null. */
  function match(name) {
    const key = fold(name || '');
    if (!key) return null;
    const row = rows.find((r) => [r.dataset.proj, r.dataset.folder, $('.ex-name span', r).textContent].some((n) => fold(n) === key || (key.length > 2 && fold(n).startsWith(key))));
    return row ? row.dataset.proj : null;
  }

  function details() {
    if (selected === 'all') {
      return `<b>${t('path-proyectos')}</b><span>${t('ex-folder-type')}</span><span>${t('ex-count', { n: rows.length })}</span><span>${t('ex-folder-summary')}</span>`;
    }
    // Short metadata only; the explanation (role, architecture) lives in the sheet on the right.
    const row = rowOf(selected);
    const cells = $$('td', row);
    const field = (label, value) => `<dt>${label}</dt><dd>${value}</dd>`;
    return `<b>${$('.ex-name span', row).textContent}</b>`
      + '<dl class="tp-meta">'
      + field(t('ex-d-state'), t(selected + '-state'))
      + field(t('ex-col-year'), cells[2].textContent)
      + field(t('ex-col-type'), cells[1].textContent)
      + field(t('ex-d-stack'), t(selected + '-keystack'))
      + '</dl>';
  }

  function paint() {
    rows.forEach((row) => {
      const on = row.dataset.proj === selected;
      row.classList.toggle('selected', on);
      row.setAttribute('aria-selected', String(on));
      row.tabIndex = on || (selected === 'all' && row === rows[0]) ? 0 : -1;
      $('img', row).src = `imgs/xp-icons/${on ? 'folder-opened' : 'folder-closed'}.png`;
    });
    cards.forEach((card) => { card.hidden = selected !== 'all' && card.dataset.proj !== selected; });
    hint.hidden = selected !== 'all';
    ctx.setDetails(details());
    ctx.setStatus(t('ex-count', { n: rows.length }), t(selected === 'all' ? 'ex-status-all' : selected + '-status'));
    ctx.setPath(selected === 'all' ? [] : [rowOf(selected).dataset.folder]);
  }

  function select(proj, { sound = true } = {}) {
    if (proj === selected) return;
    selected = proj;
    paint();
    detail.scrollTop = 0;
    if (sound) play('menu');
  }

  // ----- Table: click, keyboard (arrows / Home / End move the selection) -----
  const table = $('.ex-table', root);
  table.setAttribute('role', 'grid');
  table.setAttribute('aria-readonly', 'true');
  rows.forEach((row, i) => {
    row.addEventListener('click', () => select(row.dataset.proj));
    row.addEventListener('keydown', (e) => {
      const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }[e.key];
      if (to === undefined && e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      const next = rows[Math.max(0, Math.min(rows.length - 1, to ?? i))];
      select(next.dataset.proj);
      next.focus();
    });
  });

  bus.on('lang:changed', paint);
  paint();

  return {
    show: (rest) => select(rest.length ? (match(rest[0]) || 'all') : 'all', { sound: false }),
    reset: () => select(DEFAULT, { sound: false }),
    claim: (name) => Boolean(match(name)),
  };
}
