/*
 * sections/experiencia.js — Experiencia, a view of the Explorer window (shell/explorerWindow.js):
 *
 *   ListView   one row per experience (Rol / Proyecto, Organización, Período, Estado). Pijama Party
 *              starts selected; arrows / Home / End move the selection. Ver menu: Details / List.
 *   Properties under a splitter: a groupbox with key data cells, achievements and, where there is
 *              one, "Ver repositorio" / "Abrir en Proyectos".
 *   Frame      Detalles: period, status, organization. Status: how many experiences | the main stack.
 *              Address: C:\Alan\Experiencia\<folder>.
 */

import { $, $$ } from '../core/dom.js';
import * as bus from '../core/bus.js';
import * as storage from '../core/storage.js';
import { play } from '../audio/sounds.js';
import { t } from '../i18n/i18n.js';

const K_VIEW = 'portfolio-exp-view';
const VIEWS = ['details', 'list'];
const DEFAULT = 'pijama';
const fold = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9+]/g, '');

export function render(root, ctx) {
  const table = $('.xp-table', root);
  const rows = $$('tbody tr', table);
  const panels = $$('.xp-props', root);
  const detail = $('.xp-detail', root);

  let selected = DEFAULT;
  let view = storage.get(K_VIEW, 'details') === 'list' ? 'list' : 'details';
  const rowOf = (id) => rows.find((row) => row.dataset.exp === id);

  function paint() {
    rows.forEach((row) => {
      const on = row.dataset.exp === selected;
      row.classList.toggle('selected', on);
      row.setAttribute('aria-selected', String(on));
      row.tabIndex = on ? 0 : -1;
    });
    panels.forEach((panel) => { panel.hidden = panel.dataset.exp !== selected; });
    table.dataset.view = view;
    const field = (key, value) => `<dt>${t(key)}</dt><dd>${value}</dd>`;
    ctx.setDetails(`<b>${t(`xp-${selected}-name`)}</b><dl class="tp-meta">`
      + field('xp-col-period', t(`xp-${selected}-period`))
      + field('xp-col-state', t(`xp-${selected}-state`))
      + field('xp-col-org', t(`xp-${selected}-org`))
      + '</dl>');
    ctx.setStatus(t('xp-count', { n: rows.length }), t(`xp-${selected}-stack`));
    ctx.setPath([rowOf(selected).dataset.folder]);
    ctx.setViews(VIEWS, view);
  }

  function select(id, { sound = true } = {}) {
    if (!rowOf(id) || id === selected) return;
    selected = id;
    paint();
    detail.scrollTop = 0;
    if (sound) play('menu');
  }

  /** A typed name ("rdam", "Turnos-Medicos", "domus+") -> experience id, or null. */
  function match(name) {
    const key = fold(name || '');
    if (key.length < 2) return null;
    const row = rows.find((r) => [r.dataset.exp, r.dataset.folder].some((n) => fold(n).startsWith(key)));
    return row ? row.dataset.exp : null;
  }

  // ----- ListView -----
  table.setAttribute('role', 'grid');
  table.setAttribute('aria-readonly', 'true');
  rows.forEach((row, i) => {
    row.addEventListener('click', () => select(row.dataset.exp));
    row.addEventListener('keydown', (e) => {
      const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      const next = rows[Math.max(0, Math.min(rows.length - 1, to))];
      select(next.dataset.exp);
      next.focus();
    });
  });

  // ----- "Abrir en Proyectos": that project's sheet, in this same window -----
  $$('.xp-action[data-proj]', root).forEach((button) => button.addEventListener('click', () => ctx.navigate('proyectos', [button.dataset.proj])));

  bus.on('lang:changed', paint);
  paint();

  return {
    show: (rest) => select(rest.length ? (match(rest[0]) || selected) : DEFAULT, { sound: false }),
    reset: () => select(DEFAULT, { sound: false }),
    claim: (name) => Boolean(match(name)),
    onView: (name) => {
      if (!VIEWS.includes(name)) return;
      view = name;
      storage.set(K_VIEW, view);
      paint();
      play('menu');
    },
  };
}
